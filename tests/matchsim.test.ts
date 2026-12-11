import { describe, expect, it } from 'vitest';
import { MISCHIEF_MUSIC } from '../src/data/music';
import {
  SOLO_CONFIG,
  TEAM_CONFIG,
  escapeePolicy,
  greedyPolicy,
  passivePolicy,
  recklessPolicy,
  rescuerPolicy,
  runMatch,
  sloppyPolicy,
} from '../src/core/headless';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
// 2026-12-09 扩样（D51）：躺平上限 6280 距目标 6500 仅 220 分，8 种子样本太薄；
// 扩到 32 种子实测躺平 0/32 过线（max=6280），固化为永久回归门。
// 2026-12-11 口径变更：捣蛋音乐（开局 100 秒后每秒 +25，仅学生模式）上线，躺平也能过线；
// 这条门随之改成「躺平靠音乐加成过线」，目标分不动（用户裁决：接受躺平可赢）。
const PASSIVE_SEEDS = Array.from({ length: 32 }, (_, i) => i + 1);
const TARGET = 6500;

describe('单人局回归基线（Slice 1 语义）', () => {
  it('每一局都在 240 秒内跑完并分出胜负（4 种策略 × 8 个种子）', () => {
    for (const policy of [greedyPolicy, escapeePolicy, recklessPolicy, passivePolicy]) {
      for (const seed of SEEDS) {
        const r = runMatch({ ...SOLO_CONFIG, seed }, policy);
        expect(r.winner === 'teacher' || r.winner === 'prankster').toBe(true);
        expect(r.endReason.length).toBeGreaterThan(0);
        expect(r.durationSec).toBeLessThanOrEqual(240.0001);
        expect(r.durationSec).toBeGreaterThan(0);
      }
    }
  }, 120000);

  it('躺平玩家靠捣蛋音乐也能赢：只在音乐响起（100 秒）之后才可能达标', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ ...SOLO_CONFIG, seed }, passivePolicy);
      // 单人局目标 2400、玩家全程挂机：分数全部来自音乐加成（约 195s 达标）
      expect(r.winner).toBe('prankster');
      expect(r.score).toBeGreaterThanOrEqual(r.targetScore);
      expect(r.endReason).toContain('达标');
      expect(r.durationSec).toBeGreaterThanOrEqual(MISCHIEF_MUSIC.startSec);
    }
  }, 120000);

  it('莽夫玩家被抓退场（抓捕→押送→罚站→退场）', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ ...SOLO_CONFIG, seed }, recklessPolicy);
      expect(r.winner).toBe('teacher');
      expect(r.pranksters[0].posture).toBe('expelled');
      expect(r.arrests).toBeGreaterThan(0);
      expect(r.chalkHits).toBeGreaterThan(0);
      expect(r.endReason).toContain('退场');
    }
  }, 120000);

  it('先莽后改玩家走通「抓捕→罚站→开溜→回座位」', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ ...SOLO_CONFIG, seed }, escapeePolicy);
      expect(r.arrests).toBeGreaterThanOrEqual(1);
      expect(r.escapes).toBeGreaterThanOrEqual(1);
      expect(r.pranksters[0].posture).not.toBe('expelled');
      expect(r.score).toBeGreaterThan(0);
    }
  }, 120000);

  it('防死锁：240 秒内老师必须多次回讲台并真正背身写板书', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ ...SOLO_CONFIG, seed }, greedyPolicy);
      expect(r.boardSessions).toBeGreaterThanOrEqual(6);
      expect(r.boardWritingSeconds).toBeGreaterThan(20);
      expect(r.teacherStateSeconds['scan'] ?? 0).toBeGreaterThan(0);
      expect(r.teacherStateSeconds['investigate'] ?? 0).toBeGreaterThan(0);
    }
  }, 120000);

  it('回马枪必须真的触发过（否则「严厉班主任」档的招牌机制是死代码）', () => {
    let fired = 0;
    for (const seed of SEEDS) {
      const r = runMatch({ ...SOLO_CONFIG, seed }, passivePolicy);
      fired += r.feintFired;
    }
    expect(fired).toBeGreaterThan(0);
  }, 120000);
});

describe('Slice 2 DoD：4 人团队局无头仿真', () => {
  it('每一局都在 240 秒内跑完并分出胜负（6 种策略 × 8 个种子）', () => {
    const policies = [
      greedyPolicy,
      sloppyPolicy,
      escapeePolicy,
      recklessPolicy,
      passivePolicy,
      rescuerPolicy,
    ];
    for (const policy of policies) {
      for (const seed of SEEDS) {
        const r = runMatch({ ...TEAM_CONFIG, seed }, policy);
        expect(r.winner === 'teacher' || r.winner === 'prankster').toBe(true);
        expect(r.durationSec).toBeLessThanOrEqual(240.0001);
      }
    }
  }, 300000);

  it('回归门：AI 队友零卡死（连续 2s 位移 < 0.05m 且仍在尝试移动）', () => {
    for (const policy of [greedyPolicy, sloppyPolicy, rescuerPolicy, escapeePolicy]) {
      for (const seed of SEEDS) {
        const r = runMatch({ ...TEAM_CONFIG, seed }, policy);
        expect(r.stuckTotal, r.stuckLog.join(' | ')).toBe(0);
      }
    }
  }, 300000);

  it('玩家躺平也能赢：捣蛋音乐加成让 3 名 AI 队友带得动 · 32 种子扩样门（D51 改口径）', () => {
    let wins = 0;
    for (const seed of PASSIVE_SEEDS) {
      const r = runMatch({ ...TEAM_CONFIG, seed }, passivePolicy);
      if (r.winner === 'prankster') wins++;
      // 音乐响起之前不可能达标
      expect(r.durationSec).toBeGreaterThanOrEqual(MISCHIEF_MUSIC.startSec);
    }
    console.log('[slice2] 躺平 32 种子过线 ' + wins + '/32');
    expect(wins).toBe(PASSIVE_SEEDS.length);
  }, 300000);

  it('莽夫玩家必输（抓捕→罚站→退场）', () => {
    for (const seed of SEEDS) {
      const r = runMatch({ ...TEAM_CONFIG, seed }, recklessPolicy);
      expect(r.winner).toBe('teacher');
      expect(r.arrests).toBeGreaterThan(0);
    }
  }, 300000);

  it('救人策略走通「Tab 切人 → 拍肩解救 → 控制权切回被救者」', () => {
    let switches = 0;
    let rescues = 0;
    for (const seed of SEEDS) {
      const r = runMatch({ ...TEAM_CONFIG, seed }, rescuerPolicy);
      switches += r.switches;
      rescues += r.rescues;
    }
    console.log('[slice2] 救人链路 switches=' + switches + ' rescues=' + rescues);
    expect(switches).toBeGreaterThan(0);
    expect(rescues).toBeGreaterThan(0);
  }, 300000);

  it('三件学生道具在仿真里都真的被用过（不是死代码）', () => {
    let items = 0;
    let smokes = 0;
    for (const seed of SEEDS) {
      const r = runMatch({ ...TEAM_CONFIG, seed }, greedyPolicy);
      items += r.itemsUsed;
      smokes += r.smokes;
    }
    console.log('[slice2] 道具 items=' + items + ' smokes=' + smokes);
    expect(items).toBeGreaterThan(0);
    expect(smokes).toBeGreaterThan(0);
  }, 300000);

  it('标定：捣蛋音乐加成后躺平也能过线，不谨慎玩家仍有充足余量', () => {
    const measure = (policy: typeof greedyPolicy): number[] => {
      const out: number[] = [];
      for (const seed of SEEDS) {
        // 用不可达目标分跑满 240s，量出真实上限（达标瞬间对局就结束，量不出上限）
        out.push(runMatch({ ...TEAM_CONFIG, seed, targetScore: 999999 }, policy).score);
      }
      return out;
    };
    const passive = measure(passivePolicy);
    const sloppy = measure(sloppyPolicy);
    const cautious = measure(greedyPolicy);
    console.log(
      '[calibration] 躺平 ' + passive.join(',') + ' | 谨慎 ' + cautious.join(',') + ' | 不谨慎 ' + sloppy.join(','),
    );
    // 捣蛋音乐加成（100 秒后每秒 +25）之后，躺平（只靠队友）也够得着目标分
    expect(Math.min(...passive)).toBeGreaterThanOrEqual(TARGET);
    // 会玩的玩家有充足余量
    expect(Math.min(...sloppy)).toBeGreaterThan(TARGET * 1.3);
    // 过度谨慎会被惩罚，但多数局仍能赢
    const cautiousWins = cautious.filter((s) => s >= TARGET).length;
    expect(cautiousWins).toBeGreaterThanOrEqual(SEEDS.length / 2);
  }, 300000);
});
