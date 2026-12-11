import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ITEM_EFFECT, ITEM_SLOTS } from '../src/data/items';
import { LUNCH_SPOT, OFFICE_DESK, PLIERS_SPOT } from '../src/data/maps';
import { FOODS, foodIndexFor, foodOf } from '../src/data/foods';
import { SPECIAL_TASKS, TASKS } from '../src/data/tasks';
import { MISCHIEF_MUSIC } from '../src/data/music';
import { GameEngine, IDLE_INPUT, type InputSnapshot } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import type { StudentEntity } from '../src/types/game';
import {
  allStudentMeshes,
  createStudentParts,
  updateStudentParts,
  type StudentView,
} from '../src/renderer/characters';
import { foodGeometries, phoneGeometry, pliersGeometry } from '../src/renderer/propGeometry';
import { AudioManager } from '../src/audio/AudioManager';

/**
 * 2026-12-11 需求批次：捣蛋音乐（100 秒后每秒 +25，仅学生模式）、钳子（办公室拿、无限次、夹人定身 5 秒）、
 * 零食花样（表现层换花样，数值不动）、手机发消息提示音事件、手持道具渲染。
 */

const DT = GameEngine.FIXED_DT;
const PLIERS_SLOT = ITEM_SLOTS.indexOf('pliers');

function run(e: GameEngine, seconds: number, input: Partial<InputSnapshot> = {}): void {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) e.step({ ...IDLE_INPUT, ...input });
}

/** 沙盒局：没有老师 AI、队友全程挂机，分数只可能来自音乐加成。 */
function sandbox(): GameEngine {
  return new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1 });
}

/** 把玩家学生放到办公室文件柜前走一步：自动拿到钳子。 */
function takePliers(e: GameEngine, s: StudentEntity): void {
  s.posture = 'walking';
  s.position = { x: PLIERS_SPOT.x - 0.4, y: 0, z: PLIERS_SPOT.z };
  e.step({ ...IDLE_INPUT });
  expect(e.hasPliers).toBe(true);
}

describe('捣蛋音乐加分', () => {
  it('学生模式：100 秒前一分不加，100 秒起每秒 +25，到下课共 140 次 = 3500', () => {
    const e = sandbox();
    run(e, 99.5);
    expect(e.match.prankScore).toBe(0);
    expect(e.mischiefMusicActive).toBe(false);
    run(e, 1.0);
    expect(e.match.prankScore).toBe(MISCHIEF_MUSIC.scorePerSec);
    expect(e.mischiefMusicActive).toBe(true);
    run(e, 1.0);
    expect(e.match.prankScore).toBe(2 * MISCHIEF_MUSIC.scorePerSec);
    expect(e.stats.musicBonus).toBe(2 * MISCHIEF_MUSIC.scorePerSec);
    // 一直跑到下课前：140 秒 × 25
    run(e, 239.5 - 101.5);
    expect(e.stats.musicBonus).toBe(140 * MISCHIEF_MUSIC.scorePerSec);
    expect(e.match.prankScore).toBe(140 * MISCHIEF_MUSIC.scorePerSec);
  });

  it('老师模式不触发：AI 捣蛋学生拿不到音乐分', () => {
    const e = new GameEngine({
      playerRole: 'teacher',
      pranksterCount: 4,
      withNpcs: false,
      teammateAI: false,
      seed: 3,
    });
    run(e, 150);
    expect(e.mischiefMusicActive).toBe(false);
    expect(e.stats.musicBonus).toBe(0);
    expect(e.match.prankScore).toBe(0);
  });

  it('对局结束后不再加分', () => {
    const e = sandbox();
    run(e, 130);
    const before = e.match.prankScore;
    expect(before).toBeGreaterThan(0);
    // 人为把对局推到结束：之后 step 直接返回，分数不再变化
    e.match.prankScore = e.match.targetPrankScore;
    e.step({ ...IDLE_INPUT });
    expect(e.match.phase).toBe('ended');
    const frozen = e.match.prankScore;
    run(e, 5);
    expect(e.match.prankScore).toBe(frozen);
  });
});

describe('钳子', () => {
  it('开局没有钳子；没拿就按 6 只会提示「还没拿」', () => {
    const e = sandbox();
    expect(PLIERS_SLOT).toBe(5);
    expect(e.hasPliers).toBe(false);
    expect(e.activeStudent.inventory.pliers).toBeUndefined();
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    expect(e.drainEvents().some((x) => x.type === 'item_empty' && x.item === 'pliers')).toBe(true);
    expect(e.stats.clamps).toBe(0);
  });

  it('走到办公室文件柜前自动拿到：全队每人一份，次数无限', () => {
    const e = sandbox();
    const s = e.activeStudent;
    // 离得远拿不到
    s.posture = 'walking';
    s.position = { x: 0.5, y: 0, z: 2.0 };
    e.step({ ...IDLE_INPUT });
    expect(e.hasPliers).toBe(false);
    takePliers(e, s);
    for (const p of e.pranksters) expect(p.inventory.pliers).toBe(Number.POSITIVE_INFINITY);
    expect(e.drainEvents().some((x) => x.type === 'pliers_taken')).toBe(true);
  });

  it('夹住 NPC 同学：定身 5 秒，到点自动恢复端坐', () => {
    const e = sandbox();
    const s = e.activeStudent;
    takePliers(e, s);
    const npc = e.students.find((x) => x.role === 'npc');
    if (!npc) throw new Error('沙盒局应当带 NPC');
    s.posture = 'walking';
    s.position = { x: npc.position.x + 0.5, y: 0, z: npc.position.z };
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    expect(npc.posture).toBe('stunned');
    expect(npc.stunTimer).toBeGreaterThan(ITEM_EFFECT.pliersStunSec - 0.1);
    const ev = e.drainEvents();
    expect(ev.some((x) => x.type === 'student_clamped' && x.targetId === npc.id)).toBe(true);
    expect(e.stats.clamps).toBe(1);
    run(e, ITEM_EFFECT.pliersStunSec - 0.5);
    expect(npc.posture).toBe('stunned');
    run(e, 1.0);
    expect(npc.posture).toBe('seated');
    expect(npc.stunTimer).toBe(0);
  });

  it('AI 队友也能夹：被夹的队友定身期间不动，到点恢复原姿态', () => {
    const e = sandbox();
    const s = e.activeStudent;
    takePliers(e, s);
    const mate = e.pranksters[1];
    s.posture = 'walking';
    s.position = { x: mate.position.x + 0.5, y: 0, z: mate.position.z };
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    expect(mate.posture).toBe('stunned');
    const frozen = { x: mate.position.x, z: mate.position.z };
    run(e, ITEM_EFFECT.pliersStunSec - 0.5);
    expect(mate.posture).toBe('stunned');
    expect(Math.hypot(mate.position.x - frozen.x, mate.position.z - frozen.z)).toBeLessThan(1e-6);
    run(e, 1.0);
    expect(mate.posture).toBe('seated');
  });

  it('附近没人就夹空，不消耗；冷却中连按无效；定身中的人不会被再夹', () => {
    const e = sandbox();
    const s = e.activeStudent;
    takePliers(e, s);
    s.posture = 'walking';
    // 教室前排左侧过道：1.6m 内没有同学
    s.position = { x: 0.5, y: 0, z: 2.0 };
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    expect(e.drainEvents().some((x) => x.type === 'pliers_miss')).toBe(true);
    expect(e.stats.clamps).toBe(0);

    // 夹空同样会起 0.4s 冷却：等它过去再站到同学旁边连按两下
    run(e, ITEM_EFFECT.pliersCooldownSec + 0.1);
    const npc = e.students.find((x) => x.role === 'npc');
    if (!npc) throw new Error('沙盒局应当带 NPC');
    s.position = { x: npc.position.x + 0.5, y: 0, z: npc.position.z };
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    expect(e.drainEvents().filter((x) => x.type === 'student_clamped')).toHaveLength(1);
    expect(npc.posture).toBe('stunned');

    run(e, ITEM_EFFECT.pliersCooldownSec + 0.1);
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    const again = e.drainEvents();
    expect(again.some((x) => x.type === 'student_clamped' && x.targetId === npc.id)).toBe(false);
    expect(s.inventory.pliers).toBe(Number.POSITIVE_INFINITY);
  });

  it('不夹自己、退场、罚站、押送、定身中的人', () => {
    const e = sandbox();
    const s = e.activeStudent;
    takePliers(e, s);
    const npc = e.students.find((x) => x.role === 'npc');
    if (!npc) throw new Error('沙盒局应当带 NPC');
    // 办公室文件柜前：教室里的人全都够不着，只有我们手动搬过来的这名 NPC 在范围内
    const spot = { x: PLIERS_SPOT.x - 0.4, y: 0, z: PLIERS_SPOT.z };
    const near = { x: spot.x + 0.5, y: 0, z: spot.z };
    s.posture = 'walking';
    s.position = { ...spot };
    for (const posture of ['expelled', 'detention', 'escort'] as const) {
      run(e, ITEM_EFFECT.pliersCooldownSec + 0.05);
      npc.posture = posture;
      npc.position = { ...near };
      e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
      const ev = e.drainEvents();
      expect(ev.some((x) => x.type === 'student_clamped')).toBe(false);
      expect(ev.some((x) => x.type === 'pliers_miss')).toBe(true);
    }
    // 定身中：先等冷却，再把人置为定身（不能先置位再跑——定身回收循环会把他放回去）
    run(e, ITEM_EFFECT.pliersCooldownSec + 0.05);
    npc.posture = 'stunned';
    npc.stunTimer = ITEM_EFFECT.pliersStunSec;
    npc.position = { ...near };
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    const ev = e.drainEvents();
    expect(ev.some((x) => x.type === 'student_clamped')).toBe(false);
    expect(ev.some((x) => x.type === 'pliers_miss')).toBe(true);
    // 把人挪走：原地只剩自己，自己永远不是目标
    npc.posture = 'seated';
    npc.stunTimer = 0;
    npc.position = { x: 5, y: 0, z: 6 };
    run(e, ITEM_EFFECT.pliersCooldownSec + 0.05);
    e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
    expect(e.drainEvents().some((x) => x.type === 'pliers_miss')).toBe(true);
  });

  it('次数无限：连按 30 次不出现「用完了」，道具栏一直是满的', () => {
    const e = sandbox();
    const s = e.activeStudent;
    takePliers(e, s);
    const npc = e.students.find((x) => x.role === 'npc');
    if (!npc) throw new Error('沙盒局应当带 NPC');
    s.posture = 'walking';
    let empty = 0;
    for (let i = 0; i < 30; i++) {
      s.position = { x: npc.position.x + 0.5, y: 0, z: npc.position.z };
      e.step({ ...IDLE_INPUT, useItem: PLIERS_SLOT });
      for (const ev of e.drainEvents()) if (ev.type === 'item_empty') empty++;
      run(e, ITEM_EFFECT.pliersCooldownSec + 0.1);
    }
    expect(empty).toBe(0);
    expect(s.inventory.pliers).toBe(Number.POSITIVE_INFINITY);
    expect(e.stats.clamps).toBeGreaterThan(0);
  });
});

describe('零食花样（纯表现层）', () => {
  it('第一次一定是干脆面，之后按列表轮换，六种不重样', () => {
    expect(FOODS).toHaveLength(6);
    expect(foodOf(0).id).toBe('noodle');
    expect(foodOf(0).name).toBe('干脆面');
    const seen = new Set<string>();
    for (let i = 0; i < FOODS.length; i++) seen.add(foodOf(i).id);
    expect(seen.size).toBe(FOODS.length);
    expect(foodOf(FOODS.length).id).toBe(foodOf(0).id);
    expect(foodOf(FOODS.length + 1).id).toBe(foodOf(1).id);
    expect(foodIndexFor(-1)).toBe(FOODS.length - 1);
  });

  it('偷吃任务的数值一个都没动：时长 / 分数 / 声波节拍', () => {
    expect(TASKS.snack.durationSec).toBe(4);
    expect(TASKS.snack.score).toBe(120);
    expect(TASKS.snack.soundIntervalSec).toBe(1);
    expect(TASKS.snack.soundRadius).toBe(5.5);
    expect(TASKS.snack.soundLoudness).toBe(60);
  });
});

describe('手机发消息提示音事件', () => {
  it('桌底玩手机：每 2 秒一次 phone_ping，不再发咬碎声 bite', () => {
    const e = sandbox();
    const s = e.activeStudent;
    s.posture = 'crawling';
    e.drainEvents();
    run(e, 5.5, { interact: true });
    const ev = e.drainEvents();
    expect(ev.filter((x) => x.type === 'phone_ping')).toHaveLength(2);
    expect(ev.some((x) => x.type === 'bite')).toBe(false);
  });

  it('端坐偷吃：仍然是咬碎声 bite，没有 phone_ping', () => {
    const e = sandbox();
    e.drainEvents();
    run(e, 3.5, { interact: true });
    const ev = e.drainEvents();
    expect(ev.filter((x) => x.type === 'bite')).toHaveLength(3);
    expect(ev.some((x) => x.type === 'phone_ping')).toBe(false);
  });
});

describe('手持道具渲染', () => {
  const base: StudentView = {
    id: 'stu_p1',
    position: { x: 0, y: 0, z: 0 },
    rotationY: 0,
    posture: 'seated',
    handRaised: false,
    headLowered: false,
    role: 'prankster',
    npcPose: 'writing',
    isActive: false,
    invisible: false,
  };

  function allFinite(parts: ReturnType<typeof createStudentParts>): boolean {
    for (const m of allStudentMeshes(parts)) {
      const arr = m.instanceMatrix.array;
      for (let i = 0; i < m.count * 16; i++) if (!Number.isFinite(arr[i])) return false;
    }
    return true;
  }

  it('抬手偷吃：手里是第 food 种零食；平时手里什么都没有', () => {
    const scene = new THREE.Scene();
    const parts = createStudentParts(scene, 8);
    updateStudentParts(parts, [{ ...base }], false, 8, 0);
    expect(parts.counts.foods.reduce((a, b) => a + b, 0)).toBe(0);
    expect(parts.counts.phone).toBe(0);
    for (let i = 0; i < FOODS.length; i++) {
      updateStudentParts(parts, [{ ...base, handRaised: true, food: i }], false, 8, 0);
      expect(parts.counts.foods[i]).toBe(1);
      expect(parts.counts.foods.reduce((a, b) => a + b, 0)).toBe(1);
      expect(parts.foods[i].count).toBe(1);
    }
    expect(allFinite(parts)).toBe(true);
  });

  it('低头玩手机：手里有手机；换姿态后清零', () => {
    const scene = new THREE.Scene();
    const parts = createStudentParts(scene, 8);
    updateStudentParts(parts, [{ ...base, posture: 'crawling', headLowered: true }], false, 8, 0);
    expect(parts.counts.phone).toBe(1);
    expect(parts.phone.count).toBe(1);
    expect(allFinite(parts)).toBe(true);
    updateStudentParts(parts, [{ ...base, posture: 'crawling', headLowered: false }], false, 8, 0);
    expect(parts.counts.phone).toBe(0);
    expect(parts.phone.count).toBe(0);
  });

  it('老师模式照画：伪装不改变手持道具', () => {
    const scene = new THREE.Scene();
    const parts = createStudentParts(scene, 8);
    updateStudentParts(parts, [{ ...base, handRaised: true, food: 2 }], true, 8, 0);
    expect(parts.counts.foods[2]).toBe(1);
  });

  it('六种零食 / 手机 / 钳子几何都带顶点色且非空', () => {
    const geos = foodGeometries();
    expect(geos).toHaveLength(FOODS.length);
    for (const g of [...geos, phoneGeometry(), pliersGeometry()]) {
      expect(g.attributes.position.count).toBeGreaterThan(0);
      expect(g.attributes.color).toBeDefined();
    }
  });
});

describe('音频：没有 AudioContext 时静默', () => {
  it('startMusic / stopMusic / play 都是空操作，不抛异常', () => {
    const a = new AudioManager();
    expect(a.musicOn).toBe(false);
    a.startMusic();
    expect(a.musicOn).toBe(false);
    a.stopMusic();
    a.play('message', { x: 0, y: 0, z: 0 });
    a.play('clamp', { x: 0, y: 0, z: 0 });
    a.play('pickup', { x: 0, y: 0, z: 0 });
    expect(a.played).toBe(0);
  });
});

describe('办公室状态', () => {
  it('偷吃老师午饭之后饭盒清空（lunchEaten）', () => {
    const e = sandbox();
    const s = e.activeStudent;
    expect(e.lunchEaten).toBe(false);
    expect(e.hasPliers).toBe(false);
    s.posture = 'walking';
    s.position = { x: LUNCH_SPOT.x, y: 0, z: OFFICE_DESK.minZ - 0.4 };
    run(e, (SPECIAL_TASKS.lunch.holdSec ?? 5) + 0.2, { interact: true });
    expect(e.lunchEaten).toBe(true);
    // 5 秒多就吃完：远没到 100 秒，分数只能是午饭那一份
    expect(e.match.prankScore).toBe(SPECIAL_TASKS.lunch.score);
  });
});

