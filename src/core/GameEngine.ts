import { BODY, SEAT_FACING_YAW, buildColliders, buildSeats, floorHeightAt } from '../data/maps';
import { DETENTION, STAMINA, TEACHERS } from '../data/teachers';
import { SLICE1_TASK_ID } from '../data/tasks';
import { TeacherAI } from '../ai/TeacherAI';
import { DetentionSystem } from './DetentionSystem';
import { DualLayerGridNav } from './DualLayerGridNav';
import { canStandUp, moveBody } from './Physics3D';
import { ProjectileSystem, type HitTarget } from './ProjectileSystem';
import { SoundBus } from './SoundBus';
import { TaskSystem } from './TaskSystem';
import { mulberry32 } from './rng';
import type { World } from './World';
import type {
  ColliderBox,
  DifficultyLevel,
  EngineEvent,
  MatchState,
  SeatDef,
  StudentEntity,
  TeacherEntity,
  Vec3,
} from '../types/game';

export interface MatchConfig {
  durationSec: number;
  targetScore: number;
  difficulty: DifficultyLevel;
  seed: number;
  /** false = 沙盒模式（没有老师 AI），用于纯移动/碰撞测试 */
  teacherAI: boolean;
  /** 学生初始座位 */
  studentSeat: number;
}

export const DEFAULT_CONFIG: MatchConfig = {
  durationSec: 240,
  /**
   * Slice 1（1 名学生）的目标分。**由无头仿真标定，不是拍脑袋**。
   * 16 个种子 × 240s 上限实测（2026-12-08）：
   *   greedy（近乎零失误，从不被抓）      下限 3360 / 均值 3435
   *   escapee（先莽一次被抓、开溜后转稳健）下限 2680 / 均值 3010，16/16 局开溜成功
   * 取 2400 = 20 次任务 ≈ greedy 下限的 71%，且低于 escapee 下限（被抓一次仍能赢）。
   *
   * 局限：仿真里没有真人失误模型，greedy 胜率 100% 只说明目标分低于上限，
   * **不能**说明对真人容易。真人试玩复核留到 v0.5。
   * 方案 D3 的 3900 是 4 人局的值，与单人局不可混用。
   */
  targetScore: 2400,
  difficulty: 'homeroom',
  seed: 1,
  teacherAI: true,
  studentSeat: 13,
};

export interface InputSnapshot {
  forward: number;
  strafe: number;
  yaw: number;
  pitch: number;
  /** Q：匍匐微探头 */
  peek: boolean;
  /** 鼠标右键：假装记笔记 */
  note: boolean;
  /** E：端坐时偷吃 / 罚站时开溜 */
  interact: boolean;
  /** Space：罚站时假装反省 */
  pretend: boolean;
  /** C（边沿）：匍匐 / 起身 */
  toggleCrawl: boolean;
  /** F（边沿）：落座 / 起身 */
  toggleSit: boolean;
}

export const IDLE_INPUT: InputSnapshot = {
  forward: 0,
  strafe: 0,
  /** 面向黑板（-z）。学生端坐时正对讲台与老师。 */
  yaw: SEAT_FACING_YAW,
  pitch: 0,
  peek: false,
  note: false,
  interact: false,
  pretend: false,
  toggleCrawl: false,
  toggleSit: false,
};

/** Slice 1 引擎：1 名学生 + 1 名 AI 老师 + 1 个任务 + 抓捕罚站开溜退场 + 胜负结算。 */
export class GameEngine implements World {
  static readonly FIXED_DT = 1 / 60;
  static readonly MAX_FRAME_DT = 0.05;

  readonly config: MatchConfig;
  readonly colliders: readonly ColliderBox[];
  readonly nav: DualLayerGridNav;
  readonly seats: readonly SeatDef[];
  readonly sound = new SoundBus();
  readonly projectiles = new ProjectileSystem();
  readonly student: StudentEntity;
  readonly teacher: TeacherEntity;
  readonly match: MatchState;
  readonly rng: () => number;
  time = 0;

  private readonly tasks: TaskSystem;
  private readonly detention: DetentionSystem;
  private readonly ai: TeacherAI | null;
  private perceptionAcc = 0;
  private events: EngineEvent[] = [];
  private accumulator = 0;
  private standUpDenied = false;
  /** 上一帧没有推进任何 tick 时，暂存边沿输入（否则高刷屏下按键会丢） */
  private pendingCrawl = false;
  private pendingSit = false;

  constructor(config: Partial<MatchConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.colliders = buildColliders();
    this.nav = new DualLayerGridNav(this.colliders);
    this.seats = buildSeats();
    this.rng = mulberry32(this.config.seed);

    const seat = this.seats[this.config.studentSeat];
    this.student = {
      id: 'stu_player',
      name: '你',
      role: 'prankster',
      isPlayer: true,
      seatIndex: seat.index,
      position: { ...seat.position },
      velocity: { x: 0, y: 0, z: 0 },
      rotationY: SEAT_FACING_YAW,
      posture: 'seated',
      handRaised: false,
      isPretendingNote: false,
      isPeeking: false,
      activeTaskId: null,
      taskProgress: 0,
      lastPrankEndTime: -99,
      suspicionLevel: 0,
      inventory: [],
      stunTimer: 0,
      caughtCount: 0,
      detentionTimer: 0,
      rescueProgress: 0,
      escapeProgress: 0,
      invisibleTimer: 0,
      speedMultiplier: 1,
    };

    this.teacher = {
      id: 'teacher',
      isPlayer: false,
      position: { x: 5.125, y: 0.25, z: 1.0 },
      velocity: { x: 0, y: 0, z: 0 },
      rotationY: Math.PI,
      stamina: STAMINA.max,
      maxStamina: STAMINA.max,
      isWritingBoard: false,
      boardDutyTimer: 0,
      lectureProgress: 0,
      misjudgeStunTimer: 0,
      chalkCooldown: 0,
      eraserCooldown: 0,
      aiState: 'scan',
      stateTime: 0,
      alertTargetPos: null,
      feintTurnTimer: 0,
      blindTimer: 0,
      sleepTimer: 0,
      rageSpeedTimer: 0,
    };

    this.match = {
      phase: 'playing',
      playerRole: 'prankster',
      activeControlledStudentId: this.student.id,
      mapId: 'classroom_day',
      difficulty: this.config.difficulty,
      timeRemaining: this.config.durationSec,
      prankScore: 0,
      targetPrankScore: this.config.targetScore,
      expelledCount: 0,
      totalPranksters: 1,
      winner: null,
      endReason: '',
    };

    this.tasks = new TaskSystem(this);
    this.detention = new DetentionSystem(this);
    this.ai = this.config.teacherAI ? new TeacherAI(this, TEACHERS[this.config.difficulty]) : null;
  }

  // ---- World 实现 ----
  pushEvent(ev: EngineEvent): void {
    this.events.push(ev);
  }

  addScore(delta: number): void {
    this.match.prankScore = Math.max(0, this.match.prankScore + delta);
  }

  arrestStudent(): void {
    this.detention.startArrest();
    this.student.suspicionLevel = 0;
    this.teacher.stamina = Math.min(this.teacher.maxStamina, this.teacher.stamina + STAMINA.arrestReward);
  }

  completeEscort(): void {
    const zone = DETENTION.zones[(this.student.caughtCount - 1) % DETENTION.zones.length];
    this.student.position = { x: zone.x, y: floorHeightAt(zone.x, zone.z), z: zone.z };
    this.detention.beginDetention();
  }

  expelStudent(): void {
    if (this.student.posture === 'expelled') return;
    this.student.posture = 'expelled';
    this.student.activeTaskId = null;
    this.student.handRaised = false;
    this.match.expelledCount += 1;
    this.pushEvent({ type: 'expelled', time: this.time });
  }

  spawnChalk(origin: Vec3, velocity: Vec3): void {
    this.projectiles.spawn('chalk', this.teacher.id, origin, velocity);
  }

  // ---- 主循环 ----
  advance(realDt: number, input: InputSnapshot): number {
    const clamped = Math.min(Math.max(realDt, 0), GameEngine.MAX_FRAME_DT);
    this.accumulator += clamped;
    let ticks = 0;
    let first = true;
    while (this.accumulator >= GameEngine.FIXED_DT) {
      // 边沿输入（C/F）只在本帧第一个 tick 生效，否则一次按键会被重复触发
      const stepInput: InputSnapshot = first
        ? {
            ...input,
            toggleCrawl: input.toggleCrawl || this.pendingCrawl,
            toggleSit: input.toggleSit || this.pendingSit,
          }
        : { ...input, toggleCrawl: false, toggleSit: false };
      if (first) {
        this.pendingCrawl = false;
        this.pendingSit = false;
      }
      this.step(stepInput);
      first = false;
      this.accumulator -= GameEngine.FIXED_DT;
      ticks++;
    }
    if (ticks === 0) {
      // 144Hz 下多数帧推进 0 个 tick：边沿输入必须留到下一帧，否则按键会被吞掉
      if (input.toggleCrawl) this.pendingCrawl = true;
      if (input.toggleSit) this.pendingSit = true;
    }
    return ticks;
  }

  step(input: InputSnapshot): void {
    if (this.match.phase !== 'playing') return;
    const dt = GameEngine.FIXED_DT;
    this.time += dt;
    this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);

    this.updateStudent(input, dt);

    if (this.ai) {
      this.perceptionAcc += dt;
      while (this.perceptionAcc >= 0.1) {
        this.perceptionAcc -= 0.1;
        this.ai.perceive(0.1);
      }
      this.ai.update(dt);
    }

    const targets: HitTarget[] = [
      {
        id: this.student.id,
        position: this.student.position,
        radius: this.student.posture === 'crawling' ? BODY.crawling.radius : BODY.standing.radius,
        height: this.student.posture === 'crawling' ? BODY.crawling.height : BODY.standing.height,
      },
    ];
    const hits = this.projectiles.update(dt, this.colliders, targets);
    for (const h of hits) {
      if (h.kind === 'target' && h.targetId === this.student.id) {
        this.stunStudent();
      }
    }

    const heard = this.sound.drain();
    if (heard.length > 0 && this.ai) this.ai.hear(heard);

    this.checkMatchEnd();
  }

  private stunStudent(): void {
    const s = this.student;
    if (s.posture === 'detention' || s.posture === 'escort' || s.posture === 'expelled') return;
    s.posture = 'stunned';
    s.stunTimer = 2.5;
    s.activeTaskId = null;
    s.handRaised = false;
    this.pushEvent({ type: 'student_hit', time: this.time });
  }

  private updateStudent(input: InputSnapshot, dt: number): void {
    const s = this.student;
    s.rotationY = input.yaw;
    s.isPeeking = input.peek && s.posture === 'crawling';
    s.isPretendingNote = input.note && s.posture === 'seated';

    switch (s.posture) {
      case 'expelled':
        return;
      case 'escort':
        // 位置由老师押送驱动
        this.tasks.tick(dt, false);
        return;
      case 'stunned':
        s.stunTimer -= dt;
        if (s.stunTimer <= 0) s.posture = 'walking';
        this.tasks.tick(dt, false);
        return;
      case 'detention':
        // Slice 1 没有队友，假装反省按规则失效（队友全灭）
        this.detention.tick(dt, input.interact, input.pretend, false);
        this.tasks.tick(dt, false);
        return;
      case 'seated': {
        if (input.toggleCrawl) {
          s.posture = 'crawling';
          this.tasks.tick(dt, false);
          return;
        }
        if (input.toggleSit) {
          const seat = this.seats[s.seatIndex];
          s.position = { ...seat.standPoint };
          s.posture = 'walking';
          this.tasks.tick(dt, false);
          return;
        }
        this.tasks.tick(dt, input.interact);
        return;
      }
      case 'walking':
      case 'crawling': {
        if (input.toggleSit) {
          const seat = this.nearestSeat(s.position);
          if (seat) {
            s.seatIndex = seat.index;
            s.position = { ...seat.position };
            s.posture = 'seated';
            this.tasks.tick(dt, false);
            return;
          }
        }
        if (input.toggleCrawl) {
          if (s.posture === 'walking') {
            s.posture = 'crawling';
          } else if (canStandUp(s.position, BODY.standing.radius, BODY.standing.height, this.colliders)) {
            s.posture = 'walking';
          } else {
            this.standUpDenied = true;
          }
        }

        const spec = s.posture === 'crawling' ? BODY.crawling : BODY.standing;
        const sin = Math.sin(input.yaw);
        const cos = Math.cos(input.yaw);
        let mx = -sin * input.forward + cos * input.strafe;
        let mz = -cos * input.forward - sin * input.strafe;
        const len = Math.hypot(mx, mz);
        if (len > 1e-6) {
          mx /= len;
          mz /= len;
          const dist = spec.speed * dt;
          const next = moveBody(s.position, spec.radius, spec.height, mx * dist, mz * dist, this.colliders);
          s.position.x = next.x;
          s.position.z = next.z;
        }
        s.position.y = floorHeightAt(s.position.x, s.position.z);
        this.tasks.tick(dt, false);
        return;
      }
    }
  }

  private nearestSeat(pos: Vec3): SeatDef | null {
    let best: SeatDef | null = null;
    let bestDist = 0.8;
    for (const seat of this.seats) {
      const d = Math.hypot(seat.standPoint.x - pos.x, seat.standPoint.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = seat;
      }
    }
    return best;
  }

  private checkMatchEnd(): void {
    if (this.match.winner) return;
    const s = this.student;

    if (s.posture === 'expelled') {
      this.endMatch('teacher', '捣蛋学生被请家长退场');
      return;
    }
    if (this.match.prankScore >= this.match.targetPrankScore) {
      this.endMatch('prankster', '捣蛋分达标');
      return;
    }
    if (this.match.timeRemaining <= 0) {
      this.endMatch('teacher', '下课铃响，捣蛋分未达标');
    }
  }

  private endMatch(winner: 'teacher' | 'prankster', reason: string): void {
    this.match.winner = winner;
    this.match.endReason = reason;
    this.match.phase = 'ended';
    this.pushEvent({ type: 'match_end', winner, reason, time: this.time });
  }

  // ---- 给 UI / 测试用 ----
  drainEvents(): EngineEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** 取走「桌底无法站立」提示。 */
  consumeStandUpDenied(): boolean {
    const v = this.standUpDenied;
    this.standUpDenied = false;
    return v;
  }

  /** 当前姿态下的相机眼高（相对脚底）。 */
  eyeHeight(): number {
    const s = this.student;
    if (s.posture === 'crawling') return BODY.crawling.eye + (s.isPeeking ? 0.3 : 0);
    if (s.posture === 'seated') return 1.2;
    return BODY.standing.eye;
  }

  /** 当前任务 id（UI 用；AI 不读）。 */
  get taskId(): string {
    return SLICE1_TASK_ID;
  }

  /** 老师 AI（沙盒模式下为 null）。标定与单测读取 stats 用。 */
  get teacherAI(): TeacherAI | null {
    return this.ai;
  }
}
