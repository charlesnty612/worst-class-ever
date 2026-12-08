import { HEIGHTS, floorHeightAt } from '../data/maps';
import {
  CHALK,
  DETENTION,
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
import type { SoundEvent, TeacherEntity, Vec3 } from '../types/game';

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

  /** 强制进入某状态（Slice 1 的无头仿真与测试用）。 */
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

  update(dt: number): void {
    const t = this.world.teacher;
    t.stateTime += dt;
    t.chalkCooldown = Math.max(0, t.chalkCooldown - dt);
    this.pacing.tick(dt, t.aiState === 'write_board' && t.isWritingBoard);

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

  /** 10Hz 感知：累积/衰减怀疑度，并触发死亡凝视与追捕。 */
  perceive(dt: number): void {
    const s = this.world.student;
    const t = this.world.teacher;

    if (s.posture === 'detention' || s.posture === 'escort' || s.posture === 'expelled' || s.posture === 'stunned') {
      s.suspicionLevel = Math.max(0, s.suspicionLevel - SUSPICION.decayPerSec * dt);
      this.chaseReaction = -1;
      return;
    }

    const target = buildVisibilityTarget(s);
    const eye = this.eye();
    const dist = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
    const df = distanceFactor(dist);

    let rate = 0;
    if (target.posture === 'seated') {
      // 端坐时看见头不算异常；手放桌面（0.85m）从侧面/背后看得见也是正常上课姿势。
      // 只有**手抬到嘴边**（>0.95m）且被看见才算异常——这是可观察的几何事实，不是读取作案状态。
      const hand = target.samples.find((x) => x.part === 'hand');
      const handRaised = hand !== undefined && hand.point.y - s.position.y > STUDENT.handRaisedY - 0.05;
      if (hand && handRaised && df > 0 && this.inCone(hand.point)) {
        if (isPointVisible(eye, hand.point, this.cfg.visionRange, this.world.colliders)) {
          rate = SUSPICION.seatedHandPerSec * df * (s.isPretendingNote ? 0.5 : 1);
        }
      }
    } else if (target.samples.length > 0 && df > 0) {
      let seen = 0;
      for (const smp of target.samples) {
        if (!this.inCone(smp.point)) continue;
        if (isPointVisible(eye, smp.point, this.cfg.visionRange, this.world.colliders)) seen++;
      }
      const frac = seen / target.samples.length;
      const base = target.posture === 'walking' ? SUSPICION.walkingPerSec : SUSPICION.crawlingPerSec;
      rate = base * frac * df;
    }

    if (rate > 0) s.suspicionLevel = Math.min(100, s.suspicionLevel + rate * dt);
    else s.suspicionLevel = Math.max(0, s.suspicionLevel - SUSPICION.decayPerSec * dt);

    // 满格后按难度反应延迟进入追捕
    if (s.suspicionLevel >= SUSPICION.chaseThreshold && t.aiState !== 'chase' && t.aiState !== 'escort') {
      if (this.chaseReaction < 0) {
        this.chaseReaction = this.cfg.reactionDelaySec;
      } else {
        this.chaseReaction -= dt;
        if (this.chaseReaction <= 0) {
          this.chaseReaction = -1;
          this.lostSight = 0;
          this.setState('chase');
        }
      }
    } else if (s.suspicionLevel < SUSPICION.chaseThreshold) {
      this.chaseReaction = -1;
    }

    // 死亡凝视：怀疑度过线就下讲台走近。
    // 板书承诺期内不生效（方案 §4.1：「视觉发现异常」只从「讲台扫视」分出），
    // 否则学生会永远拿不到板书窗口，板书节拍与回马枪都会退化成死代码。
    if (
      s.suspicionLevel >= SUSPICION.stareThreshold &&
      !this.boardCommitted() &&
      (t.aiState === 'scan' || t.aiState === 'patrol' || t.aiState === 'write_board')
    ) {
      this.investigate(s.position);
    }
  }

  /**
   * 老师是否处在板书承诺期。
   * 覆盖整个 write_board 状态（走向讲台 + 写），不只是「已站上讲台在写」——
   * 实测：只挡书写阶段时，老师每 14s 进一次板书状态、同一 tick 就被咬碎声拽回，
   * 240s 内 17 次板书合计只有 16s，承诺期等于不存在。
   */
  private boardCommitted(): boolean {
    return this.world.teacher.aiState === 'write_board';
  }

  /** 听觉：消费 SoundBus 事件。 */
  hear(events: readonly SoundEvent[]): void {
    const t = this.world.teacher;
    if (t.aiState === 'chase' || t.aiState === 'escort') return;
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
    const cos = (dx * fx + dz * fz) / d;
    return cos >= Math.cos((this.cfg.fovDeg * Math.PI) / 360);
  }

  private hasLineOfSight(): boolean {
    const target = buildVisibilityTarget(this.world.student);
    const eye = this.eye();
    return target.samples.some((smp) =>
      isPointVisible(eye, smp.point, this.cfg.visionRange, this.world.colliders),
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
      // （方案 §4.1 状态图：[写板书讲课] ──(回马枪，纯随机)──► [讲台扫视]）
      if (!this.feintCounted) {
        this.feintCounted = true;
        this.stats.feintFired++;
      }
      t.rotationY = Math.PI;
      t.isWritingBoard = false;
      // feintTurnTimer > 0 表示「正在回马枪」：HUD 用它发停笔警示，开溜读条也据此清零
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
      // 到了现场必须**转身盯着可疑位置看**，不能立刻回讲台——
      // 否则会出现「老师站在学生旁边却背对着他」的死局（实测到的缺陷）。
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
    const s = this.world.student;
    const t = this.world.teacher;

    if (s.posture === 'detention' || s.posture === 'expelled' || s.posture === 'escort') {
      this.setState('scan');
      return;
    }
    // 体力见底：必须回讲台写板书（这就是学生的喘息窗口）
    if (t.stamina < 25) {
      this.setState('write_board');
      return;
    }

    const dist = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
    if (this.hasLineOfSight()) this.lostSight = 0;
    else this.lostSight += dt;
    if (this.lostSight > 4) {
      s.suspicionLevel = 50;
      this.setState('scan');
      return;
    }

    if (s.posture === 'stunned') {
      this.moveTo(s.position, TEACHER_MOVE.sprint, dt);
      t.stamina = Math.max(0, t.stamina - STAMINA.sprintPerSec * dt);
      if (dist <= DETENTION.arrestRange) {
        this.world.arrestStudent();
        const after: string = s.posture;
        this.setState(after === 'escort' ? 'escort' : 'scan');
      }
      return;
    }

    const speed = t.stamina > 0 ? TEACHER_MOVE.sprint : TEACHER_MOVE.walk;
    if (speed === TEACHER_MOVE.sprint) {
      t.stamina = Math.max(0, t.stamina - STAMINA.sprintPerSec * dt);
    }
    this.moveTo(s.position, speed, dt);

    if (t.chalkCooldown <= 0 && t.stamina >= STAMINA.chalkCost && dist <= CHALK.range * 0.85) {
      this.throwChalk();
    }
  }

  private throwChalk(): void {
    const s = this.world.student;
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
    const s = this.world.student;
    const t = this.world.teacher;
    if (s.posture !== 'escort') {
      this.setState('scan');
      return;
    }
    const zone = DETENTION.zones[(s.caughtCount - 1) % DETENTION.zones.length];
    const remaining = this.moveTo({ x: zone.x, y: 0, z: zone.z }, TEACHER_MOVE.walk, dt);

    // 学生被押在身后 0.6m
    s.position.x = t.position.x + Math.sin(t.rotationY) * 0.6;
    s.position.z = t.position.z + Math.cos(t.rotationY) * 0.6;
    s.position.y = floorHeightAt(s.position.x, s.position.z);

    if (remaining < 0.2) {
      this.world.completeEscort();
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
