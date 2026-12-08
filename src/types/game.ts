export type RoleType = 'teacher' | 'prankster' | 'npc';
export type DifficultyLevel = 'intern' | 'homeroom' | 'dean';
export type MapId = 'classroom_day' | 'classroom_night' | 'computer_lab';

/**
 * 学生姿态。注意：作案不改变姿态（端坐作案仍为 'seated'），
 * 作案状态由 activeTaskId 表达。感知层禁止读取 activeTaskId。
 */
export type StudentPosture =
  | 'seated'
  | 'walking'
  | 'crawling'
  | 'stunned'
  | 'detention'
  | 'expelled';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 真 3D AABB。碰撞以 Y 区间重叠为准；三个 blocks* 是声明式元数据，由 map.test.ts 断言与几何一致。 */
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
  facingY: number;
  role: 'npc' | 'prankster' | 'empty';
}

export interface DeskDef {
  index: number;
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

export interface ProjectileEntity {
  id: string;
  type: 'chalk' | 'eraser' | 'paper_plane' | 'smoke_grenade' | 'flashbang' | 'sleep_dart';
  ownerId: string;
  position: Vec3;
  velocity: Vec3;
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
  tag: 'snack' | 'phone' | 'footstep' | 'decoy' | 'detention_escape';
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
  isPretendingNote: boolean;
  isPeeking: boolean;
  activeTaskId: string | null;
  taskProgress: number;
  lastPrankEndTime: number;
  suspicionLevel: number;
  inventory: string[];
  stunTimer: number;
  caughtCount: number;
  detentionTimer: number;
  rescueProgress: number;
  escapeProgress: number;
  invisibleTimer: number;
  speedMultiplier: number;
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
  boardDutyTimer: number;
  lectureProgress: number;
  misjudgeStunTimer: number;
  chalkCooldown: number;
  eraserCooldown: number;
  aiState: 'write_board' | 'scan' | 'patrol' | 'investigate' | 'chase' | 'stunned';
  alertTargetPos: Vec3 | null;
  feintTurnTimer: number;
  blindTimer: number;
  sleepTimer: number;
  rageSpeedTimer: number;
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
  winner: 'teacher' | 'prankster' | null;
  endReason: string;
}

/** 感知层唯一允许的输入：位置 + 姿态高度尺标。禁止携带 activeTaskId / isPlayer 等状态。 */
export interface VisibilityTarget {
  feet: Vec3;
  sampleHeights: readonly number[];
}
