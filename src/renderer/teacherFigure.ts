import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Vec3 } from '../types/game';
import type { SkinId } from '../data/characters';
import { ellipsoid, limbGeometrySized, merge, shoeGeometry, strut, tinted } from './figureGeometry';
import { BABY_COLORS, DOUBAO_COLORS, FISH_COLORS } from './speciesColors';
import {
  babyBodyGeometry,
  babyFaceGeometry,
  babyFeetGeometry,
  doubaoBobGeometry,
  doubaoCoatGeometry,
  doubaoFaceGeometry,
  doubaoScarfGeometry,
  fishDressGeometry,
  fishFaceGeometry,
  fishHairGeometry,
  fishShoesGeometry,
  fishSkirtGeometry,
  fishTailGeometry,
  speciesHeadGeometry,
} from './speciesGeometry';

/**
 * 程序化老师（「抽象玩偶」风格）：大头 + 秃顶两鬓 + 大鼻子 + 圆眼镜 + 八字胡 + 西装（翻领 / 衬衫 / 红领带）
 * + 可摆动的双臂与双腿。
 *
 * **正面朝 -z**，与引擎的朝向约定一致（forward = (-sin yaw, -cos yaw)）；
 * 鼻子、眼镜、胡子是给玩家判断「背身 / 回头」用的朝向标记，**不能删**。
 * 头不做装饰性左右转：玩家的判断依据就是身体朝向，头必须跟着身体。
 *
 * 批 3 参数化：createTeacherFigure(skin?) 只换头部附件/领口/肤色发色/躯干膨胀度，
 * 髋高、腿臂长、粉笔、步态与板书手势全共享；不传或 classic = 经典西装老师（AI 老师与存量路径）。
 * 三款玩家皮肤：baby 黄卷+绿眼龅牙极简脸（圆眼镜+鼻头保留）、doubao 黑高领+短波波发+胸前无字白牌、
 * fish 蓝白鲸头+背鳍前倾+腮线眉+鱼唇前突鼻头+大肚西装。每款鼻头/眼镜/头部附件齐备，背身可读性不退。
 */
export interface TeacherRig {
  head: THREE.Group;
  armR: THREE.Group;
  foreR: THREE.Group;
  armL: THREE.Group;
  /** 髋关节组（两条腿） */
  legs: THREE.Group[];
  chalk: THREE.Mesh;
}

export interface TeacherFigure {
  group: THREE.Group;
  rig: TeacherRig;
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
const HAIR = 0x3a2e28;
const DARK = 0x1b1b1b;
const EYE = 0x1b1b1b;
const MOUTH = 0x9c5a52;
const CHALK = 0xf4f4f0;

const HIP_Y = 0.9;
const HIP_X = 0.11;
const THIGH = 0.42;
const SHIN = 0.4;
const ANKLE_Y = HIP_Y - THIGH - SHIN;
const TORSO_Y = HIP_Y + 0.2;
const TORSO_H = 0.5;
const TORSO_W = 0.58;
const TORSO_D = 0.3;
const SHOULDER_X = 0.31;
const SHOULDER_Y = TORSO_Y + TORSO_H / 2 - 0.06;
const UPPER = 0.28;
const FORE = 0.26;
/** 头部枢轴（躯干顶）高度与头心相对枢轴的高度：玩偶没有脖子，头直接坐在领子上 */
const NECK_Y = TORSO_Y + TORSO_H / 2 + 0.005;
const HEAD_C = 0.215;
const HEAD_RX = 0.2;
const HEAD_RY = 0.215;
const HEAD_RZ = 0.2;
/** 每走 1.6m 走完一个步态循环 */
const STRIDE = 1.6;
const TELEPORT_DIST = 1;

function approach(cur: number, target: number, rate: number, dt: number): number {
  if (dt <= 0) return target;
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

function headGeometry(): THREE.BufferGeometry {
  return merge([
    ellipsoid(HEAD_RX, HEAD_RY, HEAD_RZ, 0, HEAD_C, 0, 20, 16),
    ellipsoid(0.028, 0.05, 0.035, HEAD_RX - 0.005, HEAD_C - 0.02, 0.015, 8, 6),
    ellipsoid(0.028, 0.05, 0.035, -(HEAD_RX - 0.005), HEAD_C - 0.02, 0.015, 8, 6),
  ]);
}

/** 头发：秃顶，只留后脑与两鬓一圈（phi 只覆盖后半圈，正面不盖脸）。 */
function hairGeometry(): THREE.BufferGeometry {
  return merge([
    new THREE.SphereGeometry(1, 16, 8, -Math.PI * 0.14, Math.PI * 1.28, Math.PI * 0.34, Math.PI * 0.44)
      .scale(HEAD_RX + 0.014, HEAD_RY + 0.012, HEAD_RZ + 0.016)
      .translate(0, HEAD_C, 0.004),
  ]);
}

/** 眼镜：两个大圆镜框 + 镜梁 + 镜腿。镜框在脸前方一个平面，镜腿斜向后接到耳朵。 */
function glassesGeometry(): THREE.BufferGeometry {
  const y = HEAD_C + 0.02;
  // 镜框平面比眼球前端再靠前一点，避免眼睛从镜框里「顶出来」
  const z = -0.212;
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    parts.push(new THREE.TorusGeometry(0.055, 0.008, 6, 18).translate(sx * 0.078, y, z));
    parts.push(strut(sx * 0.133, y, z, sx * 0.196, y + 0.006, -0.005, 0.009));
  }
  parts.push(strut(-0.023, y + 0.006, z, 0.023, y + 0.006, z, 0.009));
  return merge(parts);
}

function faceGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    parts.push(tinted(ellipsoid(0.022, 0.03, 0.012, sx * 0.078, HEAD_C + 0.018, -0.19, 10, 8), EYE));
    // 粗眉内侧略低：老师不太好惹
    parts.push(
      tinted(
        new THREE.BoxGeometry(0.075, 0.02, 0.016).rotateZ(-sx * 0.2).translate(sx * 0.08, HEAD_C + 0.1, -0.185),
        HAIR,
      ),
    );
    // 八字胡
    parts.push(
      tinted(
        ellipsoid(0.05, 0.02, 0.028, 0, 0, 0, 10, 6).rotateZ(-sx * 0.28).translate(sx * 0.042, HEAD_C - 0.092, -0.186),
        HAIR,
      ),
    );
  }
  parts.push(tinted(ellipsoid(0.026, 0.008, 0.008, 0, HEAD_C - 0.128, -0.184, 8, 4), MOUTH));
  return merge(parts);
}

/** 西装躯干：肩宽腰窄 + 肚子略鼓（单位尺寸，实例缩放到真实尺寸）。bellyExtra 为大肥鱼款的大肚增量（只鼓前腹，不改髋高/腿臂长）。 */
function suitTorsoGeometry(bellyExtra = 0): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(1, 1, 1, 4, 0.26);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5;
    pos.setX(i, pos.getX(i) * (0.84 + 0.22 * t));
    let z = pos.getZ(i) * (0.9 + 0.12 * t);
    if (z < 0) z -= (0.08 + bellyExtra) * Math.exp(-(((t - 0.34) / 0.3) ** 2));
    pos.setZ(i, z);
  }
  return g;
}


/** 把单位头空间（半径 1、-z 朝前）的皮肤几何贴到老师头上（老师头心在 HEAD_C、三轴 HEAD_RX/RY/RZ）。 */
function toTeacherHead(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  return geo.scale(HEAD_RX, HEAD_RY, HEAD_RZ).translate(0, HEAD_C, 0);
}

export type TeacherSkin = SkinId | 'classic';

export function createTeacherFigure(skinArg: TeacherSkin = 'classic'): TeacherFigure {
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

  const skinId = skinArg === 'classic' ? undefined : skinArg;
  const isBaby = skinId === 'baby';
  const isDoubao = skinId === 'doubao';
  const isFish = skinId === 'fish';
  const suit = mat(isDoubao ? DOUBAO_COLORS.coat : isFish ? FISH_COLORS.navy : isBaby ? BABY_COLORS.skin : SUIT, 0.75);
  const lapel = mat(LAPEL, 0.7);
  const shirt = mat(SHIRT, 0.8);
  const tie = mat(TIE, 0.65);
  const trousers = mat(isBaby ? BABY_COLORS.skin : isFish ? FISH_COLORS.white : TROUSERS, 0.8);
  const skin = mat(isBaby ? BABY_COLORS.skin : isDoubao ? DOUBAO_COLORS.skin : isFish ? FISH_COLORS.skin : SKIN, 0.8);
  const hair = mat(isDoubao ? DOUBAO_COLORS.hair : HAIR, 0.6);
  const dark = mat(DARK, 0.45);

  // ── 躯干 ──
  if (isBaby) {
    // 奶娃：纯黄梨形身 + 米色肚皮（不穿衣服）。梨形在单位空间里向下多伸出 0.38，
    // 这里把整只梨拉到 0.95m 高、顶口顶在颈位 ⇒ 梨底盖住大腿上段，露出来的腿只剩一小截。
    const pearH = 1.05;
    add(body, babyBodyGeometry(), vcMat(0.82), 0, NECK_Y - pearH * (0.5 / 1.38), 0).scale.set(0.66, pearH / 1.38, 0.46);
  } else if (isDoubao) {
    // 豆包：米色大衣 + 宽翻领 + 黑色内搭
    add(body, doubaoCoatGeometry(), vcMat(0.85), 0, TORSO_Y, 0).scale.set(TORSO_W, TORSO_H, TORSO_D);
  } else if (isFish) {
    // 大肥鱼：深蓝女仆上衣 + 白围裙胸片 + 领口荷叶边 + 黑丝带
    add(body, fishDressGeometry(), vcMat(0.8), 0, TORSO_Y, 0).scale.set(TORSO_W, TORSO_H, TORSO_D);
  } else {
    add(body, suitTorsoGeometry(0), suit, 0, TORSO_Y, 0).scale.set(TORSO_W, TORSO_H, TORSO_D);
  }
  add(body, new RoundedBoxGeometry(0.46, 0.19, 0.26, 2, 0.07), trousers, 0, HIP_Y + 0.02, 0);
  if (!skinId) {
    // 经典西装：衬衫 V 区（越往下越窄）+ 领带 + 翻领 + 领口
    const shirtGeo = new THREE.BoxGeometry(0.2, 0.36, 0.02);
    {
      const pos = shirtGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) + 0.18) / 0.36;
        pos.setX(i, pos.getX(i) * (0.12 + 0.88 * t));
      }
    }
    add(body, shirtGeo, shirt, 0, TORSO_Y + 0.06, -TORSO_D / 2 - 0.012);
    const tieGeo = new THREE.BoxGeometry(0.054, 0.28, 0.016);
    {
      const pos = tieGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) + 0.14) / 0.28;
        pos.setX(i, pos.getX(i) * (0.5 + 0.5 * t));
      }
    }
    add(body, tieGeo, tie, 0, TORSO_Y + 0.05, -TORSO_D / 2 - 0.026);
    add(body, new THREE.BoxGeometry(0.06, 0.046, 0.022), tie, 0, TORSO_Y + 0.2, -TORSO_D / 2 - 0.024);
    for (const sx of [1, -1]) {
      const g = add(body, new THREE.BoxGeometry(0.064, 0.37, 0.016), lapel, sx * 0.08, TORSO_Y + 0.06, -TORSO_D / 2 - 0.025);
      // 翻领沿衬衫 V 区的斜边：上端靠外、下端靠里
      g.rotation.z = -sx * 0.3;
    }
    add(body, new THREE.TorusGeometry(0.085, 0.017, 6, 14).rotateX(Math.PI / 2 + 0.2), shirt, 0, NECK_Y - 0.006, 0);
  }
  if (isDoubao) {
    // 深红长围巾：绕脖子一圈 + 垂在胸前的一截
    add(body, doubaoScarfGeometry(), mat(DOUBAO_COLORS.scarf, 0.85), 0, NECK_Y - 0.005, -0.02).scale.setScalar(1.15);
  }
  if (isFish) {
    // 女仆裙（分片 + 围裙片 + 荷叶边）+ 臀后的鲸尾
    add(body, fishSkirtGeometry(), vcMat(0.8), 0, HIP_Y + 0.12, 0).scale.set(0.62, 0.42, 0.44);
    add(body, fishTailGeometry(), vcMat(0.8), 0, HIP_Y + 0.02, 0.2);
  }

  // ── 头（枢轴在躯干顶，可抬头 / 低头） ──
  const headGroup = new THREE.Group();
  // 奶娃：头整体下沉 5cm 咬进梨形身的顶口（眼镜 / 鼻子等朝向标记都在 headGroup 里，一起动）
  headGroup.position.set(0, NECK_Y - (isBaby ? 0.05 : 0), 0);
  body.add(headGroup);
  add(headGroup, skinId ? toTeacherHead(speciesHeadGeometry()) : headGeometry(), skin);
  if (isDoubao) add(headGroup, toTeacherHead(doubaoBobGeometry()), hair);
  else if (isFish) add(headGroup, toTeacherHead(fishHairGeometry()), vcMat(0.6));
  else if (!skinId) add(headGroup, hairGeometry(), hair);
  add(headGroup, glassesGeometry(), dark);
  const faceGeo = isBaby ? babyFaceGeometry() : isDoubao ? doubaoFaceGeometry() : isFish ? fishFaceGeometry() : faceGeometry();
  add(headGroup, skinId ? toTeacherHead(faceGeo) : faceGeo, vcMat(0.45)).castShadow = false;
  // 鼻子：朝向标记，不能删（皮肤款的鼻吻 / 小鼻头已烘在脸里，这里再补一颗保证背身可读）
  add(headGroup, ellipsoid(0.036, 0.046, 0.05, 0, HEAD_C - 0.03, -0.2, 10, 8), skin);

  // ── 手臂（肩 → 肘 → 手） ──
  const armParts: Array<{
    upper: THREE.Group;
    fore: THREE.Group;
    chalk: THREE.Mesh | null;
    cur: { upperX: number; upperZ: number; foreX: number };
  }> = [];
  let chalkMesh: THREE.Mesh | null = null;
  // 奶娃：短臂前弯 —— 肩收窄贴住梨形身、手臂缩到 62%、前臂前弯 0.45rad
  const shoulderX = isBaby ? 0.22 : SHOULDER_X;
  const upperLen = isBaby ? UPPER * 0.62 : UPPER;
  const foreLen = isBaby ? FORE * 0.62 : FORE;
  const restFore = isBaby ? 0.45 : 0.12;
  for (const sx of [1, -1]) {
    const upper = new THREE.Group();
    upper.position.set(sx * shoulderX, SHOULDER_Y, 0);
    body.add(upper);
    // 大肥鱼泡泡袖：肩球放大
    add(upper, new THREE.SphereGeometry(isFish ? 0.125 : 0.09, 12, 10), suit);
    add(upper, limbGeometrySized(upperLen, 0.078, 0.064), suit);
    const fore = new THREE.Group();
    fore.position.set(0, -upperLen, 0);
    upper.add(fore);
    // 前臂近端要比上臂远端细一截：关节处上段的球帽要包住下段，否则两个球帽会 Z-fighting
    add(fore, limbGeometrySized(foreLen, 0.056, 0.048), suit);
    // 袖口：奶娃没有袖子（用肤色），其余是白衬衫 / 白荷叶边；奶娃的手是橄榄灰爪
    add(fore, new THREE.CylinderGeometry(0.056, 0.056, 0.034, 10), isBaby ? skin : shirt, 0, -foreLen + 0.022, 0);
    add(fore, new THREE.SphereGeometry(0.062, 12, 10), isBaby ? mat(BABY_COLORS.limb, 0.8) : skin, 0, -foreLen - 0.03, 0);
    let chalk: THREE.Mesh | null = null;
    if (sx === 1) {
      chalk = add(
        fore,
        new THREE.CylinderGeometry(0.015, 0.015, 0.055, 8).rotateX(Math.PI / 2),
        mat(CHALK, 0.95),
        0,
        -foreLen - 0.035,
        -0.05,
      );
      chalk.visible = false;
      chalkMesh = chalk;
    }
    armParts.push({ upper, fore, chalk, cur: { upperX: 0, upperZ: 0, foreX: restFore } });
  }

  // ── 腿（髋 → 膝 → 鞋） ──
  const legParts: Array<{ thigh: THREE.Group; knee: THREE.Group }> = [];
  // 奶娃：粗腿（半径 ×1.5）、髋放宽（两腿外沿仍在梨身最宽处以内）
  const hipX = isBaby ? 0.17 : HIP_X;
  const legK = isBaby ? 1.5 : 1;
  for (const sx of [1, -1]) {
    const thigh = new THREE.Group();
    thigh.position.set(sx * hipX, HIP_Y, 0);
    body.add(thigh);
    add(thigh, limbGeometrySized(THIGH, 0.1 * legK, 0.08 * legK), trousers);
    const knee = new THREE.Group();
    knee.position.set(0, -THIGH, 0);
    thigh.add(knee);
    add(knee, limbGeometrySized(SHIN, 0.07 * legK, 0.058 * legK), trousers);
    if (isBaby) {
      // 橄榄灰三趾脚（学生脚放大 1.35 倍，底面补到脚踝高度）
      add(knee, babyFeetGeometry().scale(1.35, 1.35, 1.35).translate(0, -0.025, 0), vcMat(0.7), 0, -SHIN, 0);
    } else if (isFish) {
      // 深蓝玛丽珍 + 金搭扣
      add(knee, fishShoesGeometry().scale(1.35, 1.35, 1.35).translate(0, -0.025, 0), vcMat(0.5), 0, -SHIN, 0);
    } else {
      add(knee, shoeGeometry(0.135, 0.31, 0.115, ANKLE_Y, SHOE_UPPER, SHOE_SOLE), vcMat(0.5), 0, -SHIN, 0);
    }
    legParts.push({ thigh, knee });
  }

  const rig: TeacherRig = {
    head: headGroup,
    armR: armParts[0].upper,
    foreR: armParts[0].fore,
    armL: armParts[1].upper,
    legs: legParts.map((l) => l.thigh),
    chalk: chalkMesh as THREE.Mesh,
  };

  let lastX = Number.NaN;
  let lastZ = Number.NaN;
  let lastTime = Number.NaN;
  let phase = 0;
  let amp = 0;
  let writing = 0;

  return {
    group,
    rig,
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
        const swingFore = restFore + amp * 0.35;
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
