import type { DualLayerGridNav } from './DualLayerGridNav';
import type { ProjectileSystem } from './ProjectileSystem';
import type { SoundBus } from './SoundBus';
import type {
  ColliderBox,
  EngineEvent,
  MatchState,
  SeatDef,
  SmokeZone,
  StudentEntity,
  TeacherEntity,
  Vec3,
} from '../types/game';

/** AI 与各子系统访问世界的唯一接口（避免循环依赖，也便于无头仿真）。 */
export interface World {
  readonly colliders: readonly ColliderBox[];
  readonly nav: DualLayerGridNav;
  readonly seats: readonly SeatDef[];
  readonly match: MatchState;
  readonly time: number;
  readonly rng: () => number;
  readonly teacher: TeacherEntity;
  readonly sound: SoundBus;
  readonly projectiles: ProjectileSystem;
  readonly smokes: readonly SmokeZone[];
  /** 全部学生（捣蛋 + NPC） */
  readonly students: readonly StudentEntity[];
  /** 捣蛋学生（玩家 + AI 队友） */
  readonly pranksters: readonly StudentEntity[];
  /** 玩家当前控制的捣蛋学生 */
  readonly activeStudent: StudentEntity;

  pushEvent(ev: EngineEvent): void;
  addScore(delta: number): void;
  /** 学生被粉笔击晕后老师贴身逮捕：进入押送或直接退场 */
  arrestStudent(s: StudentEntity): void;
  /** 押送抵达罚站区 */
  completeEscort(s: StudentEntity): void;
  expelStudent(s: StudentEntity): void;
  /** 生成粉笔投射物；若触发粉笔盒调包哑火则返回 false。 */
  spawnChalk(origin: Vec3, velocity: Vec3): boolean;
  /** 按 id 取学生（找不到返回 null） */
  findStudent(id: string): StudentEntity | null;
  /** 是否还有未退场且不在罚站/押送中的捣蛋队友 */
  hasFreeTeammate(exclude: StudentEntity): boolean;
  /** 该学生被分配的罚站位（押送终点） */
  detentionZoneOf(s: StudentEntity): { x: number; z: number };
  /** 监控探头此刻能否抓到该学生作案（学生模式下恒为 false：探头不启用） */
  cctvWouldFlag(s: StudentEntity): boolean;
}
