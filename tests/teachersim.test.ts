import { describe, expect, it } from 'vitest';
import { TEAM_CONFIG, makeHumanTeacherPolicy, runTeacherMatch } from '../src/core/headless';

// 与 calibrate-teacher.test.ts 的 1~8 错开，避免用同一批种子既标定又验收。
const SEEDS = [11, 12, 13, 14, 15, 16, 17, 18];

describe('Slice 3 DoD：老师模式无头仿真', () => {
  it('AI 作案但不全知、零卡死、烟雾有节制、每局胜负可分', () => {
    let backStarts = 0;
    let backDone = 0;
    let escapes = 0;
    let rescues = 0;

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
          ' chalk=' + r.chalkHits + '/' + r.chalkThrown +
          ' misjudge=' + r.misjudges +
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
    }

    expect(backStarts).toBeGreaterThan(0);
    expect(backDone).toBeGreaterThan(0);
    expect(backDone).toBeLessThan(backStarts);
    expect(escapes + rescues).toBeGreaterThan(0);
  }, 300000);
});
