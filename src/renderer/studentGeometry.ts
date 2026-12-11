import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ellipsoid, merge, shoeGeometry, strut, tinted } from './figureGeometry';
import { BODY_SHAPES, FACE_STYLES, GLASSES_STYLES, HAIR_STYLES } from './studentLooks';

/**
 * 学生的成形几何（「抽象玩偶」风格）。
 *
 * **头部相关的几何全部做在单位球上**（半径 1、+y 上、-z 朝前）：头 / 脸 / 发 / 眼镜 / 耳机 / 创可贴
 * 共用同一个实例矩阵（椭球三轴缩放），所以头型再扁再高，五官和头发都严丝合缝地贴在头上。
 * 身体相关的几何（躯干 / 髋 / 裙 / 鞋）是真实尺寸或单位尺寸，由实例矩阵缩放。
 */

const EYE = 0x1b1b1b;
const SHINE = 0xffffff;
const BROW = 0x2a2422;
const MOUTH = 0xb0625a;
const MOUTH_DARK = 0x5a2a2a;
const BLUSH = 0xe89a9a;

/** 单位球面上 (x, y) 处的正面 z。 */
function faceZ(x: number, y: number): number {
  return -Math.sqrt(Math.max(0.04, 1 - x * x - y * y));
}

const UP = new THREE.Vector3(0, 1, 0);

/** 朝 dir 方向伸出去的一根刺（圆锥），根部在半径 base 的球面上。 */
function spike(dir: THREE.Vector3, len: number, radius: number, base: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(radius, len, 6);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
  g.applyQuaternion(q);
  const d = dir.clone().normalize().multiplyScalar(base + len / 2 - 0.04);
  return g.translate(d.x, d.y, d.z);
}

/** 头 + 耳朵 + 小鼻头（一个几何，实例只做缩放；颜色走实例色 = 肤色）。 */
export function headGeometry(): THREE.BufferGeometry {
  return merge([
    new THREE.SphereGeometry(1, 20, 16),
    ellipsoid(0.13, 0.24, 0.17, 1.0, -0.08, 0.06, 8, 6),
    ellipsoid(0.13, 0.24, 0.17, -1.0, -0.08, 0.06, 8, 6),
    // 鼻头：帮玩家分辨学生的正面 / 背面
    ellipsoid(0.1, 0.11, 0.12, 0, -0.15, -0.97, 8, 6),
  ]);
}

/**
 * 6 种脸（眼 / 眉 / 嘴全部烘成顶点色，实例色恒为白）：
 * 0 豆豆眼 · 1 椭圆眼带高光 · 2 睡不醒 · 3 大圆眼张嘴 · 4 臭脸 · 5 笑眯眯
 */
export function faceGeometries(): THREE.BufferGeometry[] {
  const ex = 0.37;
  const ey = 0.06;
  const ez = faceZ(ex, ey) - 0.02;
  const browY = 0.38;
  const browZ = faceZ(ex, browY) - 0.02;
  const mouthY = -0.44;
  const mouthZ = faceZ(0, mouthY) - 0.02;
  const out: THREE.BufferGeometry[] = [];

  // 0 豆豆眼：圆点 + 短眉 + 一字嘴
  {
    const p: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      p.push(tinted(ellipsoid(0.1, 0.11, 0.06, sx * ex, ey, ez, 10, 8), EYE));
      p.push(tinted(new THREE.BoxGeometry(0.24, 0.05, 0.05).translate(sx * ex, browY, browZ), BROW));
    }
    p.push(tinted(new THREE.BoxGeometry(0.22, 0.05, 0.05).translate(0, mouthY, mouthZ), MOUTH));
    out.push(merge(p));
  }

  // 1 椭圆眼 + 高光 + 微笑
  {
    const p: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      p.push(tinted(ellipsoid(0.13, 0.2, 0.07, sx * ex, ey, ez, 12, 10), EYE));
      p.push(tinted(ellipsoid(0.045, 0.05, 0.03, sx * ex + 0.05, ey + 0.08, ez - 0.06, 6, 4), SHINE));
      p.push(tinted(new THREE.BoxGeometry(0.26, 0.04, 0.05).translate(sx * ex, browY, browZ), BROW));
    }
    p.push(
      tinted(new THREE.TorusGeometry(0.15, 0.032, 6, 12, Math.PI).rotateZ(Math.PI).translate(0, mouthY + 0.1, mouthZ), MOUTH),
    );
    out.push(merge(p));
  }

  // 2 睡不醒：眯成一条缝 + 平嘴
  {
    const p: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      p.push(tinted(ellipsoid(0.16, 0.05, 0.06, sx * ex, ey, ez, 10, 6), EYE));
      p.push(tinted(new THREE.BoxGeometry(0.26, 0.04, 0.05).translate(sx * ex, browY - 0.08, browZ), BROW));
    }
    p.push(tinted(new THREE.BoxGeometry(0.16, 0.045, 0.05).translate(0, mouthY, mouthZ), MOUTH));
    out.push(merge(p));
  }

  // 3 大圆眼 + 张嘴
  {
    const p: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      p.push(tinted(ellipsoid(0.19, 0.21, 0.08, sx * ex, ey, ez, 12, 10), EYE));
      p.push(tinted(ellipsoid(0.07, 0.07, 0.04, sx * ex + 0.06, ey + 0.08, ez - 0.07, 6, 4), SHINE));
    }
    p.push(tinted(ellipsoid(0.13, 0.1, 0.06, 0, mouthY, mouthZ, 10, 6), MOUTH_DARK));
    out.push(merge(p));
  }

  // 4 臭脸：倒八字粗眉 + 小眼 + 撇嘴
  {
    const p: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      p.push(tinted(ellipsoid(0.09, 0.1, 0.06, sx * ex, ey, ez, 10, 8), EYE));
      p.push(
        tinted(
          new THREE.BoxGeometry(0.3, 0.085, 0.06).rotateZ(-sx * 0.36).translate(sx * ex, browY - 0.04, browZ),
          BROW,
        ),
      );
    }
    p.push(tinted(new THREE.TorusGeometry(0.13, 0.032, 6, 12, Math.PI).translate(0, mouthY - 0.06, mouthZ), MOUTH));
    out.push(merge(p));
  }

  // 5 笑眯眯：弯弯眼 + 大笑 + 腮红
  {
    const p: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      p.push(tinted(new THREE.TorusGeometry(0.11, 0.035, 6, 10, Math.PI).translate(sx * ex, ey - 0.04, ez), EYE));
      p.push(
        tinted(ellipsoid(0.13, 0.08, 0.04, sx * 0.6, -0.2, faceZ(0.6, -0.2) - 0.01, 8, 6), BLUSH),
      );
    }
    p.push(
      tinted(new THREE.TorusGeometry(0.2, 0.035, 6, 12, Math.PI).rotateZ(Math.PI).translate(0, mouthY + 0.12, mouthZ), MOUTH),
    );
    out.push(merge(p));
  }

  if (out.length !== FACE_STYLES) throw new Error('脸型数量与 FACE_STYLES 不一致');
  return out;
}

/** 发壳：比头略大的上半球壳，后脑多包一点，正面露出额头。 */
export function cap(thetaLen: number, inflate = 1.05, tilt = 0.42): THREE.BufferGeometry {
  return new THREE.SphereGeometry(inflate, 18, 10, 0, Math.PI * 2, 0, Math.PI * thetaLen).rotateX(tilt);
}

export function tuft(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  roll = 0,
): THREE.BufferGeometry {
  const g = ellipsoid(rx, ry, rz, 0, 0, 0, 12, 8);
  if (roll !== 0) g.rotateZ(roll);
  return g.translate(x, y, z);
}

/**
 * 13 种头顶：0 短发 · 1 斜刘海 · 2 波波头 · 3 马尾 · 4 双马尾 · 5 丸子头 · 6 刺猬头 ·
 * 7 爆炸头 · 8 莫西干 · 9 寸头 · 10 麻花辫 · 11 长发 · 12 毛线帽（不画头发）。
 */
export function hairGeometries(): THREE.BufferGeometry[] {
  const bangs = tuft(0.7, 0.26, 0.26, 0, 0.7, -0.68);
  const short = tuft(0.62, 0.2, 0.26, 0, 0.74, -0.66);
  const out: THREE.BufferGeometry[] = [
    merge([cap(0.48), short]),
    merge([cap(0.48), tuft(0.72, 0.28, 0.27, 0.1, 0.64, -0.68, 0.18)]),
    // 波波头：两侧与后脑多一圈体积，盖住耳朵
    merge([cap(0.5), bangs, ellipsoid(1.14, 0.92, 1.05, 0, -0.2, 0.3, 16, 12)]),
    // 马尾
    merge([
      cap(0.5),
      bangs,
      ellipsoid(0.3, 0.72, 0.34, 0, 0, 0, 10, 8).rotateX(0.35).translate(0, -0.15, 1.32),
      ellipsoid(0.2, 0.2, 0.2, 0, 0.45, 1.06, 8, 6),
    ]),
    // 双马尾
    merge([
      cap(0.5),
      bangs,
      ellipsoid(0.28, 0.7, 0.3, 0, 0, 0, 10, 8).rotateZ(-0.2).translate(1.12, -0.42, 0.36),
      ellipsoid(0.28, 0.7, 0.3, 0, 0, 0, 10, 8).rotateZ(0.2).translate(-1.12, -0.42, 0.36),
    ]),
    // 丸子头
    merge([cap(0.48), short, ellipsoid(0.42, 0.4, 0.42, 0, 1.2, 0.3, 12, 8)]),
  ];

  // 6 刺猬头：发壳 + 一圈朝外的刺
  {
    const p: THREE.BufferGeometry[] = [cap(0.44)];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = i % 2 === 0 ? 0.55 : 0.85;
      p.push(spike(new THREE.Vector3(Math.sin(r) * Math.cos(a), Math.cos(r), Math.sin(r) * Math.sin(a)), 0.5, 0.2, 0.98));
    }
    p.push(spike(new THREE.Vector3(0, 1, 0), 0.55, 0.22, 0.98));
    out.push(merge(p));
  }

  // 7 爆炸头：比头大一圈的球壳，前额以上才盖住
  out.push(
    merge([
      new THREE.SphereGeometry(1.42, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58).rotateX(0.55).translate(0, 0.05, 0.08),
    ]),
  );

  // 8 莫西干：薄发壳 + 沿中线从前往后的一排刺
  {
    const p: THREE.BufferGeometry[] = [cap(0.36, 1.03, 0.3)];
    for (let i = 0; i < 7; i++) {
      const phi = -1.15 + i * 0.38;
      p.push(spike(new THREE.Vector3(0, Math.cos(phi), -Math.sin(phi)), 0.52 - Math.abs(i - 3) * 0.03, 0.19, 1.0));
    }
    out.push(merge(p));
  }

  // 9 寸头：只有一层很薄的发壳
  out.push(merge([cap(0.42, 1.015, 0.35)]));

  // 10 麻花辫：两侧各一串球
  {
    const p: THREE.BufferGeometry[] = [cap(0.5), bangs];
    for (const sx of [1, -1]) {
      for (let k = 0; k < 4; k++) {
        p.push(ellipsoid(0.2 - k * 0.015, 0.2 - k * 0.015, 0.2 - k * 0.015, sx * 1.02, -0.5 - k * 0.34, 0.3, 8, 6));
      }
      p.push(ellipsoid(0.14, 0.2, 0.14, sx * 1.02, -1.9, 0.3, 8, 6));
    }
    out.push(merge(p));
  }

  // 11 长发披肩
  out.push(
    merge([
      cap(0.5),
      bangs,
      ellipsoid(1.08, 1.35, 0.85, 0, -0.6, 0.55, 16, 12),
      ellipsoid(0.22, 0.8, 0.3, 0.95, -0.55, -0.1, 10, 8),
      ellipsoid(0.22, 0.8, 0.3, -0.95, -0.55, -0.1, 10, 8),
    ]),
  );

  // 12 毛线帽：帽身 + 翻边 + 绒球
  out.push(
    merge([
      cap(0.5, 1.12, 0.35),
      new THREE.SphereGeometry(1.2, 18, 6, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.14).rotateX(0.35),
      ellipsoid(0.3, 0.3, 0.3, 0, 1.24, 0.1, 10, 8),
    ]),
  );

  if (out.length !== HAIR_STYLES) throw new Error('发型数量与 HAIR_STYLES 不一致');
  return out;
}

/** 躯干（单位尺寸，y ∈ [-0.5, 0.5]）：4 种体型，上宽下窄 / 上窄下宽 / 直筒 / 钟形。 */
export function torsoGeometries(): THREE.BufferGeometry[] {
  return BODY_SHAPES.map((b) => {
    const g = new RoundedBoxGeometry(1, 1, 1, 4, 0.28);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) + 0.5;
      pos.setX(i, pos.getX(i) * (b.bottom + (b.top - b.bottom) * t));
      let z = pos.getZ(i) * (b.depthBottom + (b.depthTop - b.depthBottom) * t);
      // 肚子往前（-z）鼓一点
      if (b.belly > 0 && z < 0) z -= b.belly * Math.exp(-(((t - 0.38) / 0.3) ** 2));
      pos.setZ(i, z);
    }
    return g;
  });
}

export function pelvisGeometry(): THREE.BufferGeometry {
  // 髋大部分被躯干盖住，2 段圆角够用（省下约 290 个三角面 / 人）
  return new RoundedBoxGeometry(1, 1, 1, 2, 0.3);
}

/**
 * 裙子：上窄下宽的圆台，**单位直径**（上沿半径 0.5、下沿 0.6），顶面中心在原点、向下延伸 1。
 * 实例缩放的 x / z 就是裙子的实际宽度 / 厚度——以前按半径算，裙子比髋宽出近四成，坐下时还厚得像块板。
 */
export function skirtGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.5, 0.6, 1, 16, 1, false).translate(0, -0.5, 0);
}

/** 衬衫领：套在脖子根部的一圈，前低后高（真实尺寸）。 */
export function collarGeometry(): THREE.BufferGeometry {
  return new THREE.TorusGeometry(0.064, 0.014, 6, 14).rotateX(Math.PI / 2 + 0.25);
}

/** 领带：上宽下窄的薄片 + 领结（真实尺寸）。 */
export function tieGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.044, 0.2, 0.012);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + 0.1) / 0.2;
    pos.setX(i, pos.getX(i) * (0.5 + 0.5 * t));
  }
  return merge([g, new THREE.BoxGeometry(0.046, 0.036, 0.018).translate(0, 0.11, 0)]);
}

/** 蝴蝶结（真实尺寸）。 */
export function bowGeometry(): THREE.BufferGeometry {
  return merge([
    ellipsoid(0.032, 0.024, 0.014, -0.036, 0, 0, 8, 6),
    ellipsoid(0.032, 0.024, 0.014, 0.036, 0, 0, 8, 6),
    ellipsoid(0.014, 0.016, 0.016, 0, 0, -0.004, 6, 5),
  ]);
}

/** 围巾：套在脖子上的一圈（真实尺寸）。垂下来的那一截单独一个几何，要贴着胸前斜面摆。 */
export function scarfGeometry(): THREE.BufferGeometry {
  return new THREE.TorusGeometry(0.084, 0.03, 8, 16).rotateX(Math.PI / 2 + 0.2);
}

/** 围巾垂下来的一截的高度（米，真实尺寸）。比领带短、比领带宽，才不会看成领带。 */
export const SCARF_TAIL_H = 0.16;

/** 围巾垂下来的一截（真实尺寸，中心在原点）。 */
export function scarfTailGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(0.072, SCARF_TAIL_H, 0.026);
}

/** 眼镜（单位头空间）：1 圆框 / 2 方框。镜框在脸前方一个平面，镜腿斜向后接到耳朵。 */
export function glassesGeometries(): THREE.BufferGeometry[] {
  const y = 0.06;
  const z = -1.0;
  const ex = 0.38;
  const bridge = (): THREE.BufferGeometry => strut(-0.14, y + 0.03, z, 0.14, y + 0.03, z, 0.035);
  const temple = (sx: number): THREE.BufferGeometry =>
    strut(sx * 0.62, y + 0.02, z + 0.08, sx * 1.02, y + 0.06, -0.02, 0.035);

  const round: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    round.push(new THREE.TorusGeometry(0.23, 0.035, 6, 18).translate(sx * ex, y, z));
    round.push(temple(sx));
  }
  round.push(bridge());

  const square: THREE.BufferGeometry[] = [];
  const w = 0.44;
  const h = 0.32;
  for (const sx of [1, -1]) {
    const cx = sx * ex;
    square.push(strut(cx - w / 2, y + h / 2, z, cx + w / 2, y + h / 2, z, 0.035));
    square.push(strut(cx - w / 2, y - h / 2, z, cx + w / 2, y - h / 2, z, 0.035));
    square.push(strut(cx - w / 2, y - h / 2, z, cx - w / 2, y + h / 2, z, 0.035));
    square.push(strut(cx + w / 2, y - h / 2, z, cx + w / 2, y + h / 2, z, 0.035));
    square.push(temple(sx));
  }
  square.push(bridge());

  const out = [merge(round), merge(square)];
  if (out.length !== GLASSES_STYLES) throw new Error('眼镜数量与 GLASSES_STYLES 不一致');
  return out;
}

/** 耳机（单位头空间）：头梁 + 两侧耳罩。 */
export function headphonesGeometry(): THREE.BufferGeometry {
  return merge([
    new THREE.TorusGeometry(1.1, 0.075, 6, 16, Math.PI).translate(0, -0.05, 0.05),
    new THREE.CylinderGeometry(0.3, 0.3, 0.2, 12).rotateZ(Math.PI / 2).translate(1.06, -0.06, 0.05),
    new THREE.CylinderGeometry(0.3, 0.3, 0.2, 12).rotateZ(Math.PI / 2).translate(-1.06, -0.06, 0.05),
  ]);
}

/**
 * 创可贴（单位头空间）：斜贴在鼻梁上，胶布 + 中间一块白垫（顶点色，实例色给整体色调）。
 * 以前是一条横躺的浅色方块，正面看像脸上多了一条灰杠。
 */
export function bandageGeometry(): THREE.BufferGeometry {
  return merge([
    tinted(new THREE.BoxGeometry(0.4, 0.13, 0.05), 0xd9a37c),
    tinted(new THREE.BoxGeometry(0.14, 0.09, 0.07).translate(0, 0, -0.012), 0xffffff),
  ])
    .rotateZ(0.32)
    .translate(0, 0, -1.03);
}


/** 4 种鞋（真实尺寸，颜色烘进顶点色）：黑 / 白 / 红运动鞋 + 棕靴子。 */
export function shoeGeometries(): THREE.BufferGeometry[] {
  return [
    shoeGeometry(0.1, 0.235, 0.094, 0.041, 0x2a2a2e, 0xdadad4),
    shoeGeometry(0.1, 0.235, 0.094, 0.041, 0xe8e8e4, 0x9a9a96),
    shoeGeometry(0.1, 0.235, 0.094, 0.041, 0xc0392b, 0xdadad4),
    shoeGeometry(0.108, 0.25, 0.135, 0.041, 0x6b4a32, 0x2a2422),
  ];
}
