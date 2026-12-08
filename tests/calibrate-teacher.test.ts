import { describe, expect, it } from 'vitest';
import { TEAM_CONFIG, makeHumanTeacherPolicy, makeTeacherPolicy, runTeacherMatch, type TeacherMatchResult } from '../src/core/headless';
import { TEACHER_MODE } from '../src/data/teachers';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

function summarize(name: string, results: TeacherMatchResult[]): void {
  const studentWins = results.filter((r) => r.winner === 'prankster').length;
  const avgSec = results.reduce((n, r) => n + r.durationSec, 0) / results.length;
  console.log(
    '[teacher-calibration] ' + name +
      ' studentWins=' + studentWins + '/' + results.length +
      ' avgSec=' + avgSec.toFixed(0) +
      ' scores=' + results.map((r) => r.score).join(','),
  );
}

describe('标定：老师模式目标分独立于学生模式', () => {
  it('3000 分由完美与人类化老师替身共同夹定，双方都有胜场', () => {
    const perfect = SEEDS.map((seed) =>
      runTeacherMatch({ ...TEAM_CONFIG, seed }, makeTeacherPolicy()),
    );
    const human = SEEDS.map((seed) =>
      runTeacherMatch({ ...TEAM_CONFIG, seed }, makeHumanTeacherPolicy({ seed })),
    );
    summarize('perfect', perfect);
    summarize('human', human);

    for (const r of [...perfect, ...human]) {
      expect(r.targetScore).toBe(TEACHER_MODE.targetScore);
      expect(r.targetScore).not.toBe(6500);
      expect(r.stuckTotal, 'seed=' + r.seed + ' ' + r.stuckLog.join(' | ')).toBe(0);
    }

    // 完美视线、零反应延迟的替身必须仍有压制力。
    const perfectTeacherWins = perfect.filter((r) => r.winner === 'teacher').length;
    expect(perfectTeacherWins).toBeGreaterThanOrEqual(5);

    // 2026-12-08 验收补强：标题声称「双方都有胜场」，此前完美替身组只守卫老师胜场 >= 5，
    // 完美替身 8:0 全胜（学生零胜场）也会绿。补上学生侧下界，让标题有断言看守。
    const perfectStudentWins = perfect.filter((r) => r.winner === 'prankster').length;
    expect(perfectStudentWins, '完美替身把学生压成零胜场，平衡已崩').toBeGreaterThan(0);

    // 带 0.4~0.8s 反应、瞄准噪声与偶尔误抓的替身必须能打出两种结局。
    const humanStudentWins = human.filter((r) => r.winner === 'prankster').length;
    expect(humanStudentWins).toBeGreaterThan(0);
    expect(humanStudentWins).toBeLessThan(SEEDS.length);
    const humanAvgSec = human.reduce((n, r) => n + r.durationSec, 0) / human.length;
    expect(humanAvgSec).toBeGreaterThan(120);
    expect(humanAvgSec).toBeLessThanOrEqual(240.0001);
  }, 300000);
});
