import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 角色（学生 / 老师）共用的成形几何。
 * 约定：局部坐标 +x 右、+y 上、**-z 朝前**。
 */

/** 椭球（真实尺寸，烘进几何，实例只做平移 / 旋转 / 等比缩放）。 */
export function ellipsoid(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  ws = 14,
  hs = 10,
): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(x, y, z);
}

/** 给几何刷上固定顶点色（与 instanceColor 相乘；顶点色按线性空间存）。 */
export function tinted(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** 合并若干几何（统一转成非索引；属性集必须一致）。 */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(list, false);
  if (!out) throw new Error('角色几何合并失败');
  return out;
}

/** 从 a 到 b 的一根细方杆（眼镜腿、镜梁这类）。 */
export function strut(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  th: number,
): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(th, th, len);
  g.applyMatrix4(new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0)));
  return g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
}

/** 单位躯干：圆角盒 + 肩宽腰窄的锥度（y=+0.5 为肩）。 */
export function torsoGeometry(): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(1, 1, 1, 3, 0.2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5;
    pos.setX(i, pos.getX(i) * (0.8 + 0.2 * t));
    pos.setZ(i, pos.getZ(i) * (0.84 + 0.16 * t));
  }
  return g;
}

/**
 * 单位肢体：圆柱段正好铺满 y ∈ [-1,1]（两端 = 关节），两端各带一个**以关节为球心**的半球帽
 * （帽的纵向半径 0.36，实例缩放后大致是正圆），上粗下细（+y 端粗）。
 *
 * **帽必须露在关节外面**：相邻两段（上臂 / 前臂、大腿 / 小腿）在关节处互相咬合。
 * 帽若缩在段内，两段胶囊就只在一点相接，膝盖 / 手肘会露出一条能看穿的缝。
 */
export function limbGeometry(): THREE.BufferGeometry {
  // 14 边而不是 10 边：下段从球帽里钻出来的那条交线是两个多边形的交线，边数太少会呈锯齿状。
  const cap = 0.36;
  const g = merge([
    new THREE.CylinderGeometry(0.5, 0.5, 2, 14, 1, true),
    new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.5, cap, 0.5).translate(0, 1, 0),
    new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.5, cap, 0.5).translate(0, -1, 0),
  ]);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.8 + 0.2 * Math.min(1, Math.max(0, (pos.getY(i) + 1) / 2));
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  return g;
}

/**
 * 真实尺寸的肢体：圆柱段铺满 0 → -len（两端 = 关节），上端半径 rTop、下端半径 rBottom，
 * 两端的半球帽以关节为球心向外鼓出（与 limbGeometry 同理：关节处两段要咬合）。
 */
export function limbGeometrySized(len: number, rTop: number, rBottom: number): THREE.BufferGeometry {
  const h = Math.max(len, 0.001);
  const g = new THREE.CapsuleGeometry(1, h, 6, 14);
  const pos = g.attributes.position;
  const half = h / 2;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    let ny = y;
    let r = rTop;
    if (y >= half) {
      ny = half + (y - half) * rTop;
    } else if (y <= -half) {
      ny = -half + (y + half) * rBottom;
      r = rBottom;
    } else {
      r = rTop + ((rBottom - rTop) * (half - y)) / h;
    }
    pos.setXYZ(i, pos.getX(i) * r, ny - half, pos.getZ(i) * r);
  }
  return g;
}

/** 鞋：鞋面 + 鞋底（顶点色）。原点在脚踝，鞋尖朝 -z，鞋底最低点 y = -soleDrop。 */
export function shoeGeometry(
  w: number,
  len: number,
  h: number,
  soleDrop: number,
  upper: number,
  sole: number,
): THREE.BufferGeometry {
  const soleH = h * 0.22;
  const upperH = h - soleH * 0.5;
  return merge([
    tinted(new RoundedBoxGeometry(w, upperH, len, 2, h * 0.42).translate(0, -soleDrop + soleH * 0.8 + upperH / 2, -len * 0.17), upper),
    // 鞋底只比鞋面略大一圈、且是圆角：方盒白底在脚下一眼就像「踩着白砖」。
    // 鞋底很薄，1 段圆角就够（省下约 190 个三角面 / 只鞋）
    tinted(new RoundedBoxGeometry(w * 1.03, soleH, len * 1.02, 1, soleH * 0.45).translate(0, -soleDrop + soleH / 2, -len * 0.17), sole),
  ]);
}
