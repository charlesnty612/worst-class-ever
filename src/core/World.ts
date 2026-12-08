import type { DualLayerGridNav } from './DualLayerGridNav';
import type { ProjectileSystem } from './ProjectileSystem';
import type { SoundBus } from './SoundBus';
import type { ColliderBox, EngineEvent, StudentEntity, TeacherEntity, Vec3 } from '../types/game';

/** AI 与各子系统访问世界的唯一接口（避免循环依赖，也便于无头仿真）。 */
export interface World {
  readonly colliders: readonly ColliderBox[];
  readonly nav: DualLayerGridNav;
  readonly time: number;
  readonly rng: () => number;
  readonly student: StudentEntity;
  readonly teacher: TeacherEntity;
  readonly sound: SoundBus;
  readonly projectiles: ProjectileSystem;

  pushEvent(ev: EngineEvent): void;
  addScore(delta: number): void;
  /** 学生被粉笔击晕后老师贴身逮捕：进入押送或直接退场 */
  arrestStudent(): void;
  /** 押送抵达罚站区 */
  completeEscort(): void;
  expelStudent(): void;
  spawnChalk(origin: Vec3, velocity: Vec3): void;
}
