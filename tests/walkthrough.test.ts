import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import type { InputSnapshot, StepEvents } from '../src/core/GameEngine';
import type { Vec3 } from '../src/types/game';

/**
 * Slice 0 的 DoD 走位测试：用一个脚本化"玩家"驱动引擎，
 * 实测过道行走、钻桌底、站起保护、走廊双门回路。
 * 纯 TS 核心，无头可跑。
 */
function walkTo(engine: GameEngine, target: Vec3, maxTicks = 2400): { reached: boolean; events: StepEvents } {
  const events: StepEvents = { standUpDenied: false };
  for (let i = 0; i < maxTicks; i++) {
    const p = engine.player.position;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    if (Math.hypot(dx, dz) < 0.05) return { reached: true, events };
    // forward = (-sin(yaw), -cos(yaw))
    const input: InputSnapshot = {
      forward: 1,
      strafe: 0,
      yaw: Math.atan2(-dx, -dz),
      pitch: 0,
      peek: false,
    };
    const ev = engine.step(input);
    events.standUpDenied = events.standUpDenied || ev.standUpDenied;
    expect(Number.isFinite(engine.player.position.x)).toBe(true);
    expect(Number.isFinite(engine.player.position.z)).toBe(true);
  }
  return { reached: false, events };
}

function toggleCrawl(engine: GameEngine): StepEvents {
  engine.queueCrawlToggle();
  return engine.step({ forward: 0, strafe: 0, yaw: engine.player.yaw, pitch: 0, peek: false });
}

describe('Slice 0 走位 DoD', () => {
  it('过道行走 → 钻桌底 → 桌底禁止起立 → 钻出 → 走廊双门回路', () => {
    const engine = new GameEngine();
    expect(engine.player.posture).toBe('walking');

    // 1) 左侧过道向后走
    expect(walkTo(engine, { x: 0.5, y: 0, z: 5.0 }).reached, '左侧过道').toBe(true);

    // 2) 回到前排，绕到课桌 0 的左侧过道
    expect(walkTo(engine, { x: 0.5, y: 0, z: 2.3 }).reached, '前排空地').toBe(true);
    expect(walkTo(engine, { x: 0.6, y: 0, z: 3.0625 }).reached, '课桌左侧过道').toBe(true);

    // 3) 匍匐并从侧面钻进课桌 0 的桌底
    expect(toggleCrawl(engine).standUpDenied).toBe(false);
    expect(engine.player.posture).toBe('crawling');
    const intoDesk = walkTo(engine, { x: 1.375, y: 0, z: 3.0625 });
    expect(intoDesk.reached, '钻进桌底').toBe(true);
    expect(engine.nav.isPointWalkable(engine.player.position.x, engine.player.position.z, 'standing')).toBe(false);

    // 4) 桌底起立必须被拒绝
    const denied = toggleCrawl(engine);
    expect(denied.standUpDenied).toBe(true);
    expect(engine.player.posture).toBe('crawling');

    // 5) 钻出后可以起立
    expect(walkTo(engine, { x: 0.6, y: 0, z: 3.0625 }).reached, '钻出桌底').toBe(true);
    expect(toggleCrawl(engine).standUpDenied).toBe(false);
    expect(engine.player.posture).toBe('walking');

    // 6) 前门 → 走廊
    expect(walkTo(engine, { x: 0.5, y: 0, z: 2.0 }).reached, '前门内侧').toBe(true);
    expect(walkTo(engine, { x: -1.25, y: 0, z: 2.0 }).reached, '穿过前门到走廊').toBe(true);
    expect(engine.player.position.x).toBeLessThan(-0.25);

    // 7) 走廊 → 后门 → 回到教室
    expect(walkTo(engine, { x: -1.25, y: 0, z: 10.25 }).reached, '走廊走到后门').toBe(true);
    expect(walkTo(engine, { x: 0.5, y: 0, z: 10.25 }).reached, '穿过后门回教室').toBe(true);
    expect(engine.player.position.x).toBeGreaterThan(0);

    // 8) 走到教室后排空地
    expect(walkTo(engine, { x: 5.0, y: 0, z: 11.0 }).reached, '教室后排').toBe(true);
  });

  it('固定步长：advance 累积时间后按 1/60s 推进，高刷屏不会加速', () => {
    const engine = new GameEngine();
    const startZ = engine.player.position.z;
    const input: InputSnapshot = { forward: 1, strafe: 0, yaw: Math.PI, pitch: 0, peek: false };
    // 模拟 144Hz：每帧 1/144s，共 144 帧 ≈ 1 秒
    let ticks = 0;
    for (let f = 0; f < 144; f++) ticks += engine.advance(1 / 144, input);
    expect(ticks).toBeGreaterThanOrEqual(59);
    expect(ticks).toBeLessThanOrEqual(61);
    // 1 秒 × 2.8m/s ≈ 2.8m（受碰撞影响略有出入）
    expect(engine.player.position.z - startZ).toBeGreaterThan(2.5);
    expect(engine.player.position.z - startZ).toBeLessThan(2.9);
  });

  it('单帧 dt 被钳制在 0.05s（切后台回来不会瞬移）', () => {
    const engine = new GameEngine();
    const startZ = engine.player.position.z;
    const input: InputSnapshot = { forward: 1, strafe: 0, yaw: Math.PI, pitch: 0, peek: false };
    engine.advance(5, input);
    expect(engine.player.position.z - startZ).toBeLessThan(0.05 * 2.8 + 0.01);
  });

  it('讲台是地面高度区：站上去脚底抬高 0.25m（学生眼高 1.55+0.25=1.80；老师的 1.90 是 1.65+0.25）', () => {
    const engine = new GameEngine();
    expect(walkTo(engine, { x: 5.125, y: 0, z: 1.0 }).reached, '走上讲台').toBe(true);
    expect(engine.player.position.y).toBeCloseTo(0.25, 5);
    expect(engine.eyeHeight()).toBeCloseTo(1.55, 5); // eyeHeight 是相对脚底的
  });
});
