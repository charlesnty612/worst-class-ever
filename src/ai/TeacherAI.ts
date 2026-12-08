import { HEIGHTS, floorHeightAt } from '../data/maps';
import {
  CHALK,
  HEARING,
  PACING,
  STAMINA,
  STUDENT,
  SUSPICION,
  TEACHER_MOVE,
  type TeacherDifficulty,
} from '../data/teachers';
import { isPointVisible } from '../core/Physics3D';
import { PacingDirector } from '../core/PacingDirector';
import { buildVisibilityTarget, distanceFactor } from '../core/Visibility';
import type { World } from '../core/World';
import type { SoundEvent, StudentEntity, TeacherEntity, Vec3 } from '../types/game';

/** 巡逻回路（全部是站立可走点）。 */
const PATROL_LOOP: readonly Vec3[] = [
  { x: 0.5, y: 0, z: 5.0 },
  { x: 0.5, y: 0, z: 10.6 },
  { x: 5.0, y: 0, z: 11.0 },
  { x: 9.75, y: 0, z: 10.6 },
  { x: 9.75, y: 0, z: 5.0 },
  { x: 5.0, y: 0, z: 2.2 },
];

const SCAN_SECONDS = 4;
/** 排查到位后盯着可疑位置看的秒数 */
const INVESTIGATE_LOOK_SEC = 2.5;
/** 距离可疑位置多近算「到位」 */
const INVESTIGATE_ARRIVE_DIST = 1.2;

/** 解抛物线初速度（低弧）。无解返回 null。 */
export function solveBallistic(origin: Vec3, target: Vec3, speed: number, gravity: number): Vec3 | null {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return null;
  const h = target.y - origin.y;
  const v2 = speed * speed;
  const disc = v2 * v2 - gravity * (gravity * d * d + 2 * h * v2);
  if (disc < 0) return null;
  const tan = (v2 - Math.sqrt(disc)) / (gravity * d);
  const cos = 1 / Math.sqrt(1 + tan * tan);
  const sin = tan * cos;
  return { x: (dx / d) * speed * cos, y: speed * sin, z: (dz / d) * speed * cos };
}

type AiState = TeacherEntity['aiState'];

/**
 * AI 老师：节拍驱动 + 射线感知 + 听觉排查 + 粉笔点射 + 押送。
 *
 * 感知公平性：只读学生位置、姿态与采样点几何（buildVisibilityTarget），
 * 以及 SoundBus 事件。**不读** activeTaskId / isPlayer。
 *
 * Slice 2 起感知**全体学生**：每个学生独立累积怀疑度，
 * 追捕时锁定怀疑度最高的那一个（teacher.targetId）。
 */
export class TeacherAI {
  private readonly pacing: PacingDirector;
  private stateTimer = 0;
  private stateDuration = 0;
  private path: Vec3[] = [];
  private pathIdx = 0;
  private pathGoalKey = '';
  private patrolIdx = 0;
  private chaseReaction = -1;
  private lostSight = 0;
  private arrivedAtBoard = false;
  private lookTimer = 0;
  private feintCounted = false;
  private feintLookTimer = 0;
  private pendingChaseId: string | null = null;

  /** 统计口径（标定与回马枪公平性单测用）。 */
  readonly stats = { boardStarts: 0, feintPlanned: 0, feintFired: 0 };

  constructor(
    private readonly world: World,
    private readonly cfg: TeacherDifficulty,
  ) {
    this.pacing = new PacingDirector(world.rng, cfg.feintProb);
    // 引擎初始 aiState 就是 'scan'，而 setState 对相同状态是 no-op，
    // 所以 stateDuration 必须在构造时显式初始化——否则它保持 0，
    // 老师开局第一 tick 就会 scan → patrol，开场 4 秒讲台扫视被整个跳过（实测）。
    this.stateDuration = SCAN_SECONDS;
  }

  /** 强制进入某状态（无头仿真与测试用）。 */
  forceState(next: AiState): void {
    this.setState(next);
  }

  private setState(next: AiState): void {
    const t = this.world.teacher;
    if (t.aiState === next) return;
    t.aiState = next;
    t.stateTime = 0;
    t.isWritingBoard = false;
    t.feintTurnTimer = 0;
    this.stateTimer = 0;
    this.lookTimer = 0;
    this.path = [];
    this.pathIdx = 0;
    this.pathGoalKey = '';
    if (next !== 'chase' && next !== 'escort') t.targetId = null;
    this.world.pushEvent({ type: 'teacher_state', state: next, time: this.world.time });

    if (next === 'write_board') {
      this.stateDuration = this.pacing.beginBoard();
      this.arrivedAtBoard = false;
      this.feintCounted = false;
      this.feintLookTimer = 0;
      this.stats.boardStarts++;
      if (this.pacing.feintAt !== null) this.stats.feintPlanned++;
    } else if (next === 'scan') {
      this.stateDuration = SCAN_SECONDS;
    } else if (next === 'patrol') {
      this.stateDuration = Math.max(4, this.pacing.nextPatrolDuration() - SCAN_SECONDS);
    }
  }

  private target(): StudentEntity | null {
    const id = this.world.teacher.targetId;
    return id ? this.world.findStudent(id) : null;
  }

  update(dt: number): void {
    const t = this.world.teacher;
    t.stateTime += dt;
    t.chalkCooldown = Math.max(0, t.chalkCooldown - dt);
    t.blindTimer = Math.max(0, t.blindTimer - dt);
    this.pacing.tick(dt, t.aiState === 'write_board' && t.isWritingBoard);

    // 被闪光弹致盲：原地不动，什么都看不见
    if (t.blindTimer > 0) return;

    switch (t.aiState) {
      case 'write_board':
        this.updateWriteBoard(dt);
        break;
      case 'scan':
        this.updateScan(dt);
        break;
      case 'patrol':
        this.updatePatrol(dt);
        break;
      case 'investigate':
        this.updateInvestigate(dt);
        break;
      case 'chase':
        this.updateChase(dt);
        break;
      case 'escort':
        this.updateEscort(dt);
        break;
    }

    // 节拍：到点必须回讲台写板书（追捕/押送不打断，体力见底时追捕也要让路）
    const interruptible = t.aiState === 'scan' || t.aiState === 'patrol' || t.aiState === 'investigate';
    if (interruptible && this.pacing.boardDue(t.stamina)) {
      this.setState('write_board');
    }
  }

  /** 10Hz 感知：对每个学生独立累积/衰减怀疑度，并触发死亡凝视与追捕。 */
  perceive(dt: number): void {
    const t = this.world.teacher;
    if (t.blindTimer > 0) return;

    let worst: StudentEntity | null = null;
    let worstLevel = 0;
    let stareTarget: StudentEntity | null = null;

    for (const s of this.world.students) {
      if (s.posture === 'detention' || s.posture === 'escort' || s.posture === 'expelled' || s.posture === 'stunned') {
        s.suspicionLevel = Math.max(0, s.suspicionLevel - SUSPICION.decayPerSec * dt);
        continue;
      }

      const target = buildVisibilityTarget(s);
      const eye = this.eye();
      const dist = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
      const df = distanceFactor(dist);

      let rate = 0;
      if (target.posture === 'seated') {
        // 端坐时看见头不算异常；手放桌面（0.85m）从侧面/背后看得见也是正常上课姿势。
        // 只有**手抬到嘴边**（>0.95m）且被看见才算异常——这是可观察的几何事实，不是读取作案状态。
        //
        // 性能：手没抬起来时 rate 必然为 0（无论射线结果如何），
        // 所以 24 名 NPC 与所有未作案的端坐学生直接跳过射线。
        // 只跳射线、判定照常走：怀疑度衰减、worst / stareTarget 统计都不能少，
        // 否则「刚停手但怀疑度仍 >60」的学生会凭空躲掉死亡凝视。
        const hand = s.handRaised ? target.samples.find((x) => x.part === 'hand') : undefined;
        const handRaised = hand !== undefined && hand.point.y - s.position.y > STUDENT.handRaisedY - 0.05;
        if (hand && handRaised && df > 0 && this.inCone(hand.point)) {
          if (isPointVisible(eye, hand.point, this.cfg.visionRange, this.world.colliders, this.world.smokes)) {
            rate = SUSPICION.seatedHandPerSec * df * (s.isPretendingNote ? 0.5 : 1);
          }
        }
      } else if (target.samples.length > 0 && df > 0) {
        let seen = 0;
        for (const smp of target.samples) {
          if (!this.inCone(smp.point)) continue;
          if (isPointVisible(eye, smp.point, this.cfg.visionRange, this.world.colliders, this.world.smokes)) seen++;
        }
        const frac = seen / target.samples.length;
        const base = target.posture === 'walking' ? SUSPICION.walkingPerSec : SUSPICION.crawlingPerSec;
        rate = base * frac * df;
      }

      if (rate > 0) s.suspicionLevel = Math.min(100, s.suspicionLevel + rate * dt);
      else s.suspicionLevel = Math.max(0, s.suspicionLevel - SUSPICION.decayPerSec * dt);

      if (s.suspicionLevel > worstLevel) {
        worstLevel = s.suspicionLevel;
        worst = s;
      }
      if (s.suspicionLevel >= SUSPICION.stareThreshold && !stareTarget) stareTarget = s;
    }

    // 满格后按难度反应延迟进入追捕，锁定怀疑度最高者
    if (worst && worstLevel >= SUSPICION.chaseThreshold && t.aiState !== 'chase' && t.aiState !== 'escort') {
      if (this.chaseReaction < 0) {
        this.chaseReaction = this.cfg.reactionDelaySec;
        this.pendingChaseId = worst.id;
      } else {
        this.chaseReaction -= dt;
        if (this.chaseReaction <= 0) {
          this.chaseReaction = -1;
          this.lostSight = 0;
          t.targetId = this.pendingChaseId;
          this.setState('chase');
          t.targetId = this.pendingChaseId;
        }
      }
    } else if (!worst || worstLevel < SUSPICION.chaseThreshold) {
      this.chaseReaction = -1;
      this.pendingChaseId = null;
    }

    // 死亡凝视：怀疑度过线就下讲台走近。
    // 板书承诺期内不生效（方案 §4.1：「视觉发现异常」只从「讲台扫视」分出）。
    if (
      stareTarget &&
      !this.boardCommitted() &&
      (t.aiState === 'scan' || t.aiState === 'patrol' || t.aiState === 'write_board')
    ) {
      this.investigate(stareTarget.position);
    }
  }

  /** 听觉：消费 SoundBus 事件。 */
  hear(events: readonly SoundEvent[]): void {
    const t = this.world.teacher;
    if (t.aiState === 'chase' || t.aiState === 'escort' || t.blindTimer > 0) return;
    for (const e of events) {
      if (e.sourceEntityId === t.id) continue;
      if (e.loudness < HEARING.ignoreBelow) continue;
      // 板书承诺期只被高分贝声源打断（方案 §4.1）
      if (this.boardCommitted() && e.loudness < HEARING.boardInterruptLoudness) continue;
      const d = Math.hypot(e.position.x - t.position.x, e.position.z - t.position.z);
      if (d <= e.radius * this.cfg.hearingMult) {
        this.investigate(e.position);
      }
    }
  }

  private investigate(pos: Vec3): void {
    const t = this.world.teacher;
    if (t.aiState === 'chase' || t.aiState === 'escort') return;
    t.alertTargetPos = { x: pos.x, y: pos.y, z: pos.z };
    if (t.aiState !== 'investigate') this.setState('investigate');
  }

  private eye(): Vec3 {
    const t = this.world.teacher;
    return { x: t.position.x, y: t.position.y + HEIGHTS.teacherEyeGround, z: t.position.z };
  }

  private inCone(point: Vec3): boolean {
    const t = this.world.teacher;
    const dx = point.x - t.position.x;
    const dz = point.z - t.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return true;
    const fx = -Math.sin(t.rotationY);
    const fz = -Math.cos(t.rotationY);
    return (dx * fx + dz * fz) / d >= Math.cos((this.cfg.fovDeg * Math.PI) / 360);
  }

  /**
   * 老师是否处在板书承诺期。
   * 覆盖整个 write_board 状态（走向讲台 + 写），不只是「已站上讲台在写」——
   * 实测：只挡书写阶段时，老师每 14s 进一次板书状态、同一 tick 就被咬碎声拽回。
   */
  private boardCommitted(): boolean {
    return this.world.teacher.aiState === 'write_board';
  }

  private hasLineOfSight(s: StudentEntity): boolean {
    const target = buildVisibilityTarget(s);
    const eye = this.eye();
    return target.samples.some((smp) =>
      isPointVisible(eye, smp.point, this.cfg.visionRange, this.world.colliders, this.world.smokes),
    );
  }

  private updateWriteBoard(dt: number): void {
    const t = this.world.teacher;
    if (!this.arrivedAtBoard) {
      const remaining = this.moveTo({ x: PACING.podiumSpot.x, y: 0, z: PACING.podiumSpot.z }, TEACHER_MOVE.walk, dt);
      if (remaining < 0.15) {
        this.arrivedAtBoard = true;
        t.position.x = PACING.podiumSpot.x;
        t.position.z = PACING.podiumSpot.z;
      }
      return;
    }

    if (this.pacing.feintDue()) {
      // 回马枪：写 2 秒突然停笔回头看全班，看完结束本段板书、回讲台扫视
      if (!this.feintCounted) {
        this.feintCounted = true;
        this.stats.feintFired++;
      }
      t.rotationY = Math.PI;
      t.isWritingBoard = false;
      this.feintLookTimer += dt;
      t.feintTurnTimer = Math.max(0, PACING.feintLookSec - this.feintLookTimer);
      if (this.feintLookTimer >= PACING.feintLookSec) {
        this.setState('scan');
      }
      return;
    }

    t.rotationY = 0;
    t.isWritingBoard = true;
    t.stamina = Math.min(t.maxStamina, t.stamina + STAMINA.boardRegenPerSec * dt);
    t.lectureProgress = Math.min(100, t.lectureProgress + (100 / 7 / this.stateDuration) * dt);
    this.stateTimer += dt;
    if (this.stateTimer >= this.stateDuration) {
      t.isWritingBoard = false;
      this.setState('scan');
    }
  }

  private updateScan(dt: number): void {
    const t = this.world.teacher;
    const remaining = this.moveTo({ x: PACING.podiumSpot.x, y: 0, z: PACING.podiumSpot.z }, TEACHER_MOVE.walk, dt);
    if (remaining < 0.15) {
      t.rotationY = Math.PI + Math.sin(this.world.time * 0.8) * 0.9;
    }
    this.stateTimer += dt;
    if (this.stateTimer >= this.stateDuration) this.setState('patrol');
  }

  private updatePatrol(dt: number): void {
    const goal = PATROL_LOOP[this.patrolIdx];
    const remaining = this.moveTo(goal, TEACHER_MOVE.walk, dt);
    if (remaining < 0.25) this.patrolIdx = (this.patrolIdx + 1) % PATROL_LOOP.length;
    this.stateTimer += dt;
    if (this.stateTimer >= this.stateDuration) this.setState('write_board');
  }

  private updateInvestigate(dt: number): void {
    const t = this.world.teacher;
    const goal = t.alertTargetPos;
    if (!goal) {
      this.setState('scan');
      return;
    }
    const remaining = this.moveTo(goal, TEACHER_MOVE.walk, dt);
    this.stateTimer += dt;

    if (remaining < INVESTIGATE_ARRIVE_DIST) {
      // 到了现场必须**转身盯着可疑位置看**，不能立刻回讲台
      t.rotationY = Math.atan2(-(goal.x - t.position.x), -(goal.z - t.position.z));
      this.lookTimer += dt;
      if (this.lookTimer >= INVESTIGATE_LOOK_SEC) {
        this.lookTimer = 0;
        t.alertTargetPos = null;
        this.setState('scan');
      }
      return;
    }

    if (this.stateTimer > 8) {
      this.lookTimer = 0;
      t.alertTargetPos = null;
      this.setState('scan');
    }
  }

  private updateChase(dt: number): void {
    const t = this.world.teacher;
    const s = this.target();
    if (!s || s.posture === 'detention' || s.posture === 'expelled' || s.posture === 'escort') {
      this.setState('scan');
      return;
    }
    // 体力见底：必须回讲台写板书（这就是学生的喘息窗口）
    if (t.stamina < 25) {
      this.setState('write_board');
      return;
    }

    const dist = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
    if (this.hasLineOfSight(s)) this.lostSight = 0;
    else this.lostSight += dt;
    if (this.lostSight > 4) {
      s.suspicionLevel = 50;
      this.setState('scan');
      return;
    }

    if (s.posture === 'stunned') {
      this.moveTo(s.position, TEACHER_MOVE.sprint, dt);
      t.stamina = Math.max(0, t.stamina - STAMINA.sprintPerSec * dt);
      if (dist <= DETENTION_ARREST_RANGE) {
        this.world.arrestStudent(s);
        t.targetId = s.id;
        // 逮捕后姿态可能已变（escort）或直接退场，必须重新读，不能用窄化后的 'stunned'
        const after = this.world.findStudent(s.id);
        this.setState(after && after.posture === 'escort' ? 'escort' : 'scan');
      }
      return;
    }

    const speed = t.stamina > 0 ? TEACHER_MOVE.sprint : TEACHER_MOVE.walk;
    if (speed === TEACHER_MOVE.sprint) {
      t.stamina = Math.max(0, t.stamina - STAMINA.sprintPerSec * dt);
    }
    this.moveTo(s.position, speed, dt);

    if (t.chalkCooldown <= 0 && t.stamina >= STAMINA.chalkCost && dist <= CHALK.range * 0.85) {
      this.throwChalk(s);
    }
  }

  private throwChalk(s: StudentEntity): void {
    const t = this.world.teacher;
    const origin = { x: t.position.x, y: t.position.y + CHALK.handHeight, z: t.position.z };
    const targetY = s.posture === 'crawling' ? 0.3 : 1.0;
    const target = { x: s.position.x, y: s.position.y + targetY, z: s.position.z };
    const v = solveBallistic(origin, target, CHALK.speed, CHALK.gravity);
    if (!v) return;
    t.stamina = Math.max(0, t.stamina - STAMINA.chalkCost);
    t.chalkCooldown = CHALK.cooldownSec;
    this.world.spawnChalk(origin, v);
    this.world.pushEvent({ type: 'chalk_thrown', time: this.world.time });
  }

  private updateEscort(dt: number): void {
    const t = this.world.teacher;
    const s = this.target();
    if (!s || s.posture !== 'escort') {
      this.setState('scan');
      return;
    }
    const zone = this.world.detentionZoneOf(s);
    const remaining = this.moveTo({ x: zone.x, y: 0, z: zone.z }, TEACHER_MOVE.walk, dt);

    // 学生被押在身后 0.6m
    s.position.x = t.position.x + Math.sin(t.rotationY) * 0.6;
    s.position.z = t.position.z + Math.cos(t.rotationY) * 0.6;
    s.position.y = floorHeightAt(s.position.x, s.position.z);

    if (remaining < 0.2) {
      this.world.completeEscort(s);
      this.setState('scan');
    }
  }

  /** 沿 A* 路径移动；返回到目标点的剩余直线距离。 */
  private moveTo(goal: Vec3, speed: number, dt: number): number {
    const t = this.world.teacher;
    const key = goal.x.toFixed(2) + ',' + goal.z.toFixed(2);
    if (key !== this.pathGoalKey || this.pathIdx >= this.path.length) {
      const path = this.world.nav.findPath(t.position, goal, 'standing');
      this.path = path ?? [{ x: goal.x, y: 0, z: goal.z }];
      this.pathIdx = this.path.length > 1 ? 1 : 0;
      this.pathGoalKey = key;
    }

    let budget = speed * dt;
    while (budget > 1e-6 && this.pathIdx < this.path.length) {
      const wp = this.path[this.pathIdx];
      const dx = wp.x - t.position.x;
      const dz = wp.z - t.position.z;
      const d = Math.hypot(dx, dz);
      if (d <= budget) {
        t.position.x = wp.x;
        t.position.z = wp.z;
        budget -= d;
        this.pathIdx++;
      } else {
        t.position.x += (dx / d) * budget;
        t.position.z += (dz / d) * budget;
        t.rotationY = Math.atan2(-dx, -dz);
        budget = 0;
      }
    }
    t.position.y = floorHeightAt(t.position.x, t.position.z);
    return Math.hypot(goal.x - t.position.x, goal.z - t.position.z);
  }
}

/** 逮捕距离（与 DETENTION.arrestRange 同值；抽成模块常量避免 import 循环）。 */
const DETENTION_ARREST_RANGE = 1.2;
