import { describe, expect, it } from 'vitest';
import { CHALK_BOX_SPOT, LUNCH_SPOT } from '../src/data/maps';
import { SPECIAL_TASKS } from '../src/data/tasks';
import { GameEngine, IDLE_INPUT, type InputSnapshot } from '../src/core/GameEngine';
import { SOLO_CONFIG, TEAM_CONFIG } from '../src/core/headless';

const DT = GameEngine.FIXED_DT;

/** 团队局但关掉所有 AI：只有玩家能动，队友老老实实坐着。 */
function team(): GameEngine {
  return new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1 });
}

function solo(): GameEngine {
  return new GameEngine({ ...SOLO_CONFIG, teacherAI: false, playerSeat: 13 });
}

function run(engine: GameEngine, seconds: number, patch: Partial<InputSnapshot> = {}): void {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) engine.step({ ...IDLE_INPUT, ...patch });
}

describe('跨排传小纸条', () => {
  it('两次交互：先写 2s，再传出去，成功 +180', () => {
    const e = team();
    const s = e.activeStudent;
    expect(s.posture).toBe('seated');

    e.step({ ...IDLE_INPUT, passNote: true });
    expect(e.specialTask?.name).toBe(SPECIAL_TASKS.note.name);
    expect(e.specialTask?.progress).toBeGreaterThan(0);
    run(e, SPECIAL_TASKS.note.writeSec ?? 2);
    expect(e.drainEvents().some((ev) => ev.type === 'note_written')).toBe(true);

    e.step({ ...IDLE_INPUT, passNote: true });
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'note_passed')).toBe(true);
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.note.score);
    expect(e.stats.scoreByTask.note).toBe(SPECIAL_TASKS.note.score);
  });

  it('写纸条不抬手：全程 handRaised 为 false（不涨怀疑度）', () => {
    const e = team();
    const s = e.activeStudent;
    e.step({ ...IDLE_INPUT, passNote: true });
    run(e, 1.5);
    expect(s.handRaised).toBe(false);
    expect(s.activeTaskId).toBeNull();
  });

  it('冷却中再按 G 无效；每局最多 3 次', () => {
    const e = team();
    for (let n = 0; n < SPECIAL_TASKS.note.maxPerMatch; n++) {
      e.step({ ...IDLE_INPUT, passNote: true });
      run(e, SPECIAL_TASKS.note.writeSec ?? 2);
      e.step({ ...IDLE_INPUT, passNote: true });
      expect(e.match.prankScore).toBe(SPECIAL_TASKS.note.score * (n + 1));
      if (n < SPECIAL_TASKS.note.maxPerMatch - 1) {
        // 冷却期内按 G 不该再开写（最后一次传完后次数用尽，不再有纸条提示）
        e.step({ ...IDLE_INPUT, passNote: true });
        run(e, 0.5);
        expect(e.specialTask?.hint).toContain('刚传过');
      }
      run(e, (SPECIAL_TASKS.note.cooldownSec ?? 8) + 0.5);
    }
    // 第 4 次：次数用完，不再有纸条提示
    e.step({ ...IDLE_INPUT, passNote: true });
    run(e, 3);
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.note.score * SPECIAL_TASKS.note.maxPerMatch);
    expect(e.specialTask).toBeNull();
  });

  it('没有合格队友时传不出去：纸条作废、不加分', () => {
    const e = team();
    for (const o of e.pranksters) {
      if (o.id !== e.activeStudent.id) o.posture = 'expelled';
    }
    e.step({ ...IDLE_INPUT, passNote: true });
    run(e, SPECIAL_TASKS.note.writeSec ?? 2);
    e.step({ ...IDLE_INPUT, passNote: true });
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'note_failed')).toBe(true);
    expect(evs.some((ev) => ev.type === 'note_passed')).toBe(false);
    expect(e.match.prankScore).toBe(0);
  });

  it('离开座位会作废纸条', () => {
    const e = team();
    e.step({ ...IDLE_INPUT, passNote: true });
    run(e, SPECIAL_TASKS.note.writeSec ?? 2);
    e.step({ ...IDLE_INPUT, toggleSit: true });
    expect(e.activeStudent.posture).toBe('walking');
    e.step({ ...IDLE_INPUT, passNote: true });
    expect(e.match.prankScore).toBe(0);
  });
});

describe('讲台粉笔盒调包', () => {
  it('站在讲台靠近黑板槽按住 E 3s：+220，且老师下一次粉笔哑火', () => {
    const e = solo();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: CHALK_BOX_SPOT.x, y: 0.25, z: 0.6 };
    run(e, SPECIAL_TASKS.chalk_swap.holdSec ?? 3, { interact: true });
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'chalk_swapped')).toBe(true);
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.chalk_swap.score);

    // 老师下一次粉笔：不出手，只发一条哑火事件
    e.spawnChalk({ x: 5, y: 1.4, z: 1 }, { x: 0, y: 0, z: 5 });
    expect(e.projectiles.active.some((p) => p.type === 'chalk')).toBe(false);
    expect(e.drainEvents().some((ev) => ev.type === 'chalk_dud')).toBe(true);
    // 再下一次恢复正常
    e.spawnChalk({ x: 5, y: 1.4, z: 1 }, { x: 0, y: 0, z: 5 });
    expect(e.projectiles.active.some((p) => p.type === 'chalk')).toBe(true);
  });

  it('离开交互点读条清零；每局只能调包一次', () => {
    const e = solo();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: CHALK_BOX_SPOT.x, y: 0.25, z: 0.6 };
    run(e, 1.5, { interact: true });
    s.position = { x: 1.0, y: 0, z: 6.0 };
    run(e, 0.2, { interact: true });
    expect(e.specialTask).toBeNull();
    s.position = { x: CHALK_BOX_SPOT.x, y: 0.25, z: 0.6 };
    run(e, SPECIAL_TASKS.chalk_swap.holdSec ?? 3, { interact: true });
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.chalk_swap.score);
    // 第二次：次数用完，再按也不涨分
    run(e, 5, { interact: true });
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.chalk_swap.score);
  });
});

describe('偷吃老师午饭', () => {
  it('站在办公桌旁按住 E 5s：+350', () => {
    const e = solo();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: LUNCH_SPOT.x, y: 0, z: 13.55 };
    expect(e.specialTask?.name).toBe(SPECIAL_TASKS.lunch.name);
    run(e, SPECIAL_TASKS.lunch.holdSec ?? 5, { interact: true });
    expect(e.drainEvents().some((ev) => ev.type === 'lunch_eaten')).toBe(true);
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.lunch.score);
    // 吃完就没了
    run(e, 6, { interact: true });
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.lunch.score);
  });

  it('在教室里按 E 不会触发（必须亲自去办公室）', () => {
    const e = solo();
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: 5.0, y: 0, z: 6.0 };
    expect(e.specialTask).toBeNull();
    run(e, 6, { interact: true });
    expect(e.match.prankScore).toBe(0);
  });
});
