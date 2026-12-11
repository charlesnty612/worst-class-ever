import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CurtainSway, DustMotes } from '../src/renderer/ambient';
import { ceilingMaterial } from '../src/renderer/ClassroomBuilder';
import { coatParts, RUG } from '../src/renderer/OfficeBuilder';
import { FURNITURE, SUN_DIR } from '../src/renderer/palette';
import { clockParts, curtainPanel, withSway } from '../src/renderer/staticGeo';

/**
 * 第二轮美术（2026-12-12）的回归测试：家具明度分层、窗帘轻摆、光柱浮尘、衣帽钩外套、
 * 挂钟、吊顶材质、太阳方向、地毯厚度。
 * 只断言几何 / 材质 / 常量，不碰碰撞盒与引擎数值（D62：这一轮只改视觉）。
 * 要画布的纹理（灯盘光晕、浮尘贴图、流动红旗、地毯回纹）node 里跑不了，靠截图复核。
 */

function bbox(g: THREE.BufferGeometry): THREE.Box3 {
  g.computeBoundingBox();
  return g.boundingBox!;
}

/** sRGB 十六进制 → 相对亮度（先按 sRGB 曲线线性化，再按 Rec.709 权重加权）。 */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('家具明度分层（第二轮美术）', () => {
  it('地板 > 课桌 > 椅子：三层相对亮度拉开', () => {
    for (const hex of [FURNITURE.floor, FURNITURE.deskTop, FURNITURE.chair]) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    }
    const floor = luminance(FURNITURE.floor);
    const desk = luminance(FURNITURE.deskTop);
    const chair = luminance(FURNITURE.chair);
    // 现值约 0.456 / 0.385 / 0.083：地板 / 课桌 = 1.18，课桌 / 椅子 = 4.66
    expect(floor).toBeGreaterThan(desk);
    expect(desk).toBeGreaterThan(chair);
    expect(floor / desk).toBeGreaterThanOrEqual(1.12);
    expect(desk / chair).toBeGreaterThanOrEqual(2.5);
  });
});

/** 与教室窗帘同尺寸：宽 0.36、高 1.52、3 个褶、6 段竖向分段；杆在 y = top。 */
const CURTAIN = { w: 0.36, h: 1.52, depth: 0.055, folds: 3, rows: 6, top: 2.6 };

function makeCurtain(rows = CURTAIN.rows): THREE.BufferGeometry {
  return withSway(
    curtainPanel(CURTAIN.w, CURTAIN.h, CURTAIN.depth, CURTAIN.folds, 10.2, CURTAIN.top - CURTAIN.h / 2, 4.9, -1, rows),
    CURTAIN.top,
    CURTAIN.h,
  );
}

describe('窗帘轻摆（第二轮美术）', () => {
  it('rows 决定竖向分段：顶点数 = (褶数 × 6 + 1) × (rows + 1)', () => {
    for (const rows of [1, 2, 6]) {
      const g = curtainPanel(CURTAIN.w, CURTAIN.h, CURTAIN.depth, CURTAIN.folds, 0, 0, 0, -1, rows);
      expect(g.attributes.position.count).toBe((CURTAIN.folds * 6 + 1) * (rows + 1));
    }
  });

  it('withSway：杆处权重 0、下摆权重 1，中间按高度线性', () => {
    const g = makeCurtain();
    const pos = g.attributes.position;
    const sway = g.attributes.sway;
    expect(sway.count).toBe(pos.count);
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const w = sway.getX(i);
      min = Math.min(min, w);
      max = Math.max(max, w);
      expect(w).toBeCloseTo(Math.min(1, Math.max(0, (CURTAIN.top - pos.getY(i)) / CURTAIN.h)), 6);
    }
    expect(min).toBeLessThan(1e-6);
    expect(max).toBeGreaterThan(1 - 1e-6);
  });

  it('两个时刻下摆都朝 -x 摆出 1mm 以上、杆处不动、位移不超过幅度 × 1.16', () => {
    const g = makeCurtain();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const base = new Float32Array(pos.array as Float32Array);
    const weight = g.attributes.sway as THREE.BufferAttribute;
    const AMP = 0.02;
    const sway = new CurtainSway(g, AMP);
    const hemAt: number[][] = [];
    for (const t of [12.5, 13.3]) {
      sway.update(t);
      const hem: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const dx = pos.getX(i) - base[i * 3];
        const w = weight.getX(i);
        if (w < 1e-6) {
          expect(Math.abs(dx)).toBeLessThan(1e-9); // 杆处不动
        } else {
          expect(dx).toBeLessThan(0); // 只朝房间（-x）推，不会推进窗框
          expect(-dx).toBeLessThanOrEqual(AMP * 1.16);
          if (w > 0.999) {
            expect(-dx).toBeGreaterThan(1e-3);
            hem.push(pos.getX(i));
          }
        }
        expect(pos.getY(i)).toBe(base[i * 3 + 1]);
        expect(pos.getZ(i)).toBe(base[i * 3 + 2]);
      }
      hemAt.push(hem);
    }
    // 两帧形状不同（截图里 t = 12.5 / 13.3 的窗帘位置不一样）
    expect(hemAt[0]).toHaveLength(CURTAIN.folds * 6 + 1);
    const moved = hemAt[0].map((x, i) => Math.abs(x - hemAt[1][i]));
    expect(Math.max(...moved)).toBeGreaterThan(1e-3);
  });

  it('几何没有 sway 权重时直接抛错，而不是静默不动', () => {
    const plain = curtainPanel(CURTAIN.w, CURTAIN.h, CURTAIN.depth, CURTAIN.folds, 0, 0, 0, -1, CURTAIN.rows);
    expect(() => new CurtainSway(plain)).toThrow(/sway/);
  });
});

/** 与教室窗同参数的一扇窗光柱（窗面在 x = 10.21、z = 4.9，26 粒）。 */
const SHAFT = {
  x: 10.21,
  z: 4.9,
  y0: 0.98,
  height: 1.35,
  width: 1.8,
  count: 26,
  sunDx: SUN_DIR.dx,
  sunDz: SUN_DIR.dz,
};

/**
 * 断言全部粒子都在「窗面 → 沿太阳方向落到地面」的光柱棱柱里。
 * 放宽 5cm：粒子落地前被抬高了 3cm（y - drop + 0.03 * t），正好落在窗框上沿时略高出光柱。
 */
function expectInShaft(dust: DustMotes, spec: typeof SHAFT): void {
  const pos = dust.points.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    expect(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)).toBe(true);
    expect(py).toBeGreaterThanOrEqual(0); // 不钻地
    expect(px).toBeLessThanOrEqual(spec.x + 1e-6); // 不退到窗框外侧
    // 沿太阳方向回推到窗面：下降 s 米，x 减少 sunDx * s、z 增加 sunDz * s
    const s = (spec.x - px) / spec.sunDx;
    const wy = py + s;
    const wz = pz - spec.sunDz * s;
    expect(wy).toBeGreaterThanOrEqual(spec.y0 - 0.05);
    expect(wy).toBeLessThanOrEqual(spec.y0 + spec.height + 0.05);
    expect(wz).toBeGreaterThanOrEqual(spec.z - spec.width / 2 - 0.05);
    expect(wz).toBeLessThanOrEqual(spec.z + spec.width / 2 + 0.05);
  }
}

describe('光柱浮尘（第二轮美术）', () => {
  it('粒子数等于各扇窗 count 之和，且不做视锥裁剪（粒子每帧都在动，包围球会过期）', () => {
    const dust = new DustMotes([SHAFT, { ...SHAFT, z: 7.8, count: 10 }], new THREE.Texture());
    expect(dust.count).toBe(36);
    expect(dust.points.geometry.attributes.position.count).toBe(36);
    expect(dust.points.geometry.attributes.color.count).toBe(36);
    expect(dust.points.frustumCulled).toBe(false);
    dust.dispose();
  });

  it('任意时刻全部粒子都在光柱棱柱里，且铺满整条光柱（贴近地面、靠近窗口的都有）', () => {
    const dust = new DustMotes([SHAFT], new THREE.Texture());
    const pos = dust.points.geometry.attributes.position as THREE.BufferAttribute;
    let lowest = Infinity;
    let highest = -Infinity;
    for (const t of [0, 1.3, 57.9, 311.7, -123.4]) {
      dust.update(t);
      expectInShaft(dust, SHAFT);
      for (let i = 0; i < pos.count; i++) {
        lowest = Math.min(lowest, pos.getY(i));
        highest = Math.max(highest, pos.getY(i));
      }
    }
    expect(lowest).toBeLessThan(0.5);
    expect(highest).toBeGreaterThan(SHAFT.y0 + SHAFT.height * 0.5);
    dust.dispose();
  });

  it('时间推进后每个粒子都移动了（update 不是空操作）', () => {
    const dust = new DustMotes([SHAFT], new THREE.Texture());
    const pos = dust.points.geometry.attributes.position as THREE.BufferAttribute;
    const before = new Float32Array(pos.array as Float32Array);
    dust.update(1.3);
    const after = pos.array as Float32Array;
    for (let i = 0; i < before.length; i += 3) {
      const moved = Math.hypot(after[i] - before[i], after[i + 1] - before[i + 1], after[i + 2] - before[i + 2]);
      expect(moved).toBeGreaterThan(1e-3);
    }
    dust.dispose();
  });

  it('负时间不产生 NaN（时间先取正再取模，否则开方得到 NaN）', () => {
    const dust = new DustMotes([SHAFT], new THREE.Texture());
    dust.update(-123.4);
    const col = dust.points.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      expect(Number.isFinite(col.getX(i))).toBe(true);
      expect(col.getX(i)).toBeGreaterThanOrEqual(0);
    }
    dust.dispose();
  });
});

describe('衣帽钩外套（第二轮美术）', () => {
  const WALL_Z = 15.0;
  const X0 = 0.2;
  const TOP = 1.75;
  const LEN = 0.82;
  const parts = (): THREE.BufferGeometry[] => coatParts(X0, TOP, WALL_Z, LEN, 0x34465a, 0xa67c52);

  it('按外套轮廓拆件：部件数 ≥ 12（上一版是 1~2 片圆角板，看着像毛巾）', () => {
    const list = parts();
    expect(list.length).toBeGreaterThanOrEqual(12);
    const colors = new Set<string>();
    for (const g of list) {
      const c = g.attributes.color;
      colors.add(c.getX(0).toFixed(3) + ',' + c.getY(0).toFixed(3) + ',' + c.getZ(0).toFixed(3));
    }
    expect(colors.size).toBeGreaterThanOrEqual(3); // 衣身、镶边、纽扣
  });

  it('全部贴在墙的 -z 一侧，凸出墙面 0~0.2m（D62 贴墙件上限）', () => {
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const g of parts()) {
      const b = bbox(g);
      minZ = Math.min(minZ, b.min.z);
      maxZ = Math.max(maxZ, b.max.z);
    }
    expect(maxZ).toBeLessThan(WALL_Z); // 不穿墙
    expect(WALL_Z - minZ).toBeGreaterThan(0.03); // 确实有厚度
    expect(WALL_Z - minZ).toBeLessThanOrEqual(0.2);
  });

  it('关于领口中心左右对称，两只袖子都在（整件比躯干宽）', () => {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const g of parts()) {
      const b = bbox(g);
      minX = Math.min(minX, b.min.x);
      maxX = Math.max(maxX, b.max.x);
    }
    expect((minX + maxX) / 2).toBeCloseTo(X0, 6);
    expect(maxX - minX).toBeGreaterThan(0.4);
  });
});

describe('挂钟（第二轮美术）', () => {
  const X = 5.1;
  const Y = 2.5;
  const Z = 3;

  it('16 个部件：表壳 + 表盘 + 12 刻度 + 时针 + 分针，全部朝 dir 一侧', () => {
    for (const dir of [1, -1] as const) {
      const list = clockParts(X, Y, Z, dir);
      expect(list).toHaveLength(16);
      list.forEach((g, i) => {
        const b = bbox(g);
        // near / far：部件在 dir 一侧最靠后 / 最靠前的位置（相对墙面 z）
        const near = dir === 1 ? b.min.z - Z : Z - b.max.z;
        const far = dir === 1 ? b.max.z - Z : Z - b.min.z;
        if (i === 0) {
          // 表壳骑在墙面上：前后各 2cm
          expect(near).toBeCloseTo(-0.02, 6);
          expect(far).toBeCloseTo(0.02, 6);
        } else {
          expect((near + far) / 2).toBeGreaterThan(0); // 中心在 dir 一侧
          if (i >= 2) expect(near).toBeGreaterThanOrEqual(0.02); // 刻度 / 指针整体在表壳正面之外
          expect(far).toBeLessThanOrEqual(0.04); // 整只钟凸出 ≤ 4cm
        }
      });
    }
  });

  it('12 个刻度排成一圈（半径 0.15），时针 / 分针从表盘中心伸出去', () => {
    const list = clockParts(X, Y, Z, 1);
    const caseBox = bbox(list[0]);
    expect(caseBox.max.x - caseBox.min.x).toBeCloseTo(0.4, 6);
    const radius = (g: THREE.BufferGeometry): number => {
      const b = bbox(g);
      return Math.hypot((b.min.x + b.max.x) / 2 - X, (b.min.y + b.max.y) / 2 - Y);
    };
    for (let i = 2; i < 14; i++) expect(radius(list[i])).toBeCloseTo(0.15, 4);
    expect(radius(list[14])).toBeLessThan(0.07);
    expect(radius(list[15])).toBeLessThan(0.07);
  });
});

describe('吊顶材质（第二轮美术）', () => {
  it('不受光：教室补光离天花板只有 0.3m、黑板灯 0.15m，受光材质会烧出下面没有灯具的白斑', () => {
    const tex = new THREE.Texture();
    const m = ceilingMaterial(tex);
    expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(m.map).toBe(tex);
  });
});

describe('太阳方向（第二轮美术）', () => {
  it('z 分量必须是 0：否则 ±z 立面成了掠射受光，阴影贴图必然出横条纹', () => {
    expect(SUN_DIR.dz).toBe(0);
    expect(SUN_DIR.dx).toBeGreaterThan(0);
  });
});

describe('办公室地毯（第二轮美术）', () => {
  it('贴地薄片：厚度 ≤ 2cm，不进碰撞', () => {
    expect(RUG.h).toBeGreaterThan(0);
    expect(RUG.h).toBeLessThanOrEqual(0.02);
  });
});
