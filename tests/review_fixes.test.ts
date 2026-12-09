import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { SOLO_CONFIG, TEAM_CONFIG } from '../src/core/headless';
import { ITEM_EFFECT, ITEM_SLOTS } from '../src/data/items';
import { CHALK_BOX_SPOT, LUNCH_SPOT } from '../src/data/maps';
import { SPECIAL_TASKS, TASKS } from '../src/data/tasks';

function run(e: GameEngine, seconds: number, input = IDLE_INPUT): void {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) e.step(input);
}

describe('Code Review 回归测试（P0 / P1 修复验证）', () => {
  it('P0-1: 匍匐姿态按住 E 可以正常完成桌底玩手机（phone）任务并得分', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 1 });
    const s = e.activeStudent;
    s.posture = 'crawling';
    s.position = { x: 2.0, y: 0, z: 4.0 };

    run(e, TASKS.phone.durationSec + 0.2, { ...IDLE_INPUT, interact: true });
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'task_done' && ev.taskId === 'phone')).toBe(true);
    expect(e.match.prankScore).toBe(TASKS.phone.score);
  });

  it('P0-2: 隐身喷雾在追击阶段同样生效，老师不再透视锁死或隔空扔粉笔', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: true, seed: 2 });
    const s = e.activeStudent;
    s.posture = 'walking';
    s.position = { x: 4.0, y: 0, z: 4.0 };
    e.teacher.position = { x: 4.0, y: 0, z: 2.0 };
    e.teacher.rotationY = Math.PI;
    e.teacher.stamina = 100;
    e.teacher.aiState = 'chase';
    e.teacher.targetId = s.id;
    s.suspicionLevel = 100;

    // 玩家使用隐身喷雾
    const spraySlot = ITEM_SLOTS.indexOf('invisible_spray');
    e.step({ ...IDLE_INPUT, useItem: spraySlot });
    expect(s.invisibleTimer).toBeGreaterThan(0);
    e.drainEvents();

    // 隐身期间老师不应扔出粉笔，且超过 4 秒失去视线后脱离 chase
    run(e, 4.5, IDLE_INPUT);
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'chalk_thrown')).toBe(false);
    expect(e.teacher.aiState).not.toBe('chase');
  });

  it('P0-3: Tab 切人不能绕过特殊任务的全局单局次数上限', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 3 });

    // 1) 粉笔盒调包：1 号做完后切 2 号不能再做
    const p0 = e.activeStudent;
    p0.posture = 'walking';
    p0.position = { x: CHALK_BOX_SPOT.x, y: 0.25, z: 0.6 };
    run(e, (SPECIAL_TASKS.chalk_swap.holdSec ?? 3) + 0.1, { ...IDLE_INPUT, interact: true });
    const afterSwap = e.match.prankScore;
    expect(afterSwap).toBe(SPECIAL_TASKS.chalk_swap.score);

    e.step({ ...IDLE_INPUT, switchNext: true });
    const p1 = e.activeStudent;
    expect(p1.id).not.toBe(p0.id);
    p1.posture = 'walking';
    p1.position = { x: CHALK_BOX_SPOT.x, y: 0.25, z: 0.6 };
    expect(e.specialTask).toBeNull();
    run(e, 4, { ...IDLE_INPUT, interact: true });
    expect(e.match.prankScore).toBe(afterSwap);

    // 2) 偷吃午饭：p1 吃完后切 p2 不能再吃
    p1.position = { x: LUNCH_SPOT.x, y: 0, z: 13.55 };
    run(e, (SPECIAL_TASKS.lunch.holdSec ?? 5) + 0.1, { ...IDLE_INPUT, interact: true });
    const afterLunch = e.match.prankScore;
    expect(afterLunch).toBe(afterSwap + SPECIAL_TASKS.lunch.score);

    e.step({ ...IDLE_INPUT, switchNext: true });
    const p2 = e.activeStudent;
    p2.posture = 'walking';
    p2.position = { x: LUNCH_SPOT.x, y: 0, z: 13.55 };
    expect(e.specialTask).toBeNull();
    run(e, 6, { ...IDLE_INPUT, interact: true });
    expect(e.match.prankScore).toBe(afterLunch);
  });

  it('P1-2: 粉笔盒哑火时只发 chalk_dud，不发 chalk_thrown 也不计入出手次数', () => {
    const e = new GameEngine({
      ...TEAM_CONFIG,
      playerRole: 'teacher',
      teacherAI: false,
      teammateAI: false,
      seed: 4,
    });
    e.swapChalkBox();
    e.drainEvents();

    const staminaBefore = e.teacher.stamina;
    e.step({ ...IDLE_INPUT, throwChalk: true });
    const evs1 = e.drainEvents();
    expect(evs1.some((ev) => ev.type === 'chalk_dud')).toBe(true);
    expect(evs1.some((ev) => ev.type === 'chalk_thrown')).toBe(false);
    expect(e.stats.chalkThrown).toBe(0);
    expect(e.teacher.stamina).toBeLessThan(staminaBefore);
    expect(e.teacher.chalkCooldown).toBeGreaterThan(0);

    // 等冷却结束后下一次投掷正常出手并计入 stats
    run(e, 3.2, IDLE_INPUT);
    e.drainEvents();
    e.step({ ...IDLE_INPUT, throwChalk: true });
    const evs2 = e.drainEvents();
    expect(evs2.some((ev) => ev.type === 'chalk_thrown')).toBe(true);
    expect(e.stats.chalkThrown).toBe(1);
  });

  it('P1-4: 老师被麻醉针定身睡眠期间不应响应声音进入 investigate', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: true, seed: 5 });
    e.teacher.aiState = 'scan';
    e.teacher.sleepTimer = 5;
    e.teacher.alertTargetPos = null;

    e.sound.emit(e.activeStudent.id, { x: 4, y: 0, z: 4 }, 12, 95, 'decoy', e.time);
    e.step(IDLE_INPUT);
    expect(e.teacher.aiState).toBe('scan');
    expect(e.teacher.alertTargetPos).toBeNull();
  });

  it('P1-5a: 闪光弹被实心隔墙遮挡时不能穿墙致盲老师', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 6 });
    // 老师在教室内 x=1.0, z=6.0；闪光弹落在走廊 x=-1.0, z=6.0，直线距离 2.0m <= flashRadius=6 但隔着实心隔墙
    e.teacher.position = { x: 1.0, y: 0, z: 6.0 };
    e.projectiles.spawn('flashbang', e.activeStudent.id, { x: -1.0, y: 0.2, z: 6.0 }, { x: 0, y: -5, z: 0 });

    run(e, 0.3, IDLE_INPUT);
    expect(e.teacher.blindTimer).toBe(0);
    expect(e.drainEvents().some((ev) => ev.type === 'teacher_blind')).toBe(false);
  });

  it('P1-5b: 高速麻醉针跨帧穿过老师身体时通过扫描线段准确命中（不隧穿）', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 7 });
    e.teacher.position = { x: 4.0, y: 0, z: 4.0 };
    // 放置在老师前方 0.6m 处（> dartHitRadius 0.45m），单帧速度 60 m/s（每帧 1.0m）会直接跨过老师中心
    e.projectiles.spawn('sleep_dart', e.activeStudent.id, { x: 4.0, y: 1.0, z: 3.4 }, { x: 0, y: 0, z: 60 });

    e.step(IDLE_INPUT);
    expect(e.teacher.sleepTimer).toBeCloseTo(ITEM_EFFECT.sleepSec, 5);
    expect(e.drainEvents().some((ev) => ev.type === 'teacher_sleep')).toBe(true);
  });

  it('P1-5a 反向：无遮挡时闪光弹仍应正常致盲老师（防止视线判定把正常用法一并挡掉）', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 8 });
    // 走廊内（x∈[-2.25,-0.25]）两点连线不穿任何碰撞盒：课桌只分布在教室 x≥1.0，办公室家具在 z≥12。
    // 水平距离 0.6m、3D 距离≈1.52m，均在 flashRadius=6 以内。
    e.teacher.position = { x: -1.25, y: 0, z: 6.0 };
    e.projectiles.spawn('flashbang', e.activeStudent.id, { x: -1.25, y: 0.2, z: 6.6 }, { x: 0, y: -5, z: 0 });

    run(e, 0.3, IDLE_INPUT);
    expect(e.teacher.blindTimer).toBeGreaterThan(0);
    expect(e.drainEvents().some((ev) => ev.type === 'teacher_blind')).toBe(true);
  });

  it('P1-5a 第三档：教室内隔一张课桌仍应致盲（课桌/书堆/家具不挡闪光，只有墙与关着的门挡）', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 10 });
    // 老师 x=0.5（左侧过道）→ 落点 x=2.0；z=4.4 落在第 1 行课桌 z∈[4.125,4.75] 内，
    // 连线穿过第 0 列课桌桌面 desk_top（x∈[1.0,1.75]、y∈[0.62,0.75]）。
    e.teacher.position = { x: 0.5, y: 0, z: 4.4 };
    e.projectiles.spawn('flashbang', e.activeStudent.id, { x: 2.0, y: 0.2, z: 4.4 }, { x: 0, y: -5, z: 0 });

    run(e, 0.3, IDLE_INPUT);
    expect(e.teacher.blindTimer).toBeGreaterThan(0);
    expect(e.drainEvents().some((ev) => ev.type === 'teacher_blind')).toBe(true);
  });
});
