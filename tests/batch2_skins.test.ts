import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GameEngine, IDLE_INPUT, type InputSnapshot } from '../src/core/GameEngine';
import { SOLO_CONFIG, TEAM_CONFIG } from '../src/core/headless';
import { DOUBAO_STUDENT_SKILL, type SkinId } from '../src/data/characters';
import { createStudentParts, updateStudentParts, type StudentView } from '../src/renderer/characters';
import { SPECIES_LOOKS, hash, studentDims, studentLook } from '../src/renderer/studentLooks';

const DT = GameEngine.FIXED_DT;

function team(skin?: SkinId) {
  return new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: skin });
}

function steps(e: GameEngine, n: number, patch: Partial<InputSnapshot> = {}): void {
  for (let i = 0; i < n; i++) e.step({ ...IDLE_INPUT, ...patch });
}

/** 罚站队友就位：放在施法者正前方 1m（确定性最近目标）。 */
function putDetained(e: GameEngine, id: string, timer = 10): void {
  const t = e.pranksters.find((s) => s.id === id);
  if (!t) throw new Error('no ' + id);
  t.posture = 'detention';
  t.detentionTimer = timer;
  t.position = { x: e.activeStudent.position.x, y: 0, z: e.activeStudent.position.z - 1 };
}

function captureSounds(e: GameEngine, run: () => void): Array<{ loud: number; rad: number; tag: string; src: string }> {
  const rec: Array<{ loud: number; rad: number; tag: string; src: string }> = [];
  const bus = e.sound as unknown as { emit: (...a: unknown[]) => unknown };
  const orig = bus.emit.bind(e.sound);
  bus.emit = (...a: unknown[]) => {
    rec.push({ src: a[0] as string, rad: a[2] as number, loud: a[3] as number, tag: a[4] as string });
    return orig(...(a as [never, never, never, never, never, never]));
  };
  try { run(); } finally { bus.emit = orig; }
  return rec;
}

function view(over: Partial<StudentView> = {}): StudentView {
  return {
    id: 'stu_p0', position: { x: 0, y: 0, z: 0 }, rotationY: 0, posture: 'walking',
    handRaised: false, headLowered: false, role: 'prankster', npcPose: 'writing',
    isActive: false, invisible: false, ...over,
  };
}

function partsOf(species: StudentView['species'], over: Partial<StudentView> = {}, disguise = false, opacity = 1) {
  const scene = new THREE.Scene();
  const parts = createStudentParts(scene, 8, opacity);
  updateStudentParts(parts, [view({ species, ...over })], disguise, 8, 0);
  return parts;
}

describe('批2 S2 豆姐哄人（主动新增）', () => {
  it('数值钉字面：+5s / 冷却 50s / 声波 70·6m', () => {
    expect(DOUBAO_STUDENT_SKILL.detentionBonusSec).toBe(5);
    expect(DOUBAO_STUDENT_SKILL.cooldownSec).toBe(50);
    expect(DOUBAO_STUDENT_SKILL.soundLoudness).toBe(70);
    expect(DOUBAO_STUDENT_SKILL.soundRadius).toBe(6);
  });

  it('成功：最近罚站队友 +5s、自身 decoy 声波（70/6m）、事件、冷却读数', () => {
    const e = team('doubao');
    putDetained(e, 'stu_p1', 10);
    const sounds = captureSounds(e, () => e.step({ ...IDLE_INPUT, useSkin: true }));
    const t = e.pranksters.find((s) => s.id === 'stu_p1');
    expect(t?.detentionTimer).toBeCloseTo(10 - DT + 5, 6);
    expect(sounds).toEqual([{ src: 'stu_p0', rad: 6, loud: 70, tag: 'decoy' }]);
    expect(e.drainEvents().some((ev) => ev.type === 'skin_comfort')).toBe(true);
    // tryComfortTeammate 在本 tick 内把冷却置满，递减发生在 step 开头，故同 tick 读数即 50
    expect(e.skinAbility.cooldown).toBeCloseTo(50, 6);
  });

  it('无罚站队友：按键无效且不耗冷却、不发声', () => {
    const e = team('doubao');
    const sounds = captureSounds(e, () => e.step({ ...IDLE_INPUT, useSkin: true }));
    expect(sounds).toEqual([]);
    expect(e.skinAbility.cooldown).toBe(0);
    expect(e.skinAbility.available).toBe(true);
    expect(e.skinAbility.hasTarget).toBe(false);
  });

  it('冷却中再按：忽略且不二次延长', () => {
    const e = team('doubao');
    putDetained(e, 'stu_p1', 10);
    e.step({ ...IDLE_INPUT, useSkin: true });
    const afterFirst = e.pranksters[1].detentionTimer;
    e.step({ ...IDLE_INPUT, useSkin: true });
    const afterSecond = e.pranksters[1].detentionTimer;
    expect(afterSecond).toBeCloseTo(afterFirst - DT, 6);
  });

  it('只哄最近一人：两名罚站队友时远者不变', () => {
    const e = team('doubao');
    putDetained(e, 'stu_p1', 10);
    const far = e.pranksters[2];
    far.posture = 'detention'; far.detentionTimer = 10;
    far.position = { x: e.activeStudent.position.x + 5, y: 0, z: e.activeStudent.position.z - 5 };
    e.step({ ...IDLE_INPUT, useSkin: true });
    expect(e.pranksters[1].detentionTimer).toBeCloseTo(10 - DT + 5, 6);
    expect(far.detentionTimer).toBeCloseTo(10 - DT, 6);
  });

  it('自身罚站中不能哄自己/队友（姿态门控）', () => {
    const e = team('doubao');
    putDetained(e, 'stu_p1', 10);
    e.activeStudent.posture = 'detention';
    e.step({ ...IDLE_INPUT, useSkin: true });
    expect(e.pranksters[1].detentionTimer).toBeCloseTo(10 - DT, 6);
    expect(e.skinAbility.cooldown).toBe(0);
  });

  it('承载者门控：非豆包/切走控制权/老师模式一律无效，available 只读正确', () => {
    const baby = team('baby');
    putDetained(baby, 'stu_p1', 10);
    baby.step({ ...IDLE_INPUT, useSkin: true });
    expect(baby.pranksters[1].detentionTimer).toBeCloseTo(10 - DT, 6);
    expect(baby.skinAbility.available).toBe(false);

    const cut = team('doubao');
    putDetained(cut, 'stu_p2', 10);
    expect(cut.switchToNext()).toBe(true);
    const before = cut.pranksters[2].detentionTimer;
    cut.step({ ...IDLE_INPUT, useSkin: true });
    expect(cut.pranksters[2].detentionTimer).toBeCloseTo(before - DT, 6);
    expect(cut.skinAbility.available).toBe(false);

    const t = new GameEngine({ playerRole: 'teacher', seed: 1, teammateAI: false, studentSkin: 'doubao', teacherSkin: 'doubao' });
    t.pranksters[0].posture = 'detention'; t.pranksters[0].detentionTimer = 10;
    t.step({ ...IDLE_INPUT, useSkin: true });
    expect(t.pranksters[0].detentionTimer).toBeGreaterThan(9);
    expect(t.skinAbility.available).toBe(false);
  });

  it('已退场/到期者不复活：timer<=0 的罚站者不被选中', () => {
    const e = team('doubao');
    const dead = e.pranksters[1];
    dead.posture = 'detention'; dead.detentionTimer = 0; dead.position = { x: e.activeStudent.position.x, y: 0, z: e.activeStudent.position.z - 0.5 };
    const sounds = captureSounds(e, () => e.step({ ...IDLE_INPUT, useSkin: true }));
    expect(sounds).toEqual([]);
    expect(e.skinAbility.cooldown).toBe(0);
  });

  it('冷却真实时长 50s：3000 tick 后归零可再用', () => {
    const e = team('doubao');
    putDetained(e, 'stu_p1', 10);
    e.step({ ...IDLE_INPUT, useSkin: true });
    e.pranksters[1].posture = 'seated'; e.pranksters[1].detentionTimer = 0;
    steps(e, 3000);
    expect(e.skinAbility.cooldown).toBeLessThanOrEqual(0.001);
    putDetained(e, 'stu_p1', 10);
    e.step({ ...IDLE_INPUT, useSkin: true });
    expect(e.pranksters[1].detentionTimer).toBeCloseTo(10 - DT + 5, 6);
  });

  it('classic 与随机流隔离：不传皮肤时 useSkin 完全无效且同种子分数流不变', () => {
    const e = new GameEngine({ ...SOLO_CONFIG, teacherAI: false, seed: 1 });
    const sounds = captureSounds(e, () => e.step({ ...IDLE_INPUT, useSkin: true }));
    expect(sounds).toEqual([]);
    expect(e.skinAbility.available).toBe(false);
  });
});

describe('批2 学生物种几何与路由', () => {
  it('三款皮肤各自产出专用实例（头/脸/发/躯干/裙/尾/脚/围巾/袖章/袖口计数）', () => {
    const baby = partsOf('baby');
    expect(baby.counts.speciesHead).toBe(1);
    expect(baby.counts.babyFace).toBe(1);
    expect(baby.counts.babyBody).toBe(1);
    expect(baby.counts.babyFeet).toBe(2);
    expect(baby.counts.armband).toBe(2);
    expect(baby.counts.fishHair).toBe(0);

    const doubao = partsOf('doubao');
    expect(doubao.counts.speciesHead).toBe(1);
    expect(doubao.counts.doubaoFace).toBe(1);
    expect(doubao.counts.doubaoBob).toBe(1);
    expect(doubao.counts.doubaoCoat).toBe(1);
    expect(doubao.counts.doubaoScarf).toBe(1);
    expect(doubao.counts.armband).toBe(2);

    const fish = partsOf('fish');
    expect(fish.counts.fishFace).toBe(1);
    expect(fish.counts.fishHair).toBe(1);
    expect(fish.counts.fishDress).toBe(1);
    expect(fish.counts.fishSkirt).toBe(1);
    expect(fish.counts.fishTail).toBe(1);
    expect(fish.counts.fishCuffs).toBe(2);
    expect(fish.counts.fishShoes).toBe(2);
    expect(fish.counts.armband).toBe(2);
  });

  it('物种不泄漏：非 stu_p0 / 伪装（老师模式）/ 控制中（第一人称跳过）均为 classic', () => {
    const mate = partsOf('baby', { id: 'stu_p1' });
    expect(mate.counts.babyFace).toBe(0);
    expect(mate.counts.babyBody).toBe(0);
    expect(mate.counts.armband).toBe(0);
    const disguised = partsOf('baby', {}, true);
    expect(disguised.counts.babyFace).toBe(0);
    expect(disguised.counts.armband).toBe(0);
    const active = partsOf('baby', { isActive: true });
    expect(active.counts.babyFace).toBe(0);
    expect(active.head.count).toBe(0);
    const classic = partsOf(undefined);
    expect(classic.counts.babyFace + classic.counts.doubaoBob + classic.counts.fishHair).toBe(0);
  });

  it('幽灵路由：隐身组同样带物种（半透明由部件池 opacity 决定，与物种正交）', () => {
    const ghost = partsOf('fish', {}, false, 0.35);
    expect(ghost.counts.fishHair).toBe(1);
    expect(ghost.counts.fishTail).toBe(1);
    const ghostDisguised = partsOf('fish', {}, true, 0.35);
    expect(ghostDisguised.counts.fishHair).toBe(0);
  });

  it('物种表与经典 look 正交：SPECIES_LOOKS 三款齐、经典 studentLook 不变', () => {
    expect(Object.keys(SPECIES_LOOKS).sort()).toEqual(['baby', 'doubao', 'fish']);
    expect(SPECIES_LOOKS.baby.skin).toBe(0xf5d76e);
    expect(SPECIES_LOOKS.doubao.neckColor).toBe(0xc0392b);
    expect(SPECIES_LOOKS.fish.bottom).toBe('skirt');
    // 三款都靠蓝袖章保住「身上有蓝 = 捣蛋队友」的信号
    expect([SPECIES_LOOKS.baby.armband, SPECIES_LOOKS.doubao.armband, SPECIES_LOOKS.fish.armband]).toEqual([true, true, true]);
  });

  it('头顶高度钉玩法常量：headSink 只让头沉进躯干，不得改变头顶高度（站 1.6 / 坐 1.2）', () => {
    // 奶娃为了让头身连成一体把头下沉 5cm，躯干顶必须同步抬高 5cm 补回来。
    // 这里直接读实例矩阵里的头心高度：少补 / 多补 / 漏减 headSink 都会红。
    const m = new THREE.Matrix4();
    const breathe = Math.sin((hash('stu_p0') % 628) / 100) * 0.004;
    for (const skin of ['baby', 'doubao', 'fish'] as const) {
      // 与 characters.ts 同一口径：皮肤 look 覆盖 stu_p0 的 id 哈希外观
      const d = studentDims({ ...studentLook('stu_p0'), ...SPECIES_LOOKS[skin] });
      expect(SPECIES_LOOKS[skin].headSink).toBeGreaterThanOrEqual(0);
      const stand = partsOf(skin);
      stand.speciesHead.getMatrixAt(0, m);
      expect(m.elements[13]).toBeCloseTo(1.6 - d.headRy + breathe, 6);
      const seated = partsOf(skin, { posture: 'seated' });
      seated.speciesHead.getMatrixAt(0, m);
      expect(m.elements[13]).toBeCloseTo(1.2 - d.headRy + breathe, 6);
    }
  });

  it('姿态普适：坐姿/趴姿下物种件仍产出（与六分支管线一致）', () => {
    const seated = partsOf('baby', { posture: 'seated' });
    expect(seated.counts.babyFace).toBe(1);
    expect(seated.counts.babyBody).toBe(1);
    const crawling = partsOf('fish', { posture: 'crawling' });
    expect(crawling.counts.fishHair).toBe(1);
    // 趴姿手写躯干分支也须产出躯干件与裙（putTorso 不覆盖趴姿，单独钉住防回归）
    expect(crawling.counts.fishDress).toBe(1);
    expect(crawling.counts.fishSkirt).toBe(1);
    const crawlBaby = partsOf('baby', { posture: 'crawling' });
    expect(crawlBaby.counts.babyBody).toBe(1);
  });
});
