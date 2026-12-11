import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ellipsoid, merge, tinted } from './figureGeometry';
import { FOODS, type FoodId } from '../data/foods';

/**
 * 手持道具几何：六种零食、手机、钳子（2026-12-11 需求：「干脆面也要画出来」「手机也要画出来」）。
 *
 * 口径：真实尺寸（米），颜色烘进顶点色（实例色恒白）。
 * - 零食：原点在**握持点**（底面中心），+y 朝上；
 * - 手机：原点在机身中心，**屏幕朝 +z**（朝向看手机的人）；
 * - 钳子：原点在铰链，钳口朝 +y、手柄朝 -y，扁平的一面朝 ±z。
 */

/** 干脆面：波浪面饼 + 两面撒的调料。 */
function noodleGeometry(): THREE.BufferGeometry {
  // 16 段细分才够画出密集的波浪棱（每周期约 5 个采样，再少就成了锯齿）
  const block = new RoundedBoxGeometry(0.125, 0.098, 0.034, 16, 0.008);
  const pos = block.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // 波浪棱：沿 x 方向的密集正弦起伏（干脆面的「搓」纹），正反两面各鼓各的
    const wave = Math.sin(x * 150) * 0.0065;
    pos.setZ(i, z + (z >= 0 ? wave : -wave));
    // 上沿也跟着起伏：远看是一块波浪边的面饼，不是一块黄砖
    pos.setY(i, y + 0.049 + (y > 0.03 ? Math.sin(x * 150) * 0.003 : 0));
  }
  block.computeVertexNormals();
  const p: THREE.BufferGeometry[] = [tinted(block, 0xe9b949)];
  // 调料：辣椒红 + 葱花绿，正反两面都有（老师从正面看、玩家自己从背面看都要认得出）
  const specks: Array<[number, number, number]> = [
    [-0.042, 0.078, 0xb5452c],
    [-0.016, 0.036, 0x4f8a3a],
    [0.014, 0.084, 0xb5452c],
    [0.04, 0.052, 0x4f8a3a],
    [-0.032, 0.022, 0x4f8a3a],
    [0.004, 0.06, 0xb5452c],
    [0.03, 0.02, 0xb5452c],
    [-0.006, 0.018, 0x4f8a3a],
  ];
  for (const [sx, sy, hex] of specks) {
    for (const side of [1, -1]) {
      p.push(tinted(new THREE.BoxGeometry(0.008, 0.005, 0.004).translate(sx, sy, side * 0.0235), hex));
    }
  }
  return merge(p);
}

/** 辣条：三根弯弯的辣条 + 底部一小截白色包装纸。 */
function spicyGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const N = 4;
  for (let i = 0; i < N; i++) {
    const strip = new THREE.BoxGeometry(0.013, 0.15, 0.01, 1, 10, 1);
    const pos = strip.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k);
      pos.setZ(k, pos.getZ(k) + Math.sin(y * 46 + i * 1.7) * 0.008);
      pos.setX(k, pos.getX(k) + Math.sin(y * 30 + i * 0.9) * 0.003);
    }
    const off = i - (N - 1) / 2;
    strip.rotateZ(off * 0.09).translate(off * 0.021, 0.09, 0);
    p.push(tinted(strip, i % 2 === 0 ? 0xb5301c : 0xc23a22));
  }
  // 纸套：白底 + 一道红标
  p.push(tinted(new RoundedBoxGeometry(0.09, 0.05, 0.026, 2, 0.006).translate(0, 0.03, 0), 0xf4ecdc));
  p.push(tinted(new THREE.BoxGeometry(0.092, 0.012, 0.028).translate(0, 0.036, 0), 0xd8442f));
  return merge(p);
}

/** 薯片：橙色包装袋 + 黄色腰带 + 袋口露出来的几片。 */
function chipsGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(new RoundedBoxGeometry(0.088, 0.12, 0.036, 3, 0.012).translate(0, 0.06, 0), 0xe8552b));
  p.push(tinted(new THREE.BoxGeometry(0.09, 0.032, 0.038).translate(0, 0.068, 0), 0xf6c443));
  for (const [dx, dy, rz] of [[-0.022, 0.132, 0.35], [0.014, 0.138, -0.3], [0.03, 0.128, 0.1]] as const) {
    p.push(tinted(ellipsoid(0.024, 0.024, 0.004, 0, 0, 0, 12, 6).rotateZ(rz).translate(dx, dy, 0), 0xf3d27a));
  }
  return merge(p);
}

/** 烤肠：竹签 + 肠身 + 三道刀花。 */
function sausageGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(new THREE.CylinderGeometry(0.004, 0.004, 0.1, 8).translate(0, 0.05, 0), 0xd9b37c));
  p.push(tinted(new THREE.CapsuleGeometry(0.021, 0.078, 6, 12).translate(0, 0.132, 0), 0xb3362a));
  for (let i = 0; i < 3; i++) {
    for (const side of [1, -1]) {
      p.push(
        tinted(
          new THREE.BoxGeometry(0.03, 0.004, 0.004).rotateZ(0.5).translate(0, 0.106 + i * 0.024, side * 0.0195),
          0x7d1f17,
        ),
      );
    }
  }
  return merge(p);
}

/** 汽水：绿色易拉罐 + 白色腰封 + 银色罐顶 + 一根吸管。 */
function sodaGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(new THREE.CylinderGeometry(0.031, 0.031, 0.1, 18).translate(0, 0.05, 0), 0x2e9e5a));
  p.push(tinted(new THREE.CylinderGeometry(0.0316, 0.0316, 0.03, 18).translate(0, 0.055, 0), 0xf5f5f0));
  p.push(tinted(new THREE.CylinderGeometry(0.027, 0.031, 0.012, 18).translate(0, 0.106, 0), 0xcdd5db));
  p.push(tinted(new THREE.CylinderGeometry(0.004, 0.004, 0.08, 8).rotateZ(-0.25).translate(0.012, 0.14, 0), 0xff5a5a));
  return merge(p);
}

/** 泡泡糖：粉色糖块 + 白色糖纸腰带 + 两头拧开的糖纸。 */
function gumGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(new RoundedBoxGeometry(0.05, 0.04, 0.035, 3, 0.01).translate(0, 0.02, 0), 0xff7eb6));
  p.push(tinted(new THREE.BoxGeometry(0.052, 0.014, 0.037).translate(0, 0.02, 0), 0xfafafa));
  for (const sx of [-1, 1]) {
    p.push(
      tinted(new THREE.ConeGeometry(0.014, 0.03, 8).rotateZ(sx * Math.PI / 2).translate(sx * 0.04, 0.02, 0), 0xffd1e3),
    );
  }
  return merge(p);
}

const FOOD_BUILDERS: Record<FoodId, () => THREE.BufferGeometry> = {
  noodle: noodleGeometry,
  spicy: spicyGeometry,
  chips: chipsGeometry,
  sausage: sausageGeometry,
  soda: sodaGeometry,
  gum: gumGeometry,
};

/** 与 FOODS 同序的六种零食几何。 */
export function foodGeometries(): THREE.BufferGeometry[] {
  return FOODS.map((f) => FOOD_BUILDERS[f.id]());
}

/** 手机：深色机身 + 亮屏 + 三条聊天气泡（屏幕朝 +z）。 */
export function phoneGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(new RoundedBoxGeometry(0.078, 0.156, 0.011, 3, 0.005), 0x1b1e23));
  p.push(tinted(new THREE.BoxGeometry(0.068, 0.142, 0.002).translate(0, 0, 0.0062), 0x8fd3ff));
  p.push(tinted(new RoundedBoxGeometry(0.04, 0.016, 0.003, 2, 0.004).translate(-0.01, 0.035, 0.0075), 0x4cd964));
  p.push(tinted(new RoundedBoxGeometry(0.034, 0.016, 0.003, 2, 0.004).translate(0.012, 0.012, 0.0075), 0xf7f7f7));
  p.push(tinted(new RoundedBoxGeometry(0.03, 0.016, 0.003, 2, 0.004).translate(-0.014, -0.012, 0.0075), 0x4cd964));
  return merge(p);
}

/** 钳子：两片钳口 + 铰链 + 两个张开的红手柄（挂在办公室文件柜上，也用来画 HUD 提示）。 */
export function pliersGeometry(): THREE.BufferGeometry {
  const STEEL = 0xb9c1c9;
  const GRIP = 0xd8442f;
  const DARK = 0x3a3f46;
  const p: THREE.BufferGeometry[] = [];
  p.push(tinted(new THREE.BoxGeometry(0.016, 0.085, 0.012).translate(-0.008, 0.0425, 0), STEEL));
  p.push(tinted(new THREE.BoxGeometry(0.016, 0.085, 0.012).translate(0.008, 0.0425, 0), STEEL));
  p.push(tinted(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 14).rotateX(Math.PI / 2), DARK));
  p.push(tinted(new RoundedBoxGeometry(0.02, 0.12, 0.014, 2, 0.006).translate(0, -0.06, 0).rotateZ(0.16), GRIP));
  p.push(tinted(new RoundedBoxGeometry(0.02, 0.12, 0.014, 2, 0.006).translate(0, -0.06, 0).rotateZ(-0.16), GRIP));
  return merge(p);
}

