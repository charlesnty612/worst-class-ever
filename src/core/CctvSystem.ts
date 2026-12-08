import { CCTV, CCTV_CAMERAS, SUSPICION } from '../data/teachers';
import { suspicionRate } from './Visibility';
import type { World } from './World';
import type { CctvCamera } from '../types/game';

/**
 * 教室监控探头（方案 §3.3.4 / §3.5）。
 *
 * 规则：视锥 70°、有效距离 12m、**受烟雾阻断**、**能看到桌底**（挂高位）。
 * 感知规则与 AI 老师**共用** `Visibility.suspicionRate`，避免两套判定漂移。
 *
 * 公平性：探头只读位置 / 姿态 / 手是否抬起这些几何事实，
 * 不知道谁是捣蛋学生——它对 24 名 NPC 一视同仁（NPC 永远端坐、手不抬，所以永远不会被标记）。
 */
export class CctvSystem {
  readonly cameras: CctvCamera[];
  /** 每个学生被探头累计看到的秒数（统计 / HUD 用） */
  readonly flaggedSeconds = new Map<string, number>();
  private acc = 0;

  constructor(private readonly world: World) {
    this.cameras = CCTV_CAMERAS.map((c) => ({
      id: c.id,
      position: { ...c.position },
      lookAt: { ...c.lookAt },
      fovDeg: CCTV.fovDeg,
      range: CCTV.range,
      active: true,
    }));
  }

  /** 探头朝向的 yaw（引擎约定 forward = (-sin yaw, -cos yaw)）。 */
  static yawOf(cam: CctvCamera): number {
    return Math.atan2(-(cam.lookAt.x - cam.position.x), -(cam.lookAt.z - cam.position.z));
  }

  /** 按 CCTV.fps 抽样推进；未到采样时刻直接返回。 */
  tick(dt: number): void {
    this.acc += dt;
    const period = 1 / CCTV.fps;
    if (this.acc < period) return;
    const step = this.acc;
    this.acc = 0;

    for (const cam of this.cameras) {
      if (!cam.active) continue;
      const yaw = CctvSystem.yawOf(cam);
      for (const s of this.world.students) {
        if (
          s.posture === 'expelled' ||
          s.posture === 'escort' ||
          s.posture === 'detention' ||
          s.posture === 'stunned'
        ) {
          continue;
        }
        const rate = suspicionRate(
          s,
          cam.position,
          yaw,
          cam.fovDeg,
          cam.range,
          this.world.colliders,
          this.world.smokes,
        );
        if (rate <= 0) continue;
        s.suspicionLevel = Math.min(100, s.suspicionLevel + rate * step);
        this.flaggedSeconds.set(s.id, (this.flaggedSeconds.get(s.id) ?? 0) + step);
      }
    }
  }

  /** 老师模式下没有 TeacherAI 负责衰减，这里统一衰减一次。 */
  decay(dt: number): void {
    for (const s of this.world.students) {
      s.suspicionLevel = Math.max(0, s.suspicionLevel - SUSPICION.decayPerSec * dt);
    }
  }
}
