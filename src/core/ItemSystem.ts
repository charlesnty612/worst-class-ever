import { ITEMS, ITEM_SLOTS } from '../data/items';
import type { World } from './World';
import type { ItemId, StudentEntity, Vec3 } from '../types/game';

const HAND_HEIGHT = 1.1;
const THROW_PITCH = 0.35;

/** 学生道具：按槽位投掷，落地效果由 GameEngine 的抛射物命中回调处理。 */
export class ItemSystem {
  constructor(private readonly world: World) {}

  /** 开局发放道具。 */
  give(s: StudentEntity): void {
    s.inventory = {};
    for (const id of ITEM_SLOTS) {
      s.inventory[id] = ITEMS[id].uses;
    }
  }

  /** 投掷初速度：沿 yaw 方向、略向上。 */
  static throwVelocity(yaw: number, speed: number): Vec3 {
    const cosP = Math.cos(THROW_PITCH);
    const sinP = Math.sin(THROW_PITCH);
    return {
      x: -Math.sin(yaw) * speed * cosP,
      y: speed * sinP,
      z: -Math.cos(yaw) * speed * cosP,
    };
  }

  /** 使用第 slot 个槽位（0 起）。成功返回 true。 */
  use(s: StudentEntity, slot: number): boolean {
    const id = ITEM_SLOTS[slot];
    if (!id) return false;
    const left = s.inventory[id] ?? 0;
    if (left <= 0) {
      this.world.pushEvent({ type: 'item_empty', item: id, studentId: s.id, time: this.world.time });
      return false;
    }
    s.inventory[id] = left - 1;
    const def = ITEMS[id];
    const origin: Vec3 = {
      x: s.position.x,
      y: s.position.y + (s.posture === 'crawling' ? 0.4 : HAND_HEIGHT),
      z: s.position.z,
    };
    this.world.projectiles.spawn(id, s.id, origin, ItemSystem.throwVelocity(s.rotationY, def.speed));
    this.world.pushEvent({ type: 'item_used', item: id, studentId: s.id, time: this.world.time });
    return true;
  }

  static itemOfSlot(slot: number): ItemId | null {
    return ITEM_SLOTS[slot] ?? null;
  }
}
