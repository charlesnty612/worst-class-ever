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

/** 学生道具（1~6 键；第 6 槽是钳子，要去老师办公室拿）。 */
export type StudentItemId =
  | 'paper_plane'
  | 'smoke_grenade'
  | 'flashbang'
  | 'invisible_spray'
  | 'sleep_dart'
  | 'pliers';
/** 老师道具（1~2 键，只给玩家老师，D44）。 */
export type TeacherItemId = 'roll_call' | 'sound_radar';
export type ItemId = StudentItemId | TeacherItemId;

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
  tag: 'wall' | 'desk_top' | 'desk_leg' | 'desk_panel' | 'book_pile' | 'door' | 'furniture';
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
  | 'sleep_dart'
  | 'note';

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
  tag: 'snack' | 'phone' | 'footstep' | 'decoy' | 'detention_escape' | 'chalk' | 'door' | 'cough' | 'note';
  timestamp: number;
}

/** 声源雷达捕捉到的一次声波（老师道具，3 秒内有效）。 */
export interface RadarPing {
  position: Vec3;
  radius: number;
  time: number;
}

/**
 * 门实体（D41）。办公室两扇门默认关闭：关闭时挡站立 / 匍匐 / 视线。
 * 任何角色靠近自动开启，2 秒无人靠近自动关闭。
 */
export interface DoorEntity {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** 0 = 全关，1 = 全开（纯表现用；逻辑开合看 isOpen） */
  open: number;
  /** 逻辑上是否已放行（true 时不参与碰撞与视线遮挡） */
  isOpen: boolean;
  /** 距离上一个靠近的角色过去了多久 */
  idle: number;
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
  /** 随机点名册冷却（老师道具） */
  rollCallCooldown: number;
  /** 声源定位雷达冷却 */
  radarCooldown: number;
  /** 雷达高亮剩余秒数 */
  radarTimer: number;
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
  /** 桌底玩手机的提示音时机（纯表现：与手机任务的声波同拍）。 */
  | { type: 'phone_ping'; studentId: string; time: number }
  /** 钳子：从办公室拿到（全队共享，次数无限）。 */
  | { type: 'pliers_taken'; studentId: string; time: number }
  /** 钳子夹住一名同学（NPC 或 AI 队友），被夹的人定身。 */
  | { type: 'student_clamped'; studentId: string; targetId: string; time: number }
  /** 钳子夹空：附近没有可夹的同学。 */
  | { type: 'pliers_miss'; studentId: string; time: number }
  | { type: 'task_done'; taskId: string; score: number; studentId: string; time: number }
  | { type: 'door_open'; doorId: string; time: number }
  | { type: 'chalk_dud'; time: number }
  | { type: 'note_written'; studentId: string; time: number }
  | { type: 'note_passed'; studentId: string; targetId: string; time: number }
  | { type: 'note_failed'; studentId: string; time: number }
  | { type: 'chalk_swapped'; studentId: string; time: number }
  | { type: 'lunch_eaten'; studentId: string; time: number }
  | { type: 'roll_call'; studentIds: string[]; exposedIds: string[]; time: number }
  | { type: 'radar_on'; time: number }
  | { type: 'teacher_sleep'; time: number }
  | { type: 'skin_comfort'; studentId: string; targetId: string; time: number }
  | { type: 'match_end'; winner: 'teacher' | 'prankster'; reason: string; time: number };
