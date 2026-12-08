import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import { PRANKSTER_SEATS } from '../src/data/maps';
import { CCTV } from '../src/data/teachers';

function coverage() {
  const engine = new GameEngine({ ...TEAM_CONFIG, playerRole: 'teacher' });
  const seated: number[] = [];
  const crawling: number[] = [];
  for (const seat of engine.seats) {
    const s = engine.pranksters[0];
    s.position = { ...seat.position };
    s.posture = 'seated';
    if (engine.cctvWouldFlag(s)) seated.push(seat.index);
    s.posture = 'crawling';
    if (engine.cctvWouldFlag(s)) crawling.push(seat.index);
  }
  return { engine, seated, crawling };
}

describe('CCTV 布局不变量', () => {
  it('渲染用垂直 FOV 与感知用水平 70° 严格等价', () => {
    const horizontal =
      2 * Math.atan(Math.tan((CCTV.verticalFovDeg * Math.PI) / 360) * (CCTV.width / CCTV.height));
    expect((horizontal * 180) / Math.PI).toBeCloseTo(CCTV.fovDeg, 8);
  });

  it('监控有实际用途，但不能把教室覆盖成自动获胜', () => {
    const { seated, crawling } = coverage();
    // 数据层标定：24 席端坐可见、11 席匍匐可见；允许小幅调参，禁止回到 33/36 的全覆盖。
    expect(seated.length).toBeGreaterThanOrEqual(18);
    expect(seated.length).toBeLessThanOrEqual(28);
    expect(crawling.length).toBeGreaterThan(0);
    expect(crawling.length).toBeLessThan(18);
    expect(seated.length).toBeLessThan(36);
  });

  it('固定捣蛋座位不能全部被罩住，座位 25 是可持续作案盲区', () => {
    const { seated } = coverage();
    expect(PRANKSTER_SEATS.some((i) => !seated.includes(i))).toBe(true);
    expect(seated).not.toContain(25);
  });

  it('学生模式关闭监控假设判定，不扰动 Slice 2 标定路径', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, playerRole: 'prankster' });
    const s = engine.pranksters[0];
    s.handRaised = true;
    expect(engine.cctvWouldFlag(s)).toBe(false);
  });
});
