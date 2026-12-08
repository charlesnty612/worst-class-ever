import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import { BOARD_DUTY, DETENTION, PACING } from '../src/data/teachers';

/**
 * 玩家老师 + 一名罚站中的 AI 捣蛋学生，其余队友退场（避免拍肩解救抢先干扰开溜观测）。
 */
function detainedEngine() {
  const engine = new GameEngine({ ...TEAM_CONFIG, playerRole: 'teacher', seed: 1 });
  const target = engine.pranksters[0];
  for (const o of engine.pranksters) if (o.id !== target.id) o.posture = 'expelled';
  target.posture = 'stunned';
  target.stunTimer = 2.5;
  target.position = { x: 5.0, y: 0, z: 11.0 };
  engine.teacher.position = { x: 5.0, y: 0, z: 10.6 };
  engine.step({ ...IDLE_INPUT, arrest: true });
  const zone = engine.detentionZoneOf(target);
  engine.teacher.position = { x: zone.x, y: 0, z: zone.z };
  engine.step(IDLE_INPUT);
  expect(target.posture).toBe('detention');
  return { engine, target };
}

/** 老师站上讲台面向黑板连续写 sec 秒板书，返回开溜观测结果。 */
function writeBoardFor(engine: GameEngine, sec: number) {
  let escapes = 0;
  let maxProgress = 0;
  const target = engine.pranksters[0];
  engine.teacher.position = { x: PACING.podiumSpot.x, y: 0, z: PACING.podiumSpot.z };
  const ticks = Math.round(sec * 60);
  for (let i = 0; i < ticks; i++) {
    engine.step({ ...IDLE_INPUT, yaw: 0, writeBoard: true });
    maxProgress = Math.max(maxProgress, target.escapeProgress);
    for (const ev of engine.drainEvents()) {
      if (ev.type === 'escape') escapes += 1;
    }
  }
  return { escapes, posture: target.posture, maxProgress };
}

describe('玩家老师模式：开溜窗口', () => {
  it('连续板书足够久时，AI 罚站学生确实能开溜（链路守卫）', () => {
    const { engine } = detainedEngine();
    const r = writeBoardFor(engine, 7);
    expect(r.escapes).toBe(1);
    expect(r.posture).not.toBe('detention');
    // 开溜成功后 escapeProgress 会被清零，所以看观测到的峰值而不是结束值；
    // 峰值在成功那一 tick 之前采样，浮点累积会让它略小于 1（实测 0.9999999999999977）。
    expect(r.maxProgress).toBeGreaterThan(0.99);
  });

  it('只写完一段 4s 板书时开溜进度封顶 <1，开溜在数学上不可能', () => {
    // 这是当前设计事实，不是恒成立的不变量：
    // 窗口要连续板书 >= escapeRequiresBoardSec(1s) 才开，而一段板书只有 BOARD_DUTY.writeSec(4s)，
    // 开溜读条又要 escapeHoldSec(4s) => 窗口只剩 3s，进度封顶 3/4 = 0.75，窗口一关即 2 倍速衰减。
    // 若后续决定放宽板书时长或缩短读条，本条会红并提醒同步重跑老师模式标定。
    expect(DETENTION.escapeRequiresBoardSec + DETENTION.escapeHoldSec).toBeGreaterThan(BOARD_DUTY.writeSec);

    const { engine } = detainedEngine();
    const r = writeBoardFor(engine, BOARD_DUTY.writeSec);
    expect(r.escapes).toBe(0);
    expect(r.maxProgress).toBeLessThan(1);
    expect(r.maxProgress).toBeGreaterThan(0.6);
  });
});

/**
 * D31 裁决的看守测试（2026-12-09）：开溜机制对玩家**可达**，不是数学死锁。
 * 玩家板书没有硬上限 —— writing = input.writeBoard && onPodium && facingBoard，可一直按住 R。
 * 阈值 = escapeRequiresBoardSec(1s) + escapeHoldSec(4s) = 连续板书 5s。
 */
describe('玩家老师模式：开溜窗口可达性（D31 裁决看守）', () => {
  it('连续板书 5.5s 时 AI 罚站学生开溜成功（阈值 5s，留 0.5s 余量）', () => {
    const { engine } = detainedEngine();
    const r = writeBoardFor(engine, 5.5);
    expect(r.escapes).toBe(1);
    expect(r.posture).not.toBe('detention');
  });

  it('连续板书 4.5s 时仍放不走：阈值未到，进度封顶 <1', () => {
    const { engine } = detainedEngine();
    const r = writeBoardFor(engine, 4.5);
    expect(r.escapes).toBe(0);
    expect(r.maxProgress).toBeLessThan(1);
    expect(r.maxProgress).toBeGreaterThan(0.8);
  });
});
