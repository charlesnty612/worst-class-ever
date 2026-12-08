import { BODY, PRANKSTER_SEATS, SEAT_FACING_YAW, buildColliders, buildSeats, floorHeightAt } from '../data/maps';
import { STAMINA, TEACHERS } from '../data/teachers';
import { ITEM_EFFECT, PROJECTILE_PARAMS } from '../data/items';
import { TASKS } from '../data/tasks';
import { TeacherAI } from '../ai/TeacherAI';
import { PranksterAI } from '../ai/PranksterAI';
import { NpcAI } from '../ai/NpcAI';
import { DetentionSystem, type StudentIntent } from './DetentionSystem';
import { DualLayerGridNav } from './DualLayerGridNav';
import { ItemSystem } from './ItemSystem';
import { canStandUp, moveBody } from './Physics3D';
import { ProjectileSystem, type HitTarget, type ProjectileHit } from './ProjectileSystem';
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
  SmokeZone,
  StudentEntity,
  TeacherEntity,
  Vec3,
} from '../types/game';

export interface MatchConfig {
  durationSec: number;
  targetScore: number;
  difficulty: DifficultyLevel;
  seed: number;
  /** false = 沙盒模式（没有老师 AI，也没有队友 AI），用于纯移动/碰撞测试 */
  teacherAI: boolean;
  /** 捣蛋学生人数（1~4）。1 = Slice 1 的单人局 */
  pranksterCount: number;
  /** 是否生成 24 名普通 NPC 同学 */
  withNpcs: boolean;
  /** 玩家初始座位（必须是捣蛋座位之一；不在则回退到第一个捣蛋座位） */
  playerSeat: number;
  /** AI 队友是否启用（false = 队友全程挂机，用于隔离测试） */
  teammateAI: boolean;
}

export const DEFAULT_CONFIG: MatchConfig = {
  durationSec: 240,
  /**
   * 4 人团队局的目标分。**由无头仿真标定，不是拍脑袋**。
   *
   * 8 个种子 × 240s 上限实测（2026-12-08，AI 队友作案后装乖 5s）：
   *   玩家躺平（只靠 3 名 AI 队友）        4800 ~ 5640
   *   谨慎玩家（暴露度 <55 就停手）        6240 ~ 7880
   *   不谨慎玩家（只看老师朝没朝这边）      9360 ~ 10680
   *   莽夫玩家（坐着就吃）                 880 ~ 1760
   *
   * 取 6500：高于「躺平上限」5640 ⇒ **玩家必须出力**，队友带不动；
   * 低于「不谨慎下限」9360 的 70% ⇒ 会玩的玩家有充足余量（对局约 158s 结束）。
   *
   * 局限：仿真里的玩家策略对「老师朝向」的判断是完美的，真人会误判；
   * 真人试玩复核留到 v0.5。方案 D3 的起始值 3900 在实测下 66~93s 就赢，太短。
   */
  targetScore: 6500,
  difficulty: 'homeroom',
  seed: 1,
  teacherAI: true,
  pranksterCount: 4,
  withNpcs: true,
  playerSeat: 13,
  teammateAI: true,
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
  /** E：端坐时偷吃 / 罚站时开溜 / 走到罚站队友旁拍肩解救 */
  interact: boolean;
  /** Space：罚站时假装反省 */
  pretend: boolean;
  /** C（边沿）：匍匐 / 起身 */
  toggleCrawl: boolean;
  /** F（边沿）：落座 / 起身 */
  toggleSit: boolean;
  /** Tab（边沿）：灵魂切人，切到下一名自由队友 */
  switchNext: boolean;
  /** 1 / 2 / 3（边沿）：使用对应槽位的道具；-1 = 本 tick 没有 */
  useItem: number;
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
  switchNext: false,
  useItem: -1,
};

/** 「自由」= 可以被 Tab 切过去接管的状态。 */
export function isFreePosture(p: StudentEntity['posture']): boolean {
  return p === 'seated' || p === 'walking' || p === 'crawling';
}

const PRANKSTER_NAMES = ['你', '阿强', '小胖', '皮皮'];
const STUN_SECONDS = 2.5;

function makeStudent(
  id: string,
  name: string,
  role: 'prankster' | 'npc',
  isPlayer: boolean,
  seat: SeatDef,
): StudentEntity {
  return {
    id,
    name,
    role,
    isPlayer,
    seatIndex: seat.index,
    position: { ...seat.position },
    velocity: { x: 0, y: 0, z: 0 },
    rotationY: SEAT_FACING_YAW,
    posture: 'seated',
    handRaised: false,
    headLowered: false,
    isPretendingNote: false,
    isPeeking: false,
    activeTaskId: null,
    taskProgress: 0,
    lastPrankEndTime: -99,
    suspicionLevel: 0,
    inventory: {},
    stunTimer: 0,
    caughtCount: 0,
    detentionTimer: 0,
    rescueProgress: 0,
    escapeProgress: 0,
    invisibleTimer: 0,
    speedMultiplier: 1,
    npcPose: 'writing',
  };
}

/**
 * Slice 2 引擎：4 名捣蛋学生（玩家 + 3 名 AI 队友）+ 24 名 NPC + AI 老师
 * + 两个任务 + 抓捕罚站开溜退场 + Tab 灵魂切人 + 拍肩解救 + 三件学生道具 + 胜负结算。
 */
export class GameEngine implements World {
  static readonly FIXED_DT = 1 / 60;
  static readonly MAX_FRAME_DT = 0.05;

  readonly config: MatchConfig;
  readonly colliders: readonly ColliderBox[];
  readonly nav: DualLayerGridNav;
  readonly seats: readonly SeatDef[];
  readonly sound = new SoundBus();
  readonly projectiles = new ProjectileSystem();
  readonly students: StudentEntity[] = [];
  readonly pranksters: StudentEntity[] = [];
  readonly teacher: TeacherEntity;
  readonly match: MatchState;
  /** 老师的随机流。**只给 TeacherAI 用**，队友与 NPC 各走独立流，否则会扰动已标定的课堂节拍。 */
  readonly rng: () => number;
  time = 0;

  private readonly smokeList: SmokeZone[] = [];
  private readonly tasks: TaskSystem;
  private readonly detention: DetentionSystem;
  private readonly items: ItemSystem;
  private readonly ai: TeacherAI | null;
  private readonly npcAI: NpcAI;
  private readonly pranksterAIs = new Map<string, PranksterAI>();
  private readonly stunReturn = new Map<string, StudentEntity['posture']>();
  private active: StudentEntity;
  private perceptionAcc = 0;
  private events: EngineEvent[] = [];
  private accumulator = 0;
  private standUpDenied = false;
  private nextSmokeId = 1;
  /** 上一帧没有推进任何 tick 时，暂存边沿输入（否则高刷屏下按键会丢） */
  private pendingCrawl = false;
  private pendingSit = false;
  private pendingSwitch = false;
  private pendingItem = -1;

  constructor(config: Partial<MatchConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.colliders = buildColliders();
    this.nav = new DualLayerGridNav(this.colliders);
    this.seats = buildSeats();
    this.rng = mulberry32(this.config.seed);

    // 捣蛋座位：多人局用方案固定的 4 个座位；单人局允许任意座位（保持 Slice 1 语义）
    const prankSeats =
      this.config.pranksterCount >= 2
        ? PRANKSTER_SEATS.slice(0, Math.min(PRANKSTER_SEATS.length, this.config.pranksterCount))
        : [this.config.playerSeat];
    const playerSeat = prankSeats.includes(this.config.playerSeat)
      ? this.config.playerSeat
      : prankSeats[0];
    const ordered = [playerSeat, ...prankSeats.filter((i) => i !== playerSeat)];

    ordered.forEach((seatIdx, i) => {
      const s = makeStudent(
        'stu_p' + i,
        PRANKSTER_NAMES[i] ?? '队友' + i,
        'prankster',
        i === 0,
        this.seats[seatIdx],
      );
      this.pranksters.push(s);
      this.students.push(s);
    });

    if (this.config.withNpcs) {
      for (const seat of this.seats) {
        if (seat.role !== 'npc') continue;
        this.students.push(makeStudent('stu_n' + seat.index, '同学', 'npc', false, seat));
      }
    }

    this.active = this.pranksters[0];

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
      targetId: null,
    };

    this.match = {
      phase: 'playing',
      playerRole: 'prankster',
      activeControlledStudentId: this.active.id,
      mapId: 'classroom_day',
      difficulty: this.config.difficulty,
      timeRemaining: this.config.durationSec,
      prankScore: 0,
      targetPrankScore: this.config.targetScore,
      expelledCount: 0,
      totalPranksters: this.pranksters.length,
      wipeAllTimer: 0,
      winner: null,
      endReason: '',
    };

    this.tasks = new TaskSystem(this);
    this.detention = new DetentionSystem(this);
    this.items = new ItemSystem(this);
    for (const s of this.pranksters) this.items.give(s);

    const aiEnabled = this.config.teacherAI;
    this.ai = aiEnabled ? new TeacherAI(this, TEACHERS[this.config.difficulty]) : null;
    this.npcAI = new NpcAI(this, mulberry32(this.config.seed ^ 0x51ed270b));
    if (aiEnabled && this.config.teammateAI) {
      this.pranksters.forEach((s, i) => {
        // 独立随机流：队友 AI 绝不消耗老师的 RNG
        const stream = mulberry32((this.config.seed ^ 0x9e3779b9) + i * 7919);
        this.pranksterAIs.set(
          s.id,
          new PranksterAI(this, s, TEACHERS[this.config.difficulty], stream, this.items),
        );
      });
    }
  }

  // ---- World 实现 ----
  get smokes(): readonly SmokeZone[] {
    return this.smokeList;
  }

  get activeStudent(): StudentEntity {
    return this.active;
  }

  pushEvent(ev: EngineEvent): void {
    this.events.push(ev);
  }

  addScore(delta: number): void {
    this.match.prankScore = Math.max(0, this.match.prankScore + delta);
  }

  arrestStudent(s: StudentEntity): void {
    this.detention.startArrest(s);
    s.suspicionLevel = 0;
    this.teacher.stamina = Math.min(this.teacher.maxStamina, this.teacher.stamina + STAMINA.arrestReward);
  }

  completeEscort(s: StudentEntity): void {
    const zone = this.detention.zoneOf(s);
    s.position = { x: zone.x, y: floorHeightAt(zone.x, zone.z), z: zone.z };
    this.detention.beginDetention(s);
  }

  expelStudent(s: StudentEntity): void {
    if (s.posture === 'expelled') return;
    s.posture = 'expelled';
    s.activeTaskId = null;
    s.handRaised = false;
    s.headLowered = false;
    s.isPeeking = false;
    s.isPretendingNote = false;
    this.match.expelledCount += 1;
    this.pushEvent({ type: 'expelled', studentId: s.id, time: this.time });
    if (s.id === this.active.id) this.autoSwitch(s);
  }

  spawnChalk(origin: Vec3, velocity: Vec3): void {
    this.projectiles.spawn('chalk', this.teacher.id, origin, velocity);
  }

  findStudent(id: string): StudentEntity | null {
    for (const s of this.students) {
      if (s.id === id) return s;
    }
    return null;
  }

  hasFreeTeammate(exclude: StudentEntity): boolean {
    for (const o of this.pranksters) {
      if (o.id === exclude.id) continue;
      if (isFreePosture(o.posture)) return true;
    }
    return false;
  }

  detentionZoneOf(s: StudentEntity): { x: number; z: number } {
    return this.detention.zoneOf(s);
  }

  // ---- 灵魂切人 ----
  private setActive(s: StudentEntity): void {
    const prev = this.active;
    if (prev.id === s.id) return;
    prev.isPlayer = false;
    s.isPlayer = true;
    this.active = s;
    this.match.activeControlledStudentId = s.id;
    this.pushEvent({ type: 'switch_student', studentId: s.id, time: this.time });
  }

  /** 玩家退场后自动接管还活着的人（优先自由状态的）。 */
  private autoSwitch(from: StudentEntity): void {
    const alive = this.pranksters.filter((o) => o.id !== from.id && o.posture !== 'expelled');
    if (alive.length === 0) return;
    const free = alive.find((o) => isFreePosture(o.posture));
    this.setActive(free ?? alive[0]);
  }

  /** Tab：循环切到下一名自由队友。无可切目标时给出提示并返回 false。 */
  switchToNext(): boolean {
    const n = this.pranksters.length;
    const start = this.pranksters.findIndex((s) => s.id === this.active.id);
    for (let k = 1; k < n; k++) {
      const cand = this.pranksters[(start + k) % n];
      if (isFreePosture(cand.posture)) {
        this.setActive(cand);
        return true;
      }
    }
    this.pushEvent({ type: 'switch_denied', time: this.time });
    return false;
  }

  // ---- 主循环 ----
  advance(realDt: number, input: InputSnapshot): number {
    const clamped = Math.min(Math.max(realDt, 0), GameEngine.MAX_FRAME_DT);
    this.accumulator += clamped;
    let ticks = 0;
    let first = true;
    while (this.accumulator >= GameEngine.FIXED_DT) {
      // 边沿输入（C / F / Tab / 道具）只在本帧第一个 tick 生效，否则一次按键会被重复触发
      const stepInput: InputSnapshot = first
        ? {
            ...input,
            toggleCrawl: input.toggleCrawl || this.pendingCrawl,
            toggleSit: input.toggleSit || this.pendingSit,
            switchNext: input.switchNext || this.pendingSwitch,
            useItem: input.useItem >= 0 ? input.useItem : this.pendingItem,
          }
        : { ...input, toggleCrawl: false, toggleSit: false, switchNext: false, useItem: -1 };
      if (first) {
        this.pendingCrawl = false;
        this.pendingSit = false;
        this.pendingSwitch = false;
        this.pendingItem = -1;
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
      if (input.switchNext) this.pendingSwitch = true;
      if (input.useItem >= 0) this.pendingItem = input.useItem;
    }
    return ticks;
  }

  step(input: InputSnapshot): void {
    if (this.match.phase !== 'playing') return;
    const dt = GameEngine.FIXED_DT;
    this.time += dt;
    this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);

    if (input.switchNext) this.switchToNext();

    // 1) 玩家控制的学生
    const active = this.active;
    this.updatePlayerStudent(active, input, dt);

    // 2) AI 队友：意图 + 姿态切换请求
    const intents = new Map<string, StudentIntent>();
    intents.set(active.id, { interact: input.interact, pretend: input.pretend });
    for (const s of this.pranksters) {
      if (s.id === active.id) continue;
      const ai = this.pranksterAIs.get(s.id);
      if (!ai) {
        this.updateAiStudent(s, dt, { interact: false, pretend: false });
        continue;
      }
      const intent = ai.update(dt);
      intents.set(s.id, intent);
      this.applyAiWants(s, ai.consumeWants());
      this.updateAiStudent(s, dt, intent);
    }

    // 3) NPC 表现层姿态（纯表现，不影响仿真）
    this.npcAI.tick(dt);

    // 4) 老师
    if (this.ai) {
      this.perceptionAcc += dt;
      while (this.perceptionAcc >= 0.1) {
        this.perceptionAcc -= 0.1;
        this.ai.perceive(0.1);
      }
      this.ai.update(dt);
    }

    // 5) 抛射物与落地效果
    this.updateProjectiles(dt);

    // 6) 罚站 / 开溜 / 拍肩解救；救回后控制权自动切回被救者（方案 §3.2-2）
    const mark = this.events.length;
    this.detention.tick(dt, intents);
    for (let i = mark; i < this.events.length; i++) {
      const ev = this.events[i];
      if (ev.type !== 'rescue') continue;
      const rescued = this.findStudent(ev.studentId);
      if (rescued && rescued.id !== this.active.id) this.setActive(rescued);
    }

    // 7) 声波
    const heard = this.sound.drain();
    if (heard.length > 0 && this.ai) this.ai.hear(heard);

    // 8) 烟雾
    this.updateSmokes(dt);

    this.checkMatchEnd(dt);
  }

  private updateProjectiles(dt: number): void {
    // 只有捣蛋学生会被粉笔 / 黑板擦击晕；NPC 误抓是老师模式（Slice 3）的机制，这里不参与
    const targets: HitTarget[] = [];
    for (const s of this.pranksters) {
      if (s.posture === 'expelled') continue;
      const spec = s.posture === 'crawling' ? BODY.crawling : BODY.standing;
      targets.push({ id: s.id, position: s.position, radius: spec.radius, height: spec.height });
    }
    const hits = this.projectiles.update(dt, this.colliders, targets);
    for (const h of hits) this.onProjectileHit(h);
  }

  private onProjectileHit(h: ProjectileHit): void {
    const p = h.projectile;
    const param = PROJECTILE_PARAMS[p.type];

    if (h.kind === 'target' && h.targetId) {
      const s = this.findStudent(h.targetId);
      if (s) this.stunStudent(s);
    }
    if (param.areaDamage) {
      for (const s of this.pranksters) {
        const d = Math.hypot(s.position.x - p.position.x, s.position.z - p.position.z);
        if (d <= param.hitRadius) this.stunStudent(s);
      }
    }

    const land = { x: p.position.x, y: floorHeightAt(p.position.x, p.position.z), z: p.position.z };
    switch (p.type) {
      case 'paper_plane':
        // 声东击西：落点假声波，把老师引过去
        this.sound.emit(
          p.ownerId,
          land,
          ITEM_EFFECT.decoyRadius,
          ITEM_EFFECT.decoyLoudness,
          'decoy',
          this.time,
        );
        break;
      case 'smoke_grenade':
        this.smokeList.push({
          id: 'smoke_' + this.nextSmokeId++,
          position: land,
          radius: ITEM_EFFECT.smokeRadius,
          remainingTime: ITEM_EFFECT.smokeSec,
        });
        this.pushEvent({
          type: 'smoke',
          position: land,
          radius: ITEM_EFFECT.smokeRadius,
          time: this.time,
        });
        break;
      case 'flashbang': {
        const t = this.teacher;
        const d = Math.hypot(t.position.x - land.x, t.position.z - land.z);
        if (d <= ITEM_EFFECT.flashRadius) {
          t.blindTimer = ITEM_EFFECT.blindSec;
          this.pushEvent({ type: 'teacher_blind', time: this.time });
        }
        break;
      }
      default:
        break;
    }
  }

  private updateSmokes(dt: number): void {
    for (const s of this.smokeList) s.remainingTime -= dt;
    if (this.smokeList.some((s) => s.remainingTime <= 0)) {
      this.smokeList.splice(0, this.smokeList.length, ...this.smokeList.filter((s) => s.remainingTime > 0));
    }
  }

  private stunStudent(s: StudentEntity): void {
    if (
      s.posture === 'detention' ||
      s.posture === 'escort' ||
      s.posture === 'expelled' ||
      s.posture === 'stunned'
    ) {
      return;
    }
    // 记住被击晕前的姿态：端坐的人醒来应该坐回去，而不是以站立姿态卡在课桌里
    this.stunReturn.set(s.id, s.posture);
    s.posture = 'stunned';
    s.stunTimer = STUN_SECONDS;
    s.activeTaskId = null;
    s.handRaised = false;
    s.headLowered = false;
    s.isPeeking = false;
    this.pushEvent({ type: 'student_hit', studentId: s.id, time: this.time });
  }

  private tickStunned(s: StudentEntity, dt: number): void {
    s.stunTimer -= dt;
    if (s.stunTimer <= 0) {
      const back = this.stunReturn.get(s.id);
      this.stunReturn.delete(s.id);
      s.stunTimer = 0;
      s.posture = back === 'seated' || back === 'crawling' ? back : 'walking';
    }
    this.tasks.tick(s, dt, false);
  }

  private updatePlayerStudent(s: StudentEntity, input: InputSnapshot, dt: number): void {
    s.rotationY = input.yaw;
    s.isPeeking = input.peek && s.posture === 'crawling';
    s.isPretendingNote = input.note && s.posture === 'seated';

    if (
      input.useItem >= 0 &&
      s.posture !== 'expelled' &&
      s.posture !== 'escort' &&
      s.posture !== 'stunned'
    ) {
      this.items.use(s, input.useItem);
    }

    switch (s.posture) {
      case 'expelled':
        return;
      case 'escort':
        // 位置由老师押送驱动
        this.tasks.tick(s, dt, false);
        return;
      case 'stunned':
        this.tickStunned(s, dt);
        return;
      case 'detention':
        // 罚站中的开溜 / 反省 / 被救都在 DetentionSystem 里按意图处理
        this.tasks.tick(s, dt, false);
        return;
      case 'seated': {
        if (input.toggleCrawl) {
          s.posture = 'crawling';
          this.tasks.tick(s, dt, false);
          return;
        }
        if (input.toggleSit) {
          const seat = this.seats[s.seatIndex];
          s.position = { ...seat.standPoint };
          s.posture = 'walking';
          this.tasks.tick(s, dt, false);
          return;
        }
        this.tasks.tick(s, dt, input.interact);
        return;
      }
      case 'walking':
      case 'crawling': {
        if (input.toggleSit) {
          const seat = this.nearestFreeSeat(s.position, s);
          if (seat) {
            this.sitAt(s, seat);
            this.tasks.tick(s, dt, false);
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
        this.tasks.tick(s, dt, false);
        return;
      }
    }
  }

  /** AI 队友的姿态切换请求 → 实际姿态变化。 */
  private applyAiWants(s: StudentEntity, w: { stand: boolean; crawl: boolean; sit: boolean }): void {
    if (w.sit && (s.posture === 'walking' || s.posture === 'crawling')) {
      const seat = this.seats[s.seatIndex];
      if (Math.hypot(seat.standPoint.x - s.position.x, seat.standPoint.z - s.position.z) < 0.45) {
        this.sitAt(s, seat);
      }
    }
    if (w.stand) {
      if (s.posture === 'seated') {
        s.position = { ...this.seats[s.seatIndex].standPoint };
        s.posture = 'walking';
      } else if (
        s.posture === 'crawling' &&
        canStandUp(s.position, BODY.standing.radius, BODY.standing.height, this.colliders)
      ) {
        s.posture = 'walking';
      }
    }
    if (w.crawl && s.posture === 'walking') s.posture = 'crawling';
  }

  private updateAiStudent(s: StudentEntity, dt: number, intent: StudentIntent): void {
    switch (s.posture) {
      case 'expelled':
        return;
      case 'escort':
        this.tasks.tick(s, dt, false);
        return;
      case 'stunned':
        this.tickStunned(s, dt);
        return;
      case 'detention':
        this.tasks.tick(s, dt, false);
        return;
      case 'seated':
        s.rotationY = this.seats[s.seatIndex].facingY;
        this.tasks.tick(s, dt, intent.interact);
        return;
      case 'walking':
      case 'crawling':
        this.tasks.tick(s, dt, false);
        return;
    }
  }

  private sitAt(s: StudentEntity, seat: SeatDef): void {
    s.seatIndex = seat.index;
    s.position = { ...seat.position };
    s.posture = 'seated';
  }

  /** 离 pos 最近的**没人坐**的座位（自己的座位也算空着）。 */
  private nearestFreeSeat(pos: Vec3, self: StudentEntity): SeatDef | null {
    let best: SeatDef | null = null;
    let bestDist = 0.8;
    for (const seat of this.seats) {
      let taken = false;
      for (const o of this.students) {
        if (o.id !== self.id && o.seatIndex === seat.index) {
          taken = true;
          break;
        }
      }
      if (taken) continue;
      const d = Math.hypot(seat.standPoint.x - pos.x, seat.standPoint.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = seat;
      }
    }
    return best;
  }

  private checkMatchEnd(dt: number): void {
    if (this.match.winner) return;

    if (this.match.prankScore >= this.match.targetPrankScore) {
      this.endMatch('prankster', '捣蛋分达标');
      return;
    }
    if (this.pranksters.every((s) => s.posture === 'expelled')) {
      this.endMatch('teacher', '捣蛋学生全部退场');
      return;
    }
    if (this.detention.updateWipeAll(dt)) {
      this.endMatch('teacher', '全军覆没：所有捣蛋学生同时罚站满 3 秒');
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
    const s = this.active;
    if (s.posture === 'crawling') return BODY.crawling.eye + (s.isPeeking ? 0.3 : 0);
    if (s.posture === 'seated') return 1.2;
    return BODY.standing.eye;
  }

  /** 当前姿态下可做的任务 id（UI 用；AI 不读）。 */
  get taskId(): string | null {
    return TaskSystem.taskFor(this.active.posture);
  }

  get taskName(): string {
    const id = this.taskId;
    return id ? TASKS[id].name : '—';
  }

  /** 老师 AI（沙盒模式下为 null）。标定与单测读取 stats 用。 */
  get teacherAI(): TeacherAI | null {
    return this.ai;
  }

  /** AI 队友累计卡死次数（无头仿真回归门）。 */
  get stuckTotal(): number {
    let n = 0;
    for (const ai of this.pranksterAIs.values()) n += ai.stuckCount;
    return n;
  }

  /** 各 AI 队友当前模式（标定探针用）。 */
  pranksterAiModes(): Array<[string, string]> {
    const out: Array<[string, string]> = [];
    for (const [id, ai] of this.pranksterAIs) out.push([id, ai.currentMode]);
    return out;
  }

  /** 卡死现场（诊断用）。 */
  get stuckLog(): string[] {
    const out: string[] = [];
    for (const [id, ai] of this.pranksterAIs) {
      for (const line of ai.stuckLog) out.push(id + ' ' + line);
    }
    return out;
  }
}
