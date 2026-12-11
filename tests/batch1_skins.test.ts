import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT, type InputSnapshot } from '../src/core/GameEngine';
import { SOLO_CONFIG, TEAM_CONFIG } from '../src/core/headless';
import {
  BABY_SKILL,
  BABY_TEACHER_SKILL,
  DOUBAO_TEACHER_SKILL,
  FISH_TEACHER_SKILL,
  isSkinId,
  readPersistedSkins,
  readStoredSkin,
  resolveSkinId,
  skinDisplayName,
  SKIN_IDS,
  writePersistedSkins,
  type SkinId,
} from '../src/data/characters';
import { BODY } from '../src/data/maps';
import { CHALK_BOX_SPOT, LUNCH_SPOT } from '../src/data/maps';
import { BOARD_DUTY, CHALK, STAMINA, TEACHER_MOVE } from '../src/data/teachers';
import { suspicionRate } from '../src/core/Visibility';
import { buildColliders } from '../src/data/maps';

const DT = GameEngine.FIXED_DT;
const PIPE = { x: 5.125, z: 8 };
// 与设计 4.7 数值表一字不差的字面预期：改 characters.ts 常量必红，禁止拿常量比常量
const LIT = {
  babyCrawlSpeed: 1.65,
  babyStandingSpeed: 2.55,
  babyCrawlTaskRate: 1.2,
  crawlingMult: 0.75,
  fishTaskRate: 1.25,
  fishSoundBonus: 9,
  babySprintCost: 10.5,
  babySprintSpeed: 4.35,
  babyChalkCooldown: 0.6,
  doubaoCount: 3,
  doubaoCooldown: 25,
  doubaoExtra: 15,
  fishRegen: 34,
  fishWriteSec: 3.2,
  fishWalk: 2.2,
  fishSprint: 3.95,
};
const APART = { x: 2.0, z: 6.0 };

function studentEngine(studentSkin?: SkinId, over = {}) {
  return new GameEngine({
    ...SOLO_CONFIG,
    teacherAI: false,
    seed: 1,
    studentSkin,
    ...over,
  });
}

function teacherEngine(teacherSkin?: SkinId, over = {}) {
  return new GameEngine({ playerRole: 'teacher', seed: 1, teammateAI: false, teacherSkin, ...over });
}

function steps(e: GameEngine, n: number, patch: Partial<InputSnapshot> = {}): void {
  for (let i = 0; i < n; i++) e.step({ ...IDLE_INPUT, ...patch });
}

function ticksToScore(e: GameEngine, maxTicks: number, patch: Partial<InputSnapshot> = {}): number {
  const before = e.match.prankScore;
  for (let i = 1; i <= maxTicks; i++) {
    e.step({ ...IDLE_INPUT, ...patch });
    if (e.match.prankScore > before) return i;
  }
  return -1;
}

function dist(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function captureLoudness(e: GameEngine, run: () => void): number[] {
  const rec: number[] = [];
  const bus = e.sound as unknown as { emit: (...a: unknown[]) => unknown };
  const orig = bus.emit.bind(e.sound);
  bus.emit = (...a: unknown[]) => {
    rec.push(a[3] as number);
    return orig(...(a as [never, never, never, never, never, never]));
  };
  try {
    run();
  } finally {
    bus.emit = orig;
  }
  return rec;
}

describe('批1 皮肤解析与持久化', () => {
  it('resolveSkinId 白名单：合法 id 原样，非法/空回落奶娃', () => {
    expect(resolveSkinId('baby')).toBe('baby');
    expect(resolveSkinId('doubao')).toBe('doubao');
    expect(resolveSkinId('fish')).toBe('fish');
    expect(resolveSkinId('classic')).toBe('baby');
    expect(resolveSkinId('BABY')).toBe('baby');
    expect(resolveSkinId(null)).toBe('baby');
    expect(resolveSkinId(undefined)).toBe('baby');
    expect(resolveSkinId('')).toBe('baby');
    expect(SKIN_IDS).toEqual(['baby', 'doubao', 'fish']);
    expect(isSkinId('baby')).toBe(true);
    expect(isSkinId('x')).toBe(false);
  });

  it('皮肤显示名按阵营区分（学生奶娃 vs 老师奶娃老师）', () => {
    expect(skinDisplayName('prankster', 'baby')).toBe('奶娃');
    expect(skinDisplayName('teacher', 'baby')).toBe('奶娃老师');
    expect(skinDisplayName('prankster', 'fish')).toBe('大肥鱼');
    expect(skinDisplayName('teacher', 'fish')).toBe('大肥鱼老师');
    expect(skinDisplayName('prankster', undefined)).toBeUndefined();
  });

  it('localStorage 往返：双阵营分别记忆；坏值读回落奶娃', () => {
    const store = new Map<string, string>();
    const fake = {
      getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    const g = globalThis as unknown as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = fake;
    try {
      writePersistedSkins({ student: 'fish', teacher: 'doubao' });
      expect(readPersistedSkins()).toEqual({ student: 'fish', teacher: 'doubao' });
      store.set('worst-class-ever:skin:student:v1', 'hacked');
      expect(readStoredSkin('worst-class-ever:skin:student:v1')).toBe('baby');
      expect(readPersistedSkins().teacher).toBe('doubao');
    } finally {
      if (prev === undefined) delete g.localStorage;
      else g.localStorage = prev;
    }
  });
});

describe('批1 学生特有（S1 奶娃 / S3 大肥鱼；S2 除外——主动哄人由批2 测试覆盖，此处只钉其参数面与经典全等）', () => {
  it('S1 匍速 1.65、站速 2.55（30 tick 位移）', () => {
    const crawl = studentEngine('baby');
    const cs = crawl.activeStudent;
    cs.posture = 'crawling';
    cs.position = { ...PIPE, y: 0 };
    const cp0 = { ...cs.position };
    steps(crawl, 30, { forward: 1, yaw: Math.PI });
    expect(dist(cp0, cs.position)).toBeCloseTo(LIT.babyCrawlSpeed * 30 * DT, 6);

    const stand = studentEngine('baby');
    const ss = stand.activeStudent;
    ss.posture = 'walking';
    ss.position = { ...PIPE, y: 0 };
    const sp0 = { ...ss.position };
    steps(stand, 30, { forward: 1, yaw: Math.PI });
    expect(dist(sp0, ss.position)).toBeCloseTo(LIT.babyStandingSpeed * 30 * DT, 6);
    expect(LIT.babyStandingSpeed).toBeLessThan(BODY.standing.speed);
    expect(BABY_SKILL.standingSpeed).toBe(LIT.babyStandingSpeed);
    expect(BABY_SKILL.crawlSpeed).toBe(LIT.babyCrawlSpeed);
    expect(BABY_SKILL.crawlingSuspicionMult).toBe(LIT.crawlingMult);
  });

  it('S1 桌底手机 6s→5s（速率 ×1.2）：完成 tick 301（经典 361）', () => {
    const classic = studentEngine(undefined);
    classic.activeStudent.posture = 'crawling';
    expect(ticksToScore(classic, 420, { interact: true })).toBe(361);
    const baby = studentEngine('baby');
    baby.activeStudent.posture = 'crawling';
    expect(ticksToScore(baby, 420, { interact: true })).toBe(301);
    expect(6 / BABY_SKILL.crawlTaskRate).toBeCloseTo(5, 9);
    expect(BABY_SKILL.crawlTaskRate).toBe(LIT.babyCrawlTaskRate);
  });

  it('S1 匍匐怀疑 ×0.75 逐实体归属：仅当前控制的 stu_p0 享用，AI 队友与 NPC 与 classic 全等', () => {
    const eye = { x: 5.125, y: 1.6, z: 10 };
    const rateFor = (e: GameEngine, s: (typeof e.students)[number]) => {
      s.posture = 'crawling';
      s.position = { x: 5.125, y: 0, z: 8 };
      s.headLowered = false;
      s.isPeeking = false;
      return suspicionRate(s, eye, 0, 105, 13, buildColliders(), [], e.crawlingSuspicionMultFor(s));
    };
    // 学生模式选奶娃：p0=45（60×0.75），3 名 AI 队友 + 全部 NPC = 60，与 classic 逐项一致
    const baby = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'baby' });
    const classic = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1 });
    const p0 = baby.pranksters[0];
    expect(p0.id).toBe('stu_p0');
    expect(baby.crawlingSuspicionMultFor(p0)).toBe(LIT.crawlingMult);
    expect(rateFor(baby, p0)).toBeCloseTo(45, 6);
    for (let i = 1; i < baby.pranksters.length; i++) {
      const mate = baby.pranksters[i];
      expect(baby.crawlingSuspicionMultFor(mate)).toBe(1);
      expect(rateFor(baby, mate)).toBeCloseTo(60, 6);
      expect(rateFor(baby, mate)).toBeCloseTo(rateFor(classic, classic.pranksters[i]), 9);
    }
    const npc = baby.students.find((s) => s.role === 'npc');
    expect(npc).toBeDefined();
    if (npc) {
      expect(baby.crawlingSuspicionMultFor(npc)).toBe(1);
      expect(rateFor(baby, npc)).toBeCloseTo(60, 6);
    }
    // 皮肤解析钉子：classic/fish/doubao 时 p0 也恒 1（奶娃数值字面防漂移另行钉住）
    const classicSolo = studentEngine(undefined);
    expect(classicSolo.crawlingSuspicionMultFor(classicSolo.activeStudent)).toBe(1);
    const fish = studentEngine('fish');
    expect(fish.crawlingSuspicionMultFor(fish.activeStudent)).toBe(1);
    const doubaoS = studentEngine('doubao');
    expect(doubaoS.crawlingSuspicionMultFor(doubaoS.activeStudent)).toBe(1);
    expect(BABY_SKILL.crawlingSuspicionMult).toBe(LIT.crawlingMult);
  });

  it('S1 怀疑倍率真实感知隔离：TeacherAI 累积时队友与 NPC 与 classic 逐位一致（全局倍率泄漏必红）', () => {
    const perceiveRun = (skin?: SkinId) => {
      const e = new GameEngine({ ...TEAM_CONFIG, seed: 1, studentSkin: skin });
      const ai = e.teacherAI;
      expect(ai).not.toBeNull();
      if (!ai) throw new Error('no teacher ai');
      // 老师固定在后方朝前看，全体学生匍匐在正前方同一点位（几何完全一致，只差归属）
      e.teacher.position = { x: 5.125, y: 0, z: 11 };
      e.teacher.rotationY = 0;
      e.teacher.blindTimer = 0;
      e.teacher.sleepTimer = 0;
      for (const s of e.students) {
        s.posture = 'crawling';
        s.position = { x: 5.125, y: 0, z: 8 };
        s.headLowered = false;
        s.isPeeking = false;
        s.invisibleTimer = 0;
        s.isPretendingNote = false;
        s.suspicionLevel = 0;
      }
      for (let i = 0; i < 10; i++) ai.perceive(0.1);
      return e.students.map((s) => s.suspicionLevel);
    };
    const babyLevels = perceiveRun('baby');
    const classicLevels = perceiveRun(undefined);
    // 顺序与 students 一致：前 4 名为 stu_p0..p3，其后 NPC；p0 为奶娃 0.75 倍，其余与 classic 严格相等
    expect(babyLevels[0]).toBeCloseTo(classicLevels[0] * LIT.crawlingMult, 6);
    expect(babyLevels[0]).toBeLessThan(classicLevels[0]);
    for (let i = 1; i < babyLevels.length; i++) {
      expect(babyLevels[i]).toBeCloseTo(classicLevels[i], 9);
    }
  });

  it('S1 怀疑倍率门控：Tab 切走后旧控制者失效；老师模式全体恒 1（含 CCTV 逐实体）', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'baby' });
    const p0 = e.pranksters[0];
    expect(e.crawlingSuspicionMultFor(p0)).toBe(LIT.crawlingMult);
    expect(e.switchToNext()).toBe(true);
    expect(p0.isPlayer).toBe(false);
    expect(e.crawlingSuspicionMultFor(p0)).toBe(1);
    const now = e.activeStudent;
    // 切到的队友是当前控制者但不是 stu_p0：不是承载者、倍率恒 1（皮肤只绑 stu_p0）
    expect(e.isSkinBearer(now)).toBe(false);
    expect(e.crawlingSuspicionMultFor(now)).toBe(1);
    expect(e.isSkinBearer(p0)).toBe(false);
    // 老师模式：即便配置了奶娃皮肤，全体学生倍率恒 1；CCTV 逐实体同样恒 1
    const t = teacherEngine('baby', { studentSkin: 'baby' });
    for (const s of t.students) expect(t.crawlingSuspicionMultFor(s)).toBe(1);
    const probe = { ...p0, posture: 'crawling' as const, position: { x: 5.125, y: 0, z: 8 } };
    expect(suspicionRate(probe, { x: 5.125, y: 1.6, z: 10 }, 0, 105, 13, buildColliders(), [], t.crawlingSuspicionMultFor(probe))).toBeCloseTo(60, 6);
  });

  it('S3 任务速率 ×1.25：偷吃 3.2s(tick 192)、手机 4.8s(tick 289)', () => {
    const snackFish = studentEngine('fish');
    expect(ticksToScore(snackFish, 300, { interact: true })).toBe(192);
    const phoneFish = studentEngine('fish');
    phoneFish.activeStudent.posture = 'crawling';
    expect(ticksToScore(phoneFish, 420, { interact: true })).toBe(289);
    const phoneClassic = studentEngine(undefined);
    phoneClassic.activeStudent.posture = 'crawling';
    expect(ticksToScore(phoneClassic, 420, { interact: true })).toBe(361);
  });

  it('S3 声波 +9：偷吃 69、手机 54（经典 60/45）；奶娃手机声波不变 45', () => {
    const fishSnack = studentEngine('fish');
    expect(captureLoudness(fishSnack, () => steps(fishSnack, 60, { interact: true }))).toEqual([69]);
    const fishPhone = studentEngine('fish');
    fishPhone.activeStudent.posture = 'crawling';
        expect(captureLoudness(fishPhone, () => steps(fishPhone, 180, { interact: true }))).toEqual([54]);
    const babyPhone = studentEngine('baby');
    babyPhone.activeStudent.posture = 'crawling';
    expect(captureLoudness(babyPhone, () => steps(babyPhone, 180, { interact: true }))).toEqual([45]);
  });

  it('S3 写纸条 2s→1.6s（速率 ×1.25）：tick 95 写完（经典 119）；传出声波 54（经典 45）', () => {
    const writtenAt = (skin?: SkinId) => {
      const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: skin });
      e.step({ ...IDLE_INPUT, passNote: true });
      for (let i = 1; i <= 200; i++) {
        e.step(IDLE_INPUT);
        if (e.drainEvents().some((ev) => ev.type === 'note_written')) return i;
      }
      return -1;
    };
    expect(writtenAt(undefined)).toBe(119);
    expect(writtenAt('fish')).toBe(95);
    expect(writtenAt('baby')).toBe(119);
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'fish' });
    e.step({ ...IDLE_INPUT, passNote: true });
    steps(e, 100);
    const loud = captureLoudness(e, () => e.step({ ...IDLE_INPUT, passNote: true }));
    expect(loud).toEqual([54]);
  });

  it('纸条声波不串味：Tab 切人再切回，承载者仍 54；非承载者恒 45（不得白拿 +9）', () => {
    // 承载者 p0 写完 → 切到队友推一 tick（覆盖掉速率缓存）→ 切回 p0 传出：必须仍按当前控制者判定
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'fish' });
    e.step({ ...IDLE_INPUT, passNote: true });
    steps(e, 100);
    expect(e.drainEvents().some((ev) => ev.type === 'note_written')).toBe(true);
    expect(e.activeStudent.id).toBe('stu_p0');
    expect(e.switchToNext()).toBe(true);
    expect(e.activeStudent.id).not.toBe('stu_p0');
    steps(e, 1);
    while (e.activeStudent.id !== 'stu_p0') expect(e.switchToNext()).toBe(true);
    expect(captureLoudness(e, () => e.step({ ...IDLE_INPUT, passNote: true }))).toEqual([54]);
    // 反向：队友写完 → 切到承载者推一 tick → 切回队友同一 tick 传出：必须 45，不得白拿 +9
    const e2 = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'fish' });
    expect(e2.switchToNext()).toBe(true);
    const mate = e2.activeStudent;
    expect(mate.id).not.toBe('stu_p0');
    e2.step({ ...IDLE_INPUT, passNote: true });
    steps(e2, 130);
    expect(e2.drainEvents().some((ev) => ev.type === 'note_written')).toBe(true);
    while (e2.activeStudent.id !== 'stu_p0') expect(e2.switchToNext()).toBe(true);
    steps(e2, 1);
    while (e2.activeStudent.id !== mate.id) expect(e2.switchToNext()).toBe(true);
    expect(captureLoudness(e2, () => e2.step({ ...IDLE_INPUT, passNote: true }))).toEqual([45]);
  });

  it('S3 不加速位置任务：调包 3s / 午饭 5s 与经典款一致（fish 引擎内）', () => {
    const swap = studentEngine('fish');
    const ss = swap.activeStudent;
    ss.posture = 'walking';
    ss.position = { x: CHALK_BOX_SPOT.x, y: 0.25, z: 0.6 };
    expect(ticksToScore(swap, 240, { interact: true })).toBe(180);
    const lunch = studentEngine('fish');
    const ls = lunch.activeStudent;
    ls.posture = 'walking';
    ls.position = { x: LUNCH_SPOT.x, y: 0, z: 13.55 };
    expect(ticksToScore(lunch, 360, { interact: true })).toBe(300);
  });

  it('S2 豆包学生参数面与经典全等（主动哄人能力见 batch2_skins.test.ts）', () => {
    const classic = studentEngine(undefined);
    const doubao = studentEngine('doubao');
    const a = classic.activeStudent;
    const b = doubao.activeStudent;
    a.posture = 'crawling'; b.posture = 'crawling';
    a.position = { ...APART, y: 0 }; b.position = { ...APART, y: 0 };
    const pa = { ...a.position }; const pb = { ...b.position };
    steps(classic, 30, { forward: 1, yaw: Math.PI });
    steps(doubao, 30, { forward: 1, yaw: Math.PI });
    expect(dist(pb, b.position)).toBeCloseTo(dist(pa, a.position), 9);
    expect(ticksToScore(studentEngine('doubao'), 300, { interact: true })).toBe(241);
  });

  it('控制权门控：Tab 切走后 stu_p0 特有熄灭（速度回经典）；切回恢复', () => {
    const e = new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'baby' });
    const p0 = e.activeStudent;
    expect(p0.id).toBe('stu_p0');
    expect(e.switchToNext()).toBe(true);
    expect(e.activeStudent.id).not.toBe('stu_p0');
    expect(p0.isPlayer).toBe(false);
    // 切走期间 stu_p0 由 updateAiStudent 驱动（无输入速率）；循环切满一圈回 p0，特有恢复
    expect(e.switchToNext()).toBe(true);
    expect(e.switchToNext()).toBe(true);
    expect(e.switchToNext()).toBe(true);
    expect(e.activeStudent.id).toBe('stu_p0');
    p0.posture = 'crawling';
    p0.position = { ...PIPE, y: 0 };
    const p00 = { ...p0.position };
    steps(e, 30, { forward: 1, yaw: Math.PI });
    expect(dist(p00, p0.position)).toBeCloseTo(LIT.babyCrawlSpeed * 30 * DT, 6);
  });

  it('老师模式学生侧零特有：AI 学生位移速率与经典款一致（同种子同探针）', () => {
    const run = (cfg: object) => {
      const e = new GameEngine({ playerRole: 'teacher', seed: 1, teammateAI: false, withNpcs: false, ...cfg });
      const before = e.pranksters.map((s) => ({ x: s.position.x, z: s.position.z }));
      for (let i = 0; i < 120; i++) e.step(IDLE_INPUT);
      return e.pranksters.map((s, i) => dist(before[i], s.position));
    };
    const classic = run({});
    const skinned = run({ studentSkin: 'baby', teacherSkin: 'fish' });
    expect(skinned).toEqual(classic);
  });
});

describe('批1 老师特有（T1/T2/T3）', () => {
  it('T1 奶娃老师：冲速 4.35、冲刺耗体 10.5/s、粉笔冷却 0.6s（经典 4.2/12/0.6；代价看冲刺耗体）', () => {
    const baby = teacherEngine('baby');
    const bp0 = { ...baby.teacher.position };
    steps(baby, 30, { forward: 1, yaw: Math.PI, sprint: true });
    expect(dist(bp0, baby.teacher.position)).toBeCloseTo(LIT.babySprintSpeed * 30 * DT, 6);
    expect(baby.teacher.stamina).toBeCloseTo(100 - LIT.babySprintCost * 30 * DT, 6);
    expect(BABY_TEACHER_SKILL.sprintSpeed).toBe(LIT.babySprintSpeed);
    expect(BABY_TEACHER_SKILL.sprintCostPerSec).toBe(LIT.babySprintCost);
    const classic = teacherEngine(undefined);
    const cp0 = { ...classic.teacher.position };
    steps(classic, 30, { forward: 1, yaw: Math.PI, sprint: true });
    expect(dist(cp0, classic.teacher.position)).toBeCloseTo(TEACHER_MOVE.sprint * 30 * DT, 6);
    expect(classic.teacher.stamina).toBeCloseTo(100 - STAMINA.sprintPerSec * 30 * DT, 6);
    const chalkBaby = teacherEngine('baby');
    chalkBaby.step({ ...IDLE_INPUT, throwChalk: true });
    expect(chalkBaby.teacher.chalkCooldown).toBeCloseTo(LIT.babyChalkCooldown, 9);
    expect(BABY_TEACHER_SKILL.chalkCooldownSec).toBe(LIT.babyChalkCooldown);
    const chalkClassic = teacherEngine(undefined);
    chalkClassic.step({ ...IDLE_INPUT, throwChalk: true });
    expect(chalkClassic.teacher.chalkCooldown).toBeCloseTo(CHALK.cooldownSec, 9);
  });

  it('T2 豆包老师批3接线：点名 3 人/冷却 25s/额外 15 体力（经典 2/35/0）', () => {
    const roll = (skin?: SkinId) => {
      const e = teacherEngine(skin);
      e.teacher.stamina = 100;
      e.step({ ...IDLE_INPUT, useItem: 0 });
      const ev = e.drainEvents().find((x) => x.type === 'roll_call');
      return { e, ev };
    };
    const classic = roll(undefined);
    expect(classic.ev?.type).toBe('roll_call');
    if (classic.ev?.type === 'roll_call') expect(classic.ev.studentIds).toHaveLength(2);
    expect(classic.e.teacher.rollCallCooldown).toBeCloseTo(35, 9);
    expect(classic.e.teacher.stamina).toBeCloseTo(100, 9);
    const doubao = roll('doubao');
    expect(doubao.ev?.type).toBe('roll_call');
    // 批 3 口径：T2 已接线 ⇒ 豆包 3 人/25s/额外 15 体力；行为断言与常量字面双钉（M5 突变看守）
    if (doubao.ev?.type === 'roll_call') expect(doubao.ev.studentIds).toHaveLength(LIT.doubaoCount);
    expect(DOUBAO_TEACHER_SKILL.rollCallCount).toBe(LIT.doubaoCount);
    expect(doubao.e.teacher.rollCallCooldown).toBeCloseTo(LIT.doubaoCooldown, 9);
    expect(DOUBAO_TEACHER_SKILL.rollCallCooldownSec).toBe(LIT.doubaoCooldown);
    expect(doubao.e.teacher.stamina).toBeCloseTo(100 - LIT.doubaoExtra, 9);
    expect(DOUBAO_TEACHER_SKILL.extraStaminaCost).toBe(LIT.doubaoExtra);
  });

  it('T3 大肥鱼老师：板书 34/s、完成段 3.2s(tick193)、步行 2.2/冲刺 3.95（经典 28/241/2.4/4.2）', () => {
    const board = (skin?: SkinId) => {
      const e = teacherEngine(skin);
      const t = e.teacher;
      t.position = { x: 5.125, y: 0.25, z: 1.0 };
      t.stamina = 0;
      t.boardDutyTimer = 0;
      let doneTick = -1;
      for (let i = 1; i <= 300; i++) {
        e.step({ ...IDLE_INPUT, yaw: 0, writeBoard: true });
        if (doneTick < 0 && e.drainEvents().some((ev) => ev.type === 'board_duty_done')) doneTick = i;
      }
      return { e, doneTick };
    };
    expect(board(undefined).doneTick).toBe(241);
    expect(board('fish').doneTick).toBe(193);
    const regen = (skin?: SkinId) => {
      const e = teacherEngine(skin);
      e.teacher.position = { x: 5.125, y: 0.25, z: 1.0 };
      e.teacher.stamina = 0;
      e.teacher.boardDutyTimer = 0;
      steps(e, 60, { yaw: 0, writeBoard: true });
      return e.teacher.stamina;
    };
    expect(regen(undefined)).toBeCloseTo(STAMINA.boardRegenPerSec, 6);
    expect(regen('fish')).toBeCloseTo(LIT.fishRegen, 6);
    expect(FISH_TEACHER_SKILL.boardRegenPerSec).toBe(LIT.fishRegen);
    expect(FISH_TEACHER_SKILL.boardWriteSec).toBe(LIT.fishWriteSec);
    const walk = teacherEngine('fish');
    const wp0 = { ...walk.teacher.position };
    steps(walk, 30, { forward: 1, yaw: Math.PI });
    expect(dist(wp0, walk.teacher.position)).toBeCloseTo(LIT.fishWalk * 30 * DT, 6);
    const sprint = teacherEngine('fish');
    const sp0 = { ...sprint.teacher.position };
    steps(sprint, 30, { forward: 1, yaw: Math.PI, sprint: true });
    expect(dist(sp0, sprint.teacher.position)).toBeCloseTo(LIT.fishSprint * 30 * DT, 6);
    expect(LIT.fishWriteSec).toBeLessThan(BOARD_DUTY.writeSec);
    expect(FISH_TEACHER_SKILL.walkSpeed).toBe(LIT.fishWalk);
    expect(FISH_TEACHER_SKILL.sprintSpeed).toBe(LIT.fishSprint);
  });

  it('老师特有门控：AI 老师（学生模式）不吃皮肤参数（updatePlayerTeacher 三款互不串扰）', () => {
    // 学生模式下 teacherSkin 即便传入也不该改学生侧参数：p0 倍率仍按学生皮肤解析、速度走奶娃
    const e = studentEngine('baby', { teacherSkin: 'fish' });
    expect(e.crawlingSuspicionMultFor(e.activeStudent)).toBe(LIT.crawlingMult);
    const s = e.activeStudent;
    s.posture = 'crawling';
    s.position = { ...PIPE, y: 0 };
    const p0 = { ...s.position };
    steps(e, 30, { forward: 1, yaw: Math.PI });
    expect(dist(p0, s.position)).toBeCloseTo(BABY_SKILL.crawlSpeed * 30 * DT, 6);
  });
});

describe('批1 classic 全等（不传皮肤 = 无特有，标定零漂移面）', () => {
  it('学生侧：不传皮肤与显式 undefined 逐项一致（速率/响度/怀疑）', () => {
    const a = studentEngine(undefined);
    const b = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 1 });
    expect(captureLoudness(a, () => steps(a, 60, { interact: true }))).toEqual(
      captureLoudness(b, () => steps(b, 60, { interact: true })),
    );
    expect(a.crawlingSuspicionMultFor(a.activeStudent)).toBe(b.crawlingSuspicionMultFor(b.activeStudent));
    expect(a.studentSkin).toBeUndefined();
    expect(b.studentSkin).toBeUndefined();
    expect(ticksToScore(studentEngine(undefined), 300, { interact: true })).toBe(241);
  });

  it('老师侧：不传皮肤移动/耗体/板书与经典常量一致', () => {
    const e = teacherEngine(undefined);
    expect(e.teacherSkin).toBeUndefined();
    const p0 = { ...e.teacher.position };
    steps(e, 30, { forward: 1, yaw: Math.PI, sprint: true });
    expect(dist(p0, e.teacher.position)).toBeCloseTo(TEACHER_MOVE.sprint * 30 * DT, 6);
    expect(e.teacher.stamina).toBeCloseTo(100 - STAMINA.sprintPerSec * 30 * DT, 6);
  });

  it('非法皮肤值回落 classic（引擎兜底，不把脏值当特有）', () => {
    const e = new GameEngine({
      ...SOLO_CONFIG,
      teacherAI: false,
      seed: 1,
      studentSkin: 'hacked' as unknown as SkinId,
    });
    expect(e.studentSkin).toBeUndefined();
    expect(e.crawlingSuspicionMultFor(e.activeStudent)).toBe(1);
    expect(ticksToScore(e, 300, { interact: true })).toBe(241);
  });
});
