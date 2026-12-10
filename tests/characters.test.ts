import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  createStudentParts,
  studentLook,
  STUDENT_DIMS,
  updateStudentParts,
  type StudentParts,
  type StudentView,
} from '../src/renderer/characters';
import { createTeacherFigure } from '../src/renderer/teacherFigure';
import type { NpcPose, StudentPosture } from '../src/types/game';

const POOL = 8;

function makeStudent(over: Partial<StudentView> = {}): StudentView {
  return {
    id: 'stu-1',
    position: { x: 0, y: 0, z: 0 },
    rotationY: 0,
    posture: 'walking',
    handRaised: false,
    headLowered: false,
    role: 'npc',
    npcPose: 'looking',
    isActive: false,
    invisible: false,
    ...over,
  };
}

function makeParts(pool = POOL, opacity = 1): { scene: THREE.Scene; parts: StudentParts } {
  const scene = new THREE.Scene();
  return { scene, parts: createStudentParts(scene, pool, opacity) };
}

/** 实例矩阵的平移 (x, y, z) 与等比缩放。 */
function instanceAt(mesh: THREE.InstancedMesh, i: number): { x: number; y: number; z: number; scale: number } {
  const e = mesh.instanceMatrix.array;
  const o = i * 16;
  return {
    x: e[o + 12],
    y: e[o + 13],
    z: e[o + 14],
    scale: Math.hypot(e[o], e[o + 1], e[o + 2]),
  };
}

/** 肢体（单位胶囊 y ∈ [-1,1]）两端的世界坐标：a 端（粗端）与 b 端。 */
function limbEnds(mesh: THREE.InstancedMesh, i: number): { a: THREE.Vector3; b: THREE.Vector3 } {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(i, m);
  return {
    a: new THREE.Vector3(0, 1, 0).applyMatrix4(m),
    b: new THREE.Vector3(0, -1, 0).applyMatrix4(m),
  };
}

function allMeshes(parts: StudentParts): THREE.InstancedMesh[] {
  return [
    parts.head,
    parts.face,
    ...parts.hair,
    parts.torso,
    parts.collar,
    parts.tie,
    parts.shoulders,
    parts.pelvis,
    parts.arms,
    parts.hands,
    parts.legs,
    parts.shoes,
  ];
}

function allFinite(parts: StudentParts): boolean {
  for (const m of allMeshes(parts)) {
    const arr = m.instanceMatrix.array;
    for (let i = 0; i < m.count * 16; i++) {
      if (!Number.isFinite(arr[i])) return false;
    }
  }
  return true;
}

function headTop(parts: StudentParts, i: number): number {
  const h = instanceAt(parts.head, i);
  return h.y + STUDENT_DIMS.headRy * h.scale;
}

describe('学生外观', () => {
  it('外观变体只由 id 决定，与 role 无关', () => {
    const a = studentLook('seat-13');
    const b = studentLook('seat-13');
    expect(a).toEqual(b);
    // 不同 id 的变体确实有差异（不是常量）
    const styles = new Set<string>();
    for (let i = 0; i < 60; i++) styles.add(JSON.stringify(studentLook('seat-' + i)));
    expect(styles.size).toBeGreaterThan(10);
  });

  it('老师模式下捣蛋学生与 NPC 的矩阵和颜色完全一致（不泄露身份）', () => {
    const one = makeParts();
    const two = makeParts();
    updateStudentParts(one.parts, [makeStudent({ id: 'x', role: 'prankster' })], true, POOL, 0);
    updateStudentParts(two.parts, [makeStudent({ id: 'x', role: 'npc' })], true, POOL, 0);
    for (const [m1, m2] of allMeshes(one.parts).map((m, i) => [m, allMeshes(two.parts)[i]] as const)) {
      expect(m1.count).toBe(m2.count);
      for (let k = 0; k < m1.count * 16; k++) {
        expect(m1.instanceMatrix.array[k]).toBe(m2.instanceMatrix.array[k]);
      }
      // 没戴领带的人不会给 tie 网格写颜色，instanceColor 可能为 null：两边必须同为 null
      expect(m1.instanceColor === null).toBe(m2.instanceColor === null);
      if (m1.instanceColor && m2.instanceColor) {
        expect(Array.from(m1.instanceColor.array.slice(0, m1.count * 3))).toEqual(
          Array.from(m2.instanceColor.array.slice(0, m2.count * 3)),
        );
      }
    }
  });

  it('学生模式下捣蛋队友只差上衣颜色（蓝校服）', () => {
    const one = makeParts();
    const two = makeParts();
    updateStudentParts(one.parts, [makeStudent({ id: 'x', role: 'prankster' })], false, POOL, 0);
    updateStudentParts(two.parts, [makeStudent({ id: 'x', role: 'npc' })], false, POOL, 0);
    // 躯干颜色不同
    expect(one.parts.torso.instanceColor!.getX(0)).not.toBe(two.parts.torso.instanceColor!.getX(0));
    // 头、裤子、鞋、发型不变
    for (const m of [one.parts.head, one.parts.legs, one.parts.shoes, one.parts.hair[studentLook('x').hairStyle]]) {
      const idx = m === one.parts.hair[studentLook('x').hairStyle] ? 0 : 0;
      expect(m.instanceColor!.getX(idx)).toBe(
        (m === one.parts.head ? two.parts.head : m === one.parts.legs ? two.parts.legs : m === one.parts.shoes ? two.parts.shoes : two.parts.hair[studentLook('x').hairStyle]).instanceColor!.getX(idx),
      );
    }
  });

  it('开衫色里没有蓝色系（不与「蓝 = 捣蛋队友」混淆）', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) {
      const look = studentLook('seat-' + i);
      if (look.cardigan !== null) seen.add(look.cardigan);
    }
    expect(seen.size).toBeGreaterThan(0);
    for (const hex of seen) {
      const c = new THREE.Color(hex);
      const hsl = { h: 0, s: 0, l: 0 };
      c.getHSL(hsl);
      // 蓝色系色相约 200°~260°
      expect(hsl.h > 200 / 360 && hsl.h < 260 / 360).toBe(false);
    }
  });
});

describe('学生姿态与高度', () => {
  const postures: StudentPosture[] = ['seated', 'walking', 'crawling', 'stunned', 'escort', 'detention'];
  const npcPoses: NpcPose[] = ['writing', 'looking', 'chin', 'stretch'];

  it('所有姿态 / NPC 姿态 / 抬手的组合都能画出来且没有 NaN', () => {
    const { parts } = makeParts();
    for (const posture of postures) {
      for (const npcPose of npcPoses) {
        for (const handRaised of [false, true]) {
          for (const headLowered of [false, true]) {
            updateStudentParts(
              parts,
              [makeStudent({ posture, npcPose, handRaised, headLowered, role: handRaised ? 'prankster' : 'npc' })],
              false,
              POOL,
              1.5,
            );
            expect(allFinite(parts)).toBe(true);
            expect(parts.head.count).toBe(1);
            expect(parts.arms.count).toBe(4);
            expect(parts.legs.count).toBe(4);
            expect(parts.hands.count).toBe(2);
            expect(parts.shoes.count).toBe(2);
            expect(parts.shoulders.count).toBe(2);
            expect(parts.collar.count).toBe(1);
            expect(parts.pelvis.count).toBe(1);
            expect(parts.hair.reduce((s, m) => s + m.count, 0)).toBe(1);
          }
        }
      }
    }
  });

  it('头顶高度对齐玩法常量（站 1.6 / 坐 1.2 / 趴 0.5）', () => {
    const { parts } = makeParts();
    updateStudentParts(parts, [makeStudent({ posture: 'walking' })], false, POOL, 0);
    expect(Math.abs(headTop(parts, 0) - 1.6)).toBeLessThanOrEqual(0.04);
    updateStudentParts(parts, [makeStudent({ posture: 'seated' })], false, POOL, 0);
    expect(Math.abs(headTop(parts, 0) - 1.2)).toBeLessThanOrEqual(0.05);
    updateStudentParts(parts, [makeStudent({ posture: 'crawling' })], false, POOL, 0);
    expect(Math.abs(headTop(parts, 0) - 0.5)).toBeLessThanOrEqual(0.03);
  });

  it('趴姿时领子跟着躯干放平，不会留在原点', () => {
    const { parts } = makeParts();
    updateStudentParts(parts, [makeStudent({ posture: 'crawling', position: { x: 3, y: 0, z: -7 } })], false, POOL, 0);
    const collar = instanceAt(parts.collar, 0);
    expect(Math.hypot(collar.x - 3, collar.z + 7)).toBeLessThan(0.5);
    expect(collar.y).toBeGreaterThan(0.1);
  });

  it('不画玩家自己与被开除的学生；人数超过池子时截断', () => {
    const { parts } = makeParts(3);
    const list = [
      makeStudent({ id: 'a', isActive: true }),
      makeStudent({ id: 'b', posture: 'expelled' }),
      makeStudent({ id: 'c' }),
      makeStudent({ id: 'd' }),
      makeStudent({ id: 'e' }),
      makeStudent({ id: 'f' }),
    ];
    updateStudentParts(parts, list, false, 3, 0);
    expect(parts.head.count).toBe(3);
    expect(parts.walk.size).toBe(3);
    expect(parts.walk.has('a')).toBe(false);
    expect(parts.walk.has('b')).toBe(false);
  });

  it('隐身幽灵组：半透明且不写深度', () => {
    const { parts } = makeParts(POOL, 0.35);
    for (const m of allMeshes(parts)) {
      const mat = m.material as THREE.MeshStandardMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.opacity).toBeCloseTo(0.35);
      expect(mat.depthWrite).toBe(false);
    }
  });
});

describe('可见线索：抬手到嘴边', () => {
  it('捣蛋队友作案时右手在嘴边', () => {
    for (const posture of ['seated', 'walking'] as StudentPosture[]) {
      const { parts } = makeParts();
      updateStudentParts(parts, [makeStudent({ posture, role: 'prankster', handRaised: true })], false, POOL, 0);
      const head = instanceAt(parts.head, 0);
      const hand = instanceAt(parts.hands, 1);
      const dist = Math.hypot(hand.x - head.x, hand.y - head.y, hand.z - head.z);
      expect(dist).toBeLessThanOrEqual(0.2);
      // 嘴在脸前（-z），手必须在头的前方
      expect(hand.z).toBeLessThan(head.z - 0.1);
    }
  });

  it('NPC 的任何姿态都不会把手放到脸附近（不伪造线索）', () => {
    const { parts } = makeParts();
    for (const posture of ['seated', 'walking'] as StudentPosture[]) {
      for (const npcPose of ['writing', 'looking', 'chin', 'stretch'] as NpcPose[]) {
        updateStudentParts(parts, [makeStudent({ posture, role: 'npc', npcPose })], false, POOL, 2.3);
        const head = instanceAt(parts.head, 0);
        for (const k of [0, 1]) {
          const hand = instanceAt(parts.hands, k);
          expect(Math.hypot(hand.x - head.x, hand.y - head.y, hand.z - head.z)).toBeGreaterThanOrEqual(0.3);
        }
      }
    }
  });
});

describe('表现层步态', () => {
  const DT = 1 / 60;
  const SPEED = 2.8;

  it('站着不动时腿不动', () => {
    const { parts } = makeParts();
    const s = makeStudent();
    updateStudentParts(parts, [s], false, POOL, 0);
    const before = Array.from(parts.legs.instanceMatrix.array.slice(0, 64));
    updateStudentParts(parts, [s], false, POOL, DT);
    expect(Array.from(parts.legs.instanceMatrix.array.slice(0, 64))).toEqual(before);
  });

  it('移动时步相推进、支撑脚贴地、脚不穿地', () => {
    const { parts } = makeParts();
    const s = makeStudent();
    let t = 0;
    updateStudentParts(parts, [s], false, POOL, t);
    for (let i = 0; i < 40; i++) {
      t += DT;
      s.position.x += SPEED * DT;
      updateStudentParts(parts, [s], false, POOL, t);
      const ankles = [1, 3].map((k) => limbEnds(parts.legs, k).a.y);
      // 支撑脚（伸得最长的那条腿）恰好落在地面上
      expect(Math.min(...ankles)).toBeCloseTo(STUDENT_DIMS.ankleY, 2);
      // 另一只脚抬离地面但不低于地面
      expect(Math.max(...ankles)).toBeGreaterThanOrEqual(STUDENT_DIMS.ankleY - 1e-6);
    }
    expect(parts.walk.get('stu-1')!.phase).toBeGreaterThan(0);
    expect(parts.walk.get('stu-1')!.amp).toBeGreaterThan(0.5);
  });

  it('瞬移（单帧位移 > 1m）不累计步相', () => {
    const { parts } = makeParts();
    const s = makeStudent();
    let t = 0;
    updateStudentParts(parts, [s], false, POOL, t);
    for (let i = 0; i < 20; i++) {
      t += DT;
      s.position.x += SPEED * DT;
      updateStudentParts(parts, [s], false, POOL, t);
    }
    const phase = parts.walk.get('stu-1')!.phase;
    s.position.x += 5;
    t += DT;
    updateStudentParts(parts, [s], false, POOL, t);
    expect(parts.walk.get('stu-1')!.phase).toBe(phase);
  });

  it('坐下 / 趴下时不摆腿', () => {
    const { parts } = makeParts();
    for (const posture of ['seated', 'crawling'] as StudentPosture[]) {
      const s = makeStudent({ posture });
      let t = 0;
      updateStudentParts(parts, [s], false, POOL, t);
      for (let i = 0; i < 30; i++) {
        t += DT;
        s.position.x += 0.02;
        updateStudentParts(parts, [s], false, POOL, t);
      }
      // 坐姿腿固定；趴姿只在移动时小幅交替，静止（首帧）时两条腿对称
      const l0 = limbEnds(parts.legs, 0).a;
      const l1 = limbEnds(parts.legs, 2).a;
      expect(Math.abs(l0.y - l1.y)).toBeLessThan(0.05);
    }
  });
});

describe('老师', () => {
  it('有鼻子与眼镜（朝向标记）', () => {
    const fig = createTeacherFigure();
    const head = fig.group.children[0].children.find((c) => c instanceof THREE.Group && c.position.y > 1.4)!;
    const box = new THREE.Box3();
    for (const m of head.children) {
      if (m instanceof THREE.Mesh) {
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!);
      }
    }
    // 鼻尖伸到脸前方约 0.2m；没有鼻子的话头部包围盒只会到发际线
    expect(box.min.z).toBeLessThanOrEqual(-0.19);
    fig.dispose();
  });

  it('走路时摆腿摆臂，瞬移不摆', () => {
    const fig = createTeacherFigure();
    const pos = { x: 0, y: 0, z: 0 };
    let t = 0;
    fig.update(pos, 0, false, t);
    const legs = () => fig.group.children[0].children.filter((c) => c instanceof THREE.Group && c.position.y < 1.05);
    expect(legs().every((g) => g.rotation.x === 0)).toBe(true);
    for (let i = 0; i < 40; i++) {
      t += 1 / 60;
      pos.x += 1.6 / 60;
      fig.update(pos, 0, false, t);
    }
    expect(legs().some((g) => Math.abs(g.rotation.x) > 0.05)).toBe(true);
    const before = legs().map((g) => g.rotation.x);
    pos.x += 5;
    t += 1 / 60;
    fig.update(pos, 0, false, t);
    // 瞬移那一帧：步相不变（两腿仍保持反相），摆幅只会平滑衰减、不会跳到新相位
    const after = legs().map((g) => g.rotation.x);
    expect(Math.sign(after[0])).toBe(Math.sign(before[0]));
    expect(Math.sign(after[1])).toBe(Math.sign(before[1]));
    expect(Math.abs(after[0])).toBeLessThanOrEqual(Math.abs(before[0]) + 1e-9);
    expect(after[0]).toBeCloseTo(-after[1], 9);
    fig.dispose();
  });

  it('写板书时右臂抬起并露出粉笔，平时不露；头不做装饰性左右转', () => {
    const fig = createTeacherFigure();
    const body = fig.group.children[0];
    const head = body.children.find((c) => c instanceof THREE.Group && c.position.y > 1.4)!;
    const arms = body.children.filter(
      (c) => c instanceof THREE.Group && c.position.y > 1.3 && c.position.y < 1.45 && Math.abs(c.position.x) > 0.2,
    );
    expect(arms.length).toBe(2);
    const right = arms.find((a) => a.position.x > 0)!;
    const fore = right.children.find((c) => c instanceof THREE.Group)!;
    const chalk = fore.children.find((m) => m instanceof THREE.Mesh && !m.visible)!;
    let t = 0;
    fig.update({ x: 0, y: 0, z: 0 }, 0, false, t);
    expect(right.rotation.x).toBeCloseTo(0, 5);
    for (let i = 0; i < 60; i++) {
      t += 1 / 60;
      fig.update({ x: 0, y: 0, z: 0 }, 0, true, t);
    }
    expect(right.rotation.x).toBeGreaterThan(1.0);
    expect(chalk.visible).toBe(true);
    expect(head.rotation.y).toBe(0);
    for (let i = 0; i < 120; i++) {
      t += 1 / 60;
      fig.update({ x: 0, y: 0, z: 0 }, 0, false, t);
    }
    expect(right.rotation.x).toBeLessThan(0.1);
    expect(chalk.visible).toBe(false);
    expect(head.rotation.y).toBe(0);
    fig.dispose();
  });
});
