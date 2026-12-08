import { describe, expect, it } from 'vitest';
import { BODY, DESK, buildColliders } from '../src/data/maps';
import { canStandUp, isPointVisible, moveBody, visibleFraction } from '../src/core/Physics3D';
import { SAMPLE_HEIGHTS } from '../src/core/Visibility';
import type { ColliderBox, SmokeZone } from '../src/types/game';

const colliders = buildColliders();

// 课桌 0（col0,row0）：x[1.0,1.75] z[2.75,3.375]，无书堆
// 课桌 1（col1,row0）：x[2.5,3.25] z[2.75,3.375]，有书堆
const DESK0 = { minX: 1.0, maxX: 1.75, minZ: 2.75, maxZ: 3.375 };
const DESK_CENTER_Z = 3.0625;
const GROUND_TEACHER_EYE = { x: 1.375, y: 1.65, z: 0.1 };
const PODIUM_TEACHER_EYE = { x: 5.125, y: 2.15, z: 1.0 };

describe('移动碰撞', () => {
  it('站立角色被课桌挡住', () => {
    const r = moveBody({ x: 0.6, y: 0, z: DESK_CENTER_Z }, BODY.standing.radius, BODY.standing.height, 3, 0, colliders);
    expect(r.x).toBeCloseTo(DESK0.minX - BODY.standing.radius, 2);
  });

  it('匍匐角色可沿 x 方向穿过课桌底', () => {
    const r = moveBody({ x: 0.6, y: 0, z: DESK_CENTER_Z }, BODY.crawling.radius, BODY.crawling.height, 3, 0, colliders);
    expect(r.x).toBeCloseTo(3.6, 5);
  });

  it('匍匐角色被桌腿挡住', () => {
    const r = moveBody({ x: 0.6, y: 0, z: 2.775 }, BODY.crawling.radius, BODY.crawling.height, 1, 0, colliders);
    expect(r.x).toBeLessThan(DESK0.minX - BODY.crawling.radius + 0.01);
    expect(r.x).toBeGreaterThan(DESK0.minX - BODY.crawling.radius - 0.02);
  });

  it('匍匐角色从正面钻不进桌底（被前挡板挡住）', () => {
    const r = moveBody({ x: 1.375, y: 0, z: 2.3 }, BODY.crawling.radius, BODY.crawling.height, 0, 1.5, colliders);
    expect(r.z).toBeCloseTo(DESK0.minZ - BODY.crawling.radius, 2);
  });

  it('站立角色不穿墙', () => {
    const r = moveBody({ x: 0.5, y: 0, z: 5.0 }, BODY.standing.radius, BODY.standing.height, -2, 0, colliders);
    expect(r.x).toBeCloseTo(BODY.standing.radius, 2);
  });
});

describe('起立保护', () => {
  it('桌底禁止起立', () => {
    expect(canStandUp({ x: 1.375, y: 0, z: DESK_CENTER_Z }, BODY.standing.radius, BODY.standing.height, colliders)).toBe(false);
  });

  it('过道可以起立', () => {
    expect(canStandUp({ x: 2.125, y: 0, z: DESK_CENTER_Z }, BODY.standing.radius, BODY.standing.height, colliders)).toBe(true);
  });
});

describe('可见性（射线实测）', () => {
  it('端坐学生：头部可见、手部被书堆遮挡 ⇒ 可见比例 0.5', () => {
    const feet = { x: 2.875, y: 0, z: 3.2 }; // 课桌 1 的座位
    expect(visibleFraction(PODIUM_TEACHER_EYE, feet, SAMPLE_HEIGHTS.seated, 13, colliders)).toBe(0.5);
  });

  it('桌底匍匐：正面老师完全看不见（前挡板生效）', () => {
    for (const d of [0.05, 0.3, 0.6]) {
      const feet = { x: 1.375, y: 0, z: DESK0.minZ + d };
      expect(visibleFraction(GROUND_TEACHER_EYE, feet, SAMPLE_HEIGHTS.crawling, 13, colliders), `d=${d}`).toBe(0);
    }
  });

  /**
   * 用最后一排课桌（col0,row5，z[9.625,10.25]）测「从背后看桌底」：
   * 背后是空的后排空地，没有前排书堆遮挡射线。
   * 老师距桌后缘 E=1.35m ⇒ 临界深度 0.1165·E ≈ 0.157m。
   */
  it('桌底匍匐：贴着后缘时从背后完全可见；深入桌心后头部被桌面挡住', () => {
    const backTeacher = { x: 1.375, y: 1.65, z: 11.6 };
    const nearBackEdge = { x: 1.375, y: 0, z: 10.25 - 0.075 };
    const deeper = { x: 1.375, y: 0, z: 10.25 - 0.3 };
    expect(visibleFraction(backTeacher, nearBackEdge, SAMPLE_HEIGHTS.crawling, 13, colliders)).toBe(1);
    expect(visibleFraction(backTeacher, deeper, SAMPLE_HEIGHTS.crawling, 13, colliders)).toBe(0.5);
  });

  it('墙体阻断视线，但门洞可透视', () => {
    const blocked = { x: -1.5, y: 1.2, z: 6.0 };
    const throughDoor = { x: -1.5, y: 1.2, z: 3.5 };
    expect(isPointVisible(GROUND_TEACHER_EYE, blocked, 13, colliders)).toBe(false);
    expect(isPointVisible(GROUND_TEACHER_EYE, throughDoor, 13, colliders)).toBe(true);
  });

  it('烟雾球阻断视线', () => {
    const target = { x: 1.375, y: 1.2, z: 2.3 };
    expect(isPointVisible(GROUND_TEACHER_EYE, target, 13, colliders)).toBe(true);
    const smoke: SmokeZone = { id: 's1', position: { x: 1.375, y: 1.0, z: 1.5 }, radius: 0.5, remainingTime: 6 };
    expect(isPointVisible(GROUND_TEACHER_EYE, target, 13, colliders, [smoke])).toBe(false);
  });

  it('超出视距不可见', () => {
    const target = { x: 1.375, y: 1.2, z: 2.3 };
    expect(isPointVisible(GROUND_TEACHER_EYE, target, 2, colliders)).toBe(false);
  });
});

/**
 * 纯几何不变量：没有挡板的那一侧，桌底目标被看见的临界深度。
 * 射线在桌沿处高度 = h_e − (h_e − h_t)·E/(E+d)，
 * 头高 0.50、老师眼高 1.65、桌底净空 0.62 ⇒ 头部被挡当且仅当 d ≥ 0.1165·E。
 * 结论：**越远的老师看得越深**（浅角度射线从桌沿下方穿入）。
 */
describe('桌底可见性的几何不变量', () => {
  const synthetic: ColliderBox[] = [
    {
      id: 'top',
      min: { x: 0, y: DESK.underY, z: 0 },
      max: { x: DESK.width, y: DESK.topY, z: DESK.depth },
      blocksStanding: true,
      blocksCrawling: false,
      blocksVision: true,
      tag: 'desk_top',
    },
  ];

  const headHeight = 0.5;
  const headVisible = (E: number, d: number): boolean => {
    const eye = { x: DESK.width / 2, y: 1.65, z: DESK.depth + E };
    const point = { x: DESK.width / 2, y: headHeight, z: DESK.depth - d };
    return isPointVisible(eye, point, 50, synthetic);
  };

  const threshold = (E: number): number | null => {
    for (let d = 0; d <= 0.6; d += 0.005) {
      if (!headVisible(E, d)) return d;
    }
    return null;
  };

  it('E=2 时临界深度 ≈ 0.1165·E = 0.233', () => {
    const t = threshold(2);
    expect(t).not.toBeNull();
    expect(t as number).toBeGreaterThan(0.21);
    expect(t as number).toBeLessThan(0.26);
  });

  it('E=5 时临界深度 ≈ 0.5825，且比 E=2 更深（越远看得越深）', () => {
    const t2 = threshold(2) as number;
    const t5 = threshold(5);
    expect(t5).not.toBeNull();
    expect(t5 as number).toBeGreaterThan(t2);
    expect(t5 as number).toBeGreaterThan(0.55);
    expect(t5 as number).toBeLessThan(0.61);
  });

  it('E=10 时桌深不足以藏住头部——远距离老师总能看见桌底', () => {
    expect(threshold(10)).toBeNull();
  });
});
