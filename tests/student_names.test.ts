import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import { mulberry32 } from '../src/core/rng';
import {
  STUDENT_NAME_POOL,
  drawStudentNames,
  randomMatchSeed,
  studentDisplayLabel,
} from '../src/data/studentNames';

/**
 * 2026-12-11 改名批次：捣蛋学生可见名池 + 开局种子分配 + 老师模式匿名。
 * 守卫面：同局不重名、同局稳定（逐步推进后不变）、同种子可复现、不同种子有变化、
 * 老师模式只给座位号不泄露姓名、HUD / 事件提示 / 结算名单与实体名一致。
 */

const OLD_NAMES = ['大壮', '阿强', '小胖', '皮皮'];

function pranksterNames(engine: GameEngine): string[] {
  return engine.pranksters.map((p) => p.name);
}

describe('名字池', () => {
  it('池内名字互不重复、非空，且不含旧版土名', () => {
    expect(STUDENT_NAME_POOL.length).toBeGreaterThanOrEqual(8);
    expect(new Set(STUDENT_NAME_POOL).size).toBe(STUDENT_NAME_POOL.length);
    for (const name of STUDENT_NAME_POOL) {
      expect(name.trim().length).toBeGreaterThan(0);
      expect(name).not.toBe('同学');
      expect(OLD_NAMES).not.toContain(name);
    }
  });
});

describe('drawStudentNames 抽名', () => {
  it('不放回抽样：任意 count 的结果互不重复且都在池内', () => {
    for (const count of [1, 2, 4]) {
      const drawn = drawStudentNames(count, mulberry32(42));
      expect(drawn).toHaveLength(count);
      expect(new Set(drawn).size).toBe(count);
      for (const name of drawn) expect(STUDENT_NAME_POOL).toContain(name);
    }
    const all = drawStudentNames(STUDENT_NAME_POOL.length, mulberry32(7));
    expect(new Set(all).size).toBe(STUDENT_NAME_POOL.length);
  });

  it('同种子可复现，不同种子组合有变化', () => {
    const a = drawStudentNames(4, mulberry32(123));
    const b = drawStudentNames(4, mulberry32(123));
    expect(b).toEqual(a);
    const combos = new Set(
      [1, 2, 3, 4, 5, 6].map((s) => drawStudentNames(4, mulberry32(s)).join('|')),
    );
    expect(combos.size).toBeGreaterThanOrEqual(3);
  });

  it('count 超过池长时 fail-closed 抛错，不静默造重名', () => {
    expect(() => drawStudentNames(STUDENT_NAME_POOL.length + 1, mulberry32(1))).toThrow();
  });
});

describe('GameEngine 开局分配', () => {
  it.each([1, 2, 3, 7, 42])('seed=%s：四名捣蛋学生名字互不重复且都在池内', (seed) => {
    const engine = new GameEngine({ ...TEAM_CONFIG, seed });
    const names = pranksterNames(engine);
    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(4);
    for (const name of names) {
      expect(STUDENT_NAME_POOL).toContain(name);
      expect(OLD_NAMES).not.toContain(name);
    }
  });

  it('实体名与按种子独立流从池中抽出的结果逐一一致（证明走池分配而非写死名单）', () => {
    const seed = 9;
    const engine = new GameEngine({ ...TEAM_CONFIG, seed });
    const expected = drawStudentNames(4, mulberry32(seed ^ 0x243f6a88));
    expect(pranksterNames(engine)).toEqual(expected);
  });

  it('同种子重开新局得到完全相同的分配（可复现）', () => {
    const a = pranksterNames(new GameEngine({ ...TEAM_CONFIG, seed: 5 }));
    const b = pranksterNames(new GameEngine({ ...TEAM_CONFIG, seed: 5 }));
    expect(b).toEqual(a);
  });

  it('不同种子 / 新局组合有变化（多局 name 组合不全相同）', () => {
    const combos = new Set(
      [1, 2, 3, 4, 5, 6].map((s) =>
        pranksterNames(new GameEngine({ ...TEAM_CONFIG, seed: s })).join('|'),
      ),
    );
    expect(combos.size).toBeGreaterThanOrEqual(3);
  });

  it('单人局同样从池中抽一个不重复的名字', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, pranksterCount: 1, seed: 3 });
    const names = pranksterNames(engine);
    expect(names).toHaveLength(1);
    expect(STUDENT_NAME_POOL).toContain(names[0]);
  });

  it('同局稳定：推进 180 tick 后名字不变（不是每帧 / 每帧 HUD 随机）', () => {
    const engine = new GameEngine({
      ...TEAM_CONFIG,
      teacherAI: false,
      teammateAI: false,
      seed: 11,
    });
    const before = pranksterNames(engine);
    for (let i = 0; i < 180; i++) engine.step(IDLE_INPUT);
    expect(pranksterNames(engine)).toEqual(before);
    for (const p of engine.pranksters) expect(p.name).toBe(before[engine.pranksters.indexOf(p)]);
  });

  it('NPC 同学不进名字池：仍是统称「同学」', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, seed: 2 });
    const npcs = engine.students.filter((s) => s.role === 'npc');
    expect(npcs.length).toBeGreaterThan(0);
    for (const npc of npcs) expect(npc.name).toBe('同学');
  });
});

describe('显示标签：HUD / 事件提示 / 结算名单一致性', () => {
  it('学生模式：每个显示面经 helper 得到的标签都等于实体名', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, seed: 4 });
    for (const p of engine.pranksters) {
      expect(studentDisplayLabel(p, 'prankster')).toBe(p.name);
    }
    // 模拟 App 写 HUD / 结算名单时的映射：teammates、activeName、roster 三处同源。
    const teammates = engine.pranksters.map((p) => ({
      id: p.id,
      name: studentDisplayLabel(p, engine.match.playerRole),
    }));
    expect(teammates.map((t) => t.name)).toEqual(pranksterNames(engine));
    expect(new Set(teammates.map((t) => t.name)).size).toBe(teammates.length);
  });
});

describe('老师模式匿名', () => {
  it('显示标签只给座位号，绝不等于实体姓名，也不暴露谁是捣蛋学生', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, playerRole: 'teacher', seed: 6 });
    const names = new Set(pranksterNames(engine));
    for (const s of engine.students) {
      const label = studentDisplayLabel(s, 'teacher');
      expect(label).toBe('座位 ' + (s.seatIndex + 1));
      expect(label).toMatch(/^座位 \d+$/);
      expect(names.has(label)).toBe(false);
    }
  });

  it('老师模式实体内仍保留互不重复的名字（显示匿名不靠删名，事件定位不丢）', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, playerRole: 'teacher', seed: 6 });
    expect(new Set(pranksterNames(engine)).size).toBe(4);
    for (const p of engine.pranksters) {
      expect(studentDisplayLabel(p, engine.match.playerRole)).not.toBe(p.name);
    }
  });
});
describe('nameSeed 每局换名', () => {
  it('给了 nameSeed 时按它抽名（与独立流复算逐一一致）', () => {
    const engine = new GameEngine({ ...TEAM_CONFIG, seed: 1, nameSeed: 777 });
    const expected = drawStudentNames(4, mulberry32(777 ^ 0x243f6a88));
    expect(pranksterNames(engine)).toEqual(expected);
  });

  it('同 seed 不同 nameSeed 组合有变化（App 每开新一局取新 nameSeed 的效果）', () => {
    const combos = new Set(
      [1, 2, 3, 4, 5, 6].map((ns) =>
        pranksterNames(new GameEngine({ ...TEAM_CONFIG, seed: 1, nameSeed: ns })).join('|'),
      ),
    );
    expect(combos.size).toBeGreaterThanOrEqual(3);
  });

  it('同 (seed, nameSeed) 可复现', () => {
    const a = pranksterNames(new GameEngine({ ...TEAM_CONFIG, seed: 3, nameSeed: 99 }));
    const b = pranksterNames(new GameEngine({ ...TEAM_CONFIG, seed: 3, nameSeed: 99 }));
    expect(b).toEqual(a);
  });

  it('randomMatchSeed 返回 32 位无符号整数种子', () => {
    for (let i = 0; i < 20; i++) {
      const s = randomMatchSeed();
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(4294967296);
    }
  });
});
