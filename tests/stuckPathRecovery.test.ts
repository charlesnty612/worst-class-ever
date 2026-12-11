import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import type { PranksterAI } from '../src/ai/PranksterAI';
import type { StudentEntity } from '../src/types/game';

/**
 * 回归：老师模式下 AI 队友的「陈旧路径」缺陷。
 *
 * 现场（human 替身 120 局：classic 2 次 / fish 8 次，10 次同一签名）：
 *   stu_p0 rescue @x,z posture=walking goal=2.88,2.05 pathIdx=5/5 next=—
 * 救援路径走完后，引擎把学生瞬移走（罚站释放回座位 / 起身到 standPoint / 押送跟随），
 * 而老师模式的 needsPath 故意不含「路径走完」，于是既不重算也不移动，
 * 原地停滞到 2s 卡死检测才自愈。
 *
 * 两个用例分别钉住「该重算时立刻重算」和「已到位时不得每 tick 重算」。
 */

const DT = 1 / 60;
const ARRIVE_EPS = 0.25;

interface Rig {
  engine: GameEngine;
  ai: PranksterAI;
  me: StudentEntity;
  goal: { x: number; z: number };
}

function makeRig(): Rig {
  const engine = new GameEngine({ ...TEAM_CONFIG, seed: 1, playerRole: 'teacher' });
  const me = engine.pranksters.find((s) => s.id === 'stu_p0');
  const mate = engine.pranksters.find((s) => s.id === 'stu_p2');
  if (!me || !mate) throw new Error('缺少 stu_p0 / stu_p2');
  const zone = engine.detentionZoneOf(mate);
  mate.posture = 'detention';
  mate.position = { x: zone.x, y: 0, z: zone.z };
  me.posture = 'walking';
  me.position = { ...engine.seats[me.seatIndex].standPoint };
  const ais = (engine as unknown as { pranksterAIs: Map<string, PranksterAI> }).pranksterAIs;
  const ai = ais.get('stu_p0');
  if (!ai) throw new Error('老师模式下 stu_p0 应由 AI 接管');
  // 白盒：直接进救援模式，省掉 roleHoldSec 的角色承诺等待
  (ai as unknown as { mode: string }).mode = 'rescue';
  const goal = { x: zone.x, z: zone.z + 0.8 };
  expect(engine.nav.isPointWalkable(goal.x, goal.z, 'standing')).toBe(true);
  return { engine, ai, me, goal };
}

function walkToGoal(rig: Rig): number {
  let ticks = 0;
  while (
    Math.hypot(rig.goal.x - rig.me.position.x, rig.goal.z - rig.me.position.z) >= ARRIVE_EPS &&
    ticks < 3000
  ) {
    rig.ai.update(DT);
    ticks++;
  }
  return ticks;
}

/** 白盒读取路径游标（用例前提：路径必须已经走完，现场签名 pathIdx=5/5）。 */
function pathState(ai: PranksterAI): { idx: number; len: number } {
  const s = ai as unknown as { path: Array<{ x: number; z: number }>; pathIdx: number };
  return { idx: s.pathIdx, len: s.path.length };
}

describe('AI 队友陈旧路径（老师模式）', () => {
  it('路径走完但人已被引擎瞬移走 → 立刻重算继续走，不等 2s 卡死检测', () => {
    const rig = makeRig();
    walkToGoal(rig);
    expect(Math.hypot(rig.goal.x - rig.me.position.x, rig.goal.z - rig.me.position.z)).toBeLessThan(ARRIVE_EPS);
    // 前提：人到终点后还要几 tick 才把路径彻底走完（现场签名 pathIdx=5/5）
    for (let i = 0; i < 120 && pathState(rig.ai).idx < pathState(rig.ai).len; i++) rig.ai.update(DT);
    expect(pathState(rig.ai).idx).toBeGreaterThanOrEqual(pathState(rig.ai).len);

    // 引擎把人瞬移回自己的座位站位（罚站释放 / 起身都是这一类改位）
    rig.me.position = { ...rig.engine.seats[rig.me.seatIndex].standPoint };
    expect(Math.hypot(rig.goal.x - rig.me.position.x, rig.goal.z - rig.me.position.z)).toBeGreaterThan(1);

    const before = { x: rig.me.position.x, z: rig.me.position.z };
    for (let i = 0; i < 10; i++) rig.ai.update(DT);
    const moved = Math.hypot(rig.me.position.x - before.x, rig.me.position.z - before.z);
    // 修复后 10 tick ≈ 0.47m；缺陷版一个 tick 都不动
    expect(moved).toBeGreaterThan(0.1);

    for (let i = 0; i < 180; i++) rig.ai.update(DT);
    expect(rig.ai.stuckCount).toBe(0);
  });

  it('已到位时不得每 tick 重算路径（防止把老师模式的例外整个删掉）', () => {
    const rig = makeRig();
    walkToGoal(rig);
    for (let i = 0; i < 120 && pathState(rig.ai).idx < pathState(rig.ai).len; i++) rig.ai.update(DT);
    expect(pathState(rig.ai).idx).toBeGreaterThanOrEqual(pathState(rig.ai).len);
    const nav = rig.engine.nav;
    const orig = nav.findPath.bind(nav);
    let calls = 0;
    (nav as unknown as { findPath: typeof orig }).findPath = (...args) => {
      calls++;
      return orig(...args);
    };
    for (let i = 0; i < 60; i++) rig.ai.update(DT);
    expect(calls).toBe(0);
  });
});
