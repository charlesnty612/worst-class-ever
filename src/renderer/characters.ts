import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { NpcPose, StudentPosture, Vec3 } from '../types/game';

/** 渲染层每帧需要的最小学生快照（渲染层不直接依赖 GameEngine）。 */
export interface StudentView {
  id: string;
  position: Vec3;
  rotationY: number;
  posture: StudentPosture;
  handRaised: boolean;
  headLowered: boolean;
  role: 'prankster' | 'npc';
  npcPose: NpcPose;
  /** 玩家当前控制的角色：第一人称，不画身体 */
  isActive: boolean;
  /** 隐身喷雾生效中：画成半透明幽灵（感知层已判定老师看不见） */
  invisible: boolean;
}

const SKIN_TONES = [0xf2c9a5, 0xe8b98f, 0xd9a37c, 0xf5d3b3];
// 头发不用纯黑：ACES + 半球光下近黑色会塌成一个没有体积的洞。
const HAIR_TONES = [0x2a2422, 0x3b2c22, 0x4f3828, 0x241f1e, 0x6b4a32, 0x59402e];
const EYE = 0x1b1b1f;
const UNIFORM = 0xe9edf2;
/** 学生模式下标识捣蛋队友的蓝色校服；老师模式下全体统一（身份保密）。 */
const UNIFORM_PRANKSTER = 0x4a86d8;
const PANTS = 0x2c3e5a;
const SHOE = 0x2a2a2e;

/** FNV-1a：外观变体只由 id 决定，**与 role 无关**，因此不会泄露捣蛋身份。 */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface StudentParts {
  torso: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  hair: THREE.InstancedMesh;
  arms: THREE.InstancedMesh;
  legs: THREE.InstancedMesh;
  shoes: THREE.InstancedMesh;
  eyes: THREE.InstancedMesh;
  hands: THREE.InstancedMesh;
  dispose(): void;
}

/**
 * 学生部件：躯干 / 头 / 头发 / 手臂 / 腿 / 鞋，6 个 InstancedMesh 画完整个教室的人。
 * 几何都是单位尺寸，靠每帧矩阵缩放成对应姿态；圆角半径是相对值，缩放后略有变形但可接受。
 */
export function createStudentParts(scene: THREE.Scene, pool: number, opacity = 1): StudentParts {
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const make = (geo: THREE.BufferGeometry, count: number, roughness = 0.82): THREE.InstancedMesh => {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness });
    if (opacity < 1) {
      // 隐身幽灵：半透明且不写深度，否则会互相遮挡出硬边
      material.transparent = true;
      material.opacity = opacity;
      material.depthWrite = false;
    }
    const mesh = new THREE.InstancedMesh(own(geo), own(material), count);
    mesh.count = 0;
    mesh.frustumCulled = false; // 实例位置每帧都变，包围球不维护
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  const torso = make(new RoundedBoxGeometry(1, 1, 1, 3, 0.14), pool);
  const head = make(new THREE.SphereGeometry(0.15, 18, 14), pool);
  // 头发：比头略大的上半球壳，后脑多包一点，正面露出脸
  // 头发单独给较低粗糙度，才能吃到高光、看出体积。
  const hair = make(new THREE.SphereGeometry(0.158, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), pool, 0.55);
  const arms = make(new RoundedBoxGeometry(1, 1, 1, 2, 0.2), pool * 2);
  const legs = make(new RoundedBoxGeometry(1, 1, 1, 2, 0.16), pool * 4);
  const shoes = make(new RoundedBoxGeometry(1, 1, 1, 2, 0.2), pool * 2);
  const eyes = make(new THREE.SphereGeometry(0.032, 12, 10), pool * 2, 0.3);
  // 手：袖口末端露出一点肤色，角色才不像「方管拼的」
  const hands = make(new THREE.SphereGeometry(0.046, 12, 10), pool * 2, 0.75);
  const all = [torso, head, hair, arms, legs, shoes, eyes, hands];
  return {
    torso,
    head,
    hair,
    arms,
    legs,
    shoes,
    eyes,
    hands,
    dispose(): void {
      for (const m of all) {
        scene.remove(m);
        m.dispose();
      }
      for (const o of owned) o.dispose();
    },
  };
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const IDENTITY = new THREE.Quaternion();
const RIGHT = new THREE.Vector3(1, 0, 0);
/** 发壳向后仰：前额发际线抬到眼睛之上，后脑包到更低。 */
const HAIR_TILT = 0.55;
const hairQ = new THREE.Quaternion().setFromAxisAngle(RIGHT, HAIR_TILT);
const yawQ = new THREE.Quaternion();
const segQ = new THREE.Quaternion();
const worldM = new THREE.Matrix4();
const localM = new THREE.Matrix4();
const outM = new THREE.Matrix4();
const vPos = new THREE.Vector3();
const vScale = new THREE.Vector3();
const vDir = new THREE.Vector3();
const color = new THREE.Color();

/** 在世界矩阵 worldM 下放一个轴对齐盒子（中心 + 尺寸）。 */
function putBox(
  mesh: THREE.InstancedMesh,
  index: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  quat: THREE.Quaternion = IDENTITY,
): void {
  localM.compose(vPos.set(x, y, z), quat, vScale.set(sx, sy, sz));
  mesh.setMatrixAt(index, outM.multiplyMatrices(worldM, localM));
}

/** 在世界矩阵 worldM 下放一段从 a 到 b 的肢体（单位盒沿 y 轴拉伸并转向）。 */
function putSegment(
  mesh: THREE.InstancedMesh,
  index: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  thickness: number,
): void {
  vDir.set(bx - ax, by - ay, bz - az);
  const len = vDir.length();
  if (len < 1e-4) {
    putBox(mesh, index, ax, ay, az, thickness, thickness, thickness);
    return;
  }
  segQ.setFromUnitVectors(UP, vDir.divideScalar(len));
  localM.compose(vPos.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), segQ, vScale.set(thickness, len, thickness));
  mesh.setMatrixAt(index, outM.multiplyMatrices(worldM, localM));
}

/** NPC 表现层姿态只改头部高低（方案 §4.3：纯表现，不影响仿真）。 */
function npcHeadOffset(pose: NpcPose): number {
  switch (pose) {
    case 'writing':
      return -0.07;
    case 'looking':
      return 0.02;
    case 'chin':
      return -0.03;
    case 'stretch':
      return 0.1;
  }
}

/**
 * 把所有学生写进部件实例。
 *
 * 局部坐标：+x 右、+y 上、**-z 朝前**（引擎约定 forward = (-sin yaw, -cos yaw)，yaw=0 朝黑板）。
 * 高度对齐玩法常量：坐姿头顶 ≈ HEIGHTS.seatedHead(1.2)、站姿头顶 ≈ standingHeight(1.6)、
 * 趴姿头顶 ≈ crawlingTop(0.5)。**只画外观，不参与任何判定。**
 */
export function updateStudentParts(
  parts: StudentParts,
  students: readonly StudentView[],
  disguisePranksters: boolean,
  pool: number,
): void {
  let n = 0;
  for (const s of students) {
    if (s.isActive || s.posture === 'expelled' || n >= pool) continue;

    yawQ.setFromAxisAngle(UP, s.rotationY);
    worldM.compose(vPos.set(s.position.x, s.position.y, s.position.z), yawQ, ONE);

    const h = hash(s.id);
    const skin = SKIN_TONES[h % SKIN_TONES.length];
    const hairColor = HAIR_TONES[(h >>> 8) % HAIR_TONES.length];
    const uniform = !disguisePranksters && s.role === 'prankster' ? UNIFORM_PRANKSTER : UNIFORM;
    const headTilt =
      (s.role === 'npc' && s.posture === 'seated' ? npcHeadOffset(s.npcPose) : 0) - (s.headLowered ? 0.1 : 0);

    // 发型三选一：只由 id 哈希决定，与 role 无关，不泄露捣蛋身份。
    const hairStyle = (h >>> 16) % 3;
    const hairSx = hairStyle === 1 ? 1.08 : hairStyle === 2 ? 0.98 : 1;
    const hairSy = hairStyle === 1 ? 1.12 : hairStyle === 2 ? 0.96 : 1;
    const hairSz = hairStyle === 1 ? 1.16 : 1;
    const hairBack = hairStyle === 1 ? 0.03 : 0.012;

    /** 头 + 头发 + 眼睛一起放，三者永远对齐（眼睛是让角色「有脸」的关键件）。 */
    const putHead = (y: number, z: number): void => {
      putBox(parts.head, n, 0, y, z, 1, 1, 1);
      putBox(parts.hair, n, 0, y + 0.012, z + hairBack, hairSx, hairSy, hairSz, hairQ);
      // 眼睛圆心放在头部表面上（半径 0.15），一半露在外面才看得见。
      putBox(parts.eyes, n * 2, 0.058, y + 0.012, z - 0.136, 1, 1.25, 0.55);
      putBox(parts.eyes, n * 2 + 1, -0.058, y + 0.012, z - 0.136, 1, 1.25, 0.55);
    };

    let armIdx = n * 2;
    let legIdx = n * 4;
    let shoeIdx = n * 2;

    /** 手臂 + 末端的手：袖子用校服色，手用肤色。 */
    const putArm = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
      putSegment(parts.arms, armIdx, ax, ay, az, bx, by, bz, 0.078);
      putBox(parts.hands, armIdx, bx, by, bz, 1, 1, 1);
      armIdx++;
    };

    if (s.posture === 'crawling') {
      // 趴：躯干放平，头前伸，四肢前后摊开
      putBox(parts.torso, n, 0, 0.24, 0.1, 0.36, 0.22, 0.62);
      putHead(0.36 + headTilt * 0.3, -0.5);
      putArm(0.19, 0.22, -0.18, 0.19, 0.08, -0.62);
      putArm(-0.19, 0.22, -0.18, -0.19, 0.08, -0.62);
      putSegment(parts.legs, legIdx++, 0.1, 0.2, 0.38, 0.1, 0.12, 0.84, 0.11);
      putSegment(parts.legs, legIdx++, -0.1, 0.2, 0.38, -0.1, 0.12, 0.84, 0.11);
      putBox(parts.shoes, shoeIdx++, 0.1, 0.1, 0.9, 0.1, 0.08, 0.18);
      putBox(parts.shoes, shoeIdx++, -0.1, 0.1, 0.9, 0.1, 0.08, 0.18);
    } else if (s.posture === 'seated') {
      // 坐：臀部落在椅面（0.42）上，大腿朝前、小腿垂下，手臂搭在桌面（0.75）
      const headY = 1.05 + headTilt;
      putBox(parts.torso, n, 0, 0.68, 0.03, 0.36, 0.46, 0.22);
      putHead(headY, 0);
      if (s.handRaised) {
        // 作案中：右手抬到嘴边（玩家判断队友是否在整活的可见线索）
        putArm(0.19, 0.86, 0, 0.06, headY - 0.06, -0.17);
        putArm(-0.19, 0.86, 0, -0.15, 0.79, -0.28);
      } else {
        putArm(0.19, 0.86, 0, 0.15, 0.79, -0.28);
        putArm(-0.19, 0.86, 0, -0.15, 0.79, -0.28);
      }
      putSegment(parts.legs, legIdx++, 0.09, 0.47, 0.02, 0.09, 0.47, -0.36, 0.12);
      putSegment(parts.legs, legIdx++, 0.09, 0.47, -0.36, 0.09, 0.06, -0.36, 0.11);
      putSegment(parts.legs, legIdx++, -0.09, 0.47, 0.02, -0.09, 0.47, -0.36, 0.12);
      putSegment(parts.legs, legIdx++, -0.09, 0.47, -0.36, -0.09, 0.06, -0.36, 0.11);
      putBox(parts.shoes, shoeIdx++, 0.09, 0.04, -0.4, 0.1, 0.08, 0.2);
      putBox(parts.shoes, shoeIdx++, -0.09, 0.04, -0.4, 0.1, 0.08, 0.2);
    } else {
      // 站 / 走 / 击晕 / 押送 / 罚站
      const headY = 1.47 + headTilt;
      putBox(parts.torso, n, 0, 1.05, 0, 0.36, 0.52, 0.22);
      putHead(headY, 0);
      if (s.handRaised) {
        putArm(0.21, 1.26, 0, 0.06, headY - 0.06, -0.17);
        putArm(-0.21, 1.26, 0, -0.23, 0.74, 0);
      } else {
        putArm(0.21, 1.26, 0, 0.23, 0.74, 0);
        putArm(-0.21, 1.26, 0, -0.23, 0.74, 0);
      }
      putSegment(parts.legs, legIdx++, 0.09, 0.79, 0, 0.09, 0.42, 0, 0.12);
      putSegment(parts.legs, legIdx++, 0.09, 0.42, 0, 0.09, 0.06, 0, 0.11);
      putSegment(parts.legs, legIdx++, -0.09, 0.79, 0, -0.09, 0.42, 0, 0.12);
      putSegment(parts.legs, legIdx++, -0.09, 0.42, 0, -0.09, 0.06, 0, 0.11);
      putBox(parts.shoes, shoeIdx++, 0.09, 0.04, -0.03, 0.1, 0.08, 0.22);
      putBox(parts.shoes, shoeIdx++, -0.09, 0.04, -0.03, 0.1, 0.08, 0.22);
    }

    parts.torso.setColorAt(n, color.setHex(uniform));
    parts.head.setColorAt(n, color.setHex(skin));
    parts.hair.setColorAt(n, color.setHex(hairColor));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.arms.setColorAt(k, color.setHex(uniform));
    for (let k = n * 4; k < n * 4 + 4; k++) parts.legs.setColorAt(k, color.setHex(PANTS));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.shoes.setColorAt(k, color.setHex(SHOE));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.eyes.setColorAt(k, color.setHex(EYE));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.hands.setColorAt(k, color.setHex(skin));
    n++;
  }

  parts.torso.count = n;
  parts.head.count = n;
  parts.hair.count = n;
  parts.arms.count = n * 2;
  parts.legs.count = n * 4;
  parts.shoes.count = n * 2;
  parts.eyes.count = n * 2;
  parts.hands.count = n * 2;
  for (const m of [parts.torso, parts.head, parts.hair, parts.arms, parts.legs, parts.shoes, parts.eyes, parts.hands]) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
