import { describe, expect, it } from 'vitest';
import {
  BODY,
  CHALK_BOX_SPOT,
  LUNCH_SPOT,
  OFFICE,
  OFFICE_CABINET,
  OFFICE_DESK,
  OFFICE_DOORS,
  PLAYER_SPAWN,
  buildColliders,
} from '../src/data/maps';
import { DualLayerGridNav } from '../src/core/DualLayerGridNav';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { isPointVisible } from '../src/core/Physics3D';
import { SOLO_CONFIG } from '../src/core/headless';

const colliders = buildColliders();
const nav = new DualLayerGridNav(colliders);

function sandbox(): GameEngine {
  return new GameEngine({ ...SOLO_CONFIG, teacherAI: false, playerSeat: 13 });
}

describe('办公室几何（D40）', () => {
  it('两扇门都容得下站立身体，且都在后墙上', () => {
    expect(OFFICE_DOORS).toHaveLength(2);
    for (const d of OFFICE_DOORS) {
      expect(d.maxX - d.minX).toBeGreaterThan(2 * BODY.standing.radius);
    }
    // 门 A 落在走廊宽度内，门 B 落在教室宽度内
    expect(OFFICE_DOORS[0].minX).toBeGreaterThanOrEqual(-2.25);
    expect(OFFICE_DOORS[0].maxX).toBeLessThanOrEqual(-0.25);
    expect(OFFICE_DOORS[1].minX).toBeGreaterThanOrEqual(0);
    expect(OFFICE_DOORS[1].maxX).toBeLessThanOrEqual(OFFICE.maxX);
  });

  it('办公室在教室后墙之外：教室内几何不受影响', () => {
    expect(OFFICE.minZ).toBeGreaterThanOrEqual(11.75);
    // 办公室家具不与教室 / 走廊重叠
    expect(OFFICE_DESK.minZ).toBeGreaterThan(OFFICE.minZ);
    expect(OFFICE_CABINET.maxX).toBeLessThanOrEqual(OFFICE.maxX);
  });

  it('站立层：教室 → 办公室两处内部点都可达', () => {
    expect(nav.findPath(PLAYER_SPAWN, { x: -1.25, y: 0, z: 13.0 }, 'standing')).not.toBeNull();
    expect(nav.findPath(PLAYER_SPAWN, { x: 1.25, y: 0, z: 13.0 }, 'standing')).not.toBeNull();
  });

  it('午饭点与粉笔盒旁边都站得下人（任务可做）', () => {
    const lunchStand = { x: LUNCH_SPOT.x, z: OFFICE_DESK.minZ - BODY.standing.radius - 0.05 };
    expect(nav.isPointWalkable(lunchStand.x, lunchStand.z, 'standing')).toBe(true);
    expect(Math.hypot(lunchStand.x - LUNCH_SPOT.x, lunchStand.z - LUNCH_SPOT.z)).toBeLessThanOrEqual(1.2);
    // 粉笔盒在讲台上方：站在讲台前沿就够得着
    expect(Math.hypot(5.125 - CHALK_BOX_SPOT.x, 0.6 - CHALK_BOX_SPOT.z)).toBeLessThanOrEqual(1.0);
    expect(nav.isPointWalkable(5.125, 0.6, 'standing')).toBe(true);
  });

  it('办公室家具挡站立也挡匍匐', () => {
    const desk = colliders.find((c) => c.id === 'office_desk');
    expect(desk?.blocksStanding).toBe(true);
    expect(desk?.blocksCrawling).toBe(true);
  });
});

describe('门实体（D41）', () => {
  it('默认关闭：两扇门都在生效碰撞盒里，且挡视线', () => {
    const e = sandbox();
    const ids = e.colliders.filter((c) => c.tag === 'door').map((c) => c.id).sort();
    expect(ids).toEqual(['door_office_classroom', 'door_office_corridor']);
    // 走廊里看向办公室内部：被关着的门挡住
    const eye = { x: -1.25, y: 1.65, z: 11.0 };
    expect(isPointVisible(eye, { x: -1.25, y: 1.0, z: 13.0 }, 13, e.colliders)).toBe(false);
  });

  it('角色靠近自动开启：门从碰撞盒里消失，视线放行，并发一次声波', () => {
    const e = sandbox();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: -1.25, y: 0, z: 11.4 };
    e.step({ ...IDLE_INPUT });
    const door = e.doors.find((d) => d.id === 'office_corridor');
    expect(door?.isOpen).toBe(true);
    expect(e.colliders.some((c) => c.id === 'door_office_corridor')).toBe(false);
    const eye = { x: -1.25, y: 1.65, z: 11.0 };
    expect(isPointVisible(eye, { x: -1.25, y: 1.0, z: 13.0 }, 13, e.colliders)).toBe(true);
    const events = e.drainEvents();
    expect(events.some((ev) => ev.type === 'door_open')).toBe(true);
    expect(e.sound.emittedCount).toBeGreaterThan(0);
  });

  it('2 秒无人靠近自动关闭，重新挡视线', () => {
    const e = sandbox();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: -1.25, y: 0, z: 11.4 };
    e.step({ ...IDLE_INPUT });
    expect(e.doors.find((d) => d.id === 'office_corridor')?.isOpen).toBe(true);
    s.position = { x: -1.25, y: 0, z: 6.0 };
    for (let i = 0; i < 60 * 2 + 5; i++) e.step({ ...IDLE_INPUT });
    expect(e.doors.find((d) => d.id === 'office_corridor')?.isOpen).toBe(false);
    expect(e.colliders.some((c) => c.id === 'door_office_corridor')).toBe(true);
  });

  it('门开着的时候关不掉：角色站在门洞里不会被门夹住', () => {
    const e = sandbox();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: -1.25, y: 0, z: 11.875 };
    for (let i = 0; i < 60 * 4; i++) e.step({ ...IDLE_INPUT });
    expect(e.doors.find((d) => d.id === 'office_corridor')?.isOpen).toBe(true);
  });
});
