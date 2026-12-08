import { describe, expect, it } from 'vitest';
import { CELL, DESK, DESK_GAP, PLAYER_SPAWN, buildColliders, buildDesks } from '../src/data/maps';
import { DualLayerGridNav } from '../src/core/DualLayerGridNav';
import type { Vec3 } from '../src/types/game';

const colliders = buildColliders();
const nav = new DualLayerGridNav(colliders);
const desks = buildDesks();

const samplePath = (path: Vec3[]): Vec3[] => {
  const out: Vec3[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / (CELL / 2)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, y: 0, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
};

const insideAnyDesk = (p: Vec3): boolean =>
  desks.some((d) => p.x > d.minX + 1e-6 && p.x < d.maxX - 1e-6 && p.z > d.minZ + 1e-6 && p.z < d.maxZ - 1e-6);

describe('双层寻路', () => {
  it('站立层：出生点可走到走廊', () => {
    const path = nav.findPath(PLAYER_SPAWN, { x: -1.25, y: 0, z: 5.0 }, 'standing');
    expect(path).not.toBeNull();
  });

  it('站立层：环形回路连通（出生点 → 教室后排）', () => {
    const path = nav.findPath(PLAYER_SPAWN, { x: 5.0, y: 0, z: 11.0 }, 'standing');
    expect(path).not.toBeNull();
  });

  it('站立层：36 个座位后的过道点全部可达', () => {
    for (const desk of desks) {
      const target = { x: desk.minX + DESK.width / 2, y: 0, z: desk.maxZ + DESK_GAP / 2 };
      expect(nav.findPath(PLAYER_SPAWN, target, 'standing'), `座位 ${desk.index}`).not.toBeNull();
    }
  });

  it('站立层：路径全程不进入课桌 footprint', () => {
    const path = nav.findPath(PLAYER_SPAWN, { x: 5.0, y: 0, z: 11.0 }, 'standing') as Vec3[];
    expect(path).not.toBeNull();
    for (const p of samplePath(path)) {
      expect(insideAnyDesk(p), `路径点 (${p.x.toFixed(3)}, ${p.z.toFixed(3)}) 落在课桌内`).toBe(false);
    }
  });

  it('课桌底：匍匐可达、站立不可达', () => {
    const underDesk = { x: 1.375, y: 0, z: 3.0625 };
    expect(nav.isPointWalkable(underDesk.x, underDesk.z, 'crawling')).toBe(true);
    expect(nav.isPointWalkable(underDesk.x, underDesk.z, 'standing')).toBe(false);
    expect(nav.findPath(PLAYER_SPAWN, underDesk, 'crawling')).not.toBeNull();
  });

  it('墙外不可走', () => {
    expect(nav.isPointWalkable(11.0, 5.0, 'standing')).toBe(false);
    expect(nav.isPointWalkable(1.375, -1.0, 'standing')).toBe(false);
  });

  it('直线可走性：过道内可走，站立跨课桌不可走、匍匐跨课桌可走', () => {
    const aisleA = { x: 2.125, y: 0, z: 3.0625 };
    const aisleB = { x: 2.125, y: 0, z: 9.5 };
    expect(nav.lineWalkable(aisleA, aisleB, 'standing')).toBe(true);

    const left = { x: 0.6, y: 0, z: 3.0625 };
    const right = { x: 3.6, y: 0, z: 3.0625 };
    expect(nav.lineWalkable(left, right, 'standing')).toBe(false);
    expect(nav.lineWalkable(left, right, 'crawling')).toBe(true);
  });

  it('网格尺寸与布局一致（v1.0 起含办公室：z 方向从 98 行扩到 124 行）', () => {
    expect(nav.cols).toBe(104);
    expect(nav.rows).toBe(124);
  });

  it('站立层：教室 → 办公室两个门洞都可达', () => {
    expect(nav.findPath(PLAYER_SPAWN, { x: -1.25, y: 0, z: 13.0 }, 'standing')).not.toBeNull();
    expect(nav.findPath(PLAYER_SPAWN, { x: 1.25, y: 0, z: 13.0 }, 'standing')).not.toBeNull();
  });
});
