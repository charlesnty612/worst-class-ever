import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { TEAM_CONFIG, runMatch, runTeacherMatch, greedyPolicy, makeTeacherPolicy, makeHumanTeacherPolicy, type MatchResult, type Policy, type TeacherMatchResult } from '../src/core/headless';
import { HEARING } from '../src/data/teachers';
import type { SkinId } from '../src/data/characters';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const SKINS: SkinId[] = ['baby', 'doubao', 'fish'];

function summarizeStudent(name: string, rows: MatchResult[]) {
  const wins = rows.filter((r) => r.winner === 'prankster').length;
  const avgSec = rows.reduce((n, r) => n + r.durationSec, 0) / rows.length;
  const avgScore = rows.reduce((n, r) => n + r.score, 0) / rows.length;
  const stuck = rows.reduce((n, r) => n + r.stuckTotal, 0);
  console.log(
    '[calib-student] ' + name +
      ' prankWins=' + wins + '/' + rows.length +
      ' avgSec=' + avgSec.toFixed(0) +
      ' avgScore=' + avgScore.toFixed(0) +
      ' stuck=' + stuck +
      ' scores=' + rows.map((r) => r.score).join(',') +
      ' winners=' + rows.map((r) => (r.winner === 'prankster' ? 'P' : 'T')).join(''),
  );
  return { wins, avgSec, avgScore, stuck };
}
function summarizeTeacher(name: string, rows: TeacherMatchResult[], chalkThrown = 0, chalkHits = 0) {
  const tw = rows.filter((r) => r.winner === 'teacher').length;
  const sw = rows.length - tw;
  const avgSec = rows.reduce((n, r) => n + r.durationSec, 0) / rows.length;
  const avgScore = rows.reduce((n, r) => n + r.score, 0) / rows.length;
  const stuck = rows.reduce((n, r) => n + r.stuckTotal, 0);
  const esc = rows.reduce((n, r) => n + r.escapes, 0);
  const resc = rows.reduce((n, r) => n + r.rescues, 0);
  console.log(
    '[calib-teacher] ' + name +
      ' teacherWins=' + tw + ' studentWins=' + sw + ' /' + rows.length +
      ' avgSec=' + avgSec.toFixed(0) +
      ' avgScore=' + avgScore.toFixed(0) +
      ' stuck=' + stuck + ' escapes=' + esc + ' rescues=' + resc +
      ' chalkThrown=' + chalkThrown + ' chalkHits=' + chalkHits +
      ' scores=' + rows.map((r) => r.score).join(','),
  );
  return { tw, sw, avgSec, avgScore, stuck, esc, resc };
}

/** H1/H4 探针：板书期偷吃窗口。AI 老师写板书且 isWritingBoard 时，统计玩家偷吃完成事件。 */
function boardSnackProbe(skin?: SkinId, policy: Policy = greedyPolicy): { starts: number; done: number } {
  let starts = 0;
  let done = 0;
  for (const seed of SEEDS) {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: true, seed, studentSkin: skin });
    let prevTask: string | null = null;
    while (e.match.phase === 'playing') {
      const input = policy(e);
      e.step(input);
      const s = e.activeStudent;
      const cur = s.activeTaskId;
      const writing = e.teacher.isWritingBoard;
      if (prevTask === null && cur === 'snack' && writing) starts++;
      prevTask = cur;
      for (const ev of e.drainEvents()) {
        if (ev.type === 'task_done' && ev.studentId === s.id && writing) done++;
      }
    }
  }
  return { starts, done };
}

/**
 * 标定专用豆包学生替身：叠在 greedy 之上，仅在合法时机按 X。
 * 合法 = 承载者在场、自由姿态、冷却为 0、有罚站队友；且老师未在排查/追赶/押送、
 * 未朝向施法者、体力充足，避免替身把“主动调用”演成自曝。
 * 调用后的有效性由 skin_comfort 事件计数验证，不假设输入必然生效。
 */
function doubaoComfortPolicy(base: Policy = greedyPolicy): Policy {
  return (engine) => {
    const input = { ...base(engine) };
    const s = engine.activeStudent;
    const ability = engine.skinAbility;
    const teacherBusy = ['investigate', 'chase', 'escort'].includes(engine.teacher.aiState);
    const teacherFacing = !engine.teacher.isWritingBoard && Math.cos(s.rotationY - engine.teacher.rotationY) >= 0.5;
    if (
      engine.studentSkin === 'doubao' &&
      ability.available && ability.hasTarget && ability.cooldown <= 0 &&
      s.id === 'stu_p0' &&
      ['seated', 'walking', 'crawling'].includes(s.posture) &&
      !teacherBusy && !teacherFacing &&
      engine.teacher.stamina >= 80
    ) {
      input.useSkin = true;
    }
    return input;
  };
}

/**
 * 标定专用豆包老师替身：叠在 perfect/human 决策之上，仅在目标学生正在作案、
 * 点名冷却为 0 且体力充足时使用槽位 0（roll_call）。真正的 3 人/25s/-15 体力
 * 仍由引擎按 teacherSkin 解析；产品 AI 不修改。
 */
function doubaoRollCallPolicy(base: Policy): Policy {
  return (engine) => {
    const input = { ...base(engine) };
    const t = engine.teacher;
    const activePrank = engine.pranksters.some((s) => s.activeTaskId !== null);
    if (engine.teacherSkin === 'doubao' && t.rollCallCooldown <= 0 && t.stamina >= 70 && activePrank) {
      input.useItem = 0;
    }
    return input;
  };
}

/** 学生标定统一运行器：记录哄人有效次数，证明 S2 被替身真实行使。 */
function runStudentCalib(config: Parameters<typeof runMatch>[0], policy: Policy) {
  const engine = new GameEngine({ ...TEAM_CONFIG, ...config });
  let comfortUses = 0;
  let arrests = 0;
  let escapes = 0;
  let rescues = 0;
  let chalkThrown = 0;
  let chalkHits = 0;
  while (engine.match.phase === 'playing') {
    engine.step(policy(engine));
    for (const ev of engine.drainEvents()) {
      if (ev.type === 'skin_comfort') comfortUses++;
      else if (ev.type === 'arrest') arrests++;
      else if (ev.type === 'escape') escapes++;
      else if (ev.type === 'rescue') rescues++;
      else if (ev.type === 'chalk_thrown') chalkThrown++;
      else if (ev.type === 'student_hit') chalkHits++;
    }
  }
  const winner = engine.match.winner;
  if (!winner) throw new Error('对局结束但没有胜者');
  const result: MatchResult = {
    winner,
    endReason: engine.match.endReason,
    durationSec: engine.time,
    score: engine.match.prankScore,
    targetScore: engine.match.targetPrankScore,
    arrests,
    escapes,
    rescues,
    switches: 0,
    switchDenied: 0,
    expelledCount: engine.match.expelledCount,
    chalkThrown,
    chalkHits,
    itemsUsed: 0,
    itemUses: {},
    smokes: 0,
    blinds: 0,
    sounds: engine.sound.emittedCount,
    stuckTotal: engine.stuckTotal,
    stuckLog: [...engine.stuckLog],
    teacherStateSeconds: {},
    boardSessions: 0,
    feintPlanned: 0,
    feintFired: 0,
    boardWritingSeconds: 0,
    pranksters: engine.pranksters.map((s) => ({ id: s.id, posture: s.posture, caughtCount: s.caughtCount })),
    postureSeconds: {},
    aiModeSeconds: {},
  };
  return { result, comfortUses };
}

/** 老师标定统一运行器：记录点名事件次数，证明 T2 被替身真实行使。 */
function runTeacherCalib(config: Parameters<typeof runTeacherMatch>[0], policy: Policy) {
  const engine = new GameEngine({ ...TEAM_CONFIG, ...config, playerRole: 'teacher' });
  let rollCalls = 0;
  let arrests = 0;
  let escapes = 0;
  let rescues = 0;
  let chalkThrown = 0;
  let chalkHits = 0;
  let misjudges = 0;
  let sprintTicks = 0;
  while (engine.match.phase === 'playing') {
    const input = policy(engine);
    if (input.forward > 0 && input.sprint) sprintTicks++;
    engine.step(input);
    for (const ev of engine.drainEvents()) {
      if (ev.type === 'roll_call') rollCalls++;
      else if (ev.type === 'arrest') arrests++;
      else if (ev.type === 'escape') escapes++;
      else if (ev.type === 'rescue') rescues++;
      else if (ev.type === 'chalk_thrown') chalkThrown++;
      else if (ev.type === 'student_hit') chalkHits++;
      else if (ev.type === 'misjudge') misjudges++;
    }
    if (engine.time > 300) throw new Error('老师模式对局超过 300s，疑似死锁');
  }
  const winner = engine.match.winner;
  if (!winner) throw new Error('对局结束但没有胜者');
  const result: TeacherMatchResult = {
    seed: engine.config.seed,
    winner,
    endReason: engine.match.endReason,
    durationSec: engine.time,
    score: engine.match.prankScore,
    targetScore: engine.match.targetPrankScore,
    arrests,
    escapes,
    rescues,
    expelledCount: engine.match.expelledCount,
    chalkThrown,
    chalkHits,
    misjudges,
    itemsUsed: 0,
    itemUses: {},
    smokes: 0,
    smokesFirstMinute: 0,
    cameraSmokes: 0,
    cameraSmokesFirstMinute: 0,
    blinds: 0,
    boardSessions: 0,
    boardOverdue: 0,
    stuckTotal: engine.stuckTotal,
    stuckLog: [...engine.stuckLog],
    prankStarts: 0,
    prankStartsBackTurned: 0,
    prankDoneBackTurned: 0,
    backTurnedSuccessRate: 0,
  };
  return { result, rollCalls, sprintTicks };
}

/** H2 探针：豆包哄人在 wipe-all 边缘改变胜负的局数（哄人成功且同局胜负与 classic 对照不同）。 */
function comfortDecisiveProbe(): { comfortWins: number; classicWins: number; diffSeeds: number[]; comfortUses: number } {
  const diffSeeds: number[] = [];
  let comfortWins = 0;
  let classicWins = 0;
  let comfortUses = 0;
  const policy = doubaoComfortPolicy(greedyPolicy);
  for (const seed of SEEDS) {
    const a = runStudentCalib({ seed, studentSkin: 'doubao' }, policy);
    const b = runStudentCalib({ seed }, greedyPolicy);
    comfortUses += a.comfortUses;
    if (a.result.winner === 'prankster') comfortWins++;
    if (b.result.winner === 'prankster') classicWins++;
    if (a.result.winner !== b.result.winner) diffSeeds.push(seed);
  }
  return { comfortWins, classicWins, diffSeeds, comfortUses };
}

describe('批3 标定：六角色×8种子（带皮肤）+ classic 对照 + H1-H4', () => {
  it('学生三款 + classic：6500 门下分数/胜场留痕（greedy + 豆包主动替身）', () => {
    const classicRuns = SEEDS.map((seed) => runStudentCalib({ seed }, greedyPolicy));
    const classic = classicRuns.map((x) => x.result);
    const cs = summarizeStudent('classic', classic);
    for (const r of classic) {
      expect(r.targetScore).toBe(6500);
      expect(r.stuckTotal).toBe(0);
    }
    for (const skin of SKINS) {
      const policy: Policy = skin === 'doubao' ? doubaoComfortPolicy(greedyPolicy) : greedyPolicy;
      const runs = SEEDS.map((seed) => runStudentCalib({ seed, studentSkin: skin }, policy));
      const rows = runs.map((x) => x.result);
      const uses = runs.reduce((n, x) => n + x.comfortUses, 0);
      const s = summarizeStudent(skin, rows);
      for (const r of rows) { expect(r.targetScore).toBe(6500); expect(r.stuckTotal, skin).toBe(0); }
      console.log('[calib-student-delta] ' + skin + ' vs classic: wins ' + s.wins + ' vs ' + cs.wins + ', avgScore ' + s.avgScore.toFixed(0) + ' vs ' + cs.avgScore.toFixed(0) + ', skinComfortUses=' + uses);
      if (skin === 'doubao') expect(uses, 'S2 替身必须产生真实 skin_comfort 事件').toBeGreaterThan(0);
      if (skin !== 'doubao') expect(uses).toBe(0);
    }
  }, 600000);

  it('老师三款 + classic（perfect/human 双替身 + 豆包点名替身）：3000 门下胜场留痕', () => {
    for (const label of ['perfect', 'human'] as const) {
      const mkBase = (seed: number): Policy => label === 'perfect' ? makeTeacherPolicy() : makeHumanTeacherPolicy({ seed });
      const classicRuns = SEEDS.map((seed) => runTeacherCalib({ seed }, mkBase(seed)));
      const classic = classicRuns.map((x) => x.result);
      const classicRollCalls = classicRuns.reduce((n, x) => n + x.rollCalls, 0);
      summarizeTeacher(label + '-classic', classic, classicRuns.reduce((n, x) => n + x.result.chalkThrown, 0), classicRuns.reduce((n, x) => n + x.result.chalkHits, 0));
      expect(classicRollCalls, label + ' classic 不应被豆包替身污染').toBe(0);
      for (const r of classic) {
        expect(r.targetScore).toBe(3000);
        expect(r.stuckTotal, 'seed=' + r.seed).toBe(0);
      }
      for (const skin of SKINS) {
        const policyForSeed = (seed: number): Policy => skin === 'doubao' ? doubaoRollCallPolicy(mkBase(seed)) : mkBase(seed);
        const runs = SEEDS.map((seed) => runTeacherCalib({ seed, teacherSkin: skin }, policyForSeed(seed)));
        const rows = runs.map((x) => x.result);
        const rollCalls = runs.reduce((n, x) => n + x.rollCalls, 0);
        const s = summarizeTeacher(label + '-' + skin, rows, runs.reduce((n, x) => n + x.result.chalkThrown, 0), runs.reduce((n, x) => n + x.result.chalkHits, 0));
        for (const r of rows) { expect(r.targetScore).toBe(3000); expect(r.stuckTotal, skin).toBe(0); }
        const sprintTicks = runs.reduce((n, x) => n + x.sprintTicks, 0);
        console.log('[calib-teacher-delta] ' + label + ' ' + skin + ': teacherWins ' + s.tw + ', escapes ' + s.esc + ', rescues ' + s.resc + ', rollCalls=' + rollCalls + ', sprintTicks=' + sprintTicks + ', chalkThrown=' + rows.reduce((n, r) => n + r.chalkThrown, 0) + ', chalkHits=' + rows.reduce((n, r) => n + r.chalkHits, 0));
        if (skin === 'doubao') expect(rollCalls, 'T2 替身必须产生真实 roll_call 事件').toBeGreaterThan(0);
        if (skin !== 'doubao') expect(rollCalls).toBe(0);
      }
    }
  }, 900000);

  it('H1/H2 探针：板书期偷吃完成（大肥鱼声波代价）与哄人决胜局数', () => {
    const classic = boardSnackProbe(undefined);
    const fish = boardSnackProbe('fish');
    console.log('[H1] board-snack classic starts=' + classic.starts + ' done=' + classic.done + ' | fish starts=' + fish.starts + ' done=' + fish.done);
    const h2 = comfortDecisiveProbe();
    console.log('[H2] comfortWins=' + h2.comfortWins + ' classicWins=' + h2.classicWins + ' diffSeeds=' + h2.diffSeeds.join(',') + ' comfortUses=' + h2.comfortUses);
    console.log('[H1-note] boardInterruptLoudness=' + HEARING.boardInterruptLoudness + ' (fish snack>=threshold 会中断板书承诺)');
    expect(h2.comfortUses, 'H2 探针必须真实触发 S2').toBeGreaterThan(0);
  }, 900000);
});
