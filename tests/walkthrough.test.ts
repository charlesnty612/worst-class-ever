import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT, type InputSnapshot } from '../src/core/GameEngine';
import { SOLO_CONFIG } from '../src/core/headless';
import type { Vec3 } from '../src/types/game';

/**
 * Slice 0 的移动/碰撞 DoD，用 Slice 1 的新引擎 API 重跑（沙盒模式：没有老师 AI）。
 * 覆盖：过道行走、钻桌底、桌底禁止起立、走廊双门回路、固定步长。
 */
function sandbox(): GameEngine {
  return new GameEngine({ ...SOLO_CONFIG, teacherAI: false, playerSeat: 13 });
}

function press(engine: GameEngine, patch: Partial<InputSnapshot>): void {
  engine.step({ ...IDLE_INPUT, ...patch });
}

function walkTo(engine: GameEngine, target: Vec3, maxTicks = 2400): boolean {
  for (let i = 0; i < maxTicks; i++) {
    const p = engine.activeStudent.position;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    if (Math.hypot(dx, dz) < 0.05) return true;
    press(engine, { forward: 1, yaw: Math.atan2(-dx, -dz) });
    expect(Number.isFinite(engine.activeStudent.position.x)).toBe(true);
    expect(Number.isFinite(engine.activeStudent.position.z)).toBe(true);
  }
  return false;
}

describe('移动与碰撞 DoD（沙盒）', () => {
  it('端坐 → 起身 → 过道行走 → 钻桌底 → 桌底禁止起立 → 钻出 → 走廊双门回路', () => {
    const engine = sandbox();
    const s = engine.activeStudent;
    expect(s.posture).toBe('seated');

    // 起身（落到课桌后方过道中线）
    press(engine, { toggleSit: true });
    expect(s.posture).toBe('walking');

    // 沿过道走到左侧边过道，再到前排
    expect(walkTo(engine, { x: 0.5, y: 0, z: 6.5 }), '左侧过道').toBe(true);
    expect(walkTo(engine, { x: 0.5, y: 0, z: 2.3 }), '前排空地').toBe(true);
    expect(walkTo(engine, { x: 0.6, y: 0, z: 3.0625 }), '课桌左侧过道').toBe(true);

    // 匍匐并从侧面钻进课桌 0 的桌底
    press(engine, { toggleCrawl: true });
    expect(s.posture).toBe('crawling');
    expect(walkTo(engine, { x: 1.375, y: 0, z: 3.0625 }), '钻进桌底').toBe(true);
    expect(engine.nav.isPointWalkable(s.position.x, s.position.z, 'standing')).toBe(false);

    // 桌底起立必须被拒绝
    press(engine, { toggleCrawl: true });
    expect(s.posture).toBe('crawling');
    expect(engine.consumeStandUpDenied()).toBe(true);

    // 钻出后可以起立
    expect(walkTo(engine, { x: 0.6, y: 0, z: 3.0625 }), '钻出桌底').toBe(true);
    press(engine, { toggleCrawl: true });
    expect(s.posture).toBe('walking');

    // 前门 → 走廊 → 后门 → 教室
    expect(walkTo(engine, { x: 0.5, y: 0, z: 2.0 }), '前门内侧').toBe(true);
    expect(walkTo(engine, { x: -1.25, y: 0, z: 2.0 }), '穿过前门到走廊').toBe(true);
    expect(s.position.x).toBeLessThan(-0.25);
    expect(walkTo(engine, { x: -1.25, y: 0, z: 10.25 }), '走廊走到后门').toBe(true);
    expect(walkTo(engine, { x: 0.5, y: 0, z: 10.25 }), '穿过后门回教室').toBe(true);
    expect(walkTo(engine, { x: 5.0, y: 0, z: 11.0 }), '教室后排').toBe(true);
  });

  it('落座：走到座位旁按 F 坐下', () => {
    const engine = sandbox();
    press(engine, { toggleSit: true });
    const seat = engine.seats[20];
    expect(walkTo(engine, seat.standPoint), '走到空位旁').toBe(true);
    press(engine, { toggleSit: true });
    expect(engine.activeStudent.posture).toBe('seated');
    expect(engine.activeStudent.seatIndex).toBe(20);
  });

  it('固定步长：144Hz 下 1 秒仍推进 60 tick', () => {
    const engine = sandbox();
    press(engine, { toggleSit: true });
    // 先走到左侧边过道（沿 z 方向是空的），再测位移
    expect(walkTo(engine, { x: 0.5, y: 0, z: 3.0 }), '走到左侧边过道').toBe(true);
    const startZ = engine.activeStudent.position.z;
    const input: InputSnapshot = { ...IDLE_INPUT, forward: 1, yaw: Math.PI };
    let ticks = 0;
    for (let f = 0; f < 144; f++) ticks += engine.advance(1 / 144, input);
    expect(ticks).toBeGreaterThanOrEqual(59);
    expect(ticks).toBeLessThanOrEqual(61);
    expect(engine.activeStudent.position.z - startZ).toBeGreaterThan(2.5);
    expect(engine.activeStudent.position.z - startZ).toBeLessThan(2.9);
  });

  it('单帧 dt 被钳制在 0.05s（切后台回来不会瞬移）', () => {
    const engine = sandbox();
    press(engine, { toggleSit: true });
    expect(walkTo(engine, { x: 0.5, y: 0, z: 3.0 }), '走到左侧边过道').toBe(true);
    const startZ = engine.activeStudent.position.z;
    engine.advance(5, { ...IDLE_INPUT, forward: 1, yaw: Math.PI });
    expect(engine.activeStudent.position.z - startZ).toBeLessThan(0.05 * 2.8 + 0.01);
  });

  it('讲台是地面高度区：站上去脚底抬高 0.25m', () => {
    const engine = sandbox();
    press(engine, { toggleSit: true });
    expect(walkTo(engine, { x: 5.125, y: 0, z: 1.0 }), '走上讲台').toBe(true);
    expect(engine.activeStudent.position.y).toBeCloseTo(0.25, 5);
    expect(engine.eyeHeight()).toBeCloseTo(1.55, 5);
  });
});
