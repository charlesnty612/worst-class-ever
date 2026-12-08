import { describe, expect, it } from 'vitest';
import { TEAM_CONFIG, makeHumanTeacherPolicy, runTeacherMatch } from '../src/core/headless';

// 与 calibrate-teacher.test.ts 的 1~8 错开，避免用同一批种子既标定又验收。
// 2026-12-08 验收扩样：11~18（8 局）→ 11~42（32 局）。
// 依据：8 局里学生 7 胜的 Wilson 95% 区间约 53%~98%，宽到无法判断平衡是否稳定。
const SEEDS = Array.from({ length: 32 }, (_, i) => 11 + i);

describe('Slice 3 DoD：老师模式无头仿真', () => {
  it('AI 作案但不全知、零卡死、烟雾有节制、胜负不一边倒', () => {
    let backStarts = 0;
    let backDone = 0;
    let escapes = 0;
    let rescues = 0;
    let studentWins = 0;
    let totalSec = 0;
    let boardSessions = 0;
    const itemUses: Record<string, number> = {};

    for (const seed of SEEDS) {
      const r = runTeacherMatch({ ...TEAM_CONFIG, seed }, makeHumanTeacherPolicy({ seed }));
      console.log(
        '[slice3] seed=' + seed +
          ' winner=' + r.winner +
          ' t=' + r.durationSec.toFixed(0) +
          ' score=' + r.score + '/' + r.targetScore +
          ' arrests=' + r.arrests +
          ' escapes=' + r.escapes +
          ' rescues=' + r.rescues +
          ' expelled=' + r.expelledCount +
          ' chalk=' + r.chalkHits + '/' + r.chalkThrown +
          ' misjudge=' + r.misjudges +
          ' board=' + r.boardSessions + ' overdue=' + r.boardOverdue +
          ' smokes=' + r.smokes + '(early=' + r.smokesFirstMinute + ',cam=' + r.cameraSmokes + ')' +
          ' starts=' + r.prankStarts +
          ' back=' + r.prankDoneBackTurned + '/' + r.prankStartsBackTurned +
          ' stuck=' + r.stuckTotal +
          ' reason=' + r.endReason,
      );

      expect(r.winner === 'teacher' || r.winner === 'prankster').toBe(true);
      expect(r.endReason.length).toBeGreaterThan(0);
      expect(r.durationSec).toBeGreaterThan(0);
      expect(r.durationSec).toBeLessThanOrEqual(240.0001);
      expect(r.prankStarts).toBeGreaterThan(0);
      expect(r.stuckTotal, 'seed=' + seed + ' ' + r.stuckLog.join(' | ')).toBe(0);
      expect(r.cameraSmokes).toBeLessThanOrEqual(4);
      expect(r.cameraSmokesFirstMinute).toBeLessThanOrEqual(4);

      backStarts += r.prankStartsBackTurned;
      backDone += r.prankDoneBackTurned;
      escapes += r.escapes;
      rescues += r.rescues;
      boardSessions += r.boardSessions;
      for (const [k, v] of Object.entries(r.itemUses)) itemUses[k] = (itemUses[k] ?? 0) + v;
      totalSec += r.durationSec;
      if (r.winner === 'prankster') studentWins += 1;
    }

    const teacherWins = SEEDS.length - studentWins;
    console.log(
      '[slice3-summary] n=' + SEEDS.length +
        ' studentWins=' + studentWins +
        ' teacherWins=' + teacherWins +
        ' avgSec=' + (totalSec / SEEDS.length).toFixed(0) +
        ' backDone=' + backDone + '/' + backStarts +
        ' escapes=' + escapes +
        ' rescues=' + rescues +
        ' boardSessions=' + boardSessions +
        ' itemUses=' + JSON.stringify(itemUses),
    );

    expect(backStarts).toBeGreaterThan(0);
    expect(backDone).toBeGreaterThan(0);
    expect(backDone).toBeLessThan(backStarts);
    expect(escapes + rescues).toBeGreaterThan(0);

    // 2026-12-08 验收补强：此前只断言 winner 属于两者之一（恒真），
    // 平衡崩成 32:0 一边倒也会绿。固定种子结果确定，故阈值按 32 局样本量给定：
    // 任一侧胜率低于 25% 视为一边倒（当前实测学生 21 胜 / 老师 11 胜）。
    expect(studentWins, '学生胜场过少：老师模式一边倒').toBeGreaterThanOrEqual(8);
    expect(studentWins, '学生胜场过多：老师模式一边倒').toBeLessThanOrEqual(24);
  }, 900000);
});
