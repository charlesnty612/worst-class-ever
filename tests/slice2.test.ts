import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { SOLO_CONFIG, TEAM_CONFIG } from '../src/core/headless';
import { ITEM_EFFECT, ITEMS } from '../src/data/items';
import { DETENTION, RESCUE } from '../src/data/teachers';
import { isPointVisible } from '../src/core/Physics3D';
import type { EngineEvent } from '../src/types/game';

/** 隔离配置：没有老师 AI、没有队友 AI，只测机制本身。 */
function isolated(): GameEngine {
  return new GameEngine({ ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1 });
}

/** 推进到所有抛射物落地。 */
function stepUntilLanded(engine: GameEngine, maxTicks = 600): void {
  for (let i = 0; i < maxTicks && engine.projectiles.active.length > 0; i++) {
    engine.step(IDLE_INPUT);
  }
}

describe('学生道具落地效果（方案 §3.5）', () => {
  it('纸飞机：落点发出假声波（引诱老师）', () => {
    const engine = isolated();
    const before = engine.sound.emittedCount;
    engine.step({ ...IDLE_INPUT, useItem: 0 });
    expect(engine.projectiles.active.length).toBe(1);
    stepUntilLanded(engine);
    expect(engine.sound.emittedCount).toBe(before + 1);
  });

  it('烟雾弹：生成 2.2m 浓烟区并真的阻断视线，6 秒后消散', () => {
    const engine = isolated();
    engine.step({ ...IDLE_INPUT, useItem: 1 });
    stepUntilLanded(engine);
    expect(engine.smokes.length).toBe(1);
    const smoke = engine.smokes[0];
    expect(smoke.radius).toBe(ITEM_EFFECT.smokeRadius);

    // 烟团落点贴着黑板墙，取房间内、烟团范围内的点做对照：
    // 无烟时该点对 5m 外的眼位可见，有烟时被挡。
    const eye = { x: smoke.position.x + 5, y: 1.65, z: smoke.position.z + 1.0 };
    const target = { x: smoke.position.x, y: 1.0, z: smoke.position.z + 1.0 };
    expect(Math.hypot(target.x - smoke.position.x, target.z - smoke.position.z)).toBeLessThan(smoke.radius);
    expect(isPointVisible(eye, target, 13, engine.colliders, [])).toBe(true);
    expect(isPointVisible(eye, target, 13, engine.colliders, engine.smokes)).toBe(false);

    for (let i = 0; i < Math.ceil(ITEM_EFFECT.smokeSec * 60) + 2; i++) engine.step(IDLE_INPUT);
    expect(engine.smokes.length).toBe(0);
  });

  it('闪光弹：落点半径内的老师被致盲 3 秒', () => {
    const engine = isolated();
    expect(engine.teacher.blindTimer).toBe(0);
    engine.step({ ...IDLE_INPUT, useItem: 2 });
    stepUntilLanded(engine);
    expect(engine.teacher.blindTimer).toBe(ITEM_EFFECT.blindSec);
    expect(engine.drainEvents().some((e) => e.type === 'teacher_blind')).toBe(true);
  });

  it('道具次数用完后按无效，并给出提示', () => {
    const engine = isolated();
    const uses = ITEMS.paper_plane.uses;
    for (let i = 0; i < uses; i++) {
      engine.step({ ...IDLE_INPUT, useItem: 0 });
      stepUntilLanded(engine);
    }
    engine.drainEvents();
    engine.step({ ...IDLE_INPUT, useItem: 0 });
    expect(engine.projectiles.active.length).toBe(0);
    const evs = engine.drainEvents();
    expect(evs.some((e) => e.type === 'item_empty')).toBe(true);
  });

  it('学生道具不会误伤学生（只有老师的粉笔 / 黑板擦会击晕）', () => {
    const engine = isolated();
    const me = engine.activeStudent;
    engine.step({ ...IDLE_INPUT, useItem: 0 });
    stepUntilLanded(engine);
    expect(me.posture).toBe('seated');
    expect(engine.pranksters.every((s) => s.posture !== 'stunned')).toBe(true);
  });
});

describe('Tab 灵魂切人（方案 §3.2-2）', () => {
  it('循环切到下一名自由队友', () => {
    const engine = isolated();
    expect(engine.activeStudent.id).toBe('stu_p0');
    engine.step({ ...IDLE_INPUT, switchNext: true });
    expect(engine.activeStudent.id).toBe('stu_p1');
    engine.step({ ...IDLE_INPUT, switchNext: true });
    expect(engine.activeStudent.id).toBe('stu_p2');
    engine.step({ ...IDLE_INPUT, switchNext: true });
    expect(engine.activeStudent.id).toBe('stu_p3');
    engine.step({ ...IDLE_INPUT, switchNext: true });
    expect(engine.activeStudent.id).toBe('stu_p0');
    // isPlayer 跟着控制权走
    expect(engine.pranksters.filter((s) => s.isPlayer).length).toBe(1);
  });

  it('没有自由队友时 Tab 无效并给出提示', () => {
    const engine = isolated();
    for (const s of engine.pranksters) {
      if (s.id === 'stu_p0') continue;
      s.posture = 'detention';
      s.detentionTimer = DETENTION.timerSec;
    }
    engine.drainEvents();
    engine.step({ ...IDLE_INPUT, switchNext: true });
    expect(engine.activeStudent.id).toBe('stu_p0');
    expect(engine.drainEvents().some((e) => e.type === 'switch_denied')).toBe(true);
  });
});

describe('拍肩解救（方案 §3.2 方式 1）', () => {
  it('自由队友站在旁边按住 E 读条 1s 救回，且控制权自动切回被救者', () => {
    const engine = isolated();
    const victim = engine.pranksters[1];
    engine.arrestStudent(victim);
    engine.completeEscort(victim);
    expect(victim.posture).toBe('detention');

    const me = engine.activeStudent;
    expect(me.id).toBe('stu_p0');
    me.posture = 'walking';
    me.position = { x: victim.position.x, y: 0, z: victim.position.z + 0.8 };

    // 读条不足 1s 时不能救回
    for (let i = 0; i < 30; i++) engine.step({ ...IDLE_INPUT, interact: true });
    expect(victim.posture).toBe('detention');

    for (let i = 0; i < Math.ceil(RESCUE.holdSec * 60) + 5; i++) {
      engine.step({ ...IDLE_INPUT, interact: true });
    }
    expect(victim.posture).toBe('walking');
    expect(engine.activeStudent.id).toBe(victim.id);
    const evs = engine.drainEvents();
    expect(evs.some((e) => e.type === 'rescue' && e.studentId === victim.id)).toBe(true);
  });

  it('站得不够近（>1.3m）救不了', () => {
    const engine = isolated();
    const victim = engine.pranksters[1];
    engine.arrestStudent(victim);
    engine.completeEscort(victim);
    const me = engine.activeStudent;
    me.posture = 'walking';
    me.position = { x: victim.position.x, y: 0, z: victim.position.z + RESCUE.range + 0.5 };
    for (let i = 0; i < 120; i++) engine.step({ ...IDLE_INPUT, interact: true });
    expect(victim.posture).toBe('detention');
  });
});

describe('全军覆没（方案 §3.2-5）', () => {
  it('所有捣蛋学生同时罚站满 3 秒 ⇒ 老师提前获胜', () => {
    const engine = isolated();
    for (const s of engine.pranksters) {
      engine.arrestStudent(s);
      engine.completeEscort(s);
    }
    for (let i = 0; i < Math.ceil(DETENTION.wipeAllSec * 60) + 5; i++) engine.step(IDLE_INPUT);
    expect(engine.match.winner).toBe('teacher');
    expect(engine.match.endReason).toContain('全军覆没');
  });

  it('单人局不适用（需要 ≥2 名捣蛋学生）', () => {
    const engine = new GameEngine({ ...SOLO_CONFIG, teacherAI: false });
    const me = engine.activeStudent;
    engine.arrestStudent(me);
    engine.completeEscort(me);
    for (let i = 0; i < Math.ceil(DETENTION.wipeAllSec * 60) + 60; i++) engine.step(IDLE_INPUT);
    expect(engine.match.winner).toBeNull();
  });
});

describe('普通 NPC 同学（方案 §4.3）', () => {
  it('24 名 NPC 全程端坐，且不参与任何逻辑判定', () => {
    const engine = isolated();
    const npcs = engine.students.filter((s) => s.role === 'npc');
    expect(npcs.length).toBe(24);
    for (let i = 0; i < 600; i++) engine.step(IDLE_INPUT);
    for (const s of npcs) {
      expect(s.posture).toBe('seated');
      expect(s.suspicionLevel).toBe(0);
      expect(s.handRaised).toBe(false);
    }
    // 表现层姿态确实在轮换
    const poses = new Set(npcs.map((s) => s.npcPose));
    expect(poses.size).toBeGreaterThan(1);
  });

  it('空座位可以坐，NPC 的座位坐不了', () => {
    const engine = isolated();
    const me = engine.activeStudent;
    const npcSeat = engine.students.find((s) => s.role === 'npc')!.seatIndex;
    me.posture = 'walking';
    me.position = { ...engine.seats[npcSeat].standPoint };
    engine.step({ ...IDLE_INPUT, toggleSit: true });
    expect(me.posture).toBe('walking');

    const empty = engine.seats.find((s) => s.role === 'empty')!;
    me.position = { ...empty.standPoint };
    engine.step({ ...IDLE_INPUT, toggleSit: true });
    expect(me.posture).toBe('seated');
    expect(me.seatIndex).toBe(empty.index);
  });
});

describe('事件都带 studentId（UI 与统计依赖）', () => {
  it('抓捕 / 罚站 / 退场事件都能定位到具体学生', () => {
    const engine = isolated();
    const victim = engine.pranksters[2];
    engine.arrestStudent(victim);
    engine.completeEscort(victim);
    engine.expelStudent(victim);
    const evs: EngineEvent[] = engine.drainEvents();
    const types = evs.map((e) => e.type);
    expect(types).toContain('arrest');
    expect(types).toContain('detention_start');
    expect(types).toContain('expelled');
    for (const e of evs) {
      if (e.type === 'arrest' || e.type === 'detention_start' || e.type === 'expelled') {
        expect(e.studentId).toBe(victim.id);
      }
    }
  });
});
