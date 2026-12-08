import { describe, expect, it } from 'vitest';
import {
  BODY,
  CELL,
  CORRIDOR,
  DESK,
  DESK_COLS,
  DESK_GAP,
  DESK_ORIGIN,
  DESK_ROWS,
  DOORS,
  GRID,
  HEIGHTS,
  PODIUM,
  ROOM,
  buildColliders,
  buildDesks,
  buildSeats,
  deskMinX,
  deskMinZ,
} from '../src/data/maps';
import { overlapsY } from '../src/core/Physics3D';

const isCellMultiple = (v: number): boolean => Math.abs(v / CELL - Math.round(v / CELL)) < 1e-9;

describe('布局不变量', () => {
  it('座位数 36 = 24 NPC + 4 捣蛋 + 8 空位', () => {
    const seats = buildSeats();
    expect(seats).toHaveLength(36);
    expect(seats.filter((s) => s.role === 'npc')).toHaveLength(24);
    expect(seats.filter((s) => s.role === 'prankster')).toHaveLength(4);
    expect(seats.filter((s) => s.role === 'empty')).toHaveLength(8);
  });

  it('所有关键尺寸都是网格边长 0.125 的整数倍', () => {
    const values = [
      ROOM.minX, ROOM.maxX, ROOM.minZ, ROOM.maxZ,
      CORRIDOR.minX, CORRIDOR.maxX,
      GRID.minX, GRID.maxX, GRID.minZ, GRID.maxZ,
      DESK.width, DESK.depth, DESK_GAP, DESK_ORIGIN.x, DESK_ORIGIN.z,
      PODIUM.minX, PODIUM.maxX, PODIUM.minZ, PODIUM.maxZ,
      ...DOORS.flatMap((d) => [d.minZ, d.maxZ]),
    ];
    for (const v of values) expect(isCellMultiple(v), `${v} 不是 ${CELL} 的整数倍`).toBe(true);
  });

  it('过道宽度 >= 0.75m，且站立身体留有净带', () => {
    expect(DESK_GAP).toBeGreaterThanOrEqual(0.75);
    expect(DESK_GAP - 2 * BODY.standing.radius).toBeGreaterThan(0);
  });

  it('桌阵在教室内，两侧与后方留有边过道', () => {
    const blockMaxX = deskMinX(DESK_COLS - 1) + DESK.width;
    const blockMaxZ = deskMinZ(DESK_ROWS - 1) + DESK.depth;
    expect(deskMinX(0) - ROOM.minX).toBeGreaterThanOrEqual(1.0);
    expect(ROOM.maxX - blockMaxX).toBeGreaterThanOrEqual(1.0);
    expect(ROOM.maxZ - blockMaxZ).toBeGreaterThanOrEqual(1.0);
  });

  it('匍匐身体能通过课桌四腿之间的净开', () => {
    const diameter = 2 * BODY.crawling.radius;
    expect(diameter).toBeLessThan(DESK.depth - 2 * DESK.legSize);
    expect(diameter).toBeLessThan(DESK.width - 2 * DESK.legSize);
  });

  it('桌底净空容得下匍匐身高，且前挡板落在匍匐身高范围内', () => {
    expect(DESK.underY).toBeGreaterThan(HEIGHTS.crawlingTop);
    expect(DESK.panelMinY).toBeLessThan(HEIGHTS.crawlingTop);
  });

  it('门洞容得下站立身体', () => {
    for (const door of DOORS) {
      expect(door.maxZ - door.minZ).toBeGreaterThan(2 * BODY.standing.radius);
    }
  });

  it('课桌数量 36 且带书堆的约占三分之二', () => {
    const desks = buildDesks();
    expect(desks).toHaveLength(36);
    const withBooks = desks.filter((d) => d.hasBookPile).length;
    expect(withBooks).toBeGreaterThanOrEqual(22);
    expect(withBooks).toBeLessThanOrEqual(26);
  });
});

describe('碰撞盒声明与几何一致（声称与实测不分离）', () => {
  const colliders = buildColliders();

  it('blocksStanding 恒等于「与站立身体 Y 区间重叠」', () => {
    for (const c of colliders) {
      const geometric = overlapsY(c, 0, BODY.standing.height);
      expect(c.blocksStanding, c.id).toBe(geometric);
    }
  });

  it('blocksCrawling 恒等于「与匍匐身体 Y 区间重叠」', () => {
    for (const c of colliders) {
      const geometric = overlapsY(c, 0, BODY.crawling.height);
      expect(c.blocksCrawling, c.id).toBe(geometric);
    }
  });

  it('课桌桌面挡站立但不挡匍匐', () => {
    const top = colliders.find((c) => c.tag === 'desk_top');
    expect(top?.blocksStanding).toBe(true);
    expect(top?.blocksCrawling).toBe(false);
  });
});
