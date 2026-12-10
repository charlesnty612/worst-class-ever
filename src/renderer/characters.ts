import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { NpcPose, StudentPosture, Vec3 } from '../types/game';
import { ellipsoid, limbGeometry, merge, shoeGeometry, tinted, torsoGeometry } from './figureGeometry';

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
const UNIFORM = 0xe9edf2;
/** 学生模式下标识捣蛋队友的蓝色校服；老师模式下全体统一（身份保密）。 */
const UNIFORM_PRANKSTER = 0x4a86d8;
/** 开衫色：只取暖色 / 中性色，**绝不用蓝**，否则会和学生模式「蓝 = 捣蛋队友」的信号混淆。 */
const CARDIGANS = [0xd9c9a8, 0xc8c3ba, 0xe7b9b0, 0xa8c9a0];
const TIE_TONES = [0xb03a2e, 0x2e6b4f, 0x8a5a2b];
const PANTS_TONES = [0x2c3e5a, 0x30343c, 0x36496b];
const EYE = 0x1b1b1f;
const SHINE = 0xffffff;
const BROW = 0x2a2422;
const MOUTH = 0xb0625a;
const COLLAR = 0xf7f7f4;
const SHOE_UPPER = 0x2a2a2e;
const SHOE_SOLE = 0xdadad4;
const HAIR_STYLES = 6;

/** FNV-1a：外观变体只由 id 决定，**与 role 无关**，因此不会泄露捣蛋身份。 */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 由 id 推出的全部外观变体（测试用它证明外观与 role 无关）。 */
export interface StudentLook {
  skin: number;
  hair: number;
  hairStyle: number;
  tie: number | null;
  cardigan: number | null;
  pants: number;
  /** 头部整体缩放 0.97~1.03 */
  headScale: number;
  /** 肩宽 / 髋宽系数 0.96~1.04 */
  build: number;
}

export function studentLook(id: string): StudentLook {
  const h = hash(id);
  const h2 = hash(`${id}#look`);
  return {
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hair: HAIR_TONES[(h >>> 8) % HAIR_TONES.length],
    hairStyle: (h >>> 16) % HAIR_STYLES,
    tie: h2 % 4 === 0 ? TIE_TONES[(h2 >>> 4) % TIE_TONES.length] : null,
    cardigan: (h2 >>> 8) % 4 === 0 ? CARDIGANS[(h2 >>> 12) % CARDIGANS.length] : null,
    pants: PANTS_TONES[(h2 >>> 16) % PANTS_TONES.length],
    headScale: 0.97 + 0.06 * (((h2 >>> 20) & 3) / 3),
    build: 0.96 + 0.08 * (((h2 >>> 22) & 3) / 3),
  };
}

// ───────────────────────── 尺寸（米） ─────────────────────────
// 局部坐标：+x 右、+y 上、**-z 朝前**（引擎约定 forward = (-sin yaw, -cos yaw)）。
// 头顶高度对齐玩法常量：站姿 ≈ standingHeight(1.6)、坐姿 ≈ seatedHead(1.2)、趴姿 ≈ crawlingTop(0.5)。
// **只画外观，不参与任何判定。**

export const STUDENT_DIMS = {
  headRx: 0.16,
  headRy: 0.165,
  headRz: 0.162,
  torsoW: 0.42,
  torsoH: 0.4,
  torsoD: 0.21,
  hipX: 0.088,
  thigh: 0.385,
  shin: 0.39,
  shoulderX: 0.215,
  upperArm: 0.246,
  foreArm: 0.226,
  standHipY: 0.85,
  seatHipY: 0.5,
  ankleY: 0.075,
  /** 坐姿躯干中心相对座位点的前后偏移（课桌后缘在 +0.175） */
  seatTorsoZ: 0.1,
} as const;
const D = STUDENT_DIMS;

// ───────────────────────── 几何 ─────────────────────────

/** 头 + 脖子 + 耳朵（一个几何，实例只做平移 / 旋转 / 等比缩放，永远对齐）。 */
function headGeometry(): THREE.BufferGeometry {
  return merge([
    ellipsoid(D.headRx, D.headRy, D.headRz, 0, 0, 0, 18, 14),
    new THREE.CylinderGeometry(0.05, 0.058, 0.14, 10).translate(0, -0.195, 0.004),
    ellipsoid(0.02, 0.036, 0.026, D.headRx - 0.004, -0.012, 0.012, 8, 6),
    ellipsoid(0.02, 0.036, 0.026, -(D.headRx - 0.004), -0.012, 0.012, 8, 6),
  ]);
}

/** 脸：眼 + 高光 + 眉 + 嘴，全部烘成顶点色（instanceColor 恒为白）。 */
function faceGeometry(): THREE.BufferGeometry {
  const eyeZ = -0.146;
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    parts.push(tinted(ellipsoid(0.027, 0.037, 0.016, sx * 0.06, 0.002, eyeZ, 10, 8), EYE));
    parts.push(tinted(ellipsoid(0.0095, 0.0095, 0.006, sx * 0.06 + 0.011, 0.016, eyeZ - 0.014, 6, 4), SHINE));
    parts.push(tinted(new THREE.BoxGeometry(0.05, 0.011, 0.012).translate(sx * 0.062, 0.06, -0.138), BROW));
  }
  parts.push(tinted(ellipsoid(0.024, 0.008, 0.008, 0, -0.064, -0.149, 8, 4), MOUTH));
  return merge(parts);
}

/** 发壳：比头略大的上半球壳，后脑多包一点，正面露出额头。 */
function hairCap(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.48)
    .scale(D.headRx + 0.012, D.headRy + 0.013, D.headRz + 0.014)
    .rotateX(0.5)
    .translate(0, 0.012, 0.01);
}

function fringe(rx: number, ry: number, rz: number, x: number, y: number, z: number, roll = 0): THREE.BufferGeometry {
  const g = ellipsoid(rx, ry, rz, 0, 0, 0, 12, 8);
  if (roll !== 0) g.rotateZ(roll);
  return g.translate(x, y, z);
}

/** 6 种发型（只由 id 哈希决定，与 role 无关）：短发 / 斜刘海 / 波波头 / 马尾 / 双马尾 / 丸子头。 */
function hairGeometries(): THREE.BufferGeometry[] {
  const cap = hairCap();
  const short = fringe(0.1, 0.036, 0.04, 0, 0.128, -0.108);
  const swept = fringe(0.118, 0.05, 0.042, 0.012, 0.114, -0.11, 0.14);
  const bangs = fringe(0.112, 0.046, 0.04, 0, 0.116, -0.11);
  return [
    merge([cap.clone(), short]),
    merge([cap.clone(), swept]),
    // 波波头：两侧与后脑多一圈体积，盖住耳朵
    merge([cap.clone(), bangs, ellipsoid(0.184, 0.15, 0.168, 0, -0.035, 0.05, 14, 10)]),
    // 马尾
    merge([
      cap.clone(),
      bangs,
      ellipsoid(0.05, 0.12, 0.055, 0, 0, 0, 10, 8).rotateX(0.35).translate(0, -0.03, 0.215),
      ellipsoid(0.03, 0.03, 0.03, 0, 0.075, 0.17, 8, 6),
    ]),
    // 双马尾
    merge([
      cap.clone(),
      bangs,
      ellipsoid(0.048, 0.115, 0.05, 0, 0, 0, 10, 8).rotateZ(-0.2).translate(0.178, -0.07, 0.06),
      ellipsoid(0.048, 0.115, 0.05, 0, 0, 0, 10, 8).rotateZ(0.2).translate(-0.178, -0.07, 0.06),
    ]),
    // 丸子头
    merge([cap.clone(), short, ellipsoid(0.07, 0.066, 0.07, 0, 0.2, 0.05, 12, 8)]),
  ];
}

/** 衬衫领：套在脖子根部的一圈，前低后高。 */
function collarGeometry(): THREE.BufferGeometry {
  return new THREE.TorusGeometry(0.064, 0.012, 6, 14).rotateX(Math.PI / 2 + 0.25);
}

/** 领带：上宽下窄的薄片 + 领结。 */
function tieGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.044, 0.2, 0.012);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + 0.1) / 0.2;
    pos.setX(i, pos.getX(i) * (0.5 + 0.5 * t));
  }
  return merge([g, new THREE.BoxGeometry(0.046, 0.036, 0.018).translate(0, 0.11, 0)]);
}

export interface StudentParts {
  head: THREE.InstancedMesh;
  face: THREE.InstancedMesh;
  /** 每种发型一个 InstancedMesh（实例数按当帧实际人数动态设置） */
  hair: THREE.InstancedMesh[];
  hairCount: number[];
  torso: THREE.InstancedMesh;
  collar: THREE.InstancedMesh;
  tie: THREE.InstancedMesh;
  /** 肩头小球：把躯干与手臂之间的折角抹圆 */
  shoulders: THREE.InstancedMesh;
  pelvis: THREE.InstancedMesh;
  arms: THREE.InstancedMesh;
  hands: THREE.InstancedMesh;
  legs: THREE.InstancedMesh;
  shoes: THREE.InstancedMesh;
  /** 步态状态（按 id 记录上一帧位置与步相），仅用于表现层动画 */
  walk: Map<string, WalkState>;
  lastTime: number | null;
  dispose(): void;
}

export interface WalkState {
  x: number;
  z: number;
  phase: number;
  amp: number;
}

/**
 * 学生部件：头 / 脸 / 发 / 躯干 / 领 / 领带 / 髋 / 手臂 / 手 / 腿 / 鞋，全部走 InstancedMesh。
 * 每个部件的几何都是真实尺寸或单位尺寸的成形几何（不再是「方管拼的」）。
 */
export function createStudentParts(scene: THREE.Scene, pool: number, opacity = 1): StudentParts {
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const make = (
    geo: THREE.BufferGeometry,
    count: number,
    roughness = 0.82,
    vertexColors = false,
    castsShadow = true,
  ): THREE.InstancedMesh => {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, vertexColors });
    if (opacity < 1) {
      // 隐身幽灵：半透明且不写深度，否则会互相遮挡出硬边
      material.transparent = true;
      material.opacity = opacity;
      material.depthWrite = false;
    }
    const mesh = new THREE.InstancedMesh(own(geo), own(material), Math.max(count, 1));
    mesh.count = 0;
    mesh.frustumCulled = false; // 实例位置每帧都变，包围球不维护
    mesh.castShadow = castsShadow;
    mesh.receiveShadow = castsShadow;
    scene.add(mesh);
    return mesh;
  };

  const hair = hairGeometries().map((g) => make(g, pool, 0.55));
  const parts: StudentParts = {
    head: make(headGeometry(), pool, 0.78),
    face: make(faceGeometry(), pool, 0.4, true, false),
    hair,
    hairCount: hair.map(() => 0),
    torso: make(torsoGeometry(), pool),
    collar: make(collarGeometry(), pool, 0.8),
    tie: make(tieGeometry(), pool, 0.7),
    shoulders: make(new THREE.SphereGeometry(1, 10, 8), pool * 2),
    pelvis: make(new RoundedBoxGeometry(1, 1, 1, 2, 0.25), pool),
    arms: make(limbGeometry(), pool * 4),
    hands: make(new THREE.SphereGeometry(0.045, 10, 8), pool * 2, 0.75),
    legs: make(limbGeometry(), pool * 4),
    shoes: make(shoeGeometry(0.1, 0.235, 0.094, 0.041, SHOE_UPPER, SHOE_SOLE), pool * 2, 0.6, true),
    walk: new Map(),
    lastTime: null,
    dispose(): void {
      for (const m of [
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
      ]) {
        scene.remove(m);
        m.dispose();
      }
      for (const o of owned) o.dispose();
    },
  };
  return parts;
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const IDENTITY = new THREE.Quaternion();
const RIGHT = new THREE.Vector3(1, 0, 0);
const yawQ = new THREE.Quaternion();
const leanQ = new THREE.Quaternion();
const headQ = new THREE.Quaternion();
const segQ = new THREE.Quaternion();
const pitchQ = new THREE.Quaternion();
const headEuler = new THREE.Euler();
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

/** 在世界矩阵 worldM 下放一段从 a 到 b 的肢体（单位胶囊沿 y 轴拉伸并转向）。 */
function putLimb(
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
  localM.compose(
    vPos.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2),
    segQ,
    vScale.set(thickness, len / 2, thickness),
  );
  mesh.setMatrixAt(index, outM.multiplyMatrices(worldM, localM));
}

/** 躯干局部点（ly 向上、lz 向前为负）绕 x 轴前倾 lean 后的 (y, z)。 */
function leanPoint(ly: number, lz: number, lean: number): [number, number] {
  const c = Math.cos(lean);
  const s = Math.sin(lean);
  return [ly * c + lz * s, -ly * s + lz * c];
}

/** 每走 1.2m 走完一个步态循环（两步）。 */
const STRIDE = 1.2;
const CRAWL_STRIDE = 0.9;
/** 单帧位移超过这个值就当瞬移（重生 / 被押送换位），不累计步相。 */
const TELEPORT_DIST = 1;

/** 表现层步态：按位移推进步相，按速度平滑摆幅。**不读引擎内部状态，只看位置差。** */
function stepWalk(
  map: Map<string, WalkState>,
  id: string,
  x: number,
  z: number,
  dt: number,
  stride: number,
): WalkState {
  let w = map.get(id);
  if (!w) {
    w = { x, z, phase: 0, amp: 0 };
    map.set(id, w);
  }
  const dist = Math.hypot(x - w.x, z - w.z);
  w.x = x;
  w.z = z;
  const teleported = dist > TELEPORT_DIST;
  if (!teleported) {
    w.phase = (w.phase + (dist * Math.PI * 2) / stride) % (Math.PI * 2);
  }
  const usable = !teleported && dt > 0 && dt < 0.25;
  const target = usable ? Math.min(1, dist / dt / 2.2) : 0;
  if (usable) w.amp += (target - w.amp) * (1 - Math.exp(-dt * 12));
  return w;
}

/**
 * 把所有学生写进部件实例。
 *
 * @param time 引擎时间（秒），只用于呼吸 / 写字 / 张望等表现层动画与步态平滑。
 */
export function updateStudentParts(
  parts: StudentParts,
  students: readonly StudentView[],
  disguisePranksters: boolean,
  pool: number,
  time: number,
): void {
  let n = 0;
  let tieIdx = 0;
  for (let i = 0; i < parts.hairCount.length; i++) parts.hairCount[i] = 0;
  const dt = parts.lastTime === null ? 0 : time - parts.lastTime;
  parts.lastTime = time;

  for (const s of students) {
    if (s.isActive || s.posture === 'expelled' || n >= pool) continue;

    yawQ.setFromAxisAngle(UP, s.rotationY);
    worldM.compose(vPos.set(s.position.x, s.position.y, s.position.z), yawQ, ONE);

    const look = studentLook(s.id);
    const uniform =
      !disguisePranksters && s.role === 'prankster' ? UNIFORM_PRANKSTER : (look.cardigan ?? UNIFORM);
    const ws = stepWalk(
      parts.walk,
      s.id,
      s.position.x,
      s.position.z,
      dt,
      s.posture === 'crawling' ? CRAWL_STRIDE : STRIDE,
    );
    const gait = s.posture === 'walking' || s.posture === 'escort' ? ws.amp : 0;
    const crawl = s.posture === 'crawling' ? ws.amp : 0;
    const idPhase = (hash(s.id) % 628) / 100;
    const breathe = Math.sin(time * 1.7 + idPhase) * 0.004;
    const sx = D.shoulderX * look.build;

    let armIdx = n * 4;
    let legIdx = n * 4;
    let handIdx = n * 2;
    let shoeIdx = n * 2;
    let shoulderIdx = n * 2;

    /** 手臂（肩 → 肘 → 手）：袖子用校服色，手用肤色。 */
    const putArm = (
      ax: number,
      ay: number,
      az: number,
      ex: number,
      ey: number,
      ez: number,
      hx: number,
      hy: number,
      hz: number,
    ): void => {
      putBox(parts.shoulders, shoulderIdx++, ax, ay, az, 0.058, 0.058, 0.058);
      putLimb(parts.arms, armIdx++, ax, ay, az, ex, ey, ez, 0.09);
      putLimb(parts.arms, armIdx++, ex, ey, ez, hx, hy, hz, 0.08);
      putBox(parts.hands, handIdx++, hx, hy, hz, 1, 1, 1);
    };

    /** 腿（髋 → 膝 → 踝）+ 鞋。shoePitch 为鞋绕 x 轴的俯仰（脚尖朝上为正）。 */
    const putLeg = (
      hx: number,
      hy: number,
      hz: number,
      kx: number,
      ky: number,
      kz: number,
      ax: number,
      ay: number,
      az: number,
      shoePitch = 0,
    ): void => {
      putLimb(parts.legs, legIdx++, hx, hy, hz, kx, ky, kz, 0.13);
      putLimb(parts.legs, legIdx++, kx, ky, kz, ax, ay, az, 0.11);
      pitchQ.setFromAxisAngle(RIGHT, shoePitch);
      putBox(parts.shoes, shoeIdx++, ax, ay - 0.034, az, 1, 1, 1, pitchQ);
    };

    /** 头 + 脸 + 发：三者共用同一矩阵，永远对齐。pitch 抬头为正，yaw 向左为正，roll 向左歪为正。 */
    const putHead = (y: number, z: number, pitch = 0, yawOff = 0, roll = 0): void => {
      headQ.setFromEuler(headEuler.set(pitch, yawOff, roll, 'YXZ'));
      localM.compose(vPos.set(0, y, z), headQ, vScale.setScalar(look.headScale));
      outM.multiplyMatrices(worldM, localM);
      parts.head.setMatrixAt(n, outM);
      parts.face.setMatrixAt(n, outM);
      const hi = parts.hairCount[look.hairStyle];
      parts.hair[look.hairStyle].setMatrixAt(hi, outM);
      parts.hair[look.hairStyle].setColorAt(hi, color.setHex(look.hair));
      parts.hairCount[look.hairStyle] = hi + 1;
    };

    /** 躯干 + 领 + 领带；返回肩与头的锚点（随前倾 lean 一起转）。 */
    const putTorso = (
      cy: number,
      cz: number,
      lean: number,
    ): { shoulderY: number; shoulderZ: number; headY: number; headZ: number } => {
      leanQ.setFromAxisAngle(RIGHT, -lean);
      putBox(parts.torso, n, 0, cy, cz, D.torsoW * look.build, D.torsoH, D.torsoD, leanQ);
      const [colY, colZ] = leanPoint(D.torsoH / 2 + 0.004, 0, lean);
      putBox(parts.collar, n, 0, cy + colY, cz + colZ, 1, 1, 1, leanQ);
      if (look.tie !== null) {
        const [tieY, tieZ] = leanPoint(0.07, -D.torsoD / 2 - 0.004, lean);
        putBox(parts.tie, tieIdx++, 0, cy + tieY, cz + tieZ, 1, 1, 1, leanQ);
      }
      const [shY, shZ] = leanPoint(D.torsoH / 2 - 0.045, 0, lean);
      const [hdY, hdZ] = leanPoint(D.torsoH / 2 + 0.03 + D.headRy, 0, lean);
      return { shoulderY: cy + shY, shoulderZ: cz + shZ, headY: cy + hdY, headZ: cz + hdZ };
    };

    if (s.posture === 'crawling') {
      // 趴：躯干放平（肩朝前），头前伸，四肢前后摊开；移动时对侧手脚交替
      const ph = ws.phase;
      const swing = crawl * 0.07;
      leanQ.setFromAxisAngle(RIGHT, -Math.PI / 2);
      putBox(parts.torso, n, 0, 0.2, 0.08, D.torsoW * look.build, 0.56, D.torsoD, leanQ);
      // 领子跟着躯干一起放平（躯干的「上」此时朝前），否则这个实例会留在原点
      putBox(parts.collar, n, 0, 0.2, 0.08 - (0.28 + 0.004), 1, 1, 1, leanQ);
      putBox(parts.pelvis, n, 0, 0.19, 0.38, 0.33 * look.build, 0.15, 0.2);
      putHead(0.335, -0.36, -0.6);
      const aL = Math.sin(ph) * swing;
      const aR = -aL;
      putArm(-sx, 0.22, -0.16, -sx - 0.02, 0.13, -0.36 + aR, -sx + 0.02, 0.05, -0.58 + aR * 1.4);
      putArm(sx, 0.22, -0.16, sx + 0.02, 0.13, -0.36 + aL, sx - 0.02, 0.05, -0.58 + aL * 1.4);
      putLeg(D.hipX, 0.17, 0.36, 0.1, 0.16, 0.7 + aR, 0.1, 0.1, 0.98 + aR, -1.3);
      putLeg(-D.hipX, 0.17, 0.36, -0.1, 0.16, 0.7 + aL, -0.1, 0.1, 0.98 + aL, -1.3);
    } else if (s.posture === 'seated') {
      // 坐：臀部落在椅面（0.44）上，大腿朝前伸进桌下，小腿垂下，手臂搭在桌面（0.75）
      const tz = D.seatTorsoZ;
      const stretch = s.role === 'npc' && s.npcPose === 'stretch';
      putBox(parts.pelvis, n, 0, 0.53, tz - 0.01, 0.33 * look.build, 0.15, 0.22);
      const t = putTorso(0.67, tz, stretch ? -0.14 : 0);

      let pitch = 0;
      let roll = 0;
      let yawOff = 0;
      let headDy = breathe;
      let writing = false;
      if (s.role === 'npc') {
        // NPC 表现层姿态（方案 §4.3：纯表现，不影响仿真）。
        // **不把手放到脸附近**：抬手到嘴边是玩家判断「队友在整活」的可见线索，NPC 不得伪造。
        if (s.npcPose === 'writing') {
          pitch = -0.28;
          headDy -= 0.02;
          writing = true;
        } else if (s.npcPose === 'looking') {
          pitch = 0.1;
          yawOff = 0.28 * Math.sin(time * 0.6 + idPhase);
        } else if (s.npcPose === 'chin') {
          roll = 0.2;
          pitch = -0.04;
        } else {
          pitch = 0.22;
        }
      }
      if (s.headLowered) {
        headDy -= 0.06;
        pitch -= 0.35;
      }
      putHead(t.headY + headDy, t.headZ, pitch, yawOff, roll);

      const headY = t.headY + headDy;
      const headZ = t.headZ;
      // 左臂（-x）
      if (stretch) {
        putArm(-sx, t.shoulderY, t.shoulderZ, -sx - 0.225, t.shoulderY - 0.03, tz + 0.04, -sx - 0.345, t.shoulderY + 0.12, tz + 0.02);
      } else {
        putArm(-sx, t.shoulderY, t.shoulderZ, -sx - 0.03, 0.8, tz - 0.2, -0.13, 0.8, -0.27);
      }
      // 右臂（+x）
      if (s.handRaised) {
        // 作案中：右手抬到嘴边（玩家判断队友是否在整活的可见线索）
        putArm(sx, t.shoulderY, t.shoulderZ, sx, t.shoulderY + 0.04, tz - 0.22, 0.05, headY - 0.065, headZ - 0.17);
      } else if (stretch) {
        putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.225, t.shoulderY - 0.03, tz + 0.04, sx + 0.345, t.shoulderY + 0.12, tz + 0.02);
      } else if (writing) {
        // 写字：前臂伸到桌面上，手小幅划动
        const scribble = Math.sin(time * 11 + idPhase) * 0.012;
        putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.02, 0.8, tz - 0.2, 0.1 + scribble, 0.8, -0.29);
      } else {
        putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.03, 0.8, tz - 0.2, 0.13, 0.8, -0.27);
      }

      putLeg(D.hipX, D.seatHipY, tz - 0.03, 0.095, D.seatHipY, -0.31, 0.095, D.ankleY, -0.32);
      putLeg(-D.hipX, D.seatHipY, tz - 0.03, -0.095, D.seatHipY, -0.31, -0.095, D.ankleY, -0.32);
    } else {
      // 站 / 走 / 击晕 / 押送 / 罚站
      const lean = s.posture === 'stunned' ? 0.3 : s.posture === 'escort' ? 0.12 : 0;
      const ph = ws.phase;

      // 腿：大腿角 th（向前为正）、膝弯 bend；支撑脚始终贴地，身体随步态起伏
      let reachMax = 0;
      const th = [0, 0];
      const sh = [0, 0];
      for (let side = 0; side < 2; side++) {
        const p = ph + (side === 0 ? 0 : Math.PI);
        th[side] = gait * 0.5 * Math.sin(p);
        const bend = gait * (0.12 + 0.8 * Math.max(0, Math.cos(p)));
        sh[side] = th[side] - bend;
        reachMax = Math.max(reachMax, D.thigh * Math.cos(th[side]) + D.shin * Math.cos(sh[side]));
      }
      const hipY = D.ankleY + reachMax;
      putBox(parts.pelvis, n, 0, hipY + 0.01, 0, 0.33 * look.build, 0.15, 0.2);
      const t = putTorso(hipY + 0.18, 0, lean);

      const headPitch = -lean * 0.6 - (s.headLowered ? 0.4 : 0);
      const headDy = breathe - (s.headLowered ? 0.06 : 0);
      putHead(t.headY + headDy, t.headZ, headPitch);
      const headY = t.headY + headDy;

      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? 1 : -1;
        const hx = sgn * D.hipX;
        const kx = sgn * (D.hipX + 0.004);
        const ky = hipY - D.thigh * Math.cos(th[side]);
        const kz = -D.thigh * Math.sin(th[side]);
        const ay = ky - D.shin * Math.cos(sh[side]);
        const az = kz - D.shin * Math.sin(sh[side]);
        putLeg(hx, hipY, 0, kx, ky, kz, hx, ay, az, sh[side] * 0.6);
      }

      // 手臂：与同侧腿反相摆动；抬手到嘴边是捣蛋队友的可见线索。
      // 先左后右，与坐姿 / 趴姿的手部实例顺序一致（hands[n*2] = 左手，hands[n*2+1] = 右手）。
      for (const side of [1, 0]) {
        const sgn = side === 0 ? 1 : -1;
        if (side === 0 && s.handRaised) {
          putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.01, t.shoulderY - 0.03, -0.17, 0.05, headY - 0.065, t.headZ - 0.17);
          continue;
        }
        const p = ph + (side === 0 ? 0 : Math.PI);
        const al = -gait * 0.5 * Math.sin(p) + (s.posture === 'stunned' ? 0.12 : 0);
        const be = al + 0.15 + gait * 0.45;
        const ex = sgn * (sx + 0.02);
        const ey = t.shoulderY - D.upperArm * Math.cos(al);
        const ez = t.shoulderZ - D.upperArm * Math.sin(al);
        putArm(
          sgn * sx,
          t.shoulderY,
          t.shoulderZ,
          ex,
          ey,
          ez,
          ex,
          ey - D.foreArm * Math.cos(be),
          ez - D.foreArm * Math.sin(be),
        );
      }
    }

    parts.torso.setColorAt(n, color.setHex(uniform));
    parts.collar.setColorAt(n, color.setHex(COLLAR));
    parts.pelvis.setColorAt(n, color.setHex(look.pants));
    parts.head.setColorAt(n, color.setHex(look.skin));
    parts.face.setColorAt(n, color.setHex(0xffffff));
    if (look.tie !== null) parts.tie.setColorAt(tieIdx - 1, color.setHex(look.tie));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.shoulders.setColorAt(k, color.setHex(uniform));
    for (let k = n * 4; k < n * 4 + 4; k++) parts.arms.setColorAt(k, color.setHex(uniform));
    for (let k = n * 4; k < n * 4 + 4; k++) parts.legs.setColorAt(k, color.setHex(look.pants));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.hands.setColorAt(k, color.setHex(look.skin));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.shoes.setColorAt(k, color.setHex(0xffffff));
    n++;
  }

  parts.head.count = n;
  parts.face.count = n;
  for (let i = 0; i < parts.hair.length; i++) parts.hair[i].count = parts.hairCount[i];
  parts.torso.count = n;
  parts.collar.count = n;
  parts.tie.count = tieIdx;
  parts.shoulders.count = n * 2;
  parts.pelvis.count = n;
  parts.arms.count = n * 4;
  parts.hands.count = n * 2;
  parts.legs.count = n * 4;
  parts.shoes.count = n * 2;
  for (const m of [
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
  ]) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
