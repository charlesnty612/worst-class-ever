import { ITEMS, ITEM_EFFECT, ITEM_SLOTS } from '../data/items';
import type { World } from './World';
import type { ProjectileType, StudentEntity, StudentItemId, Vec3 } from '../types/game';

const HAND_HEIGHT = 1.1;
const THROW_PITCH = 0.35;

/** 会变成抛射物的学生道具（隐身喷雾是原地生效，不投掷）。 */
const THROWABLE: readonly StudentItemId[] = ['paper_plane', 'smoke_grenade', 'flashbang', 'sleep_dart'];

/** 学生道具：按槽位投掷，落地效果由 GameEngine 的抛射物命中回调处理。 */
export class ItemSystem {
  constructor(private readonly world: World) {}

  /** 开局发放道具。 */
  give(s: StudentEntity): void {
    s.inventory = {};
    for (const id of ITEM_SLOTS) {
      // 钳子不在开局发放：得自己去老师办公室拿（拿到后引擎给全队发 Infinity）
      if (id === 'pliers') continue;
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

  /**
   * 使用第 slot 个槽位（0 起）。成功返回 true。
   * @param opts.atFeet true = 不往前扔，直接丢在脚下（AI 用烟雾弹把自己罩住）
   */
  use(s: StudentEntity, slot: number, opts?: { atFeet?: boolean }): boolean {
    const id = ITEM_SLOTS[slot];
    if (!id) return false;
    const left = s.inventory[id] ?? 0;
    if (left <= 0) {
      this.world.pushEvent({ type: 'item_empty', item: id, studentId: s.id, time: this.world.time });
      return false;
    }
    s.inventory[id] = left - 1;
    const def = ITEMS[id];

    if (id === 'pliers') {
      // 钳子：不投掷、次数无限（Infinity - 1 仍是 Infinity）；夹谁由引擎结算
      this.world.pushEvent({ type: 'item_used', item: id, studentId: s.id, time: this.world.time });
      return true;
    }

    if (!THROWABLE.includes(id)) {
      // 隐身喷雾：原地生效，6 秒内老师与监控都看不见（声波照常）
      s.invisibleTimer = ITEM_EFFECT.invisSec;
      this.world.pushEvent({ type: 'item_used', item: id, studentId: s.id, time: this.world.time });
      return true;
    }

    const origin: Vec3 = {
      x: s.position.x,
      y: s.position.y + (s.posture === 'crawling' ? 0.4 : HAND_HEIGHT),
      z: s.position.z,
    };
    const velocity = opts?.atFeet ? { x: 0, y: 0, z: 0 } : ItemSystem.throwVelocity(s.rotationY, def.speed);
    this.world.projectiles.spawn(id as ProjectileType, s.id, origin, velocity);
    this.world.pushEvent({ type: 'item_used', item: id, studentId: s.id, time: this.world.time, atFeet: opts?.atFeet === true });
    return true;
  }

  static itemOfSlot(slot: number): StudentItemId | null {
    return ITEM_SLOTS[slot] ?? null;
  }
}
