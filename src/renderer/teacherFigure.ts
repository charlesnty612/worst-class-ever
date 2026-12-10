import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Vec3 } from '../types/game';
import {
  ellipsoid,
  limbGeometrySized,
  merge,
  shoeGeometry,
  strut,
  tinted,
  torsoGeometry,
} from './figureGeometry';

/**
 * 程序化老师：西装（翻领 + 衬衫 + 领带）+ 头 / 头发 / 眼镜 / 鼻子 + 可摆动的双臂与双腿。
 *
 * **正面朝 -z**，与引擎的朝向约定一致（forward = (-sin yaw, -cos yaw)）；
 * 鼻子与眼镜是给玩家判断「背身 / 回头」用的朝向标记，**不能删**。
 * 头不做装饰性左右转：玩家的判断依据就是身体朝向，头必须跟着身体。
 */
export interface TeacherFigure {
  group: THREE.Group;
  /** 每帧调用：位置 / 朝向 / 是否在写板书 / 引擎时间（秒）。步态只靠位置差推进。 */
  update(position: Vec3, rotationY: number, isWritingBoard: boolean, time: number): void;
  dispose(): void;
}

const SUIT = 0x33415c;
const LAPEL = 0x2c3a55;
const SHIRT = 0xf2f2ee;
const TIE = 0xa8322d;
const TROUSERS = 0x232a38;
const SHOE_UPPER = 0x2b211c;
const SHOE_SOLE = 0x15120f;
const SKIN = 0xe8c39e;
const HAIR = 0x241c18;
const DARK = 0x1b1b1b;
const EYE = 0x1b1b1f;
const MOUTH = 0x9c5a52;
const CHALK = 0xf4f4f0;

const HIP_Y = 0.98;
const HIP_X = 0.1;
const THIGH = 0.47;
const SHIN = 0.44;
const ANKLE_Y = HIP_Y - THIGH - SHIN;
const TORSO_Y = HIP_Y + 0.22;
const TORSO_H = 0.46;
const SHOULDER_X = 0.265;
const SHOULDER_Y = TORSO_Y + TORSO_H / 2 - 0.05;
const UPPER = 0.3;
const FORE = 0.28;
/** 头部枢轴（脖子根部）高度与头心相对枢轴的高度 */
const NECK_Y = TORSO_Y + TORSO_H / 2 + 0.01;
const HEAD_C = 0.165;
const HEAD_RX = 0.155;
const HEAD_RY = 0.17;
const HEAD_RZ = 0.16;
/** 每走 1.6m 走完一个步态循环 */
const STRIDE = 1.6;
const TELEPORT_DIST = 1;

function approach(cur: number, target: number, rate: number, dt: number): number {
  if (dt <= 0) return target;
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

function headGeometry(): THREE.BufferGeometry {
  return merge([
    ellipsoid(HEAD_RX, HEAD_RY, HEAD_RZ, 0, HEAD_C, 0, 18, 14),
    ellipsoid(0.02, 0.036, 0.026, HEAD_RX - 0.004, HEAD_C - 0.012, 0.012, 8, 6),
    ellipsoid(0.02, 0.036, 0.026, -(HEAD_RX - 0.004), HEAD_C - 0.012, 0.012, 8, 6),
  ]);
}

/** 头发：短而整齐的发壳 + 侧分刘海 + 后脑补一点体积。 */
function hairGeometry(): THREE.BufferGeometry {
  const cap = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.47)
    .scale(HEAD_RX + 0.012, HEAD_RY + 0.012, HEAD_RZ + 0.014)
    .rotateX(0.45)
    .translate(0, HEAD_C + 0.012, 0.008);
  const tuft = ellipsoid(0.095, 0.036, 0.05, 0, 0, 0, 12, 8).rotateZ(-0.22).translate(0.03, HEAD_C + 0.138, -0.1);
  const back = ellipsoid(0.15, 0.11, 0.1, 0, HEAD_C + 0.01, 0.085, 14, 10);
  return merge([cap, tuft, back]);
}

/** 眼镜：两个镜框 + 镜梁 + 镜腿。镜框在脸前方一个平面，镜腿斜向后接到耳朵。 */
function glassesGeometry(): THREE.BufferGeometry {
  const y = HEAD_C + 0.01;
  // 镜框平面比眼球前端再靠前 1cm，避免眼睛从镜框里「顶出来」
  const z = -0.166;
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    parts.push(new THREE.TorusGeometry(0.037, 0.0055, 6, 18).translate(sx * 0.06, y, z));
    parts.push(strut(sx * 0.097, y, z, sx * 0.154, y + 0.004, -0.005, 0.007));
  }
  parts.push(strut(-0.024, y + 0.004, z, 0.024, y + 0.004, z, 0.007));
  return merge(parts);
}

function faceGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    parts.push(tinted(ellipsoid(0.02, 0.028, 0.012, sx * 0.06, HEAD_C + 0.008, -0.142, 10, 8), EYE));
    // 眉毛内侧略低：老师不太好惹
    parts.push(
      tinted(
        new THREE.BoxGeometry(0.056, 0.012, 0.012).rotateZ(-sx * 0.14).translate(sx * 0.062, HEAD_C + 0.066, -0.134),
        HAIR,
      ),
    );
  }
  parts.push(tinted(ellipsoid(0.03, 0.007, 0.008, 0, HEAD_C - 0.082, -0.149, 8, 4), MOUTH));
  return merge(parts);
}

export function createTeacherFigure(): TeacherFigure {
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const mat = (color: number, roughness = 0.8): THREE.MeshStandardMaterial =>
    own(new THREE.MeshStandardMaterial({ color, roughness }));
  const vcMat = (roughness = 0.6): THREE.MeshStandardMaterial =>
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, vertexColors: true }));

  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const add = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(own(geo), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const suit = mat(SUIT, 0.75);
  const lapel = mat(LAPEL, 0.7);
  const shirt = mat(SHIRT, 0.8);
  const tie = mat(TIE, 0.65);
  const trousers = mat(TROUSERS, 0.8);
  const skin = mat(SKIN, 0.8);
  const hair = mat(HAIR, 0.6);
  const dark = mat(DARK, 0.45);

  // ── 躯干 ──
  add(body, torsoGeometry(), suit, 0, TORSO_Y, 0).scale.set(0.5, TORSO_H, 0.25);
  add(body, new RoundedBoxGeometry(0.4, 0.17, 0.22, 2, 0.06), trousers, 0, HIP_Y + 0.02, 0);
  // 衬衫 V 区（越往下越窄）+ 领带 + 翻领
  const shirtGeo = new THREE.BoxGeometry(0.17, 0.32, 0.02);
  {
    const pos = shirtGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) + 0.16) / 0.32;
      pos.setX(i, pos.getX(i) * (0.12 + 0.88 * t));
    }
  }
  add(body, shirtGeo, shirt, 0, TORSO_Y + 0.07, -0.116);
  const tieGeo = new THREE.BoxGeometry(0.046, 0.25, 0.014);
  {
    const pos = tieGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) + 0.125) / 0.25;
      pos.setX(i, pos.getX(i) * (0.5 + 0.5 * t));
    }
  }
  add(body, tieGeo, tie, 0, TORSO_Y + 0.06, -0.128);
  add(body, new THREE.BoxGeometry(0.05, 0.04, 0.02), tie, 0, TORSO_Y + 0.195, -0.126);
  for (const sx of [1, -1]) {
    const g = add(body, new THREE.BoxGeometry(0.055, 0.33, 0.014), lapel, sx * 0.068, TORSO_Y + 0.07, -0.127);
    // 翻领沿衬衫 V 区的斜边：上端靠外、下端靠里
    g.rotation.z = -sx * 0.3;
  }
  add(body, new THREE.TorusGeometry(0.068, 0.013, 6, 14).rotateX(Math.PI / 2 + 0.2), shirt, 0, NECK_Y - 0.004, 0);
  add(body, new THREE.CylinderGeometry(0.052, 0.062, 0.14, 10), skin, 0, NECK_Y + 0.02, 0.004);

  // ── 头（枢轴在脖子根部，可抬头 / 低头） ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, NECK_Y, 0);
  body.add(headGroup);
  add(headGroup, headGeometry(), skin);
  add(headGroup, hairGeometry(), hair);
  add(headGroup, glassesGeometry(), dark);
  add(headGroup, faceGeometry(), vcMat(0.45)).castShadow = false;
  // 鼻子：朝向标记，不能删
  add(headGroup, ellipsoid(0.022, 0.03, 0.032, 0, HEAD_C - 0.022, -0.166, 10, 8), skin);

  // ── 手臂（肩 → 肘 → 手） ──
  const armParts: Array<{
    upper: THREE.Group;
    fore: THREE.Group;
    chalk: THREE.Mesh | null;
    cur: { upperX: number; upperZ: number; foreX: number };
  }> = [];
  for (const sx of [1, -1]) {
    const upper = new THREE.Group();
    upper.position.set(sx * SHOULDER_X, SHOULDER_Y, 0);
    body.add(upper);
    add(upper, new THREE.SphereGeometry(0.078, 12, 10), suit);
    add(upper, limbGeometrySized(UPPER, 0.062, 0.052), suit);
    const fore = new THREE.Group();
    fore.position.set(0, -UPPER, 0);
    upper.add(fore);
    add(fore, limbGeometrySized(FORE, 0.052, 0.044), suit);
    // 衬衫袖口
    add(fore, new THREE.CylinderGeometry(0.047, 0.047, 0.03, 10), shirt, 0, -FORE + 0.02, 0);
    add(fore, new THREE.SphereGeometry(0.052, 12, 10), skin, 0, -FORE - 0.025, 0);
    let chalk: THREE.Mesh | null = null;
    if (sx === 1) {
      chalk = add(fore, new THREE.CylinderGeometry(0.013, 0.013, 0.05, 8).rotateX(Math.PI / 2), mat(CHALK, 0.95), 0, -FORE - 0.03, -0.04);
      chalk.visible = false;
    }
    armParts.push({ upper, fore, chalk, cur: { upperX: 0, upperZ: 0, foreX: 0.12 } });
  }

  // ── 腿（髋 → 膝 → 鞋） ──
  const legParts: Array<{ thigh: THREE.Group; knee: THREE.Group }> = [];
  for (const sx of [1, -1]) {
    const thigh = new THREE.Group();
    thigh.position.set(sx * HIP_X, HIP_Y, 0);
    body.add(thigh);
    add(thigh, limbGeometrySized(THIGH, 0.082, 0.064), trousers);
    const knee = new THREE.Group();
    knee.position.set(0, -THIGH, 0);
    thigh.add(knee);
    add(knee, limbGeometrySized(SHIN, 0.064, 0.05), trousers);
    add(knee, shoeGeometry(0.115, 0.275, 0.1, ANKLE_Y, SHOE_UPPER, SHOE_SOLE), vcMat(0.5), 0, -SHIN, 0);
    legParts.push({ thigh, knee });
  }

  let lastX = Number.NaN;
  let lastZ = Number.NaN;
  let lastTime = Number.NaN;
  let phase = 0;
  let amp = 0;
  let writing = 0;

  return {
    group,
    update(position, rotationY, isWritingBoard, time) {
      group.position.set(position.x, position.y, position.z);
      group.rotation.y = rotationY;

      const dt = Number.isNaN(lastTime) ? 0 : Math.min(Math.max(time - lastTime, 0), 0.25);
      lastTime = time;
      let dist = 0;
      if (!Number.isNaN(lastX)) {
        dist = Math.hypot(position.x - lastX, position.z - lastZ);
        if (dist > TELEPORT_DIST) dist = 0;
      }
      lastX = position.x;
      lastZ = position.z;
      phase = (phase + (dist * Math.PI * 2) / STRIDE) % (Math.PI * 2);
      const target = dt > 0 ? Math.min(1, dist / dt / 1.6) : 0;
      // dt = 0（首帧 / 外部单步调用）时不改摆幅，保持与学生步态一致
      if (dt > 0) amp = approach(amp, target, 12, dt);
      writing = approach(writing, isWritingBoard ? 1 : 0, 9, dt);

      // 走路时身体随步态起伏：单脚支撑（腿竖直）最高，双脚分开时最低
      body.position.y = -0.014 * amp * (1 - Math.cos(phase * 2));
      body.rotation.x = -0.05 * writing;

      for (let i = 0; i < 2; i++) {
        const p = phase + (i === 0 ? 0 : Math.PI);
        const th = amp * 0.45 * Math.sin(p);
        const bend = amp * (0.1 + 0.7 * Math.max(0, Math.cos(p)));
        legParts[i].thigh.rotation.x = th;
        legParts[i].knee.rotation.x = -bend;
      }

      for (let i = 0; i < 2; i++) {
        const a = armParts[i];
        const sgn = i === 0 ? 1 : -1;
        const p = phase + (i === 0 ? 0 : Math.PI);
        // 走路：与同侧腿反相摆臂；写板书：右臂抬向黑板并小幅划动
        const swingX = -amp * 0.4 * Math.sin(p);
        const swingZ = sgn * 0.04;
        const swingFore = 0.12 + amp * 0.35;
        const writeX = 1.3 + 0.06 * Math.sin(time * 6.5);
        const writeZ = 0.22;
        const writeFore = 0.75 + 0.12 * Math.sin(time * 9.1);
        const w = i === 0 ? writing : 0;
        a.cur.upperX = approach(a.cur.upperX, swingX + (writeX - swingX) * w, 14, dt);
        a.cur.upperZ = approach(a.cur.upperZ, swingZ + (writeZ - swingZ) * w, 14, dt);
        a.cur.foreX = approach(a.cur.foreX, swingFore + (writeFore - swingFore) * w, 14, dt);
        a.upper.rotation.x = a.cur.upperX;
        a.upper.rotation.z = a.cur.upperZ;
        a.fore.rotation.x = a.cur.foreX;
        if (a.chalk) a.chalk.visible = writing > 0.5;
      }

      // 写板书时抬头看黑板；平时头跟着身体（不额外左右转，避免误导玩家的朝向判断）
      headGroup.rotation.x = 0.12 * writing;
    },
    dispose(): void {
      group.removeFromParent();
      for (const o of owned) o.dispose();
    },
  };
}
