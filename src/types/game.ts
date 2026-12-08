export type RoleType = 'teacher' | 'prankster' | 'npc';
export type DifficultyLevel = 'intern' | 'homeroom' | 'dean';
export type MapId = 'classroom_day' | 'classroom_night' | 'computer_lab';

/**
 * 学生姿态。作案不改变姿态（端坐作案仍为 'seated'）；
 * 手是否抬到嘴边是**身体姿势**（handRaised），属于可被观察的几何事实。
 */
export type StudentPosture =
  | 'seated'
  | 'walking'
  | 'crawling'
  | 'stunned'
  | 'escort' // 被押送去罚站区
  | 'detention'
  | 'expelled';

/** NPC 同学的低成本姿态循环（方案 §4.3）：纯表现层，不影响仿真。 */
export type NpcPose = 'writing' | 'looking' | 'chin' | 'stretch';

export type ItemId = 'paper_plane' | 'smoke_grenade' | 'flashbang';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ColliderBox {
  id: string;
  min: Vec3;
  max: Vec3;
  blocksStanding: boolean;
  blocksCrawling: boolean;
  blocksVision: boolean;
  tag: 'wall' | 'desk_top' | 'desk_leg' | 'desk_panel' | 'book_pile' | 'door';
}

export interface FloorRegion {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface SeatDef {
  index: number;
  deskIndex: number;
  position: Vec3;
  standPoint: Vec3;
  facingY: number;
  role: 'npc' | 'prankster' | 'empty';
}

export interface DeskDef {
  index: number;
  deskIndex?: number;
  col: number;
  row: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  hasBookPile: boolean;
}

export interface SmokeZone {
  id: string;
  position: Vec3;
  radius: number;
  remainingTime: number;
}

export type ProjectileType =
  | 'chalk'
  | 'eraser'
  | 'paper_plane'
  | 'smoke_grenade'
  | 'flashbang'
  | 'sleep_dart';

export interface ProjectileEntity {
  id: string;
  type: ProjectileType;
  ownerId: string;
  position: Vec3;
  velocity: Vec3;
  travelled: number;
  active: boolean;
}

export interface CctvCamera {
  id: string;
  position: Vec3;
  lookAt: Vec3;
  fovDeg: number;
  range: number;
  active: boolean;
}

export interface SoundEvent {
  id: string;
  sourceEntityId: string;
  position: Vec3;
  radius: number;
  loudness: number;
  tag: 'snack' | 'phone' | 'footstep' | 'decoy' | 'detention_escape' | 'chalk';
  timestamp: number;
}

export interface StudentEntity {
  id: string;
  name: string;
  role: 'prankster' | 'npc';
  isPlayer: boolean;
  seatIndex: number;
  position: Vec3;
  velocity: Vec3;
  rotationY: number;
  posture: StudentPosture;
  /** 身体姿势：手是否抬到嘴边（TaskSystem 写入）。感知层可以读——它是可见的几何事实。 */
  handRaised: boolean;
  /** 身体姿势：头是否低到桌面以下（桌底偷玩手机）。同样是可观察的几何事实。 */
  headLowered: boolean;
  isPretendingNote: boolean;
  isPeeking: boolean;
  activeTaskId: string | null;
  taskProgress: number;
  lastPrankEndTime: number;
  suspicionLevel: number;
  /** 道具余量（按道具 id 计数） */
  inventory: Partial<Record<ItemId, number>>;
  stunTimer: number;
  caughtCount: number;
  detentionTimer: number;
  rescueProgress: number;
  escapeProgress: number;
  invisibleTimer: number;
  speedMultiplier: number;
  /** NPC 表现层姿态；捣蛋学生恒为 'writing'，不参与逻辑 */
  npcPose: NpcPose;
}

export interface TeacherEntity {
  id: string;
  isPlayer: boolean;
  position: Vec3;
  velocity: Vec3;
  rotationY: number;
  stamina: number;
  maxStamina: number;
  isWritingBoard: boolean;
  /** 玩家老师本次连续板书的秒数；开溜窗口要求 ≥1s */
  boardWriteTime: number;
  boardDutyTimer: number;
  lectureProgress: number;
  misjudgeStunTimer: number;
  chalkCooldown: number;
  eraserCooldown: number;
  aiState: 'write_board' | 'scan' | 'patrol' | 'investigate' | 'chase' | 'escort';
  stateTime: number;
  alertTargetPos: Vec3 | null;
  feintTurnTimer: number;
  blindTimer: number;
  sleepTimer: number;
  rageSpeedTimer: number;
  /** 追捕 / 押送的目标学生 id */
  targetId: string | null;
}

export interface MatchState {
  phase: 'menu' | 'loadout' | 'playing' | 'paused' | 'ended';
  playerRole: 'teacher' | 'prankster';
  activeControlledStudentId: string | null;
  mapId: MapId;
  difficulty: DifficultyLevel;
  timeRemaining: number;
  prankScore: number;
  targetPrankScore: number;
  expelledCount: number;
  totalPranksters: number;
  /** 「全军覆没」计时：所有未退场捣蛋学生同时罚站的持续秒数 */
  wipeAllTimer: number;
  winner: 'teacher' | 'prankster' | null;
  endReason: string;
}

/** 可见性采样点。part 决定可疑度规则（端坐时只有手部可见才算异常）。 */
export interface VisibilitySample {
  part: 'head' | 'hand' | 'body';
  point: Vec3;
}

/**
 * 感知层唯一允许的输入：姿态 + 采样点几何。
 * **禁止**包含 activeTaskId / isPlayer / suspicionLevel 等状态字段。
 */
export interface VisibilityTarget {
  posture: StudentPosture;
  samples: readonly VisibilitySample[];
}

export type EngineEvent =
  | { type: 'teacher_state'; state: TeacherEntity['aiState']; time: number }
  | { type: 'chalk_thrown'; time: number }
  | { type: 'eraser_thrown'; time: number }
  | { type: 'misjudge'; studentId: string; time: number }
  | { type: 'board_duty_done'; time: number }
  | { type: 'board_duty_overdue'; time: number }
  | { type: 'student_hit'; studentId: string; time: number }
  | { type: 'arrest'; studentId: string; time: number }
  | { type: 'detention_start'; studentId: string; time: number }
  | { type: 'escape'; studentId: string; time: number }
  | { type: 'rescue'; studentId: string; rescuerId: string; time: number }
  | { type: 'expelled'; studentId: string; time: number }
  | { type: 'switch_student'; studentId: string; time: number }
  | { type: 'switch_denied'; time: number }
  | { type: 'item_used'; item: ItemId; studentId: string; time: number; atFeet?: boolean }
  | { type: 'item_empty'; item: ItemId; studentId: string; time: number }
  | { type: 'smoke'; position: Vec3; radius: number; time: number }
  | { type: 'teacher_blind'; time: number }
  | { type: 'bite'; studentId: string; time: number }
  | { type: 'task_done'; score: number; studentId: string; time: number }
  | { type: 'match_end'; winner: 'teacher' | 'prankster'; reason: string; time: number };
