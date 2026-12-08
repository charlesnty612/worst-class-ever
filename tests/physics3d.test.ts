import { describe, expect, it } from 'vitest';
import { BODY, DESK, buildColliders } from '../src/data/maps';
import { canStandUp, isPointVisible, moveBody } from '../src/core/Physics3D';
import { buildVisibilityTarget, countVisibleSamples } from '../src/core/Visibility';
import type { ColliderBox, SmokeZone, StudentEntity, StudentPosture, Vec3 } from '../src/types/game';

const colliders = buildColliders();

const DESK0 = { minX: 1.0, maxX: 1.75, minZ: 2.75, maxZ: 3.375 };
const DESK_CENTER_Z = 3.0625;
const GROUND_TEACHER_EYE = { x: 1.375, y: 1.65, z: 0.1 };
const PODIUM_TEACHER_EYE = { x: 5.125, y: 2.15, z: 1.0 };

/** 只填构建可见性采样点所需的字段（posture / position / handRaised / isPeeking）。 */
function studentAt(
  posture: StudentPosture,
  feet: Vec3,
  opts: { handRaised?: boolean; isPeeking?: boolean } = {},
): StudentEntity {
  return {
    id: 't',
    name: 't',
    role: 'prankster',
    isPlayer: false,
    seatIndex: 0,
    position: feet,
    velocity: { x: 0, y: 0, z: 0 },
    rotationY: 0,
    posture,
    handRaised: opts.handRaised ?? false,
    isPretendingNote: false,
    isPeeking: opts.isPeeking ?? false,
    activeTaskId: null,
    taskProgress: 0,
    lastPrankEndTime: -99,
    suspicionLevel: 0,
    inventory: {},
    headLowered: false,
    npcPose: 'writing',
    stunTimer: 0,
    caughtCount: 0,
    detentionTimer: 0,
    rescueProgress: 0,
    escapeProgress: 0,
    invisibleTimer: 0,
    speedMultiplier: 1,
  };
}

const visibleCount = (eye: Vec3, posture: StudentPosture, feet: Vec3, opts = {}): number =>
  countVisibleSamples(eye, buildVisibilityTarget(studentAt(posture, feet, opts)).samples, 13, colliders);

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
  it('端坐、手放桌面：头可见、手被书堆遮挡 ⇒ 1/2 可见', () => {
    expect(visibleCount(PODIUM_TEACHER_EYE, 'seated', { x: 2.875, y: 0, z: 3.2 })).toBe(1);
  });

  it('端坐、手抬到嘴边：手越过书堆 ⇒ 2/2 可见（这就是被老师看见的「作案」特征）', () => {
    expect(visibleCount(PODIUM_TEACHER_EYE, 'seated', { x: 2.875, y: 0, z: 3.2 }, { handRaised: true })).toBe(2);
  });

  it('桌底匍匐：正面老师完全看不见（前挡板生效）', () => {
    for (const d of [0.05, 0.3, 0.6]) {
      expect(visibleCount(GROUND_TEACHER_EYE, 'crawling', { x: 1.375, y: 0, z: DESK0.minZ + d }), 'd=' + d).toBe(0);
    }
  });

  it('桌底匍匐：贴着后缘时从背后完全可见；深入桌心后头部被桌面挡住', () => {
    const backTeacher = { x: 1.375, y: 1.65, z: 11.6 };
    expect(visibleCount(backTeacher, 'crawling', { x: 1.375, y: 0, z: 10.25 - 0.075 })).toBe(2);
    expect(visibleCount(backTeacher, 'crawling', { x: 1.375, y: 0, z: 10.25 - 0.3 })).toBe(1);
  });

  it('匍匐微探头：头顶抬到 0.80m 后从正面也能被看见', () => {
    const feet = { x: 1.375, y: 0, z: DESK0.minZ + 0.3 };
    expect(visibleCount(GROUND_TEACHER_EYE, 'crawling', feet)).toBe(0);
    expect(visibleCount(GROUND_TEACHER_EYE, 'crawling', feet, { isPeeking: true })).toBeGreaterThan(0);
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
    expect(isPointVisible(GROUND_TEACHER_EYE, { x: 1.375, y: 1.2, z: 2.3 }, 2, colliders)).toBe(false);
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

  const headVisible = (E: number, d: number): boolean => {
    const eye = { x: DESK.width / 2, y: 1.65, z: DESK.depth + E };
    const point = { x: DESK.width / 2, y: 0.5, z: DESK.depth - d };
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
