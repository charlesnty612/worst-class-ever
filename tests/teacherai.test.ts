import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { isEscapeWindowOpen } from '../src/core/DetentionSystem';
import { buildVisibilityTarget } from '../src/core/Visibility';
import { HEARING, PACING, TEACHERS } from '../src/data/teachers';
import { SOLO_CONFIG } from '../src/core/headless';
import type { StudentEntity } from '../src/types/game';

/** 推进到老师真正站上讲台开始写板书。 */
function stepUntilWriting(engine: GameEngine, maxTicks = 600): void {
  for (let i = 0; i < maxTicks && !engine.teacher.isWritingBoard; i++) {
    engine.step(IDLE_INPUT);
  }
  if (!engine.teacher.isWritingBoard) throw new Error('老师一直没开始写板书');
}

describe('板书承诺期（方案 §4.1 状态图）', () => {
  it('普通声波（咬碎声 loudness 60）打不断板书', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, seed: 1 });
    engine.teacherAI!.forceState('write_board');
    stepUntilWriting(engine);
    expect(engine.teacher.aiState).toBe('write_board');

    engine.sound.emit(engine.activeStudent.id, engine.activeStudent.position, 5.5, 60, 'snack', engine.time);
    engine.step(IDLE_INPUT);
    expect(engine.teacher.aiState).toBe('write_board');
  });

  it('高分贝声源（开溜声 loudness 70）能打断板书', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, seed: 1 });
    engine.teacherAI!.forceState('write_board');
    stepUntilWriting(engine);

    engine.sound.emit(
      engine.activeStudent.id,
      engine.activeStudent.position,
      6,
      HEARING.boardInterruptLoudness,
      'detention_escape',
      engine.time,
    );
    engine.step(IDLE_INPUT);
    expect(engine.teacher.aiState).toBe('investigate');
  });

  it('死亡凝视（怀疑度 ≥60）打不断板书——方案里「视觉发现异常」只从讲台扫视分出', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, seed: 1 });
    engine.teacherAI!.forceState('write_board');
    stepUntilWriting(engine);

    for (let i = 0; i < 20; i++) {
      engine.activeStudent.suspicionLevel = 80;
      engine.step(IDLE_INPUT);
    }
    expect(engine.teacher.aiState).toBe('write_board');
  });

  it('怀疑度满格仍可打断板书进入追捕（板书不是免死金牌）', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, seed: 1 });
    const ai = engine.teacherAI!;
    ai.forceState('write_board');
    stepUntilWriting(engine);

    // 构造「板书承诺期内老师回头（回马枪）且学生站着被看见」的局面。
    // 直接调 perceive 而不是 step：step 里 perceive 是 10Hz 抽样，
    // 而 perceive 内部是「先衰减再判定」，静态把怀疑度设成 100 会被衰减到 98.8 永远够不到阈值。
    engine.teacher.rotationY = Math.PI;
    engine.teacher.isWritingBoard = false;
    engine.teacher.feintTurnTimer = 1;
    engine.activeStudent.posture = 'walking';

    let sawChase = false;
    for (let i = 0; i < 60; i++) {
      engine.activeStudent.suspicionLevel = 100;
      ai.perceive(0.1);
      if (engine.teacher.aiState === 'chase') sawChase = true;
    }
    expect(sawChase).toBe(true);
  });

  it('低响度声波（<30）一律忽略', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, seed: 1 });
    engine.teacherAI!.forceState('scan');
    engine.step(IDLE_INPUT);
    engine.sound.emit(engine.activeStudent.id, engine.activeStudent.position, 5.5, HEARING.ignoreBelow - 1, 'snack', engine.time);
    engine.step(IDLE_INPUT);
    expect(engine.teacher.aiState).toBe('scan');
  });
});

describe('回马枪', () => {
  it('板书写够 feintAfterSec 后突然回头，回完转入讲台扫视', () => {
    // 找一个首段板书就抽到回马枪的种子
    let engine: GameEngine | null = null;
    for (let seed = 1; seed <= 50 && !engine; seed++) {
      const e = new GameEngine({ ...SOLO_CONFIG, seed });
      e.teacherAI!.forceState('write_board');
      if (e.teacherAI!.stats.feintPlanned === 1) engine = e;
    }
    if (!engine) throw new Error('50 个种子里没有一段板书抽到回马枪');

    stepUntilWriting(engine);
    let sawLookBack = false;
    let stateAfterFeint = '';
    for (let i = 0; i < 600; i++) {
      engine.step(IDLE_INPUT);
      if (engine.teacher.feintTurnTimer > 0) {
        sawLookBack = true;
        expect(engine.teacher.isWritingBoard).toBe(false);
        expect(engine.teacher.rotationY).toBe(Math.PI);
      }
      if (sawLookBack && engine.teacher.aiState !== 'write_board') {
        stateAfterFeint = engine.teacher.aiState;
        break;
      }
    }
    expect(sawLookBack).toBe(true);
    expect(engine.teacherAI!.stats.feintFired).toBe(1);
    // 方案状态图：[写板书讲课] ──(回马枪)──► [讲台扫视]
    expect(stateAfterFeint).toBe('scan');
    expect(engine.teacher.feintTurnTimer).toBe(0);
  });

  it('回马枪概率只由难度档与 RNG 决定，与玩家行为无关', () => {
    const rate = (policySeedRunner: (seed: number) => { planned: number; starts: number }): number => {
      let planned = 0;
      let starts = 0;
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
        const r = policySeedRunner(seed);
        planned += r.planned;
        starts += r.starts;
      }
      return starts > 0 ? planned / starts : 0;
    };
    // 两个极端：学生全程一动不动 vs 全程在吃。回马枪比例都应落在难度档概率附近。
    const idle = rate((seed) => {
      const e = new GameEngine({ ...SOLO_CONFIG, seed });
      while (e.match.phase === 'playing' && e.time < 240) e.step(IDLE_INPUT);
      return { planned: e.teacherAI!.stats.feintPlanned, starts: e.teacherAI!.stats.boardStarts };
    });
    const eating = rate((seed) => {
      const e = new GameEngine({ ...SOLO_CONFIG, seed });
      while (e.match.phase === 'playing' && e.time < 240) e.step({ ...IDLE_INPUT, interact: true });
      return { planned: e.teacherAI!.stats.feintPlanned, starts: e.teacherAI!.stats.boardStarts };
    });
    const expected = TEACHERS.homeroom.feintProb;
    expect(idle).toBeGreaterThan(expected - 0.15);
    expect(idle).toBeLessThan(expected + 0.15);
    expect(eating).toBeGreaterThan(expected - 0.15);
    expect(eating).toBeLessThan(expected + 0.15);
    expect(Math.abs(idle - eating)).toBeLessThan(0.15);
  }, 60000);
});

describe('开溜窗口（方案 §3.2-4）', () => {
  it('条件是「处于 write_board 状态持续 ≥1s」，走回讲台的路上也算窗口', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, seed: 1 });
    const t = engine.teacher;

    t.aiState = 'write_board';
    t.stateTime = PACING.feintAfterSec - 1.5; // < 1s
    expect(isEscapeWindowOpen(t)).toBe(false);

    t.stateTime = 1.5;
    expect(isEscapeWindowOpen(t)).toBe(true);

    // 回马枪期间老师正盯着全班，窗口关闭
    t.feintTurnTimer = 0.5;
    expect(isEscapeWindowOpen(t)).toBe(false);
    t.feintTurnTimer = 0;
    expect(isEscapeWindowOpen(t)).toBe(true);

    for (const state of ['scan', 'patrol', 'investigate', 'chase', 'escort'] as const) {
      t.aiState = state;
      expect(isEscapeWindowOpen(t)).toBe(false);
    }
  });
});

describe('感知白名单（方案 §3.3.3）', () => {
  it('可见性采样点不含 activeTaskId / isPlayer / suspicionLevel', () => {
    const base: StudentEntity = {
      id: 'a',
      name: 'a',
      role: 'prankster',
      isPlayer: true,
      seatIndex: 13,
      position: { x: 2.875, y: 0, z: 5.95 },
      velocity: { x: 0, y: 0, z: 0 },
      rotationY: Math.PI,
      posture: 'seated',
      handRaised: true,
      isPretendingNote: false,
      isPeeking: false,
      activeTaskId: 'snack',
      taskProgress: 50,
      lastPrankEndTime: 0,
      suspicionLevel: 90,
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
    // 只改「作案状态 / 身份 / 怀疑度」这三个被禁读的字段
    const other: StudentEntity = { ...base, activeTaskId: null, isPlayer: false, suspicionLevel: 0, taskProgress: 0 };
    expect(buildVisibilityTarget(base)).toEqual(buildVisibilityTarget(other));
  });
});
