import { describe, expect, it } from 'vitest';
import { ITEM_EFFECT, ITEM_SLOTS, TEACHER_ITEM_SLOTS } from '../src/data/items';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { suspicionRate } from '../src/core/Visibility';
import { TEAM_CONFIG } from '../src/core/headless';

const DT = GameEngine.FIXED_DT;

function run(engine: GameEngine, seconds: number): void {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) engine.step({ ...IDLE_INPUT });
}

describe('学生新道具', () => {
  it('开局发 5 件学生道具、钳子要自己去办公室拿，槽位顺序固定', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1 });
    expect(ITEM_SLOTS).toHaveLength(6);
    expect(ITEM_SLOTS[5]).toBe('pliers');
    const s = e.activeStudent;
    for (const id of ITEM_SLOTS) {
      if (id === 'pliers') continue;
      expect(s.inventory[id]).toBeGreaterThan(0);
    }
    expect(s.inventory.pliers).toBeUndefined();
    expect(s.inventory.invisible_spray).toBe(1);
    expect(s.inventory.sleep_dart).toBe(1);
  });

  it('隐身喷雾：6 秒内老师与监控都看不见，到时自动失效', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1 });
    const s = e.activeStudent;
    const eye = { x: e.teacher.position.x, y: 1.9, z: e.teacher.position.z };
    // 站在教室中轴过道里：讲台上的老师一定看得见（射线走两列课桌之间的空隙）
    s.posture = 'walking';
    s.position = { x: 5.0, y: 0, z: 6.0 };
    const before = suspicionRate(s, eye, Math.PI, 105, 13, e.colliders, e.smokes);
    expect(before).toBeGreaterThan(0);

    const slot = ITEM_SLOTS.indexOf('invisible_spray');
    e.step({ ...IDLE_INPUT, useItem: slot });
    expect(s.invisibleTimer).toBeCloseTo(ITEM_EFFECT.invisSec, 1);
    expect(suspicionRate(s, eye, Math.PI, 105, 13, e.colliders, e.smokes)).toBe(0);
    // 隐身喷雾是原地生效，不该产生任何抛射物
    expect(e.projectiles.active).toHaveLength(0);

    run(e, ITEM_EFFECT.invisSec + 0.2);
    expect(s.invisibleTimer).toBe(0);
    expect(suspicionRate(s, eye, Math.PI, 105, 13, e.colliders, e.smokes)).toBeGreaterThan(0);
  });

  it('麻醉针：命中老师后定身 4 秒，AI 老师原地不动', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, seed: 5 });
    const t = e.teacher;
    // 从 1.5m 外朝老师平射
    e.projectiles.spawn('sleep_dart', 'stu_p0', { x: t.position.x, y: t.position.y + 1.2, z: t.position.z + 1.5 }, {
      x: 0,
      y: 0.2,
      z: -12,
    });
    run(e, 0.4);
    expect(t.sleepTimer).toBeGreaterThan(0);
    expect(e.drainEvents().some((ev) => ev.type === 'teacher_sleep')).toBe(true);
    const frozen = { x: t.position.x, z: t.position.z };
    run(e, ITEM_EFFECT.sleepSec - 0.6);
    expect(Math.hypot(t.position.x - frozen.x, t.position.z - frozen.z)).toBeLessThan(0.05);
    run(e, 1.0);
    expect(t.sleepTimer).toBe(0);
  });
});

describe('老师新道具（只给玩家老师）', () => {
  function teacherEngine(): GameEngine {
    return new GameEngine({
      playerRole: 'teacher',
      pranksterCount: 4,
      withNpcs: false,
      teammateAI: false,
      seed: 3,
    });
  }

  it('随机点名册：点 2 人，正在作案的当场呛咳暴露（怀疑度拉满 + 声波）', () => {
    const e = teacherEngine();
    for (const s of e.pranksters) s.activeTaskId = 'snack';
    e.step({ ...IDLE_INPUT, useItem: TEACHER_ITEM_SLOTS.indexOf('roll_call') });
    const ev = e.drainEvents().find((x) => x.type === 'roll_call');
    expect(ev).toBeDefined();
    if (!ev || ev.type !== 'roll_call') throw new Error('没有点名事件');
    expect(ev.studentIds).toHaveLength(ITEM_EFFECT.rollCallCount);
    expect(new Set(ev.studentIds).size).toBe(ITEM_EFFECT.rollCallCount);
    expect(ev.exposedIds).toHaveLength(ITEM_EFFECT.rollCallCount);
    for (const id of ev.exposedIds) {
      // 点名后本 tick 末尾监控系统会统一衰减一次（12/s × 1/60 ≈ 0.2）
      expect(e.findStudent(id)?.suspicionLevel).toBeGreaterThanOrEqual(99);
    }
    expect(e.sound.emittedCount).toBeGreaterThan(0);
    expect(e.teacher.rollCallCooldown).toBeGreaterThan(0);
    // 冷却中再按无效
    const before = e.stats.rollCalls;
    e.step({ ...IDLE_INPUT, useItem: TEACHER_ITEM_SLOTS.indexOf('roll_call') });
    expect(e.stats.rollCalls).toBe(before);
  });

  it('点名册不泄露身份：没人作案时一个都不暴露', () => {
    const e = teacherEngine();
    e.step({ ...IDLE_INPUT, useItem: TEACHER_ITEM_SLOTS.indexOf('roll_call') });
    const ev = e.drainEvents().find((x) => x.type === 'roll_call');
    if (!ev || ev.type !== 'roll_call') throw new Error('没有点名事件');
    expect(ev.studentIds).toHaveLength(ITEM_EFFECT.rollCallCount);
    expect(ev.exposedIds).toHaveLength(0);
  });

  it('声源雷达：3 秒内把声波记成 ping，过期自动清空', () => {
    const e = teacherEngine();
    e.step({ ...IDLE_INPUT, useItem: TEACHER_ITEM_SLOTS.indexOf('sound_radar') });
    expect(e.teacher.radarTimer).toBeGreaterThan(0);
    expect(e.drainEvents().some((ev) => ev.type === 'radar_on')).toBe(true);

    e.sound.emit('stu_p0', { x: 3, y: 0, z: 6 }, 5.5, 60, 'snack', e.time);
    e.step({ ...IDLE_INPUT });
    expect(e.radarPings.length).toBe(1);
    expect(e.radarPings[0].radius).toBeCloseTo(5.5, 5);

    run(e, ITEM_EFFECT.radarSec + 0.5);
    expect(e.radarPings.length).toBe(0);
    // 冷却中再按无效
    const before = e.stats.radars;
    e.step({ ...IDLE_INPUT, useItem: TEACHER_ITEM_SLOTS.indexOf('sound_radar') });
    expect(e.stats.radars).toBe(before);
  });

  it('学生模式下按道具键不会给 AI 老师发点名册（老师道具只给玩家老师）', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: true, teammateAI: false, seed: 2 });
    e.step({ ...IDLE_INPUT, useItem: 0 });
    expect(e.stats.rollCalls).toBe(0);
    expect(e.teacher.rollCallCooldown).toBe(0);
  });
});
