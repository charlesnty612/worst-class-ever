import { describe, expect, it } from 'vitest';
import { escapeePolicy, greedyPolicy, passivePolicy, recklessPolicy, runMatch } from '../src/core/headless';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const ALL_POLICIES = [
  ['greedy', greedyPolicy],
  ['escapee', escapeePolicy],
  ['reckless', recklessPolicy],
  ['passive', passivePolicy],
] as const;

describe('Slice 1 DoD：无头整局仿真', () => {
  it('每一局都在 240 秒内跑完并分出胜负（4 种策略 × 8 个种子）', () => {
    for (const [, policy] of ALL_POLICIES) {
      for (const seed of SEEDS) {
        const r = runMatch({ seed }, policy);
        expect(r.winner === 'teacher' || r.winner === 'prankster').toBe(true);
        expect(r.endReason.length).toBeGreaterThan(0);
        expect(r.durationSec).toBeLessThanOrEqual(240.0001);
        expect(r.durationSec).toBeGreaterThan(0);
      }
    }
  }, 60000);

  it('躺平玩家必然输（未达标老师获胜）', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ seed }, passivePolicy);
      expect(r.winner).toBe('teacher');
      expect(r.score).toBe(0);
      expect(r.endReason).toContain('未达标');
    }
  }, 60000);

  it('莽夫玩家被抓退场（抓捕→押送→罚站→退场）', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ seed }, recklessPolicy);
      expect(r.winner).toBe('teacher');
      expect(r.expelled).toBe(true);
      expect(r.caughtCount).toBeGreaterThan(0);
      expect(r.chalkHits).toBeGreaterThan(0);
      expect(r.endReason).toContain('退场');
    }
  }, 60000);

  it('先莽后改玩家走通「抓捕→罚站→开溜→回座位」（greedy/reckless 都覆盖不到这条）', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ seed }, escapeePolicy);
      expect(r.caughtCount).toBeGreaterThanOrEqual(1);
      expect(r.escapes).toBeGreaterThanOrEqual(1);
      expect(r.expelled).toBe(false);
      expect(r.score).toBeGreaterThan(0);
    }
  }, 60000);

  it('防死锁：240 秒内老师必须多次回讲台并真正背身写板书', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ seed }, greedyPolicy);
      expect(r.boardSessions).toBeGreaterThanOrEqual(6);
      // 真正背身书写的秒数（不含走回讲台的路程）
      expect(r.boardWritingSeconds).toBeGreaterThan(20);
      expect(r.teacherStateSeconds['scan'] ?? 0).toBeGreaterThan(0);
      expect(r.teacherStateSeconds['investigate'] ?? 0).toBeGreaterThan(0);
    }
  }, 60000);

  it('回马枪必须真的触发过（否则「严厉班主任」档的招牌机制是死代码）', () => {
    let fired = 0;
    for (const seed of SEEDS) {
      const r = runMatch({ seed }, passivePolicy);
      fired += r.feintFired;
    }
    expect(fired).toBeGreaterThan(0);
  }, 60000);

  it('数值标定：稳健玩家赢下多数局', () => {
    let wins = 0;
    const lines: string[] = [];
    for (const seed of SEEDS) {
      const r = runMatch({ seed }, greedyPolicy);
      if (r.winner === 'prankster') wins++;
      lines.push('seed=' + seed + ' winner=' + r.winner + ' score=' + r.score + '/' + r.targetScore + ' t=' + r.durationSec.toFixed(1));
    }
    console.log('[calibration] greedy\n' + lines.join('\n'));
    expect(wins).toBeGreaterThanOrEqual(SEEDS.length / 2);
  }, 60000);

  it('标定依据：目标分必须明显低于稳健玩家的得分上限（否则等于要求零失误）', () => {
    // 用不可达目标分跑满 240s，量出真实上限。
    // （达标瞬间对局就结束，所以默认目标分下的终局分恒等于目标分，量不出上限。）
    let minCeiling = Infinity;
    const scores: number[] = [];
    for (const seed of SEEDS) {
      const r = runMatch({ seed, targetScore: 999999 }, greedyPolicy);
      minCeiling = Math.min(minCeiling, r.score);
      scores.push(r.score);
    }
    console.log('[calibration] greedy 240s 上限 min=' + minCeiling + ' scores=' + scores.join(','));
    // 目标分 2400 至少要比上限低 20%，给「被抓一次」留余量
    expect(minCeiling).toBeGreaterThan(2400 * 1.2);
  }, 60000);
});
