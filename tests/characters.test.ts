import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  allStudentMeshes,
  createStudentParts,
  hash,
  studentDims,
  studentLook,
  updateStudentParts,
  STUDENT_BASE,
  type StudentParts,
  type StudentView,
} from '../src/renderer/characters';
import {
  BODY_SHAPES,
  FACE_STYLES,
  GLASSES_TONES,
  HAIR_STYLES,
  HAIR_TONES,
  HEAD_SHAPES,
  HEADPHONE_TONES,
  NECK_TONES,
  PANTS_TONES,
  PRANKSTER_TOP,
  SKIN_TONES,
  TOP_TONES,
  BEANIE_TONES,
} from '../src/renderer/studentLooks';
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

/** 实例矩阵的平移 (x, y, z) 与三轴缩放。 */
function instanceAt(
  mesh: THREE.InstancedMesh,
  i: number,
): { x: number; y: number; z: number; sx: number; sy: number; sz: number } {
  const e = mesh.instanceMatrix.array;
  const o = i * 16;
  return {
    x: e[o + 12],
    y: e[o + 13],
    z: e[o + 14],
    sx: Math.hypot(e[o], e[o + 1], e[o + 2]),
    sy: Math.hypot(e[o + 4], e[o + 5], e[o + 6]),
    sz: Math.hypot(e[o + 8], e[o + 9], e[o + 10]),
  };
}

/** 肢体（单位胶囊 y ∈ [-1,1]，+y 端粗 = 近端）两端的世界坐标。 */
function limbEnds(mesh: THREE.InstancedMesh, i: number): { prox: THREE.Vector3; dist: THREE.Vector3 } {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(i, m);
  return {
    prox: new THREE.Vector3(0, 1, 0).applyMatrix4(m),
    dist: new THREE.Vector3(0, -1, 0).applyMatrix4(m),
  };
}

/** 头顶高度 = 头心 y + 头半高（头是椭球，实例矩阵的三轴缩放就是三半轴）。 */
function headTop(parts: StudentParts, i: number): number {
  const h = instanceAt(parts.head, i);
  return h.y + h.sy;
}

/** 嘴的位置（脸几何做在单位球上：y = -0.44、z ≈ -0.918）。 */
function mouthOf(parts: StudentParts, i: number): THREE.Vector3 {
  const h = instanceAt(parts.head, i);
  return new THREE.Vector3(h.x, h.y - 0.44 * h.sy, h.z - 0.918 * h.sz);
}

/** 读实例颜色（实例色存的是线性工作空间的值，这里转回 sRGB 十六进制再比较）。 */
function instHex(mesh: THREE.InstancedMesh, i: number): number {
  const c = mesh.instanceColor;
  if (!c) throw new Error('这个网格没有实例色');
  return new THREE.Color().setRGB(c.getX(i), c.getY(i), c.getZ(i)).getHex();
}

function sumCount(list: THREE.InstancedMesh[]): number {
  return list.reduce((s, m) => s + m.count, 0);
}

function allFinite(parts: StudentParts): boolean {
  for (const m of allStudentMeshes(parts)) {
    const arr = m.instanceMatrix.array;
    for (let i = 0; i < m.count * 16; i++) {
      if (!Number.isFinite(arr[i])) return false;
    }
  }
  return true;
}

describe('学生外观', () => {
  it('外观变体只由 id 决定，与 role 无关', () => {
    expect(studentLook('seat-13')).toEqual(studentLook('seat-13'));
    const styles = new Set<string>();
    for (let i = 0; i < 60; i++) styles.add(JSON.stringify(studentLook('seat-' + i)));
    expect(styles.size).toBeGreaterThan(50);
  });

  it('每个外观维度都真的有多样性（不是千篇一律）', () => {
    const seen = {
      body: new Set<number>(),
      headShape: new Set<number>(),
      hairStyle: new Set<number>(),
      face: new Set<number>(),
      sleeve: new Set<string>(),
      bottom: new Set<string>(),
      neck: new Set<string>(),
      glasses: new Set<number>(),
      headphones: new Set<boolean>(),
      bandage: new Set<boolean>(),
    };
    let minH = Infinity;
    let maxH = -Infinity;
    let minG = Infinity;
    let maxG = -Infinity;
    let minHead = Infinity;
    let maxHead = -Infinity;
    for (let i = 0; i < 200; i++) {
      const look = studentLook('seat-' + i);
      seen.body.add(look.body);
      seen.headShape.add(look.headShape);
      seen.hairStyle.add(look.hairStyle);
      seen.face.add(look.face);
      seen.sleeve.add(look.sleeve);
      seen.bottom.add(look.bottom);
      seen.neck.add(look.neck);
      seen.glasses.add(look.glasses);
      seen.headphones.add(look.headphones);
      seen.bandage.add(look.bandage);
      const d = studentDims(look);
      minH = Math.min(minH, d.standTop);
      maxH = Math.max(maxH, d.standTop);
      minG = Math.min(minG, d.torsoW);
      maxG = Math.max(maxG, d.torsoW);
      minHead = Math.min(minHead, d.headRy);
      maxHead = Math.max(maxHead, d.headRy);
    }
    expect(seen.body.size).toBe(BODY_SHAPES.length);
    expect(seen.headShape.size).toBe(HEAD_SHAPES.length);
    expect(seen.face.size).toBe(FACE_STYLES);
    expect(seen.hairStyle.size).toBeGreaterThanOrEqual(HAIR_STYLES - 1);
    expect(seen.sleeve.size).toBe(3);
    expect(seen.bottom.size).toBe(3);
    expect(seen.neck.size).toBe(4);
    expect(seen.glasses.size).toBe(3);
    expect(seen.headphones.size).toBe(2);
    expect(seen.bandage.size).toBe(2);
    // 身高带、胖瘦带、头大小带：都要有明显跨度
    expect(maxH - minH).toBeGreaterThan(0.15);
    expect(maxG - minG).toBeGreaterThan(0.12);
    expect(maxHead - minHead).toBeGreaterThan(0.05);
  });

  it('老师模式下捣蛋学生与 NPC 的矩阵和颜色完全一致（不泄露身份）', () => {
    const one = makeParts();
    const two = makeParts();
    updateStudentParts(one.parts, [makeStudent({ id: 'x', role: 'prankster' })], true, POOL, 0);
    updateStudentParts(two.parts, [makeStudent({ id: 'x', role: 'npc' })], true, POOL, 0);
    const a = allStudentMeshes(one.parts);
    const b = allStudentMeshes(two.parts);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].count).toBe(b[i].count);
      for (let k = 0; k < a[i].count * 16; k++) {
        expect(a[i].instanceMatrix.array[k]).toBe(b[i].instanceMatrix.array[k]);
      }
      // 没戴某件配件的人不会给那个网格写颜色，instanceColor 可能为 null：两边必须同为 null
      const ca = a[i].instanceColor;
      const cb = b[i].instanceColor;
      expect(ca === null).toBe(cb === null);
      if (ca && cb) {
        expect(Array.from(ca.array.slice(0, a[i].count * 3))).toEqual(Array.from(cb.array.slice(0, b[i].count * 3)));
      }
    }
  });

  it('学生模式下捣蛋队友只差上衣颜色（蓝校服），形状与其它颜色都不变', () => {
    for (const id of ['x', 'stu-1', 'seat-7', 'seat-21']) {
      const one = makeParts();
      const two = makeParts();
      updateStudentParts(one.parts, [makeStudent({ id, role: 'prankster' })], false, POOL, 0);
      updateStudentParts(two.parts, [makeStudent({ id, role: 'npc' })], false, POOL, 0);
      const look = studentLook(id);
      // 躯干是蓝校服
      const torsoMesh = one.parts.torso[look.body];
      expect(torsoMesh.count).toBe(1);
      expect(instHex(torsoMesh, 0)).toBe(PRANKSTER_TOP);
      expect(instHex(two.parts.torso[look.body], 0)).toBe(look.top);
      // 袖子也跟着变成蓝校服（长袖）
      for (let k = 0; k < 4; k++) expect(instHex(one.parts.arms, k)).toBe(PRANKSTER_TOP);
      // 头 / 发 / 裤 / 鞋 / 配件的颜色与矩阵都不变
      for (const [m1, m2] of [
        [one.parts.head, two.parts.head],
        [one.parts.hair[look.hairStyle], two.parts.hair[look.hairStyle]],
        [one.parts.legs, two.parts.legs],
        [one.parts.shoes[look.shoeStyle], two.parts.shoes[look.shoeStyle]],
        [one.parts.hands, two.parts.hands],
      ] as const) {
        expect(m1.count).toBe(m2.count);
        expect(instHex(m1, 0)).toBe(instHex(m2, 0));
        for (let k = 0; k < m1.count * 16; k++) {
          expect(m1.instanceMatrix.array[k]).toBe(m2.instanceMatrix.array[k]);
        }
      }
    }
  });

  it('外观色里没有蓝色系（蓝色只留给「蓝 = 捣蛋队友」）', () => {
    const palette = [
      ...SKIN_TONES,
      ...HAIR_TONES,
      ...TOP_TONES,
      ...PANTS_TONES,
      ...NECK_TONES,
      ...BEANIE_TONES,
      ...HEADPHONE_TONES,
      ...GLASSES_TONES,
    ];
    expect(palette.length).toBeGreaterThan(30);
    for (const hex of palette) {
      const hsl = { h: 0, s: 0, l: 0 };
      new THREE.Color(hex).getHSL(hsl);
      // 蓝色系色相约 200°~260°
      expect(hsl.h >= 200 / 360 && hsl.h <= 260 / 360).toBe(false);
    }
    // 蓝色校服本身确实是蓝的（否则这条信号就不成立了）
    const blue = { h: 0, s: 0, l: 0 };
    new THREE.Color(PRANKSTER_TOP).getHSL(blue);
    expect(blue.h).toBeGreaterThan(200 / 360);
    expect(blue.h).toBeLessThan(260 / 360);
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
            expect(parts.shoulders.count).toBe(2);
            expect(parts.pelvis.count).toBe(1);
            expect(sumCount(parts.shoes)).toBe(2);
            expect(sumCount(parts.face)).toBe(1);
            expect(sumCount(parts.hair)).toBe(1);
            expect(sumCount(parts.torso)).toBe(1);
          }
        }
      }
    }
  });

  it('头顶高度落在玩法常量附近的一条带里（站 1.6 / 坐 1.2 / 趴 0.5），且与每个人的目标一致', () => {
    const { parts } = makeParts();
    for (let i = 0; i < 40; i++) {
      const id = 'seat-' + i;
      const d = studentDims(studentLook(id));
      expect(d.standTop).toBeGreaterThan(1.47);
      expect(d.standTop).toBeLessThan(1.73);
      expect(d.seatTop).toBeGreaterThan(1.07);
      expect(d.seatTop).toBeLessThan(1.31);
      expect(d.crawlTop).toBeGreaterThan(0.43);
      expect(d.crawlTop).toBeLessThan(0.57);

      updateStudentParts(parts, [makeStudent({ id, posture: 'walking' })], false, POOL, 0);
      expect(Math.abs(headTop(parts, 0) - d.standTop)).toBeLessThanOrEqual(0.03);
      updateStudentParts(parts, [makeStudent({ id, posture: 'seated' })], false, POOL, 0);
      expect(Math.abs(headTop(parts, 0) - d.seatTop)).toBeLessThanOrEqual(0.05);
      updateStudentParts(parts, [makeStudent({ id, posture: 'crawling' })], false, POOL, 0);
      expect(Math.abs(headTop(parts, 0) - d.crawlTop)).toBeLessThanOrEqual(0.06);
      // 头顶不会掉到地面以下
      expect(headTop(parts, 0)).toBeGreaterThan(0.4);
    }
  });

  it('趴姿时领子 / 围巾跟着躯干放平，不会留在原点；不戴的人不留实例', () => {
    const { parts } = makeParts();
    let withCollar = 0;
    let withScarf = 0;
    for (let i = 0; i < 60; i++) {
      const id = 'seat-' + i;
      const look = studentLook(id);
      updateStudentParts(parts, [makeStudent({ id, posture: 'crawling', position: { x: 3, y: 0, z: -7 } })], false, POOL, 0);
      if (look.neck === 'tie' || look.neck === 'bow') {
        withCollar++;
        expect(parts.collar.count).toBe(1);
        const collar = instanceAt(parts.collar, 0);
        expect(Math.hypot(collar.x - 3, collar.z + 7)).toBeLessThan(0.6);
        expect(collar.y).toBeGreaterThan(0.1);
      } else {
        expect(parts.collar.count).toBe(0);
      }
      if (look.neck === 'scarf') {
        withScarf++;
        expect(parts.scarf.count).toBe(1);
        const scarf = instanceAt(parts.scarf, 0);
        expect(Math.hypot(scarf.x - 3, scarf.z + 7)).toBeLessThan(0.6);
        expect(scarf.y).toBeGreaterThan(0.1);
      } else {
        expect(parts.scarf.count).toBe(0);
      }
    }
    expect(withCollar).toBeGreaterThan(5);
    expect(withScarf).toBeGreaterThan(5);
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
    for (const m of allStudentMeshes(parts)) {
      const mat = m.material as THREE.MeshStandardMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.opacity).toBeCloseTo(0.35);
      expect(mat.depthWrite).toBe(false);
    }
  });
});

describe('可见线索：抬手到嘴边', () => {
  it('捣蛋队友作案时右手在嘴边（各种体型都一样）', () => {
    for (const id of ['stu-1', 'seat-3', 'seat-11', 'seat-29']) {
      for (const posture of ['seated', 'walking'] as StudentPosture[]) {
        const { parts } = makeParts();
        updateStudentParts(parts, [makeStudent({ id, posture, role: 'prankster', handRaised: true })], false, POOL, 0);
        const head = instanceAt(parts.head, 0);
        const hand = instanceAt(parts.hands, 1);
        const mouth = mouthOf(parts, 0);
        expect(Math.hypot(hand.x - mouth.x, hand.y - mouth.y, hand.z - mouth.z)).toBeLessThanOrEqual(0.12);
        // 手必须在头的前方（-z），不是贴在脸侧
        expect(hand.z).toBeLessThan(head.z - 0.1);
      }
    }
  });

  it('NPC 的任何姿态都不会把手放到脸附近（不伪造线索）', () => {
    for (const id of ['stu-1', 'seat-5', 'seat-17']) {
      const { parts } = makeParts();
      for (const posture of ['seated', 'walking'] as StudentPosture[]) {
        for (const npcPose of ['writing', 'looking', 'chin', 'stretch'] as NpcPose[]) {
          updateStudentParts(parts, [makeStudent({ id, posture, role: 'npc', npcPose })], false, POOL, 2.3);
          const head = instanceAt(parts.head, 0);
          for (const k of [0, 1]) {
            const hand = instanceAt(parts.hands, k);
            expect(Math.hypot(hand.x - head.x, hand.y - head.y, hand.z - head.z)).toBeGreaterThanOrEqual(0.3);
          }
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
      // 小腿实例的远端 = 脚踝
      const ankles = [1, 3].map((k) => limbEnds(parts.legs, k).dist.y);
      // 支撑脚（伸得最长的那条腿）恰好落在地面上
      expect(Math.min(...ankles)).toBeCloseTo(STUDENT_BASE.ankleY, 2);
      // 另一只脚抬离地面但不低于地面
      expect(Math.max(...ankles)).toBeGreaterThanOrEqual(STUDENT_BASE.ankleY - 1e-6);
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
      const l0 = limbEnds(parts.legs, 0).prox;
      const l1 = limbEnds(parts.legs, 2).prox;
      expect(Math.abs(l0.y - l1.y)).toBeLessThan(0.05);
    }
  });
});

describe('老师', () => {
  it('有鼻子与眼镜（朝向标记）', () => {
    const fig = createTeacherFigure();
    const box = new THREE.Box3();
    for (const m of fig.rig.head.children) {
      if (m instanceof THREE.Mesh) {
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!);
      }
    }
    // 鼻尖伸到脸前方约 0.25m；没有鼻子的话头部包围盒只会到发际线
    expect(box.min.z).toBeLessThanOrEqual(-0.19);
    fig.dispose();
  });

  it('走路时摆腿摆臂，瞬移不摆', () => {
    const fig = createTeacherFigure();
    const pos = { x: 0, y: 0, z: 0 };
    let t = 0;
    fig.update(pos, 0, false, t);
    expect(fig.rig.legs.every((g) => g.rotation.x === 0)).toBe(true);
    for (let i = 0; i < 40; i++) {
      t += 1 / 60;
      pos.x += 1.6 / 60;
      fig.update(pos, 0, false, t);
    }
    expect(fig.rig.legs.some((g) => Math.abs(g.rotation.x) > 0.05)).toBe(true);
    const before = fig.rig.legs.map((g) => g.rotation.x);
    pos.x += 5;
    t += 1 / 60;
    fig.update(pos, 0, false, t);
    // 瞬移那一帧：步相不变（两腿仍保持反相），摆幅只会平滑衰减、不会跳到新相位
    const after = fig.rig.legs.map((g) => g.rotation.x);
    expect(Math.sign(after[0])).toBe(Math.sign(before[0]));
    expect(Math.sign(after[1])).toBe(Math.sign(before[1]));
    expect(Math.abs(after[0])).toBeLessThanOrEqual(Math.abs(before[0]) + 1e-9);
    expect(after[0]).toBeCloseTo(-after[1], 9);
    fig.dispose();
  });

  it('写板书时右臂抬起并露出粉笔，平时不露；头不做装饰性左右转', () => {
    const fig = createTeacherFigure();
    const right = fig.rig.armR;
    const chalk = fig.rig.chalk;
    let t = 0;
    fig.update({ x: 0, y: 0, z: 0 }, 0, false, t);
    expect(right.rotation.x).toBeCloseTo(0, 5);
    for (let i = 0; i < 60; i++) {
      t += 1 / 60;
      fig.update({ x: 0, y: 0, z: 0 }, 0, true, t);
    }
    expect(right.rotation.x).toBeGreaterThan(1.0);
    expect(chalk.visible).toBe(true);
    expect(fig.rig.head.rotation.y).toBe(0);
    for (let i = 0; i < 120; i++) {
      t += 1 / 60;
      fig.update({ x: 0, y: 0, z: 0 }, 0, false, t);
    }
    expect(right.rotation.x).toBeLessThan(0.1);
    expect(chalk.visible).toBe(false);
    expect(fig.rig.head.rotation.y).toBe(0);
    fig.dispose();
  });
});

// 兼容旧测试里的 hash 引用（外观相位用），同时保证它确实是稳定的
describe('哈希', () => {
  it('同 id 同值、不同 id 不同值', () => {
    expect(hash('seat-1')).toBe(hash('seat-1'));
    expect(hash('seat-1')).not.toBe(hash('seat-2'));
  });
});
