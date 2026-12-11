import {
  BODY,
  HEIGHTS,
  PLIERS_SPOT,
  PODIUM,
  PRANKSTER_SEATS,
  SEAT_FACING_YAW,
  buildColliders,
  buildSeats,
  floorHeightAt,
} from '../data/maps';
import {
  BOARD_DUTY,
  CHALK,
  DETENTION,
  ERASER,
  MISJUDGE,
  STAMINA,
  TEACHER_MODE,
  TEACHERS,
  TEACHER_MOVE,
} from '../data/teachers';
import { ITEM_EFFECT, ITEM_SLOTS, PROJECTILE_PARAMS, TEACHER_ITEMS, TEACHER_ITEM_SLOTS } from '../data/items';
import { MISCHIEF_MUSIC } from '../data/music';
import { SpecialTasks } from './SpecialTasks';
import { TASKS } from '../data/tasks';
import { TeacherAI, solveBallistic } from '../ai/TeacherAI';
import { CctvSystem } from './CctvSystem';
import { PranksterAI } from '../ai/PranksterAI';
import { NpcAI } from '../ai/NpcAI';
import { DetentionSystem, type StudentIntent } from './DetentionSystem';
import { DualLayerGridNav } from './DualLayerGridNav';
import { ItemSystem } from './ItemSystem';
import { canStandUp, isPointVisible, moveBody, raycast } from './Physics3D';
import { DOOR_RULES, createDoors, doorCollider, tickDoors } from './DoorSystem';
import { ProjectileSystem, type HitTarget, type ProjectileHit } from './ProjectileSystem';
import { SoundBus } from './SoundBus';
import { TaskSystem } from './TaskSystem';
import { mulberry32 } from './rng';
import { drawStudentNames } from '../data/studentNames';
import {
  BABY_SKILL,
  BABY_TEACHER_SKILL,
  DOUBAO_STUDENT_SKILL,
  DOUBAO_TEACHER_SKILL,
  FISH_SKILL,
  FISH_TEACHER_SKILL,
  isSkinId,
  type SkinId,
} from '../data/characters';
import type { TaskSkinRates } from './TaskSystem';
import type { NoteSkinRates } from './SpecialTasks';
import type { World } from './World';
import type {
  ColliderBox,
  DifficultyLevel,
  DoorEntity,
  EngineEvent,
  MatchState,
  RadarPing,
  SeatDef,
  SmokeZone,
  SoundEvent,
  StudentEntity,
  TeacherEntity,
  Vec3,
} from '../types/game';

export interface MatchConfig {
  /** 玩家扮演谁。'prankster' = 捣蛋学生（Slice 1~2），'teacher' = 严厉老师（Slice 3） */
  playerRole: 'teacher' | 'prankster';
  durationSec: number;
  targetScore: number;
  difficulty: DifficultyLevel;
  seed: number;
  /**
   * 名字抽取专用种子。不传则回落到 seed（无头标定 / 测试可复现）；
   * App 每开新一局传一个新值，让新局名字组合变化，且不扰动玩法随机流。
   */
  nameSeed?: number;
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
  /**
   * 批 1 皮肤开关（可选）。不传 = classic 经典路径（全部特有关闭，供标定与存量测试零漂移）。
   * 学生皮肤仅当玩家「正控制 stu_p0」时对该实体生效；老师皮肤仅玩家老师生效。
   * 老师模式下学生皮肤恒不生效（匿名硬规则）。
   */
  studentSkin?: SkinId;
  teacherSkin?: SkinId;
}

export const DEFAULT_CONFIG: MatchConfig = {
  playerRole: 'prankster',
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
  /** 1~6（边沿）：使用对应槽位的道具（学生 6 槽 / 老师 2 槽）；-1 = 本 tick 没有 */
  useItem: number;
  /** G（边沿）：跨排传小纸条（第一次开始写，第二次传出去） */
  passNote: boolean;
  /** 老师模式：Shift 冲刺 */
  sprint: boolean;
  /** 老师模式：鼠标左键扔粉笔（边沿） */
  throwChalk: boolean;
  /** 老师模式：鼠标右键扔黑板擦（边沿） */
  throwEraser: boolean;
  /** 老师模式：E 贴身逮捕（边沿） */
  arrest: boolean;
  /** 老师模式：按住 R 在讲台写板书 */
  writeBoard: boolean;
  /** S2 豆包学生（边沿）：X 键给最近的罚站队友 +5s。缺省 false；非豆包承载者按下无效。 */
  useSkin?: boolean;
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
  passNote: false,
  sprint: false,
  throwChalk: false,
  throwEraser: false,
  arrest: false,
  writeBoard: false,
  useSkin: false,
};

/** 「自由」= 可以被 Tab 切过去接管的状态。 */
export function isFreePosture(p: StudentEntity['posture']): boolean {
  return p === 'seated' || p === 'walking' || p === 'crawling';
}

// 名字是实体属性，不是 UI 代词：老师模式下四名捣蛋学生全是 AI，
// 第一个若叫「你」，成绩单名册会出现「你：端坐」这种指代错乱（2026-12-09 浏览器验收发现）。
// 具体名单与抽名规则在 data/studentNames.ts（2026-12-11 改名批次）。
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
  /** 静态碰撞盒（不含门）。寻路网格按「门常开」构建，所以只用这一份。 */
  private readonly staticColliders: readonly ColliderBox[];
  /** 当前生效的碰撞盒 = 静态 + 关着的门。移动 / 视线 / 抛射物都用它。 */
  private activeColliders: ColliderBox[];
  /** 办公室两扇门（D41）。 */
  readonly doors: DoorEntity[] = createDoors();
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
  private readonly cctv: CctvSystem;
  /** 玩家老师：本段板书已连续写了多久 */
  private boardWriteAccum = 0;
  /** 玩家老师：板书是否已超时（超时只罚一次） */
  private boardOverdue = false;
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
  private pendingChalk = false;
  private pendingEraser = false;
  private pendingArrest = false;
  private pendingPassNote = false;
  private pendingSkin = false;
  /** S2 豆姐哄人冷却剩余（秒）：仅承载者路径读取/递减，classic 与其他皮肤恒 0 语义。 */
  private skinCooldown = 0;
  /** 粉笔盒被调包后，老师下一次粉笔哑火（方案 §3.5）。 */
  private chalkDud = false;
  /** 捣蛋音乐加分：下一次加分的引擎时间（秒）。仅学生模式有意义。 */
  private musicNextAt = MISCHIEF_MUSIC.startSec;
  /** 钳子：全队是否已从办公室拿到；两次夹击之间的冷却剩余秒数。 */
  private teamHasPliers = false;
  private pliersCooldown = 0;
  /** 三个特殊任务（只对玩家开放，D43）。 */
  private readonly special: SpecialTasks;
  /** 批 1：解析后的玩家皮肤（非法/未传 = classic，undefined）。特有只读这里，禁止散落字面量判断。 */
  readonly studentSkin: SkinId | undefined;
  readonly teacherSkin: SkinId | undefined;

  /** 老师道具与点名用的独立随机流：绝不消耗课堂节拍的 world.rng。 */
  private readonly auxRng: () => number;
  /** 声源雷达在有效期内捕捉到的声波。 */
  readonly radarPings: RadarPing[] = [];
  /** 结算成绩单用的累计统计（由 pushEvent 单点维护）。 */
  readonly stats = {
    scoreByTask: {} as Record<string, number>,
    tasksDone: {} as Record<string, number>,
    arrests: 0,
    escapes: 0,
    rescues: 0,
    expelled: 0,
    itemsUsed: 0,
    chalkThrown: 0,
    chalkHits: 0,
    misjudges: 0,
    smokes: 0,
    blinds: 0,
    doorsOpened: 0,
    rollCalls: 0,
    radars: 0,
    sleepDarts: 0,
    /** 捣蛋音乐累计加分（结算单单独列一行） */
    musicBonus: 0,
    /** 钳子夹住同学的次数 */
    clamps: 0,
  };

  constructor(config: Partial<MatchConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    // 目标分按阵营分别标定；显式传 targetScore 的标定扫描仍然优先。
    if (config.playerRole === 'teacher' && config.targetScore === undefined) {
      this.config.targetScore = TEACHER_MODE.targetScore;
    }
    this.staticColliders = buildColliders();
    // 门默认全关：开局就把两扇门的碰撞盒算进生效列表（否则开局第一眼就能看穿办公室）
    this.activeColliders = [...this.staticColliders, ...this.doors.map(doorCollider)];
    this.nav = new DualLayerGridNav(this.staticColliders);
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
    // 开局一次性抽名并写进实体 name。走独立种子流（^ 0x243f6a88），不消耗课堂节拍的
    // this.rng，避免扰动已标定的老师 AI / 节拍；同局内名字不再变化，HUD、事件提示、
    // 结算名单读同一个实体字段，因此处处一致。
    const pranksterNames = drawStudentNames(
      ordered.length,
      mulberry32((this.config.nameSeed ?? this.config.seed) ^ 0x243f6a88),
    );

    ordered.forEach((seatIdx, i) => {
      const s = makeStudent(
        'stu_p' + i,
        pranksterNames[i] ?? '队友' + i,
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
    if (this.config.playerRole === 'teacher') {
      // 老师模式没有「玩家控制的学生」：四名捣蛋学生全部由 AI 接管
      for (const s of this.pranksters) s.isPlayer = false;
    }

    this.teacher = {
      id: 'teacher',
      isPlayer: this.config.playerRole === 'teacher',
      position: { x: 5.125, y: 0.25, z: 1.0 },
      velocity: { x: 0, y: 0, z: 0 },
      rotationY: Math.PI,
      stamina: STAMINA.max,
      maxStamina: STAMINA.max,
      isWritingBoard: false,
      boardWriteTime: 0,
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
      rollCallCooldown: 0,
      radarCooldown: 0,
      radarTimer: 0,
    };

    this.match = {
      phase: 'playing',
      playerRole: this.config.playerRole,
      activeControlledStudentId: this.config.playerRole === 'teacher' ? null : this.active.id,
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

    // 批 1 皮肤解析：只认白名单 id（App 侧已校验，这里再兜底）；未传/非法一律 classic 无特有。
    this.studentSkin = isSkinId(this.config.studentSkin) ? this.config.studentSkin : undefined;
    this.teacherSkin = isSkinId(this.config.teacherSkin) ? this.config.teacherSkin : undefined;
    this.tasks = new TaskSystem(this);
    this.special = new SpecialTasks(this);
    this.auxRng = mulberry32(this.config.seed ^ 0x7f4a7c15);
    this.detention = new DetentionSystem(this);
    this.items = new ItemSystem(this);
    for (const s of this.pranksters) this.items.give(s);

    const role = this.config.playerRole;
    // 老师模式下没有 AI 老师（玩家就是老师）；捣蛋学生则全部由 AI 接管
    const wantTeacherAI = role === 'prankster' && this.config.teacherAI;
    const wantPranksterAI =
      role === 'teacher' ? this.config.teammateAI : this.config.teacherAI && this.config.teammateAI;
    this.ai = wantTeacherAI
      ? new TeacherAI(this, TEACHERS[this.config.difficulty], mulberry32(this.config.seed ^ 0x0ff1ce))
      : null;
    this.npcAI = new NpcAI(this, mulberry32(this.config.seed ^ 0x51ed270b));
    this.cctv = new CctvSystem(this);
    this.cctv.enabled = this.config.playerRole === 'teacher';
    if (wantPranksterAI) {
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
  /** 当前生效的碰撞盒（含关着的门）。 */
  get colliders(): readonly ColliderBox[] {
    return this.activeColliders;
  }

  get smokes(): readonly SmokeZone[] {
    return this.smokeList;
  }

  get activeStudent(): StudentEntity {
    return this.active;
  }

  pushEvent(ev: EngineEvent): void {
    this.events.push(ev);
    const st = this.stats;
    switch (ev.type) {
      case 'task_done':
        st.tasksDone[ev.taskId] = (st.tasksDone[ev.taskId] ?? 0) + 1;
        st.scoreByTask[ev.taskId] = (st.scoreByTask[ev.taskId] ?? 0) + ev.score;
        break;
      case 'arrest':
        st.arrests++;
        break;
      case 'escape':
        st.escapes++;
        break;
      case 'rescue':
        st.rescues++;
        break;
      case 'expelled':
        st.expelled++;
        break;
      case 'item_used':
        st.itemsUsed++;
        break;
      case 'chalk_thrown':
        st.chalkThrown++;
        break;
      case 'student_hit':
        st.chalkHits++;
        break;
      case 'misjudge':
        st.misjudges++;
        break;
      case 'smoke':
        st.smokes++;
        break;
      case 'teacher_blind':
        st.blinds++;
        break;
      case 'door_open':
        st.doorsOpened++;
        break;
      case 'roll_call':
        st.rollCalls++;
        break;
      case 'radar_on':
        st.radars++;
        break;
      case 'teacher_sleep':
        st.sleepDarts++;
        break;
      default:
        break;
    }
  }

  /** 纸条抛射物：纯表现，落地不产生任何效果。 */
  spawnNote(from: Vec3, to: Vec3): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return;
    const speed = 9;
    const flight = d / speed;
    const gravity = PROJECTILE_PARAMS.note.gravity;
    this.projectiles.spawn(
      'note',
      'note',
      from,
      { x: (dx / d) * speed, y: (to.y - from.y) / flight + 0.5 * gravity * flight, z: (dz / d) * speed },
    );
  }

  /** SpecialTasks 的声波出口。 */
  emitSound(
    sourceId: string,
    position: Vec3,
    radius: number,
    loudness: number,
    tag: SoundEvent['tag'],
  ): void {
    this.sound.emit(sourceId, position, radius, loudness, tag, this.time);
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

  spawnChalk(origin: Vec3, velocity: Vec3): boolean {
    if (this.consumeChalkDud()) return false;
    this.projectiles.spawn('chalk', this.teacher.id, origin, velocity);
    return true;
  }

  /** 粉笔盒调包生效：老师下一次粉笔哑火。 */
  swapChalkBox(): void {
    this.chalkDud = true;
  }

  /** 取走一次哑火机会。取到则本次粉笔不该出手。 */
  consumeChalkDud(): boolean {
    if (!this.chalkDud) return false;
    this.chalkDud = false;
    this.pushEvent({ type: 'chalk_dud', time: this.time });
    return true;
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
    if (this.match.playerRole === 'teacher') return;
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
    if (this.match.playerRole === 'teacher') return;
    const alive = this.pranksters.filter((o) => o.id !== from.id && o.posture !== 'expelled');
    if (alive.length === 0) return;
    const free = alive.find((o) => isFreePosture(o.posture));
    this.setActive(free ?? alive[0]);
  }

  /** Tab：循环切到下一名自由队友。无可切目标时给出提示并返回 false。 */
  switchToNext(): boolean {
    if (this.match.playerRole === 'teacher') return false;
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
      // 所有边沿输入只在本帧第一个 tick 生效；后续 tick 只保留按住类输入。
      const stepInput: InputSnapshot = first
        ? {
            ...input,
            toggleCrawl: input.toggleCrawl || this.pendingCrawl,
            toggleSit: input.toggleSit || this.pendingSit,
            switchNext: input.switchNext || this.pendingSwitch,
            useItem: input.useItem >= 0 ? input.useItem : this.pendingItem,
            passNote: input.passNote || this.pendingPassNote,
            useSkin: input.useSkin || this.pendingSkin,
            throwChalk: input.throwChalk || this.pendingChalk,
            throwEraser: input.throwEraser || this.pendingEraser,
            arrest: input.arrest || this.pendingArrest,
          }
        : {
            ...input,
            toggleCrawl: false,
            toggleSit: false,
            switchNext: false,
            useItem: -1,
            passNote: false,
            useSkin: false,
            throwChalk: false,
            throwEraser: false,
            arrest: false,
          };
      if (first) {
        this.pendingCrawl = false;
        this.pendingSit = false;
        this.pendingSwitch = false;
        this.pendingItem = -1;
        this.pendingPassNote = false;
        this.pendingSkin = false;
        this.pendingChalk = false;
        this.pendingEraser = false;
        this.pendingArrest = false;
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
      if (input.passNote) this.pendingPassNote = true;
      if (input.useSkin) this.pendingSkin = true;
      if (input.throwChalk) this.pendingChalk = true;
      if (input.throwEraser) this.pendingEraser = true;
      if (input.arrest) this.pendingArrest = true;
    }
    return ticks;
  }

  step(input: InputSnapshot): void {
    if (this.match.phase !== 'playing') return;
    const dt = GameEngine.FIXED_DT;
    this.time += dt;
    this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);
    // 隐身喷雾与麻醉针的计时器统一在这里走，避免玩家 / AI 两条路径各写一份
    for (const s of this.pranksters) s.invisibleTimer = Math.max(0, s.invisibleTimer - dt);
    this.skinCooldown = Math.max(0, this.skinCooldown - dt);
    this.teacher.sleepTimer = Math.max(0, this.teacher.sleepTimer - dt);

    const isTeacher = this.match.playerRole === 'teacher';
    // 捣蛋音乐（仅学生模式）：开局 100 秒后每满一秒给捣蛋方加分。
    // 走固定步长的整秒节拍，与帧率无关；老师模式不触发（AI 捣蛋学生不会白拿分）。
    if (!isTeacher) {
      while (this.time >= this.musicNextAt) {
        this.addScore(MISCHIEF_MUSIC.scorePerSec);
        this.stats.musicBonus += MISCHIEF_MUSIC.scorePerSec;
        this.musicNextAt += 1;
      }
    }
    this.pliersCooldown = Math.max(0, this.pliersCooldown - dt);
    if (!isTeacher && input.switchNext) this.switchToNext();

    // 1) 玩家控制的角色
    const active = this.active;
    if (isTeacher) this.updatePlayerTeacher(input, dt);
    else this.updatePlayerStudent(active, input, dt);

    // 2) AI 捣蛋学生：意图 + 姿态切换请求
    const intents = new Map<string, StudentIntent>();
    if (!isTeacher) intents.set(active.id, { interact: input.interact, pretend: input.pretend });
    for (const s of this.pranksters) {
      if (!isTeacher && s.id === active.id) continue;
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

    // 3.1) 被钳子夹住的 NPC 同学：NPC 不走学生更新路径，定身计时在这里单独回收。
    //      粉笔 / 黑板擦只打捣蛋学生，所以钳子出现之前这段循环恒为空转（标定零漂移）。
    for (const s of this.students) {
      if (s.role !== 'npc' || s.posture !== 'stunned') continue;
      s.stunTimer -= dt;
      if (s.stunTimer <= 0) {
        s.stunTimer = 0;
        s.posture = this.stunReturn.get(s.id) ?? 'seated';
        this.stunReturn.delete(s.id);
      }
    }

    // 3.5) 门实体（D41）：靠近自动开、2 秒无人自动关；状态变化时重建碰撞盒
    const doorActors: Vec3[] = [this.teacher.position];
    for (const s of this.pranksters) {
      if (s.posture !== 'expelled') doorActors.push(s.position);
    }
    const changedDoors = tickDoors(this.doors, doorActors, dt);
    if (changedDoors.length > 0) {
      this.activeColliders = [
        ...this.staticColliders,
        ...this.doors.filter((d) => !d.isOpen).map(doorCollider),
      ];
      for (const d of changedDoors) {
        if (!d.isOpen) continue;
        this.pushEvent({ type: 'door_open', doorId: d.id, time: this.time });
        this.sound.emit(
          d.id,
          { x: (d.minX + d.maxX) / 2, y: 0, z: (d.minZ + d.maxZ) / 2 },
          DOOR_RULES.soundRadius,
          DOOR_RULES.soundLoudness,
          'door',
          this.time,
        );
      }
    }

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
      if (rescued && this.match.playerRole === 'prankster' && rescued.id !== this.active.id) this.setActive(rescued);
    }

    // 7) 声波
    const heard = this.sound.drain();
    if (heard.length > 0 && this.ai) this.ai.hear(heard);
    if (heard.length > 0 && this.teacher.radarTimer > 0) {
      for (const e of heard) {
        this.radarPings.push({ position: { ...e.position }, radius: e.radius, time: this.time });
      }
      if (this.radarPings.length > 32) this.radarPings.splice(0, this.radarPings.length - 32);
    }
    if (this.radarPings.length > 0) {
      const cutoff = this.time - ITEM_EFFECT.radarSec;
      if (this.radarPings.some((p) => p.time < cutoff)) {
        this.radarPings.splice(0, this.radarPings.length, ...this.radarPings.filter((p) => p.time >= cutoff));
      }
    }

    // 7b) 监控探头：只属于**老师阵营**（方案 §3.5）。学生模式下不跑——
    // 否则等于给 AI 老师多一条感知通道，会冲掉 Slice 1/2 已标定的数值。
    if (isTeacher) {
      this.cctv.tick(dt);
      this.cctv.decay(dt);
    }

    // 8) 烟雾
    this.updateSmokes(dt);

    this.checkMatchEnd(dt);
  }

  /**
   * 老师道具（D44：只给玩家老师）。
   * - 随机点名册：从**全体学生**里随机点 2 人（不泄露身份），正在作案的当场呛咳暴露；
   * - 声源定位雷达：3 秒内把每一声波记成 ping，交给 HUD / 渲染层画扩散圆环。
   */
  private useTeacherItem(slot: number): void {
    const id = TEACHER_ITEM_SLOTS[slot];
    if (!id) return;
    const t = this.teacher;
    if (id === 'roll_call') {
      if (t.rollCallCooldown > 0) return;
      // T2 豆包老师「加码点名」（批 3 接线）：仅玩家老师 doubao 时 3 人/25s/额外 15 体力；AI 老师不走道具入口，恒经典。
      const t2 = this.teacherSkin === 'doubao';
      t.rollCallCooldown = t2 ? DOUBAO_TEACHER_SKILL.rollCallCooldownSec : TEACHER_ITEMS.roll_call.cooldownSec;
      if (t2) t.stamina = Math.max(0, t.stamina - DOUBAO_TEACHER_SKILL.extraStaminaCost);
      const pool = this.students.filter(
        (s) =>
          s.posture !== 'expelled' &&
          s.posture !== 'detention' &&
          s.posture !== 'escort' &&
          s.posture !== 'stunned',
      );
      const picked: StudentEntity[] = [];
      const exposed: string[] = [];
      const rollCallCount = t2 ? DOUBAO_TEACHER_SKILL.rollCallCount : ITEM_EFFECT.rollCallCount;
      for (let i = 0; i < rollCallCount && pool.length > 0; i++) {
        const idx = Math.floor(this.auxRng() * pool.length);
        const s = pool.splice(idx, 1)[0];
        picked.push(s);
        if (s.activeTaskId !== null) {
          // 正在作案被点名 ⇒ 呛咳暴露：怀疑度直接拉满 + 一声巨响
          s.suspicionLevel = 100;
          exposed.push(s.id);
          this.sound.emit(
            s.id,
            s.position,
            ITEM_EFFECT.coughRadius,
            ITEM_EFFECT.coughLoudness,
            'cough',
            this.time,
          );
        }
      }
      this.pushEvent({
        type: 'roll_call',
        studentIds: picked.map((s) => s.id),
        exposedIds: exposed,
        time: this.time,
      });
      return;
    }
    if (t.radarCooldown > 0) return;
    t.radarCooldown = TEACHER_ITEMS.sound_radar.cooldownSec;
    t.radarTimer = ITEM_EFFECT.radarSec;
    this.pushEvent({ type: 'radar_on', time: this.time });
  }

  private updateProjectiles(dt: number): void {
    // 麻醉针：只打老师。采用本帧扫描线段判定（并按墙体射线截断），避免高速隧穿或穿墙命中。
    const dartGravity = PROJECTILE_PARAMS.sleep_dart.gravity;
    for (const p of this.projectiles.active) {
      if (!p.active || p.type !== 'sleep_dart') continue;
      const t = this.teacher;
      const prev = p.position;
      const nextVy = p.velocity.y - dartGravity * dt;
      const dx = p.velocity.x * dt;
      const dy = nextVy * dt;
      const dz = p.velocity.z * dt;
      const segLen = Math.hypot(dx, dy, dz);
      let tMax = 1;
      if (segLen > 1e-6) {
        const wallDist = raycast(
          prev,
          { x: dx / segLen, y: dy / segLen, z: dz / segLen },
          segLen,
          this.colliders,
          [],
        );
        if (wallDist < segLen) tMax = wallDist / segLen;
      }
      const horizLenSq = dx * dx + dz * dz;
      const u =
        horizLenSq < 1e-9
          ? 0
          : Math.max(0, Math.min(tMax, ((t.position.x - prev.x) * dx + (t.position.z - prev.z) * dz) / horizLenSq));
      const cx = prev.x + dx * u;
      const cy = prev.y + dy * u;
      const cz = prev.z + dz * u;
      if (Math.hypot(cx - t.position.x, cz - t.position.z) > ITEM_EFFECT.dartHitRadius) continue;
      if (cy < t.position.y || cy > t.position.y + 1.8) continue;
      p.active = false;
      t.sleepTimer = ITEM_EFFECT.sleepSec;
      this.pushEvent({ type: 'teacher_sleep', time: this.time });
    }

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
        const teacherEye: Vec3 = {
          x: t.position.x,
          y: t.position.y + HEIGHTS.teacherEyeGround,
          z: t.position.z,
        };
        const flashOrigin: Vec3 = { x: land.x, y: land.y + 0.25, z: land.z };
        // 只挡墙与关着的门：课桌（desk_top / desk_panel / book_pile）与家具不挡闪光。
        // 探针实测：按 blocksVision 全量判定时，教室内隔一张课桌闪光弹会直接失效（blindTimer=0）。
        const flashBlockers = this.colliders.filter((c) => c.tag === 'wall' || c.tag === 'door');
        if (
          d <= ITEM_EFFECT.flashRadius &&
          isPointVisible(teacherEye, flashOrigin, ITEM_EFFECT.flashRadius, flashBlockers, [])
        ) {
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

  /** 钳子：玩家控制的实体走到文件柜前就拿到，全队每人一份 Infinity（AI 队友不会用）。 */
  private tryTakePliers(s: StudentEntity): void {
    const d = Math.hypot(s.position.x - PLIERS_SPOT.x, s.position.z - PLIERS_SPOT.z);
    if (d > ITEM_EFFECT.pliersPickRange) return;
    this.teamHasPliers = true;
    for (const p of this.pranksters) p.inventory.pliers = Number.POSITIVE_INFINITY;
    this.pushEvent({ type: 'pliers_taken', studentId: s.id, time: this.time });
  }

  /**
   * 钳子（道具槽 6）：夹住最近的一名同学（NPC 或 AI 队友都行），让他定身 5 秒。
   * 次数无限，但两次夹击之间有 0.4s 冷却；附近没人就夹空，不消耗任何东西。
   */
  private usePliers(s: StudentEntity): void {
    if ((s.inventory.pliers ?? 0) <= 0) {
      this.pushEvent({ type: 'item_empty', item: 'pliers', studentId: s.id, time: this.time });
      return;
    }
    if (this.pliersCooldown > 0) return;
    this.pliersCooldown = ITEM_EFFECT.pliersCooldownSec;
    let best: StudentEntity | null = null;
    let bestD: number = ITEM_EFFECT.pliersRange;
    for (const o of this.students) {
      if (o.id === s.id) continue;
      if (
        o.posture === 'expelled' ||
        o.posture === 'escort' ||
        o.posture === 'detention' ||
        o.posture === 'stunned'
      ) {
        continue;
      }
      const d = Math.hypot(o.position.x - s.position.x, o.position.z - s.position.z);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    if (!best) {
      this.pushEvent({ type: 'pliers_miss', studentId: s.id, time: this.time });
      return;
    }
    this.clampStudent(best);
    this.stats.clamps++;
    this.pushEvent({ type: 'item_used', item: 'pliers', studentId: s.id, time: this.time });
    this.pushEvent({ type: 'student_clamped', studentId: s.id, targetId: best.id, time: this.time });
  }

  /** 被钳子夹住：定身 pliersStunSec 秒。NPC 同学由 step 里的定身回收循环计时，捣蛋学生走 tickStunned。 */
  private clampStudent(s: StudentEntity): void {
    if (
      s.posture === 'detention' ||
      s.posture === 'escort' ||
      s.posture === 'expelled' ||
      s.posture === 'stunned'
    ) {
      return;
    }
    this.stunReturn.set(s.id, s.posture);
    s.posture = 'stunned';
    s.stunTimer = ITEM_EFFECT.pliersStunSec;
    s.activeTaskId = null;
    s.handRaised = false;
    s.headLowered = false;
    s.isPeeking = false;
  }

  /**
   * 玩家控制实体的皮肤速率（批 1）。门控：学生模式 + 该实体当前由玩家控制（isPlayer 随 setActive
   * 切换）+ 本局已选皮肤。AI 队友/NPC 调用方不传 ⇒ classic 速率。S2 豆包学生批 1 无参数特有 ⇒ undefined。
   */
  /**
   * 皮肤承载者门控（批 1 唯一归属判定）：学生模式 + 该实体当前由玩家控制 + stu_p0。
   * 速度 / 任务速率 / 匍匐怀疑倍率三条路径全部走这里，禁止再用全局常量喂全体学生
   * （2026-12-11 返工：原 crawlingSuspicionMult 全局字段会让 AI 队友与 NPC 一起打折）。
   */
  isSkinBearer(s: StudentEntity): boolean {
    return this.match.playerRole === 'prankster' && s.isPlayer && s.id === 'stu_p0';
  }

  /** 逐实体匍匐怀疑倍率（World 接口）：仅承载者奶娃 0.75，其余恒 1。 */
  crawlingSuspicionMultFor(s: StudentEntity): number {
    return this.isSkinBearer(s) && this.studentSkin === 'baby' ? BABY_SKILL.crawlingSuspicionMult : 1;
  }

  private studentSkinRates(s: StudentEntity): TaskSkinRates | undefined {
    if (!this.isSkinBearer(s)) return undefined;
    if (this.studentSkin === 'baby')
      return s.posture === 'crawling' ? { rate: BABY_SKILL.crawlTaskRate } : undefined;
    if (this.studentSkin === 'fish') return { rate: FISH_SKILL.taskRate, soundBonus: FISH_SKILL.soundLoudnessBonus };
    return undefined;
  }

  private noteSkinRates(s: StudentEntity): NoteSkinRates | undefined {
    if (!this.isSkinBearer(s)) return undefined;
    if (this.studentSkin === 'fish') return { rate: FISH_SKILL.taskRate, soundBonus: FISH_SKILL.soundLoudnessBonus };
    return undefined;
  }

  /** 玩家学生移动速度（批 1）：奶娃站速 2.55/匍速 1.65，其余经典 BODY 速度。 */
  private playerStudentSpeed(s: StudentEntity): number {
    if (this.isSkinBearer(s) && this.studentSkin === 'baby') {
      return s.posture === 'crawling' ? BABY_SKILL.crawlSpeed : BABY_SKILL.standingSpeed;
    }
    return s.posture === 'crawling' ? BODY.crawling.speed : BODY.standing.speed;
  }

  /**
   * S2 豆姐哄人（主动新增）：仅豆包承载者、自由姿态、冷却归零且场上有罚站队友时生效。
   * 最近（欧氏距离）的罚站队友拘留 +5s；无合法目标/冷却中直接忽略（不耗冷却、不发声）。
   * 代价：自身位置发出 decoy 声波 70/6m（AI 老师听觉、雷达与板书打断阈值都按既有规则吃这声）。
   * 不消耗任何随机流（目标确定性选择）。
   */
  private tryComfortTeammate(s: StudentEntity): void {
    if (!this.isSkinBearer(s) || this.studentSkin !== 'doubao') return;
    if (!isFreePosture(s.posture) || this.skinCooldown > 0) return;
    let target: StudentEntity | null = null;
    let best = Infinity;
    for (const o of this.pranksters) {
      if (o.id === s.id || o.posture !== 'detention' || o.detentionTimer <= 0) continue;
      const d = Math.hypot(o.position.x - s.position.x, o.position.z - s.position.z);
      if (d < best) { best = d; target = o; }
    }
    if (!target) return;
    const after = this.detention.extendDetention(target, DOUBAO_STUDENT_SKILL.detentionBonusSec);
    if (after === null) return;
    this.skinCooldown = DOUBAO_STUDENT_SKILL.cooldownSec;
    this.sound.emit(s.id, s.position, DOUBAO_STUDENT_SKILL.soundRadius, DOUBAO_STUDENT_SKILL.soundLoudness, 'decoy', this.time);
    this.pushEvent({ type: 'skin_comfort', studentId: s.id, targetId: target.id, time: this.time });
  }

  /** S2 只读状态（HUD/触屏按钮用）：不是豆包承载者恒 available=false。 */
  get skinAbility(): { available: boolean; cooldown: number; hasTarget: boolean } {
    const s = this.active;
    const available = this.match.playerRole === 'prankster' && this.isSkinBearer(s) && this.studentSkin === 'doubao';
    const hasTarget = this.pranksters.some((o) => o.id !== s.id && o.posture === 'detention' && o.detentionTimer > 0);
    return { available, cooldown: this.skinCooldown, hasTarget };
  }

  private updatePlayerStudent(s: StudentEntity, input: InputSnapshot, dt: number): void {
    s.rotationY = input.yaw;
    s.isPeeking = input.peek && s.posture === 'crawling';
    s.isPretendingNote = input.note && s.posture === 'seated';

    // 钳子：走到办公室文件柜前自动拿到（全队共享，次数无限）
    if (!this.teamHasPliers && (s.posture === 'walking' || s.posture === 'crawling')) {
      this.tryTakePliers(s);
    }

    // S2 豆姐哄人（边沿）：与纸条同级，在姿态处理之前判定（自由姿态才生效）
    if (input.useSkin) this.tryComfortTeammate(s);
    // 特殊任务（纸条 / 粉笔盒调包 / 偷午饭）：只对玩家开放（D43）
    const noteRates = this.noteSkinRates(s);
    if (input.passNote) this.special.notePress(s, noteRates);
    this.special.tick(s, dt, input.interact, noteRates);

    if (
      input.useItem >= 0 &&
      s.posture !== 'expelled' &&
      s.posture !== 'escort' &&
      s.posture !== 'stunned'
    ) {
      if (ITEM_SLOTS[input.useItem] === 'pliers') this.usePliers(s);
      else this.items.use(s, input.useItem);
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
        this.tasks.tick(s, dt, input.interact, this.studentSkinRates(s));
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
        const moveSpeed = this.playerStudentSpeed(s);
        const sin = Math.sin(input.yaw);
        const cos = Math.cos(input.yaw);
        let mx = -sin * input.forward + cos * input.strafe;
        let mz = -cos * input.forward - sin * input.strafe;
        const len = Math.hypot(mx, mz);
        if (len > 1e-6) {
          mx /= len;
          mz /= len;
          const dist = moveSpeed * dt;
          const next = moveBody(s.position, spec.radius, spec.height, mx * dist, mz * dist, this.colliders);
          s.position.x = next.x;
          s.position.z = next.z;
        }
        s.position.y = floorHeightAt(s.position.x, s.position.z);
        this.tasks.tick(s, dt, s.posture === 'crawling' && input.interact, this.studentSkinRates(s));
        return;
      }
    }
  }

  // ---- 老师模式（Slice 3）----

  /** 玩家老师的单步更新：移动 / 冲刺 / 板书 / 粉笔 / 黑板擦 / 逮捕 / 押送。 */
  private updatePlayerTeacher(input: InputSnapshot, dt: number): void {
    const t = this.teacher;
    t.chalkCooldown = Math.max(0, t.chalkCooldown - dt);
    t.eraserCooldown = Math.max(0, t.eraserCooldown - dt);
    t.rageSpeedTimer = Math.max(0, t.rageSpeedTimer - dt);
    t.blindTimer = Math.max(0, t.blindTimer - dt);
    t.rollCallCooldown = Math.max(0, t.rollCallCooldown - dt);
    t.radarCooldown = Math.max(0, t.radarCooldown - dt);
    t.radarTimer = Math.max(0, t.radarTimer - dt);
    t.stateTime += dt;

    // 被麻醉针定身：动不了，也不能延续板书安全窗口
    if (t.sleepTimer > 0) {
      t.isWritingBoard = false;
      t.boardWriteTime = 0;
      this.boardWriteAccum = 0;
      return;
    }

    // 误抓僵直：动不了，也不能延续僵直前的「幽灵板书」安全窗口。
    if (t.misjudgeStunTimer > 0) {
      t.isWritingBoard = false;
      t.boardWriteTime = 0;
      this.boardWriteAccum = 0;
      t.misjudgeStunTimer = Math.max(0, t.misjudgeStunTimer - dt);
      return;
    }

    const sprinting = input.sprint && t.stamina > 0;
    // 批 1 老师皮肤移动解析：T1 奶娃冲速 4.35/耗体 10.5（第二轮调参后口径）；T3 大肥鱼步 2.2/冲 3.95；其余经典。
    const walkSpeed = this.teacherSkin === 'fish' ? FISH_TEACHER_SKILL.walkSpeed : TEACHER_MOVE.walk;
    const sprintSpeed =
      this.teacherSkin === 'baby'
        ? BABY_TEACHER_SKILL.sprintSpeed
        : this.teacherSkin === 'fish'
          ? FISH_TEACHER_SKILL.sprintSpeed
          : TEACHER_MOVE.sprint;
    const sprintCost = this.teacherSkin === 'baby' ? BABY_TEACHER_SKILL.sprintCostPerSec : STAMINA.sprintPerSec;
    const speed = (sprinting ? sprintSpeed : walkSpeed) * (t.rageSpeedTimer > 0 ? STAMINA.rageSpeedMult : 1);
    if (sprinting) t.stamina = Math.max(0, t.stamina - sprintCost * dt);

    const sin = Math.sin(input.yaw);
    const cos = Math.cos(input.yaw);
    let mx = -sin * input.forward + cos * input.strafe;
    let mz = -cos * input.forward - sin * input.strafe;
    const len = Math.hypot(mx, mz);
    if (len > 1e-6) {
      mx /= len;
      mz /= len;
      const next = moveBody(
        t.position,
        BODY.standing.radius,
        BODY.standing.height,
        mx * speed * dt,
        mz * speed * dt,
        this.colliders,
      );
      t.position.x = next.x;
      t.position.z = next.z;
    }
    t.position.y = floorHeightAt(t.position.x, t.position.z);
    t.rotationY = input.yaw;

    // 板书硬约束（方案 §3.1）：必须站在讲台上按住 R；连续写满 writeSec 才算完成一段
    const onPodium =
      t.position.x >= PODIUM.minX &&
      t.position.x <= PODIUM.maxX &&
      t.position.z >= PODIUM.minZ &&
      t.position.z <= PODIUM.maxZ;
    // 必须真的转身面向黑板（-z，允许 ±60°）；面向全班按 R 不算板书，也不开放开溜窗口。
    const facingBoard = Math.cos(input.yaw) >= 0.5;
    const writing = input.writeBoard && onPodium && facingBoard;
    t.isWritingBoard = writing;
    const boardRegenPerSec = this.teacherSkin === 'fish' ? FISH_TEACHER_SKILL.boardRegenPerSec : STAMINA.boardRegenPerSec;
    const boardWriteSec = this.teacherSkin === 'fish' ? FISH_TEACHER_SKILL.boardWriteSec : BOARD_DUTY.writeSec;
    if (writing) {
      t.stamina = Math.min(t.maxStamina, t.stamina + boardRegenPerSec * dt);
      t.boardWriteTime += dt;
      // lectureProgress 满 100 后无额外效果（方案 C15 指出原方案未定义，本轮定为纯表现）
      t.lectureProgress = Math.min(100, t.lectureProgress + (100 / 7 / BOARD_DUTY.writeSec) * dt);
      this.boardWriteAccum += dt;
      if (this.boardWriteAccum >= boardWriteSec) {
        this.boardWriteAccum = 0;
        t.boardDutyTimer = 0;
        this.boardOverdue = false;
        this.pushEvent({ type: 'board_duty_done', time: this.time });
      }
    } else {
      t.boardWriteTime = 0;
      this.boardWriteAccum = 0;
      t.boardDutyTimer += dt;
      if (t.boardDutyTimer > BOARD_DUTY.maxSec && !this.boardOverdue) {
        this.boardOverdue = true;
        t.stamina = Math.max(0, t.stamina - BOARD_DUTY.penalty);
        this.pushEvent({ type: 'board_duty_overdue', time: this.time });
      }
    }

    if (input.throwChalk && t.chalkCooldown <= 0 && t.stamina >= STAMINA.chalkCost) {
      this.playerThrow('chalk', input);
    }
    if (input.throwEraser && t.eraserCooldown <= 0 && t.stamina >= ERASER.staminaCost) {
      this.playerThrow('eraser', input);
    }
    if (input.arrest) this.tryArrest();
    if (input.useItem >= 0) this.useTeacherItem(input.useItem);
    this.updatePlayerEscort();
  }

  /** 准星指向的世界坐标（射线打到墙 / 地面 / 最远射程处）。 */
  private aimPoint(yaw: number, pitch: number, maxDist: number): Vec3 {
    const t = this.teacher;
    const eye: Vec3 = { x: t.position.x, y: t.position.y + HEIGHTS.teacherEyeGround, z: t.position.z };
    const cosP = Math.cos(pitch);
    const dir: Vec3 = { x: -Math.sin(yaw) * cosP, y: Math.sin(pitch), z: -Math.cos(yaw) * cosP };
    let d = maxDist;
    const blocked = raycast(eye, dir, maxDist, this.colliders, this.smokeList);
    if (blocked < d) d = blocked;
    // 地面不是碰撞盒：俯视时按地面求交
    if (dir.y < -1e-6) {
      const toFloor = (0.05 - eye.y) / dir.y;
      if (toFloor >= 0 && toFloor < d) d = toFloor;
    }
    return { x: eye.x + dir.x * d, y: eye.y + dir.y * d, z: eye.z + dir.z * d };
  }

  /** 玩家老师投掷：按准星落点解抛物线，解不出来就按准星方向直抛。 */
  private playerThrow(kind: 'chalk' | 'eraser', input: InputSnapshot): void {
    const t = this.teacher;
    const spec = kind === 'chalk' ? CHALK : ERASER;
    const origin: Vec3 = { x: t.position.x, y: t.position.y + spec.handHeight, z: t.position.z };
    const target = this.aimPoint(input.yaw, input.pitch, spec.range);
    const v = solveBallistic(origin, target, spec.speed, spec.gravity);
    const velocity: Vec3 = v ?? {
      x: -Math.sin(input.yaw) * Math.cos(input.pitch) * spec.speed,
      y: Math.sin(input.pitch) * spec.speed,
      z: -Math.cos(input.yaw) * Math.cos(input.pitch) * spec.speed,
    };
    if (kind === 'chalk') {
      // 粉笔盒被调包后，这一次粉笔哑火：体力照扣、冷却照走，但不出手也不发 chalk_thrown
      const fired = this.spawnChalk(origin, velocity);
      t.stamina = Math.max(0, t.stamina - STAMINA.chalkCost);
      t.chalkCooldown = this.teacherSkin === 'baby' ? BABY_TEACHER_SKILL.chalkCooldownSec : CHALK.cooldownSec;
      if (fired) this.pushEvent({ type: 'chalk_thrown', time: this.time });
    } else {
      this.projectiles.spawn(kind, t.id, origin, velocity);
      t.stamina = Math.max(0, t.stamina - ERASER.staminaCost);
      t.eraserCooldown = ERASER.cooldownSec;
      this.pushEvent({ type: 'eraser_thrown', time: this.time });
    }
  }

  /**
   * 贴身按 E：
   * - 目标是**被击晕的捣蛋学生** ⇒ 逮捕；
   * - 目标是**任何其他学生**（普通 NPC，或没被击晕的捣蛋学生）⇒ 误抓：
   *   全屏红字 + 扣 45 体力 + 1.5s 僵直。
   *
   * 不设「只对 NPC 罚」是为了堵掉「按 E 试探谁是捣蛋学生」的免费探查：
   * 没击晕就按 E 一律挨罚。
   */
  private tryArrest(): void {
    const t = this.teacher;
    let best: StudentEntity | null = null;
    let bestD: number = DETENTION.arrestRange;
    for (const s of this.students) {
      if (s.posture === 'expelled' || s.posture === 'escort' || s.posture === 'detention') continue;
      const d = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (!best) return;

    if (best.role === 'prankster' && best.posture === 'stunned') {
      this.arrestStudent(best);
      // 逮捕后姿态可能已变（escort）或直接退场，必须重新读，不能用窄化后的 'stunned'
      const after = this.findStudent(best.id);
      t.targetId = after && after.posture === 'escort' ? after.id : null;
      t.rageSpeedTimer = STAMINA.rageSpeedSec;
      return;
    }

    t.stamina = Math.max(0, t.stamina - MISJUDGE.staminaCost);
    t.misjudgeStunTimer = MISJUDGE.stunSec;
    this.pushEvent({ type: 'misjudge', studentId: best.id, time: this.time });
  }

  /** 玩家老师押送：学生跟在我身后 0.6m，走到罚站位附近即完成。 */
  private updatePlayerEscort(): void {
    const t = this.teacher;
    const id = t.targetId;
    if (!id) return;
    const s = this.findStudent(id);
    if (!s || s.posture !== 'escort') {
      t.targetId = null;
      return;
    }
    s.position.x = t.position.x + Math.sin(t.rotationY) * 0.6;
    s.position.z = t.position.z + Math.cos(t.rotationY) * 0.6;
    s.position.y = floorHeightAt(s.position.x, s.position.z);
    const zone = this.detentionZoneOf(s);
    if (Math.hypot(zone.x - t.position.x, zone.z - t.position.z) < 0.6) {
      this.completeEscort(s);
      t.targetId = null;
    }
  }

  /** 当前角色的相机眼位。 */
  cameraEye(): Vec3 {
    if (this.match.playerRole === 'teacher') {
      const t = this.teacher;
      return { x: t.position.x, y: t.position.y + HEIGHTS.teacherEyeGround, z: t.position.z };
    }
    const s = this.active;
    return { x: s.position.x, y: s.position.y + this.eyeHeight(), z: s.position.z };
  }

  /** 玩家老师当前这段板书的完成比例（UI 用）。 */
  get boardWriteProgress(): number {
    const sec = this.teacherSkin === 'fish' ? FISH_TEACHER_SKILL.boardWriteSec : BOARD_DUTY.writeSec;
    return Math.min(1, this.boardWriteAccum / sec);
  }

  get isBoardDutyOverdue(): boolean {
    return this.boardOverdue;
  }

  /** 监控探头（老师模式 HUD 与测试用）。 */
  get cctvSystem(): CctvSystem {
    return this.cctv;
  }

  cctvWouldFlag(s: StudentEntity): boolean {
    return this.cctv.wouldFlag(s);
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
        this.tasks.tick(s, dt, s.posture === 'crawling' && intent.interact);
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

  /** 当前可做的特殊任务（纸条 / 粉笔盒调包 / 偷午饭），UI 用。 */
  get specialTask(): { name: string; progress: number; hint: string } | null {
    return this.match.playerRole === 'teacher' ? null : this.special.describe(this.active, this.noteSkinRates(this.active));
  }

  /** 捣蛋音乐是否该响（仅学生模式，开局 100 秒后）。表现层据此起播 / 停播。 */
  get mischiefMusicActive(): boolean {
    return this.match.playerRole === 'prankster' && this.time >= MISCHIEF_MUSIC.startSec;
  }

  /** 钳子是否已被拿到（全队共享）。办公室里的钳子模型据此隐藏。 */
  get hasPliers(): boolean {
    return this.teamHasPliers;
  }

  /** 老师的午饭是否已经被偷吃（办公室饭盒据此清空）。 */
  get lunchEaten(): boolean {
    return this.special.left(this.active, 'lunch') <= 0;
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
