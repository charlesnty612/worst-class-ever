import { DOOR_HEIGHT, OFFICE, OFFICE_DOORS, ROOM } from '../data/maps';
import type { ColliderBox, DoorEntity, Vec3 } from '../types/game';

/** 门实体规则（D41）。 */
export const DOOR_RULES = {
  /** 角色离门多近触发开启 */
  triggerRange: 1.2,
  /** 无人靠近多久后自动关闭 */
  closeAfterSec: 2,
  /** 开门 / 关门动画时长（纯表现；逻辑开合立即生效） */
  openSec: 0.4,
  /** 开门声波：老师听得见，但不至于压过板书承诺期 */
  soundRadius: 4,
  soundLoudness: 35,
} as const;

/** 办公室两扇门的初始状态：默认全关。 */
export function createDoors(): DoorEntity[] {
  return OFFICE_DOORS.map((d) => ({
    id: d.id,
    minX: d.minX,
    maxX: d.maxX,
    minZ: ROOM.maxZ,
    maxZ: OFFICE.minZ,
    open: 0,
    isOpen: false,
    idle: 0,
  }));
}

/** 关门时的碰撞盒（挡站立 / 匍匐 / 视线）。 */
export function doorCollider(d: DoorEntity): ColliderBox {
  return {
    id: 'door_' + d.id,
    min: { x: d.minX, y: 0, z: d.minZ },
    max: { x: d.maxX, y: DOOR_HEIGHT, z: d.maxZ },
    blocksStanding: true,
    blocksCrawling: true,
    blocksVision: true,
    tag: 'door',
  };
}

/** 点到门洞矩形的水平距离（门洞内为 0）。 */
export function distanceToDoor(d: DoorEntity, p: Vec3): number {
  const nx = Math.max(d.minX, Math.min(p.x, d.maxX));
  const nz = Math.max(d.minZ, Math.min(p.z, d.maxZ));
  return Math.hypot(p.x - nx, p.z - nz);
}

/**
 * 推进所有门。
 * @param actors 会触发开门的角色位置（老师 + 未退场的捣蛋学生）
 * @returns 本 tick **逻辑开合状态发生变化**的门（引擎据此重建碰撞盒数组）
 */
export function tickDoors(doors: DoorEntity[], actors: readonly Vec3[], dt: number): DoorEntity[] {
  const changed: DoorEntity[] = [];
  for (const d of doors) {
    let near = false;
    for (const a of actors) {
      if (distanceToDoor(d, a) <= DOOR_RULES.triggerRange) {
        near = true;
        break;
      }
    }
    const wasOpen = d.isOpen;
    if (near) {
      d.idle = 0;
      d.isOpen = true;
    } else {
      d.idle += dt;
      if (d.idle >= DOOR_RULES.closeAfterSec) d.isOpen = false;
    }
    const target = d.isOpen ? 1 : 0;
    if (d.open < target) d.open = Math.min(1, d.open + dt / DOOR_RULES.openSec);
    else if (d.open > target) d.open = Math.max(0, d.open - dt / DOOR_RULES.openSec);
    if (wasOpen !== d.isOpen) changed.push(d);
  }
  return changed;
}
