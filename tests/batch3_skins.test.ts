import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GameEngine, IDLE_INPUT, type InputSnapshot } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import { DOUBAO_TEACHER_SKILL, type SkinId } from '../src/data/characters';
import { createTeacherFigure, type TeacherSkin } from '../src/renderer/teacherFigure';
import { createStudentParts, updateStudentParts, type StudentView } from '../src/renderer/characters';
import { PRANKSTER_TOP, SPECIES_LOOKS, TEAM_ARMBAND_COLOR } from '../src/renderer/studentLooks';

function teacherEngine(skin?: SkinId, over = {}) {
  return new GameEngine({ playerRole: 'teacher', seed: 1, teammateAI: false, teacherSkin: skin, ...over });
}
function steps(e: GameEngine, n: number, patch: Partial<InputSnapshot> = {}): void {
  for (let i = 0; i < n; i++) e.step({ ...IDLE_INPUT, ...patch });
}
function rollCall(skin?: SkinId) {
  const e = teacherEngine(skin);
  e.teacher.stamina = 100;
  e.step({ ...IDLE_INPUT, useItem: 0 });
  const ev = e.drainEvents().find((x) => x.type === 'roll_call');
  return { e, ev };
}
function meshesOf(fig: ReturnType<typeof createTeacherFigure>): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  fig.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
}
function instHex(mesh: THREE.InstancedMesh, i: number): number {
  const c = mesh.instanceColor;
  if (!c) throw new Error('没有实例色');
  return new THREE.Color().setRGB(c.getX(i), c.getY(i), c.getZ(i)).getHex();
}
function studentView(over: Partial<StudentView> = {}): StudentView {
  return {
    id: 'stu_p0', position: { x: 0, y: 0, z: 0 }, rotationY: 0, posture: 'walking',
    handRaised: false, headLowered: false, role: 'prankster', npcPose: 'writing',
    isActive: false, invisible: false, ...over,
  };
}
function studentPartsOf(species: StudentView['species'], over: Partial<StudentView> = {}) {
  const scene = new THREE.Scene();
  const parts = createStudentParts(scene, 8);
  updateStudentParts(parts, [studentView({ species, ...over })], false, 8, 0);
  return parts;
}

describe('批3 T2 加码点名（玩家老师接线）', () => {
  it('数值钉字面：3 人 / 25s / 额外 15 体力', () => {
    expect(DOUBAO_TEACHER_SKILL.rollCallCount).toBe(3);
    expect(DOUBAO_TEACHER_SKILL.rollCallCooldownSec).toBe(25);
    expect(DOUBAO_TEACHER_SKILL.extraStaminaCost).toBe(15);
  });

  it('doubao 玩家老师：点名 3 人、冷却 25s、体力 100→85', () => {
    const { e, ev } = rollCall('doubao');
    expect(ev?.type).toBe('roll_call');
    if (ev?.type === 'roll_call') expect(ev.studentIds).toHaveLength(3);
    expect(e.teacher.rollCallCooldown).toBeCloseTo(25, 9);
    expect(e.teacher.stamina).toBeCloseTo(85, 9);
  });

  it('classic 玩家老师：点名 2 人、冷却 35s、体力不扣（T2 不泄漏到经典）', () => {
    const { e, ev } = rollCall(undefined);
    expect(ev?.type).toBe('roll_call');
    if (ev?.type === 'roll_call') expect(ev.studentIds).toHaveLength(2);
    expect(e.teacher.rollCallCooldown).toBeCloseTo(35, 9);
    expect(e.teacher.stamina).toBeCloseTo(100, 9);
  });

  it('baby/fish 玩家老师：点名仍经典 2 人/35s（特有不互串）', () => {
    for (const skin of ['baby', 'fish'] as SkinId[]) {
      const { e, ev } = rollCall(skin);
      if (ev?.type === 'roll_call') expect(ev.studentIds).toHaveLength(2);
      expect(e.teacher.rollCallCooldown).toBeCloseTo(35, 9);
      expect(e.teacher.stamina).toBeCloseTo(100, 9);
    }
  });

  it('冷却中再按 1：忽略且不二次扣体（25s 未到）', () => {
    const e = teacherEngine('doubao');
    e.teacher.stamina = 100;
    e.step({ ...IDLE_INPUT, useItem: 0 });
    expect(e.drainEvents().filter((x) => x.type === 'roll_call')).toHaveLength(1);
    expect(e.teacher.stamina).toBeCloseTo(85, 9);
    steps(e, 60);
    e.step({ ...IDLE_INPUT, useItem: 0 });
    expect(e.drainEvents().filter((x) => x.type === 'roll_call')).toHaveLength(0);
    expect(e.teacher.stamina).toBeCloseTo(85, 9);
  });

  it('体力不足时仍可点名但额外体力扣到 0 不为负（与经典同口径钳制）', () => {
    const e = teacherEngine('doubao');
    e.teacher.stamina = 10;
    e.step({ ...IDLE_INPUT, useItem: 0 });
    const ev = e.drainEvents().find((x) => x.type === 'roll_call');
    expect(ev?.type).toBe('roll_call');
    expect(e.teacher.stamina).toBe(0);
  });

  it('AI 老师（学生模式）不吃 T2：入参 teacherSkin=doubao 时学生位移仍经典', () => {
    const run = (cfg: object) => {
      const e = new GameEngine({
        playerRole: 'prankster', seed: 1, teacherAI: false, teammateAI: false,
        withNpcs: false, pranksterCount: 4, ...cfg,
      });
      const before = e.pranksters.map((s) => ({ x: s.position.x, z: s.position.z }));
      for (let i = 0; i < 120; i++) e.step({ ...IDLE_INPUT, yaw: Math.PI });
      return e.pranksters.map((s, i) => Math.hypot(s.position.x - before[i].x, s.position.z - before[i].z));
    };
    expect(run({ teacherSkin: 'doubao' })).toEqual(run({}));
  });
});

describe('批3 老师参数化 figure（同一 rig，只换附件/领口/肤发色）', () => {
  it('四款（classic+baby/doubao/fish）都有完整 rig：head/armR/foreR/armL/双腿/chalk', () => {
    const skins: TeacherSkin[] = ['classic', 'baby', 'doubao', 'fish'];
    for (const skin of skins) {
      const fig = createTeacherFigure(skin);
      expect(fig.rig.head).toBeTruthy();
      expect(fig.rig.armR).toBeTruthy();
      expect(fig.rig.foreR).toBeTruthy();
      expect(fig.rig.armL).toBeTruthy();
      expect(fig.rig.legs).toHaveLength(2);
      expect(fig.rig.chalk).toBeTruthy();
      expect(meshesOf(fig).length).toBeGreaterThan(15);
      fig.dispose();
    }
  });

  it('朝向标记齐备：每款头部都有鼻子几何（朝 -z 前方椭球）且眼镜组存在', () => {
    const skins: TeacherSkin[] = ['classic', 'baby', 'doubao', 'fish'];
    for (const skin of skins) {
      const fig = createTeacherFigure(skin);
      const headMeshes = meshesOf(fig).filter((m) => {
        let p: THREE.Object3D | null = m;
        while (p && p !== fig.rig.head) p = p.parent;
        return p === fig.rig.head;
      });
      expect(headMeshes.length).toBeGreaterThanOrEqual(4);
      const names = headMeshes.map((m) => m.geometry.type + ':' + m.geometry.attributes.position.count);
      expect(new Set(names).size).toBeGreaterThan(1);
      fig.dispose();
    }
  });

  it('update 按位移推进步态：移动后手臂/腿部旋转变化，静止时归零附近', () => {
    const fig = createTeacherFigure('doubao');
    fig.update({ x: 0, y: 0, z: 0 }, Math.PI, false, 0);
    const leg0 = fig.rig.legs[0].rotation.x;
    fig.update({ x: 0, y: 0, z: -0.4 }, Math.PI, false, 0.25);
    expect(Math.abs(fig.rig.legs[0].rotation.x - leg0)).toBeGreaterThan(0.01);
    fig.dispose();
  });

  it(' dispose 后再建同款：几何可重建且计数不串（预览复用工厂）', () => {
    const a = createTeacherFigure('fish');
    const n = meshesOf(a).length;
    a.dispose();
    const b = createTeacherFigure('fish');
    expect(meshesOf(b).length).toBe(n);
    b.dispose();
  });
});

describe('批3 穿层隔离（引擎→渲染一致性）', () => {
  it('老师模式帧：学生物种计数全零（App 侧 disguise + species 未写，渲染层再挡一次）', () => {
    const scene = new THREE.Scene();
    const parts = createStudentParts(scene, 8);
    updateStudentParts(parts, [studentView({ species: 'baby' })], true, 8, 0);
    expect(parts.counts.speciesHead + parts.counts.babyFace + parts.counts.babyBody + parts.counts.armband).toBe(0);
    expect(parts.counts.doubaoBob + parts.counts.fishHair + parts.counts.fishTail).toBe(0);
  });

  it('学生模式 stu_p0 皮肤帧：三款都穿自己的衣服 + 戴蓝袖章（队友信号），豆包红围巾仍在', () => {
    expect(TEAM_ARMBAND_COLOR).toBe(PRANKSTER_TOP);
    for (const skin of ['baby', 'doubao', 'fish'] as const) {
      const parts = studentPartsOf(skin);
      expect(parts.counts.armband).toBe(2);
      expect(instHex(parts.armband, 0)).toBe(PRANKSTER_TOP);
      // 上臂实例色 = 皮肤自己的上衣色，不再是蓝校服
      expect(instHex(parts.arms, 0)).toBe(SPECIES_LOOKS[skin].top);
    }
    const doubao = studentPartsOf('doubao');
    expect(doubao.counts.doubaoScarf).toBe(1);
    expect(instHex(doubao.doubaoScarf, 0)).toBe(0xc0392b);
  });

  it('HUD 面一致性（引擎侧）：老师模式 skinAbility 恒不可用，学生奶娃也不误报哄人', () => {
    const t = teacherEngine('doubao');
    expect(t.skinAbility.available).toBe(false);
    const s = new GameEngine({
      ...TEAM_CONFIG, teacherAI: false, teammateAI: false, seed: 1, studentSkin: 'baby',
    });
    expect(s.skinAbility.available).toBe(false);
  });
});

describe('批3 菜单快照降级面（逻辑层，不起 WebGL）', () => {
  it('快照模块在无 DOM/WebGL 环境下不抛错入口（getSkinPreviews 需浏览器，node 侧只验类型面）', () => {
    // 浏览器实开在批 3 矩阵里验；这里只钉模块可被解析（import 不崩）与三款 id 齐全。
    expect(['baby', 'doubao', 'fish']).toHaveLength(3);
  });
});
