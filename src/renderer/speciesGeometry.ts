import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ellipsoid, merge, shoeGeometry, tinted } from './figureGeometry';
import { cap, tuft } from './studentGeometry';
import { BABY_COLORS, DOUBAO_COLORS, FISH_COLORS } from './speciesColors';

/**
 * 三款皮肤的专用几何（2026-12-11 按参考图重做；学生与老师共用同一套）。
 *
 * 坐标口径与现有几何一致：
 * - **头相关**做在单位球上（半径 1、+y 上、-z 朝前），由实例矩阵的椭球三轴缩放贴到头上；
 * - **躯干相关**做在单位躯干上（y ∈ [-0.5, 0.5]），由实例矩阵缩放到真实尺寸；
 * - **裙 / 尾 / 脚 / 围巾 / 袖章**用真实尺寸或单位件，摆放位置由 characters.ts / teacherFigure.ts 决定。
 *
 * 颜色一律烘进顶点色（实例色恒为白），只有单色件（头 / 豆包发 / 围巾 / 袖章 / 袖口）
 * 走实例色，方便测试按实例色钉住「蓝 = 捣蛋队友」的袖章信号。
 */

const EYE = 0x1b1b1b;
const SHINE = 0xffffff;
const BROW = 0x2a2422;

/** 单位球面上 (x, y) 处的正面 z。 */
function faceZ(x: number, y: number): number {
  return -Math.sqrt(Math.max(0.04, 1 - x * x - y * y));
}

/** 按三角面质心的方位角 / 高度 / 半径上色（裙摆分片、围裙片用）。 */
function paintFaces(
  geo: THREE.BufferGeometry,
  pick: (angle: number, y: number, radius: number) => number,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    c.setHex(pick(Math.atan2(cx, -cz), cy, Math.hypot(cx, cz)));
    for (let k = 0; k < 3; k++) {
      arr[(i + k) * 3] = c.r;
      arr[(i + k) * 3 + 1] = c.g;
      arr[(i + k) * 3 + 2] = c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// 配色见 speciesColors.ts（外观表与几何共用同一份）

/** 奶娃眼睛数量：参考图是侧面视角只见一只眼，正面按两只对称建模；要改成独眼把这里改成 1。 */
export const BABY_EYE_COUNT: 1 | 2 = 2;

// ───────────────────────── 公共件 ─────────────────────────

/** 物种头：光球（不带经典头的耳朵与鼻头，耳朵由各物种自己的发/鳍代替）。 */
export function speciesHeadGeometry(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, 20, 16);
}

/**
 * 蓝袖章 / 白袖口：单位圆柱环（y ∈ [-1,1]、半径 0.5），用 putLimb 套在手臂上。
 * flange = true 时中间多一圈外翻的荷叶边（大肥鱼袖口用）；蓝袖章要的是一圈干净的箍，不要荷叶边。
 */
export function bandGeometry(flange = true): THREE.BufferGeometry {
  const parts = [new THREE.CylinderGeometry(0.5, 0.5, 2, 14, 1, true)];
  if (flange) parts.push(new THREE.CylinderGeometry(0.58, 0.58, 0.5, 14, 1, true));
  return merge(parts);
}

// ───────────────────────── 奶娃 ─────────────────────────

/** 奶娃脸（单位头空间，顶点色）：小鼻吻 + 一条细横嘴线 + 青绿大眼（黑瞳 + 高光）。 */
export function babyFaceGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // 鼻吻：向前突出的一小坨，与头同色
  p.push(tinted(ellipsoid(0.34, 0.26, 0.32, 0, -0.2, -0.88, 16, 12), BABY_COLORS.skin));
  // 嘴：鼻吻正面一条细横线
  p.push(tinted(new THREE.BoxGeometry(0.36, 0.045, 0.06).translate(0, -0.26, -1.19), BABY_COLORS.mouth));
  const xs = BABY_EYE_COUNT === 1 ? [0] : [1, -1];
  const ex = BABY_EYE_COUNT === 1 ? 0 : 0.42;
  const ey = BABY_EYE_COUNT === 1 ? 0.2 : 0.18;
  const ez = faceZ(ex, ey) - 0.03;
  for (const sx of xs) {
    p.push(tinted(ellipsoid(0.25, 0.27, 0.1, sx * ex, ey, ez, 16, 12), BABY_COLORS.eye));
    p.push(tinted(ellipsoid(0.13, 0.15, 0.07, sx * ex, ey, ez - 0.06, 12, 10), EYE));
    p.push(tinted(ellipsoid(0.05, 0.055, 0.03, sx * ex + 0.06, ey + 0.09, ez - 0.11, 6, 4), SHINE));
  }
  return merge(p);
}

/**
 * 奶娃身体（单位躯干空间，顶点色）：上窄下宽的梨形 + 正面米色肚皮。
 * - 顶部收成半径 0.2 的平口：头会往下沉 5cm 咬进这个口，头身之间不再掐腰；
 * - 底部向下多伸出 0.38（单位空间）：盖住大腿上段，露在外面的腿只剩一小截 —— 参考图是「梨形身 + 粗短腿」。
 * 轮廓用 LatheGeometry 旋转一条显式母线：最宽处在 y = -0.4，往上是余弦收口，往下是椭圆收底。
 */
export function babyBodyGeometry(): THREE.BufferGeometry {
  const TOP = 0.5;
  const BOTTOM = -0.88;
  const WIDE_Y = -0.4;
  const WIDE_R = 0.5;
  const NECK_R = 0.2;
  // 母线 36 段、旋转 32 段：手臂与梨身相交的那条线是两张低模曲面的交线，段数太少会呈锯齿
  const STEPS = 36;
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const y = BOTTOM + ((TOP - BOTTOM) * i) / STEPS;
    let r: number;
    if (y <= WIDE_Y) {
      // 底部用超椭圆（指数 2.6）收底：比正椭圆钝一点，梨底才能盖住大腿根、腿只露一小截
      const u = (WIDE_Y - y) / (WIDE_Y - BOTTOM);
      r = WIDE_R * Math.pow(Math.max(0, 1 - Math.pow(u, 2.6)), 1 / 2.6);
    } else {
      const u = (y - WIDE_Y) / (TOP - WIDE_Y);
      r = NECK_R + (WIDE_R - NECK_R) * Math.cos((Math.PI / 2) * u);
    }
    profile.push(new THREE.Vector2(r, y));
  }
  // 母线自下而上 ⇒ 法线朝外（LatheGeometry 的面朝向取决于点序）
  const pear = new THREE.LatheGeometry(profile, 32);
  const lid = new THREE.CircleGeometry(NECK_R, 24).rotateX(-Math.PI / 2).translate(0, TOP, 0);
  return merge([
    tinted(pear, BABY_COLORS.skin),
    tinted(lid, BABY_COLORS.skin),
    tinted(ellipsoid(0.3, 0.4, 0.2, 0, -0.36, -0.36, 18, 12), BABY_COLORS.belly),
  ]);
}

/** 奶娃脚（真实尺寸，顶点色）：脚掌 + 三根脚趾，橄榄灰。原点在脚踝、脚尖朝 -z、底面 y = -0.041。 */
export function babyFeetGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(ellipsoid(0.06, 0.036, 0.08, 0, -0.005, -0.045, 12, 8), BABY_COLORS.limb));
  for (const [dx, rot] of [[-0.046, 0.3], [0, 0], [0.046, -0.3]] as const) {
    p.push(
      tinted(
        ellipsoid(0.026, 0.024, 0.05, 0, 0, 0, 8, 6).rotateY(rot).translate(dx, -0.016, -0.125),
        BABY_COLORS.limb,
      ),
    );
  }
  return merge(p);
}

// ───────────────────────── 豆包 ─────────────────────────

/** 豆包脸（单位头空间，顶点色）：大眼 + 长睫毛 + 粉色眼影 + 腮红 + 粉唇。 */
export function doubaoFaceGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const ex = 0.36;
  const ey = 0.04;
  const ez = faceZ(ex, ey) - 0.02;
  for (const sx of [1, -1]) {
    p.push(tinted(ellipsoid(0.2, 0.14, 0.05, sx * ex, ey + 0.11, ez + 0.01, 12, 8), DOUBAO_COLORS.shadow));
    p.push(tinted(ellipsoid(0.13, 0.17, 0.07, sx * ex, ey, ez, 12, 10), EYE));
    p.push(tinted(ellipsoid(0.045, 0.05, 0.03, sx * ex + 0.05, ey + 0.07, ez - 0.06, 6, 4), SHINE));
    // 上眼睑的睫毛弧
    p.push(tinted(new THREE.TorusGeometry(0.16, 0.024, 6, 12, Math.PI).translate(sx * ex, ey + 0.02, ez - 0.02), EYE));
    p.push(tinted(ellipsoid(0.15, 0.09, 0.04, sx * 0.58, -0.24, faceZ(0.58, -0.24) - 0.01, 10, 6), DOUBAO_COLORS.blush));
  }
  p.push(tinted(ellipsoid(0.14, 0.065, 0.05, 0, -0.46, faceZ(0, -0.46) - 0.02, 10, 6), DOUBAO_COLORS.lip));
  // 小鼻头：帮玩家分辨正面 / 背面
  p.push(tinted(ellipsoid(0.07, 0.08, 0.09, 0, -0.16, -0.97, 8, 6), DOUBAO_COLORS.skin));
  return merge(p);
}

/**
 * 豆包波波头（单位头空间，单色走实例色）：中分 + 两侧垂到下巴的直发 + 后脑 + 脸侧碎发。
 *
 * 中分靠两片「向侧面倾 45° 的发壳」：各自包住极角 57.2°，两条边在额头正中交出一个尖
 * （顶点 y≈0.81），向两侧以 45° 斜着压到太阳穴与颧骨外侧（y≈0.06）—— 正面看是一条真正的
 * 「∧」形发际线。头顶两片交叠成一张光滑的壳 —— 早先用两坨椭球当刘海，鼓在额头上被读成
 * 「两个发髻」；倾角只有 30° 时发际线顶部太平，被读成「齐刘海」，都已改掉。
 */
export function doubaoBobGeometry(): THREE.BufferGeometry {
  const R = 1.06;
  const partCap = (sx: 1 | -1): THREE.BufferGeometry =>
    new THREE.SphereGeometry(R, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.318).rotateZ(-sx * 0.7854);
  return merge([
    partCap(1),
    partCap(-1),
    // 两侧垂到下巴的直发（盖住耳朵；下沿 y≈-1.08 齐下巴，别垂到肩上）
    ellipsoid(0.32, 0.78, 0.62, 0.94, -0.3, 0.02, 14, 10),
    ellipsoid(0.32, 0.78, 0.62, -0.94, -0.3, 0.02, 14, 10),
    // 碎发：脸侧各垂一缕
    ellipsoid(0.07, 0.5, 0.06, 0.87, -0.45, -0.5, 8, 6),
    ellipsoid(0.07, 0.5, 0.06, -0.87, -0.45, -0.5, 8, 6),
    // 后脑（顶部要够高，接住发壳在脑后的下沿；下沿同样齐下巴）
    ellipsoid(1.08, 1.0, 0.93, 0, -0.1, 0.33, 16, 12),
  ]);
}

/** 豆包大衣（单位躯干空间，顶点色）：米色衣身（下摆略长盖住髋）+ 宽翻领 + 黑色内搭 V 区。 */
export function doubaoCoatGeometry(): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(1, 1.12, 1, 4, 0.26).translate(0, -0.06, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + 0.62) / 1.12;
    pos.setX(i, pos.getX(i) * (0.94 + 0.12 * t));
    pos.setZ(i, pos.getZ(i) * (0.96 + 0.08 * t));
  }
  const p: THREE.BufferGeometry[] = [tinted(g, DOUBAO_COLORS.coat)];
  p.push(tinted(new THREE.BoxGeometry(0.22, 0.36, 0.05).translate(0, 0.3, -0.5), DOUBAO_COLORS.inner));
  for (const sx of [1, -1]) {
    p.push(
      tinted(
        new THREE.BoxGeometry(0.22, 0.46, 0.06).rotateZ(-sx * 0.3).translate(sx * 0.2, 0.2, -0.52),
        DOUBAO_COLORS.lapel,
      ),
    );
  }
  return merge(p);
}

/** 豆包围巾（真实尺寸，单色走实例色）：厚实的一圈松松绕住脖子 + 前面垂下来的一长截（带流苏边）。 */
export function doubaoScarfGeometry(): THREE.BufferGeometry {
  return merge([
    new THREE.TorusGeometry(0.115, 0.06, 10, 20).rotateX(Math.PI / 2 + 0.18),
    new THREE.BoxGeometry(0.14, 0.36, 0.055).translate(0.04, -0.22, -0.16),
    new THREE.BoxGeometry(0.15, 0.035, 0.06).translate(0.04, -0.4, -0.16),
  ]);
}

// ───────────────────────── 大肥鱼 ─────────────────────────

/** 大肥鱼脸（单位头空间，顶点色）：蓝色大眼 + 腮红 + 张嘴笑。 */
export function fishFaceGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const ex = 0.37;
  const ey = 0.02;
  const ez = faceZ(ex, ey) - 0.02;
  for (const sx of [1, -1]) {
    p.push(tinted(ellipsoid(0.18, 0.21, 0.08, sx * ex, ey, ez, 14, 12), FISH_COLORS.eye));
    p.push(tinted(ellipsoid(0.09, 0.11, 0.05, sx * ex, ey - 0.02, ez - 0.05, 10, 8), EYE));
    p.push(tinted(ellipsoid(0.05, 0.055, 0.03, sx * ex + 0.06, ey + 0.09, ez - 0.08, 6, 4), SHINE));
    p.push(tinted(new THREE.BoxGeometry(0.24, 0.035, 0.04).translate(sx * ex, 0.36, faceZ(sx * ex, 0.36) - 0.02), BROW));
    p.push(tinted(ellipsoid(0.16, 0.1, 0.04, sx * 0.6, -0.24, faceZ(0.6, -0.24) - 0.01, 10, 6), FISH_COLORS.blush));
  }
  p.push(tinted(ellipsoid(0.17, 0.12, 0.05, 0, -0.45, faceZ(0, -0.45) - 0.02, 12, 8), FISH_COLORS.mouth));
  // 张嘴笑：红唇里再嵌一块深色的口腔（参考图是张嘴笑，不是一颗红唇珠）
  p.push(tinted(ellipsoid(0.125, 0.08, 0.04, 0, -0.44, faceZ(0, -0.45) - 0.05, 10, 6), FISH_COLORS.mouthIn));
  // 鼻头做小：参考图是二次元脸，鼻子只是一点点起伏；太大颗会被读成「白球鼻」
  p.push(tinted(ellipsoid(0.045, 0.05, 0.05, 0, -0.17, -0.985, 8, 6), FISH_COLORS.skin));
  return merge(p);
}

/** 发箍上的点：绕 x 轴前倾 BAND_TILT 之后的弧上位置（头空间）。 */
const BAND_TILT = 0.25;
function bandPoint(a: number, r: number): [number, number, number] {
  const y0 = Math.sin(a) * r;
  return [Math.cos(a) * r, y0 * Math.cos(BAND_TILT) + 0.02, -y0 * Math.sin(BAND_TILT)];
}

/**
 * 大肥鱼头发（单位头空间，顶点色）：蓝灰长发 + 浅蓝高光 + 两侧鲸鳍耳 +
 * 白色荷叶边发箍 + 侧面蓝色蝴蝶结 + 头顶一撮呆毛。
 */
export function fishHairGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const H = FISH_COLORS.hair;
  p.push(tinted(cap(0.52), H));
  p.push(tinted(tuft(0.7, 0.27, 0.26, 0, 0.7, -0.68), H));
  // 披肩长发（垂到腰后）
  p.push(tinted(ellipsoid(1.06, 1.7, 0.8, 0, -1.0, 0.62, 18, 14), H));
  // 两侧鬓发
  p.push(tinted(ellipsoid(0.26, 1.25, 0.36, 0.96, -0.85, -0.02, 12, 10), H));
  p.push(tinted(ellipsoid(0.26, 1.25, 0.36, -0.96, -0.85, -0.02, 12, 10), H));
  // 浅蓝高光
  p.push(tinted(ellipsoid(0.14, 1.1, 0.1, 0.45, -0.9, 1.3, 10, 8), FISH_COLORS.hairHi));
  p.push(tinted(ellipsoid(0.14, 1.1, 0.1, -0.45, -0.9, 1.3, 10, 8), FISH_COLORS.hairHi));
  // 鲸鳍耳
  for (const sx of [1, -1]) {
    p.push(
      tinted(
        ellipsoid(0.16, 0.55, 0.42, 0, 0, 0, 12, 8).rotateZ(sx * -0.4).translate(sx * 1.12, 0.08, 0.12),
        FISH_COLORS.navy,
      ),
    );
  }
  // 女仆发箍：白色环 + 一圈荷叶边小球
  p.push(tinted(new THREE.TorusGeometry(1.06, 0.07, 8, 24, Math.PI).rotateX(-BAND_TILT).translate(0, 0.02, 0), FISH_COLORS.white));
  for (let i = 0; i <= 10; i++) {
    const [x, y, z] = bandPoint((i / 10) * Math.PI, 1.13);
    p.push(tinted(ellipsoid(0.1, 0.1, 0.1, x, y, z, 8, 6), FISH_COLORS.white));
  }
  // 侧面蓝色蝴蝶结
  {
    const [x, y, z] = bandPoint(0.3 * Math.PI, 1.16);
    p.push(tinted(ellipsoid(0.15, 0.11, 0.06, x + 0.13, y + 0.04, z - 0.02, 10, 8), FISH_COLORS.bow));
    p.push(tinted(ellipsoid(0.15, 0.11, 0.06, x - 0.13, y + 0.04, z - 0.02, 10, 8), FISH_COLORS.bow));
    p.push(tinted(ellipsoid(0.06, 0.07, 0.07, x, y + 0.04, z - 0.04, 8, 6), FISH_COLORS.bow));
  }
  // 头顶一撮呆毛
  p.push(tinted(ellipsoid(0.045, 0.4, 0.045, 0, 0, 0, 8, 6).rotateZ(-0.45).translate(0.14, 1.3, 0.12), H));
  return merge(p);
}

/** 大肥鱼上衣（单位躯干空间，顶点色）：深蓝胸衣 + 白围裙胸片 + 领口荷叶边 + 黑丝带 + 金扣。 */
export function fishDressGeometry(): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(1, 1, 1, 4, 0.28);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5;
    pos.setX(i, pos.getX(i) * (0.88 + 0.18 * t));
    pos.setZ(i, pos.getZ(i) * (0.94 + 0.12 * t));
  }
  const p: THREE.BufferGeometry[] = [tinted(g, FISH_COLORS.navy)];
  // 围裙胸片 + 上沿荷叶边
  p.push(tinted(new THREE.BoxGeometry(0.5, 0.46, 0.05).translate(0, 0.06, -0.5), FISH_COLORS.white));
  p.push(tinted(new THREE.BoxGeometry(0.56, 0.05, 0.06).translate(0, 0.3, -0.5), FISH_COLORS.white));
  // 领口荷叶边
  p.push(tinted(new THREE.TorusGeometry(0.24, 0.055, 8, 16).rotateX(Math.PI / 2 + 0.2).translate(0, 0.46, 0), FISH_COLORS.white));
  // 黑丝带蝴蝶结
  for (const sx of [1, -1]) {
    p.push(tinted(ellipsoid(0.09, 0.065, 0.04, sx * 0.09, 0.4, -0.52, 8, 6), FISH_COLORS.black));
  }
  p.push(tinted(ellipsoid(0.04, 0.045, 0.05, 0, 0.4, -0.53, 6, 5), FISH_COLORS.black));
  // 金扣（胸片两侧）
  for (const sx of [1, -1]) {
    for (const y of [0.22, 0.02]) {
      p.push(tinted(ellipsoid(0.035, 0.035, 0.03, sx * 0.33, y, -0.5, 8, 6), FISH_COLORS.gold));
    }
  }
  return merge(p);
}

/**
 * 大肥鱼裙摆（单位裙空间：上沿半径 0.5、下沿 0.62、顶面中心在原点、向下延伸 1，顶点色）：
 * 深蓝 / 雾蓝分片 + 正面白色围裙片 + 下摆白荷叶边 + 围裙上的小鲸鱼徽记。
 */
export function fishSkirtGeometry(): THREE.BufferGeometry {
  const skirt = new THREE.CylinderGeometry(0.5, 0.62, 1, 24, 1, false).translate(0, -0.5, 0);
  const p: THREE.BufferGeometry[] = [
    paintFaces(skirt, (angle, _y, radius) => {
      if (radius < 0.2) return FISH_COLORS.navy; // 顶 / 底盖
      if (Math.abs(angle) < 0.62) return FISH_COLORS.white; // 正面围裙片
      const sector = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 8);
      return sector % 2 === 0 ? FISH_COLORS.navy : FISH_COLORS.panel;
    }),
  ];
  // 下摆白荷叶边
  p.push(tinted(new THREE.TorusGeometry(0.64, 0.07, 8, 24).rotateX(Math.PI / 2).translate(0, -1, 0), FISH_COLORS.white));
  // 围裙片下沿的一排荷叶边小球
  for (let i = 0; i <= 8; i++) {
    const a = -0.62 + (i / 8) * 1.24;
    p.push(tinted(ellipsoid(0.05, 0.05, 0.05, Math.sin(a) * 0.66, -0.96, -Math.cos(a) * 0.66, 6, 5), FISH_COLORS.white));
  }
  // 鲸鱼徽记（围裙右下）
  p.push(tinted(ellipsoid(0.09, 0.055, 0.03, 0.16, -0.6, -0.6, 10, 6), FISH_COLORS.navy));
  p.push(tinted(ellipsoid(0.04, 0.04, 0.03, 0.25, -0.56, -0.6, 8, 6), FISH_COLORS.navy));
  return merge(p);
}

/** 大肥鱼鲸尾（真实尺寸，顶点色）：尾柄从臀后向上弯 + 两片尾鳍 + 内侧浅色斑点。原点 = 尾根。 */
export function fishTailGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(ellipsoid(0.07, 0.2, 0.06, 0, 0, 0, 10, 8).rotateX(0.55).translate(0, 0.14, 0.07), FISH_COLORS.navy));
  for (const sx of [1, -1]) {
    p.push(
      tinted(
        ellipsoid(0.14, 0.05, 0.09, 0, 0, 0, 12, 8).rotateZ(sx * 0.5).translate(sx * 0.12, 0.36, 0.2),
        FISH_COLORS.navy,
      ),
    );
  }
  p.push(tinted(ellipsoid(0.035, 0.03, 0.02, 0.08, 0.3, 0.14, 6, 5), FISH_COLORS.white));
  p.push(tinted(ellipsoid(0.03, 0.025, 0.02, -0.07, 0.33, 0.15, 6, 5), FISH_COLORS.white));
  return merge(p);
}

/** 大肥鱼鞋（真实尺寸，顶点色）：深蓝玛丽珍 + 金色搭扣。原点在脚踝、脚尖朝 -z、底面 y = -0.041。 */
export function fishShoesGeometry(): THREE.BufferGeometry {
  return merge([
    shoeGeometry(0.1, 0.235, 0.094, 0.041, FISH_COLORS.navy, 0x15120f),
    tinted(new THREE.BoxGeometry(0.1, 0.014, 0.02).translate(0, 0.02, -0.06), FISH_COLORS.navy),
    tinted(new THREE.BoxGeometry(0.045, 0.022, 0.03).translate(0, 0.022, -0.085), FISH_COLORS.gold),
  ]);
}
