import type { World } from '../core/World';

/**
 * 普通 NPC 同学：低成本姿态循环（方案 §4.3：低头写字 60%、抬头看黑板 20%、托腮 10%、翻书 10%）。
 * **纯表现层**，不移动、不参与任何逻辑判定。
 *
 * 用独立随机流：绝不能消耗老师的 RNG，否则会扰动已标定的课堂节拍。
 */
export class NpcAI {
  private acc = 0;
  private readonly rng: () => number;

  constructor(
    private readonly world: World,
    rng: () => number,
  ) {
    this.rng = rng;
  }

  tick(dt: number): void {
    this.acc += dt;
    if (this.acc < 2) return;
    this.acc = 0;
    for (const s of this.world.students) {
      if (s.role !== 'npc') continue;
      const r = this.rng();
      s.npcPose = r < 0.6 ? 'writing' : r < 0.8 ? 'looking' : r < 0.9 ? 'chin' : 'stretch';
    }
  }
}
