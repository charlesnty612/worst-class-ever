import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';

describe('固定步长与边沿输入', () => {
  it('144Hz 下落在「0 tick 帧」的按键不会丢', () => {
    const engine = new GameEngine({ teacherAI: false });
    // 站到过道里再测（座位上按 C 会直接进匍匐，这里要验证的是「不丢」而不是姿态本身）
    expect(engine.activeStudent.posture).toBe('seated');

    // 144Hz：每帧 dt = 1/144 ≈ 0.00694 < FIXED_DT(1/60)，前两帧推进 0 个 tick
    engine.advance(1 / 144, { ...IDLE_INPUT, toggleCrawl: true });
    expect(engine.activeStudent.posture).toBe('seated'); // 这一帧确实没推进
    engine.advance(1 / 144, IDLE_INPUT);
    engine.advance(1 / 144, IDLE_INPUT);
    // 第三帧累计 0.0208 >= 1/60，推进 1 个 tick —— 暂存的按键必须在这里生效
    expect(engine.activeStudent.posture).toBe('crawling');
  });

  it('一次按键只触发一次（不会因为一帧多个 tick 而重复）', () => {
    const engine = new GameEngine({ teacherAI: false });
    // dt 很大 → 一帧推进多个 tick
    engine.advance(0.05, { ...IDLE_INPUT, toggleCrawl: true });
    expect(engine.activeStudent.posture).toBe('crawling');
    // 若边沿输入被重复应用，会立刻又切回 seated
    expect(engine.activeStudent.posture).toBe('crawling');
  });

  it('单帧 dt 被钳制在 0.05s（切后台回来不会瞬移）', () => {
    const engine = new GameEngine({ teacherAI: false });
    engine.advance(5, IDLE_INPUT);
    // 5 秒的 dt 只能推进 0.05s = 3 个 tick
    expect(engine.time).toBeLessThanOrEqual(0.05 + 1e-6);
  });

  it('144Hz 的 0 tick 帧也不会吞掉老师粉笔单击', () => {
    const engine = new GameEngine({ playerRole: 'teacher', teammateAI: false });
    engine.advance(1 / 144, { ...IDLE_INPUT, throwChalk: true });
    expect(engine.teacher.stamina).toBe(100);
    engine.advance(1 / 144, IDLE_INPUT);
    engine.advance(1 / 144, IDLE_INPUT);
    expect(engine.teacher.stamina).toBe(82);
    expect(engine.drainEvents().filter((e) => e.type === 'chalk_thrown')).toHaveLength(1);
  });

  it('一帧多个 tick 时逮捕只消费一次，不会随后误抓旁边 NPC', () => {
    const engine = new GameEngine({ playerRole: 'teacher', withNpcs: true, teammateAI: false });
    const s = engine.pranksters[0];
    const npc = engine.students.find((o) => o.role === 'npc');
    if (!npc) throw new Error('缺少 NPC 测试目标');
    engine.teacher.position = { x: 5, y: 0, z: 10.6 };
    s.position = { x: 5, y: 0, z: 11 };
    s.posture = 'stunned';
    s.stunTimer = 2.5;
    npc.position = { x: 5, y: 0, z: 11 };

    engine.advance(0.05, { ...IDLE_INPUT, arrest: true });
    const events = engine.drainEvents();
    expect(events.filter((e) => e.type === 'arrest')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'misjudge')).toHaveLength(0);
    expect(s.posture).toBe('escort');
  });
});
