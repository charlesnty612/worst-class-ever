import * as THREE from 'three';
import type { NpcPose, StudentPosture, Vec3 } from '../types/game';
import { limbGeometry } from './figureGeometry';
import {
  BANDAGE_TONE,
  BEANIE_STYLE,
  BODY_SHAPES,
  PRANKSTER_TOP,
  SPECIES_LOOKS,
  TEAM_APRON_COLOR,
  type SpeciesLook,
  type StudentSpecies,
  STUDENT_BASE,
  hash,
  studentDims,
  studentLook,
  type StudentDims,
  type StudentLook,
} from './studentLooks';
import {
  SCARF_TAIL_H,
  apronGeometry,
  babyFaceGeometry,
  babyHairGeometry,
  bandageGeometry,
  bellyGeometry,
  bowGeometry,
  collarGeometry,
  doubaoBobGeometry,
  fishHairGeometry,
  fishTailGeometry,
  faceGeometries,
  glassesGeometries,
  hairGeometries,
  headGeometry,
  headphonesGeometry,
  pelvisGeometry,
  scarfGeometry,
  scarfTailGeometry,
  shoeGeometries,
  skirtGeometry,
  tieGeometry,
  torsoGeometries,
} from './studentGeometry';

export { hash, studentDims, studentLook, STUDENT_BASE };
export type { SpeciesLook, StudentSpecies };
export type { StudentDims, StudentLook };
/** 兼容旧名：现在是基准尺寸，每个人再按自己的 look 缩放（见 studentDims）。 */
export const STUDENT_DIMS = STUDENT_BASE;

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
  /**
   * 批 2 物种（仅 App 从引擎 stu_p0 本人写入；其余学生恒 undefined/classic）。
   * 渲染层双保险：disguisePranksters 时或 isActive 时忽略，防泄漏给 AI 队友/NPC/老师模式。
   */
  species?: StudentSpecies;
}

export interface WalkState {
  x: number;
  z: number;
  phase: number;
  amp: number;
}

/** 变体部件（脸 / 发 / 躯干 / 鞋 / 眼镜）与按需部件（领 / 领带 / 裙 / 耳机 / 创可贴）当帧的实例数。 */
export interface StudentCounts {
  face: number[];
  hair: number[];
  torso: number[];
  shoes: number[];
  glasses: number[];
  collar: number;
  tie: number;
  bow: number;
  scarf: number;
  scarfTail: number;
  skirt: number;
  headphones: number;
  bandage: number;
  /** 物种计数（babyFace/doubaoBob/fishHair/fishTail/belly/apron 各一份） */
  babyFace: number;
  babyHair: number;
  doubaoBob: number;
  fishHair: number;
  fishTail: number;
  belly: number;
  apron: number;
}

export interface StudentParts {
  head: THREE.InstancedMesh;
  /** 6 种脸 */
  face: THREE.InstancedMesh[];
  /** 13 种头顶（12 种发型 + 毛线帽） */
  hair: THREE.InstancedMesh[];
  /** 4 种躯干体型 */
  torso: THREE.InstancedMesh[];
  /** 4 种鞋 */
  shoes: THREE.InstancedMesh[];
  /** 2 种眼镜 */
  glasses: THREE.InstancedMesh[];
  collar: THREE.InstancedMesh;
  tie: THREE.InstancedMesh;
  bow: THREE.InstancedMesh;
  scarf: THREE.InstancedMesh;
  /** 围巾垂下来的一截（要贴胸前斜面摆，单独一个网格） */
  scarfTail: THREE.InstancedMesh;
  shoulders: THREE.InstancedMesh;
  pelvis: THREE.InstancedMesh;
  skirt: THREE.InstancedMesh;
  arms: THREE.InstancedMesh;
  hands: THREE.InstancedMesh;
  legs: THREE.InstancedMesh;
  headphones: THREE.InstancedMesh;
  bandage: THREE.InstancedMesh;
  /** 批 2 物种网格（每帧至多 1 个 stu_p0 实例） */
  babyFace: THREE.InstancedMesh;
  babyHair: THREE.InstancedMesh;
  doubaoBob: THREE.InstancedMesh;
  fishHair: THREE.InstancedMesh;
  fishTail: THREE.InstancedMesh;
  belly: THREE.InstancedMesh;
  apron: THREE.InstancedMesh;
  counts: StudentCounts;
  /** 步态状态（按 id 记录上一帧位置与步相），仅用于表现层动画 */
  walk: Map<string, WalkState>;
  lastTime: number | null;
  dispose(): void;
}

/** 全部实例网格（测试用它遍历比对；dispose 也用它）。 */
export function allStudentMeshes(parts: StudentParts): THREE.InstancedMesh[] {
  return [
    parts.head,
    ...parts.face,
    ...parts.hair,
    ...parts.torso,
    ...parts.shoes,
    ...parts.glasses,
    parts.collar,
    parts.tie,
    parts.bow,
    parts.scarf,
    parts.scarfTail,
    parts.shoulders,
    parts.pelvis,
    parts.skirt,
    parts.arms,
    parts.hands,
    parts.legs,
    parts.headphones,
    parts.bandage,
    parts.babyFace,
    parts.babyHair,
    parts.doubaoBob,
    parts.fishHair,
    parts.fishTail,
    parts.belly,
    parts.apron,
  ];
}

const SHIRT_WHITE = 0xf2f2ee;
const COLLAR = 0xf7f7f4;

/**
 * 学生部件：头 / 脸 / 发 / 躯干 / 领 / 领带 / 蝴蝶结 / 围巾 / 肩 / 髋 / 裙 / 手臂 / 手 / 腿 / 鞋 /
 * 眼镜 / 耳机 / 创可贴，全部走 InstancedMesh；脸 / 发 / 躯干 / 鞋 / 眼镜各有一组变体网格。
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
  const variants = (
    geos: THREE.BufferGeometry[],
    roughness = 0.82,
    vertexColors = false,
    castsShadow = true,
  ): THREE.InstancedMesh[] => geos.map((g) => make(g, pool, roughness, vertexColors, castsShadow));

  const face = variants(faceGeometries(), 0.4, true, false);
  const hair = variants(hairGeometries(), 0.55);
  const torso = variants(torsoGeometries());
  const shoes = variants(shoeGeometries(), 0.6, true);
  const glasses = variants(glassesGeometries(), 0.35);

  const parts: StudentParts = {
    head: make(headGeometry(), pool, 0.78),
    face,
    hair,
    torso,
    shoes,
    glasses,
    collar: make(collarGeometry(), pool, 0.8),
    tie: make(tieGeometry(), pool, 0.7),
    bow: make(bowGeometry(), pool, 0.7),
    scarf: make(scarfGeometry(), pool, 0.85),
    scarfTail: make(scarfTailGeometry(), pool, 0.85),
    shoulders: make(new THREE.SphereGeometry(1, 10, 8), pool * 2),
    pelvis: make(pelvisGeometry(), pool),
    skirt: make(skirtGeometry(), pool),
    arms: make(limbGeometry(), pool * 4),
    hands: make(new THREE.SphereGeometry(0.045, 10, 8), pool * 2, 0.75),
    legs: make(limbGeometry(), pool * 4),
    headphones: make(headphonesGeometry(), pool, 0.5),
    bandage: make(bandageGeometry(), pool, 0.9, true),
    babyFace: make(babyFaceGeometry(), pool, 0.4, true, false),
    babyHair: make(babyHairGeometry(), pool, 0.55),
    doubaoBob: make(doubaoBobGeometry(), pool, 0.55),
    fishHair: make(fishHairGeometry(), pool, 0.55),
    fishTail: make(fishTailGeometry(), pool),
    belly: make(bellyGeometry(), pool, 0.82),
    apron: make(apronGeometry(), pool, 0.7),
    counts: {
      face: face.map(() => 0),
      hair: hair.map(() => 0),
      torso: torso.map(() => 0),
      shoes: shoes.map(() => 0),
      glasses: glasses.map(() => 0),
      collar: 0,
      tie: 0,
      bow: 0,
      scarf: 0,
      scarfTail: 0,
      skirt: 0,
      headphones: 0,
      bandage: 0,
      babyFace: 0,
      babyHair: 0,
      doubaoBob: 0,
      fishHair: 0,
      fishTail: 0,
      belly: 0,
      apron: 0,
    },
    walk: new Map(),
    lastTime: null,
    dispose(): void {
      for (const m of allStudentMeshes(parts)) {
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
const skirtQ = new THREE.Quaternion();
const chestQ = new THREE.Quaternion();
const slopeQ = new THREE.Quaternion();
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

/**
 * 在世界矩阵 worldM 下放一段从 a 到 b 的肢体。
 * **a 是近端（肩 / 髋 / 肘 / 膝，粗），b 是远端（细）**：单位胶囊 +y 端粗，所以把 +y 转向 a。
 */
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
  vDir.set(ax - bx, ay - by, az - bz);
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
  const c = parts.counts;
  c.face.fill(0);
  c.hair.fill(0);
  c.torso.fill(0);
  c.shoes.fill(0);
  c.glasses.fill(0);
  c.collar = 0;
  c.tie = 0;
  c.bow = 0;
  c.scarf = 0;
  c.scarfTail = 0;
  c.skirt = 0;
  c.headphones = 0;
  c.bandage = 0;
  c.babyFace = 0;
  c.babyHair = 0;
  c.doubaoBob = 0;
  c.fishHair = 0;
  c.fishTail = 0;
  c.belly = 0;
  c.apron = 0;
  const dt = parts.lastTime === null ? 0 : time - parts.lastTime;
  parts.lastTime = time;

  for (const s of students) {
    if (s.isActive || s.posture === 'expelled' || n >= pool) continue;

    const look0 = studentLook(s.id);
    // 批 2 物种路由（双保险）：仅「非控制中、未被伪装、stu_p0 本人、且带物种标记」才画物种。
    // 第一人称玩家看不见自己（isActive 已在循环开头跳过），Tab 切走后 stu_p0 变回可见队友时物种出现；
    // stu_p0 被 AI 接管（切走控制权）时 App 不再写入标记 ⇒ 自动熄灭。老师模式 disguisePranksters 时恒 classic。
    const species: StudentSpecies =
      !disguisePranksters && !s.isActive && s.id === 'stu_p0' && s.species && s.species !== 'classic' ? s.species : 'classic';
    const sp: SpeciesLook | null = species === 'classic' ? null : SPECIES_LOOKS[species];
    const look = sp
      ? { ...look0, skin: sp.skin, hair: sp.hair, face: sp.face, top: sp.top, bottom: sp.bottom, pants: sp.pants, shoeStyle: sp.shoeStyle, neck: sp.neck, neckColor: sp.neckColor, glasses: sp.glasses, headphones: false, bandage: false }
      : look0;
    const d = studentDims(look);
    const body = BODY_SHAPES[look.body];
    // 学生模式：捣蛋队友穿蓝校服（只改上衣与袖子），其余全部按 look 画
    const prankster = !disguisePranksters && s.role === 'prankster';
    const topColor = prankster ? PRANKSTER_TOP : look.top;
    const sleeve = prankster ? 'long' : look.sleeve;
    const upperColor = sleeve === 'vest' ? SHIRT_WHITE : topColor;
    const foreColor = sleeve === 'short' ? look.skin : upperColor;
    const thighColor = look.bottom === 'skirt' ? look.skin : look.pants;
    const shinColor = look.bottom === 'pants' ? look.pants : look.skin;
    const neckS = 0.85 + 0.45 * ((look.girth - 0.78) / 0.54);
    const hasCollar = look.neck === 'tie' || look.neck === 'bow';

    yawQ.setFromAxisAngle(UP, s.rotationY);
    worldM.compose(vPos.set(s.position.x, s.position.y, s.position.z), yawQ, ONE);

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
    const sx = d.shoulderX;
    // 关节处上段的球帽要完全包住下段的近端（0.4 × 上段粗 > 0.5 × 下段粗），否则两个球帽半径几乎相同会 Z-fighting。
    const armT = 0.1 * d.limb;
    const foreT = 0.07 * d.limb;
    const handS = 0.9 + 0.2 * d.limb;
    const thighT = 0.14 * d.limb;
    const shinT = 0.098 * d.limb;

    let armIdx = n * 4;
    let legIdx = n * 4;
    let handIdx = n * 2;
    let shoulderIdx = n * 2;

    /** 手臂（肩 → 肘 → 手）：袖子颜色按 look（长袖 / 短袖 / 背心），手用肤色。 */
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
      const r = armT * 0.66;
      putBox(parts.shoulders, shoulderIdx++, ax, ay, az, r, r, r);
      putLimb(parts.arms, armIdx++, ax, ay, az, ex, ey, ez, armT);
      putLimb(parts.arms, armIdx++, ex, ey, ez, hx, hy, hz, foreT);
      putBox(parts.hands, handIdx++, hx, hy, hz, handS, handS, handS);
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
      putLimb(parts.legs, legIdx++, hx, hy, hz, kx, ky, kz, thighT);
      putLimb(parts.legs, legIdx++, kx, ky, kz, ax, ay, az, shinT);
      pitchQ.setFromAxisAngle(RIGHT, shoePitch);
      const si = c.shoes[look.shoeStyle]++;
      putBox(parts.shoes[look.shoeStyle], si, ax, ay - 0.034, az, 1, 1, 1, pitchQ);
      parts.shoes[look.shoeStyle].setColorAt(si, color.setHex(0xffffff));
    };

    /**
     * 头 + 脸 + 发 + 眼镜 / 耳机 / 创可贴：共用同一矩阵（椭球三轴缩放），永远对齐。
     * pitch 抬头为正，yaw 向左为正，roll 向左歪为正。
     */
    const putHead = (y: number, z: number, pitch = 0, yawOff = 0, roll = 0): void => {
      headQ.setFromEuler(headEuler.set(pitch, yawOff, roll, 'YXZ'));
      localM.compose(vPos.set(0, y, z), headQ, vScale.set(d.headRx, d.headRy, d.headRz));
      outM.multiplyMatrices(worldM, localM);
      parts.head.setMatrixAt(n, outM);
      parts.head.setColorAt(n, color.setHex(look.skin));
      if (species === 'baby') {
        const bf = c.babyFace++;
        parts.babyFace.setMatrixAt(bf, outM);
        parts.babyFace.setColorAt(bf, color.setHex(0xffffff));
      } else {
        const fi = c.face[look.face]++;
        parts.face[look.face].setMatrixAt(fi, outM);
        parts.face[look.face].setColorAt(fi, color.setHex(0xffffff));
      }
      const hs = look.hairStyle;
      // 物种头顶走专用网格；经典发型（含豆包波波下巴收齐）按 species 分支
      if (species === 'baby') {
        const i = c.babyHair++;
        parts.babyHair.setMatrixAt(i, outM);
        parts.babyHair.setColorAt(i, color.setHex(sp ? sp.hair : look.hair));
      } else if (species === 'doubao') {
        const i = c.doubaoBob++;
        parts.doubaoBob.setMatrixAt(i, outM);
        parts.doubaoBob.setColorAt(i, color.setHex(sp ? sp.hair : look.hair));
      } else if (species === 'fish') {
        const i = c.fishHair++;
        parts.fishHair.setMatrixAt(i, outM);
        parts.fishHair.setColorAt(i, color.setHex(sp ? sp.hair : look.hair));
      } else {
        const hi = c.hair[hs]++;
        parts.hair[hs].setMatrixAt(hi, outM);
        parts.hair[hs].setColorAt(hi, color.setHex(hs === BEANIE_STYLE ? look.beanie : look.hair));
      }
      if (look.glasses > 0) {
        const gi = c.glasses[look.glasses - 1]++;
        parts.glasses[look.glasses - 1].setMatrixAt(gi, outM);
        parts.glasses[look.glasses - 1].setColorAt(gi, color.setHex(look.glassesColor));
      }
      if (look.headphones) {
        const i = c.headphones++;
        parts.headphones.setMatrixAt(i, outM);
        parts.headphones.setColorAt(i, color.setHex(look.headphoneColor));
      }
      if (look.bandage) {
        const i = c.bandage++;
        parts.bandage.setMatrixAt(i, outM);
        parts.bandage.setColorAt(i, color.setHex(BANDAGE_TONE));
      }
    };

    /** 躯干 + 领 / 领带 / 蝴蝶结 / 围巾；返回肩与头的锚点（随前倾 lean 一起转）。 */
    const putTorso = (
      cy: number,
      cz: number,
      lean: number,
      torsoH: number,
    ): { shoulderY: number; shoulderZ: number; headY: number; headZ: number } => {
      leanQ.setFromAxisAngle(RIGHT, -lean);
      const ti = c.torso[look.body]++;
      putBox(parts.torso[look.body], ti, 0, cy, cz, d.torsoW, torsoH, d.torsoD, leanQ);
      parts.torso[look.body].setColorAt(ti, color.setHex(topColor));
      const [topY, topZ] = leanPoint(torsoH / 2, 0, lean);
      if (hasCollar) {
        const i = c.collar++;
        putBox(parts.collar, i, 0, cy + topY + 0.004, cz + topZ, neckS, neckS, neckS, leanQ);
        parts.collar.setColorAt(i, color.setHex(COLLAR));
      }
      // 胸前斜面：躯干正面从上沿到下沿的深度系数是 depthTop → depthBottom。
      // 领带 / 围巾尾必须贴着这条斜面摆，否则一半会被躯干吃掉（表现为胸口一块方形色块）。
      const chestZ = (ly: number): number =>
        -0.5 * (body.depthBottom + (body.depthTop - body.depthBottom) * ((ly + torsoH / 2) / torsoH)) * d.torsoD;
      const chestSlope = Math.atan2(chestZ(torsoH / 2) - chestZ(-torsoH / 2), torsoH);
      /** 把一件胸前配件放在躯干正面 ly 高度，沿法线外推 off 米，朝向跟着胸前斜面。 */
      const putOnChest = (
        mesh: THREE.InstancedMesh,
        index: number,
        ly: number,
        off: number,
        sy = 1,
        x = 0,
      ): void => {
        const [y, z] = leanPoint(ly + off * Math.sin(chestSlope), chestZ(ly) - off * Math.cos(chestSlope), lean);
        chestQ.copy(leanQ).multiply(slopeQ.setFromAxisAngle(RIGHT, chestSlope));
        putBox(mesh, index, x, cy + y, cz + z, neckS, neckS * sy, neckS, chestQ);
      };
      if (look.neck === 'tie') {
        const i = c.tie++;
        putOnChest(parts.tie, i, torsoH / 2 - 0.09, 0.012);
        parts.tie.setColorAt(i, color.setHex(look.neckColor));
      } else if (look.neck === 'bow') {
        const [by, bz] = leanPoint(torsoH / 2 - 0.03, -d.torsoD / 2 - 0.012, lean);
        const i = c.bow++;
        putBox(parts.bow, i, 0, cy + by, cz + bz, neckS, neckS, neckS, leanQ);
        parts.bow.setColorAt(i, color.setHex(look.neckColor));
      } else if (look.neck === 'scarf') {
        const i = c.scarf++;
        putBox(parts.scarf, i, 0, cy + topY - 0.012, cz + topZ, neckS, neckS, neckS, leanQ);
        parts.scarf.setColorAt(i, color.setHex(look.neckColor));
        // 垂下来的一截：躯干太矮时缩短，别拖到肚子下面
        const tailH = Math.min(SCARF_TAIL_H, torsoH * 0.62);
        const j = c.scarfTail++;
        // 偏到一侧垂下来：居中的话和领带分不清
        putOnChest(parts.scarfTail, j, torsoH / 2 - 0.03 - (tailH * neckS) / 2, 0.018, tailH / SCARF_TAIL_H, 0.042 * neckS);
        parts.scarfTail.setColorAt(j, color.setHex(look.neckColor));
      }
      // 批 2 物种躯干件：肚皮与躯干同一实例矩阵（贴片几何已做在躯干上沿语义里，外推一层防 Z-fight）；
      // 队服垂片挂胸前斜面（奶娃围兜位 / 大肥鱼鳍边巾），颜色走 prankster 蓝保队友信号。
      if (sp && sp.bellyVisible) {
        const bi = c.belly++;
        putBox(parts.belly, bi, 0, cy, cz, d.torsoW, torsoH, d.torsoD, leanQ);
        parts.belly.setColorAt(bi, color.setHex(species === 'baby' ? 0xf7ead0 : 0xe8f4ff));
      }
      if (species === 'baby' || species === 'fish') {
        const ai = c.apron++;
        putOnChest(parts.apron, ai, torsoH / 2 - 0.16, 0.02, 1);
        parts.apron.setColorAt(ai, color.setHex(sp ? sp.apronColor : TEAM_APRON_COLOR));
      }
      const [shY, shZ] = leanPoint(torsoH / 2 - 0.05, 0, lean);
      const [hdY, hdZ] = leanPoint(torsoH / 2 + STUDENT_BASE.headGap + d.headRy, 0, lean);
      return { shoulderY: cy + shY, shoulderZ: cz + shZ, headY: cy + hdY, headZ: cz + hdZ };
    };

    /** 裙子：站着垂下来；坐着 / 趴着时放平盖住大腿。 */
    const putSkirt = (x: number, y: number, z: number, flat: boolean): void => {
      if (look.bottom !== 'skirt') return;
      const i = c.skirt++;
      // 裙子几何是单位直径：上沿正好盖住髋宽，下沿外扩 1.2 倍
      const hipW = d.torsoW * body.bottom;
      const depth = d.torsoD * body.depthBottom * 1.12;
      if (flat) {
        skirtQ.setFromAxisAngle(RIGHT, Math.PI / 2);
        putBox(parts.skirt, i, x, y + 0.04, z, hipW, 0.32, 0.1, skirtQ);
      } else {
        putBox(parts.skirt, i, x, y + 0.03, z, hipW, 0.27, depth);
      }
      parts.skirt.setColorAt(i, color.setHex(look.pants));
      if (species === 'fish') {
        const fi = c.fishTail++;
        putBox(parts.fishTail, fi, x, y - 0.22, z + 0.22, hipW * 1.15, 0.34, depth, flat ? skirtQ : IDENTITY);
        parts.fishTail.setColorAt(fi, color.setHex(look.pants));
      }
    };

    if (s.posture === 'crawling') {
      // 趴：躯干放平（肩朝前），头前伸，四肢前后摊开；移动时对侧手脚交替
      const ph = ws.phase;
      const swing = crawl * 0.07;
      leanQ.setFromAxisAngle(RIGHT, -Math.PI / 2);
      const ti = c.torso[look.body]++;
      putBox(parts.torso[look.body], ti, 0, 0.2, 0.08, d.torsoW, 0.56, d.torsoD, leanQ);
      parts.torso[look.body].setColorAt(ti, color.setHex(topColor));
      // 趴姿肚皮：与躯干同矩阵同放平旋转（putTorso 只管坐/站，趴姿手写分支须单独补，否则匍匐时肚皮消失）
      if (sp && sp.bellyVisible) {
        const bi = c.belly++;
        putBox(parts.belly, bi, 0, 0.2, 0.08, d.torsoW, 0.56, d.torsoD, leanQ);
        parts.belly.setColorAt(bi, color.setHex(species === 'baby' ? 0xf7ead0 : 0xe8f4ff));
      }
      // 领子 / 围巾跟着躯干一起放平（躯干的「上」此时朝前），否则这个实例会留在原点
      if (hasCollar) {
        const i = c.collar++;
        putBox(parts.collar, i, 0, 0.2, 0.08 - 0.284, neckS, neckS, neckS, leanQ);
        parts.collar.setColorAt(i, color.setHex(COLLAR));
      }
      if (look.neck === 'scarf') {
        const i = c.scarf++;
        putBox(parts.scarf, i, 0, 0.2, 0.08 - 0.292, neckS, neckS, neckS, leanQ);
        parts.scarf.setColorAt(i, color.setHex(look.neckColor));
      }
      putBox(parts.pelvis, n, 0, 0.19, 0.38, d.torsoW * 0.82, 0.15, 0.2);
      putSkirt(0, 0.19, 0.38, true);
      const headY = Math.max(d.crawlTop - d.headRy, d.headRy + 0.05);
      putHead(headY, -0.36 - (d.headRz - 0.19), -0.35);
      const aL = Math.sin(ph) * swing;
      const aR = -aL;
      putArm(-sx, 0.22, -0.16, -sx - 0.02, 0.13, -0.36 + aR, -sx + 0.02, 0.05, -0.58 + aR * 1.4);
      putArm(sx, 0.22, -0.16, sx + 0.02, 0.13, -0.36 + aL, sx - 0.02, 0.05, -0.58 + aL * 1.4);
      // 趴着时脚背贴地、脚尖朝后（鞋底朝上）：pitch = π；以前是脚尖朝下，鞋尖会扎进地板
      putLeg(d.hipX, 0.17, 0.36, d.hipX + 0.012, 0.16, 0.7 + aR, d.hipX + 0.012, 0.1, 0.98 + aR, Math.PI);
      putLeg(-d.hipX, 0.17, 0.36, -d.hipX - 0.012, 0.16, 0.7 + aL, -d.hipX - 0.012, 0.1, 0.98 + aL, Math.PI);
    } else if (s.posture === 'seated') {
      // 坐：臀部落在椅面（0.44）上，大腿朝前伸进桌下，小腿垂下，手臂搭在桌面（0.75）
      const tz = STUDENT_BASE.seatTorsoZ;
      const stretch = s.role === 'npc' && s.npcPose === 'stretch';
      const hipY = STUDENT_BASE.seatHipY;
      const torsoBottom = hipY - 0.03;
      const torsoTop = d.seatTop - 2 * d.headRy - STUDENT_BASE.headGap;
      const torsoH = Math.max(STUDENT_BASE.minTorsoH, torsoTop - torsoBottom);
      putBox(parts.pelvis, n, 0, hipY + 0.03, tz - 0.01, d.torsoW * 0.82, 0.15, 0.22);
      putSkirt(0, hipY, tz - 0.03, true);
      const t = putTorso(torsoBottom + torsoH / 2, tz, stretch ? -0.14 : 0, torsoH);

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
      const handX = 0.13 * (d.upperArm / STUDENT_BASE.upperArm);
      // 左臂（-x）
      if (stretch) {
        putArm(-sx, t.shoulderY, t.shoulderZ, -sx - 0.225, t.shoulderY - 0.03, tz + 0.04, -sx - 0.345, t.shoulderY + 0.12, tz + 0.02);
      } else {
        putArm(-sx, t.shoulderY, t.shoulderZ, -sx - 0.03, 0.8, tz - 0.2, -handX, 0.8, -0.27);
      }
      // 右臂（+x）
      if (s.handRaised) {
        // 作案中：右手抬到嘴边（玩家判断队友是否在整活的可见线索）
        putArm(sx, t.shoulderY, t.shoulderZ, sx, t.shoulderY + 0.04, tz - 0.22, 0.05, headY - 0.3 * d.headRy, headZ - d.headRz - 0.04);
      } else if (stretch) {
        putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.225, t.shoulderY - 0.03, tz + 0.04, sx + 0.345, t.shoulderY + 0.12, tz + 0.02);
      } else if (writing) {
        // 写字：前臂伸到桌面上，手小幅划动
        const scribble = Math.sin(time * 11 + idPhase) * 0.012;
        putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.02, 0.8, tz - 0.2, 0.1 + scribble, 0.8, -0.29);
      } else {
        putArm(sx, t.shoulderY, t.shoulderZ, sx + 0.03, 0.8, tz - 0.2, handX, 0.8, -0.27);
      }

      const kneeZ = tz - 0.03 - d.thigh;
      putLeg(d.hipX, hipY, tz - 0.03, d.hipX + 0.007, hipY, kneeZ, d.hipX + 0.007, hipY - d.shin, kneeZ - 0.01);
      putLeg(-d.hipX, hipY, tz - 0.03, -d.hipX - 0.007, hipY, kneeZ, -d.hipX - 0.007, hipY - d.shin, kneeZ - 0.01);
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
        reachMax = Math.max(reachMax, d.thigh * Math.cos(th[side]) + d.shin * Math.cos(sh[side]));
      }
      const hipY = STUDENT_BASE.ankleY + reachMax;
      const torsoBottom = hipY - 0.05;
      const torsoTop = d.standTop - 2 * d.headRy - STUDENT_BASE.headGap;
      const torsoH = Math.max(STUDENT_BASE.minTorsoH, torsoTop - torsoBottom);
      putBox(parts.pelvis, n, 0, hipY + 0.01, 0, d.torsoW * 0.82, 0.15, 0.2);
      putSkirt(0, hipY, 0, false);
      const t = putTorso(torsoBottom + torsoH / 2, 0, lean, torsoH);

      const headPitch = -lean * 0.6 - (s.headLowered ? 0.4 : 0);
      const headDy = breathe - (s.headLowered ? 0.06 : 0);
      putHead(t.headY + headDy, t.headZ, headPitch);
      const headY = t.headY + headDy;

      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? 1 : -1;
        const hx = sgn * d.hipX;
        const kx = sgn * (d.hipX + 0.004);
        const ky = hipY - d.thigh * Math.cos(th[side]);
        const kz = -d.thigh * Math.sin(th[side]);
        const ay = ky - d.shin * Math.cos(sh[side]);
        const az = kz - d.shin * Math.sin(sh[side]);
        putLeg(hx, hipY, 0, kx, ky, kz, hx, ay, az, sh[side] * 0.6);
      }

      // 手臂：与同侧腿反相摆动；抬手到嘴边是捣蛋队友的可见线索。
      // 先左后右，与坐姿 / 趴姿的手部实例顺序一致（hands[n*2] = 左手，hands[n*2+1] = 右手）。
      for (const side of [1, 0]) {
        const sgn = side === 0 ? 1 : -1;
        if (side === 0 && s.handRaised) {
          putArm(
            sx,
            t.shoulderY,
            t.shoulderZ,
            sx + 0.01,
            t.shoulderY - 0.03,
            -0.17,
            0.05,
            headY - 0.3 * d.headRy,
            t.headZ - d.headRz - 0.04,
          );
          continue;
        }
        const p = ph + (side === 0 ? 0 : Math.PI);
        const al = -gait * 0.5 * Math.sin(p) + (s.posture === 'stunned' ? 0.12 : 0);
        const be = al + 0.15 + gait * 0.45;
        const ex = sgn * (sx + 0.02);
        const ey = t.shoulderY - d.upperArm * Math.cos(al);
        const ez = t.shoulderZ - d.upperArm * Math.sin(al);
        putArm(
          sgn * sx,
          t.shoulderY,
          t.shoulderZ,
          ex,
          ey,
          ez,
          ex,
          ey - d.foreArm * Math.cos(be),
          ez - d.foreArm * Math.sin(be),
        );
      }
    }

    parts.pelvis.setColorAt(n, color.setHex(look.pants));
    for (let k = n * 2; k < n * 2 + 2; k++) parts.shoulders.setColorAt(k, color.setHex(upperColor));
    // 手臂实例：偶数是上臂、奇数是前臂（每条手臂连着写两个）
    for (let k = n * 4; k < n * 4 + 4; k++) {
      parts.arms.setColorAt(k, color.setHex(k % 2 === 0 ? upperColor : foreColor));
      parts.legs.setColorAt(k, color.setHex(k % 2 === 0 ? thighColor : shinColor));
    }
    for (let k = n * 2; k < n * 2 + 2; k++) parts.hands.setColorAt(k, color.setHex(look.skin));
    n++;
  }

  parts.head.count = n;
  for (let i = 0; i < parts.face.length; i++) parts.face[i].count = c.face[i];
  for (let i = 0; i < parts.hair.length; i++) parts.hair[i].count = c.hair[i];
  for (let i = 0; i < parts.torso.length; i++) parts.torso[i].count = c.torso[i];
  for (let i = 0; i < parts.shoes.length; i++) parts.shoes[i].count = c.shoes[i];
  for (let i = 0; i < parts.glasses.length; i++) parts.glasses[i].count = c.glasses[i];
  parts.collar.count = c.collar;
  parts.tie.count = c.tie;
  parts.bow.count = c.bow;
  parts.scarf.count = c.scarf;
  parts.scarfTail.count = c.scarfTail;
  parts.skirt.count = c.skirt;
  parts.headphones.count = c.headphones;
  parts.bandage.count = c.bandage;
  parts.babyFace.count = c.babyFace;
  parts.babyHair.count = c.babyHair;
  parts.doubaoBob.count = c.doubaoBob;
  parts.fishHair.count = c.fishHair;
  parts.fishTail.count = c.fishTail;
  parts.belly.count = c.belly;
  parts.apron.count = c.apron;
  parts.shoulders.count = n * 2;
  parts.pelvis.count = n;
  parts.arms.count = n * 4;
  parts.hands.count = n * 2;
  parts.legs.count = n * 4;
  for (const m of allStudentMeshes(parts)) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
