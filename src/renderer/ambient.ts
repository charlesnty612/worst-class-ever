import * as THREE from 'three';

/**
 * 环境动态（2026-12-12 第二轮美术）：窗帘轻摆 + 光柱浮尘。
 *
 * 两者都在 CPU 上逐顶点 / 逐粒子更新（每帧一千多个顶点、一百多个粒子），不写进着色器：
 * 摆幅只有 1~2cm，法线不跟着变肉眼看不出来；换来的是 node 环境里能直接对几何做断言。
 * 浮尘只在「窗 → 地面」的光柱棱柱里运动，纯视觉，不进任何碰撞。
 */

const TWO_PI = Math.PI * 2;

/** 确定性伪随机：同一扇窗每次生成的浮尘分布一致。 */
function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 窗帘轻摆：按几何上的 `sway` 权重（杆处 0、下摆 1）把布面沿 -x（朝房间）来回推。
 * 只朝房间一侧推（0.65 ± 0.35 的偏置），不会把布面推进窗框或墙里。
 */
export class CurtainSway {
  private readonly pos: THREE.BufferAttribute;
  private readonly base: Float32Array;
  private readonly weight: Float32Array;

  constructor(geometry: THREE.BufferGeometry, private readonly amplitude = 0.014) {
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const sway = geometry.attributes.sway;
    if (!sway) throw new Error('CurtainSway 需要带 sway 权重的几何');
    this.pos = pos;
    this.base = new Float32Array(pos.array as Float32Array);
    this.weight = new Float32Array(sway.array as Float32Array);
    pos.setUsage(THREE.DynamicDrawUsage);
  }

  update(timeSec: number): void {
    const out = this.pos.array as Float32Array;
    const base = this.base;
    const w = this.weight;
    const gust = 0.75 + 0.25 * Math.sin(timeSec * 0.37);
    for (let i = 0; i < w.length; i++) {
      const k = w[i];
      if (k <= 0) {
        out[i * 3] = base[i * 3];
        continue;
      }
      const y = base[i * 3 + 1];
      const z = base[i * 3 + 2];
      const wave = Math.sin(timeSec * 1.15 + z * 5.2 + y * 1.7) + 0.45 * Math.sin(timeSec * 2.3 + z * 11);
      out[i * 3] = base[i * 3] - this.amplitude * k * gust * (0.65 + 0.35 * wave);
    }
    this.pos.needsUpdate = true;
  }
}

/** 一扇窗的光柱：窗面在 x（光从 +x 进来），粒子沿太阳方向落到地面。 */
export interface DustSpec {
  x: number;
  z: number;
  y0: number;
  height: number;
  width: number;
  count: number;
  /** 太阳方向：光线每下降 1m 向 -x 走 sunDx、向 +z 走 sunDz（与 DirectionalLight 一致） */
  sunDx: number;
  sunDz: number;
}

const PER_PARTICLE = 6;

/**
 * 光柱浮尘：每个粒子从窗面上的一点出发，沿太阳方向慢慢落向地面，落地后回到窗口再来。
 * 加色混合，亮度直接写进顶点色（两端淡入淡出 + 闪烁）。
 */
export class DustMotes {
  readonly points: THREE.Points;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.PointsMaterial;
  /** 每个粒子 6 个数：窗序号、u、v、t0、速度、相位 */
  private readonly seeds: Float32Array;

  constructor(
    private readonly specs: readonly DustSpec[],
    texture: THREE.Texture,
  ) {
    const total = specs.reduce((n, s) => n + s.count, 0);
    this.seeds = new Float32Array(total * PER_PARTICLE);
    const r = seeded(20261212);
    let p = 0;
    specs.forEach((s, k) => {
      for (let i = 0; i < s.count; i++, p += PER_PARTICLE) {
        this.seeds[p] = k;
        this.seeds[p + 1] = 0.04 + r() * 0.92;
        this.seeds[p + 2] = 0.04 + r() * 0.92;
        this.seeds[p + 3] = r();
        this.seeds[p + 4] = 0.012 + r() * 0.02;
        this.seeds[p + 5] = r() * TWO_PI;
      }
    });
    const pos = new THREE.BufferAttribute(new Float32Array(total * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    const col = new THREE.BufferAttribute(new Float32Array(total * 3), 3);
    col.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', pos);
    this.geometry.setAttribute('color', col);
    this.material = new THREE.PointsMaterial({
      size: 0.022,
      sizeAttenuation: true,
      map: texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'dust';
    // 粒子每帧都在动，包围球会过期：直接不做视锥裁剪（整间教室也就一百多个点）
    this.points.frustumCulled = false;
    this.update(0);
  }

  /** 粒子总数。 */
  get count(): number {
    return this.seeds.length / PER_PARTICLE;
  }

  update(timeSec: number): void {
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.geometry.attributes.color as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const ca = col.array as Float32Array;
    const s = this.seeds;
    for (let i = 0, p = 0; p < s.length; i++, p += PER_PARTICLE) {
      const spec = this.specs[s[p]];
      // 时间取正（负时间会让取模出负数，开方得到 NaN）
      const t = (((s[p + 3] + s[p + 4] * timeSec) % 1) + 1) % 1;
      const u = Math.min(0.98, Math.max(0.02, s[p + 1] + 0.03 * Math.sin(timeSec * 0.31 + s[p + 5])));
      const v = Math.min(0.98, Math.max(0.02, s[p + 2] + 0.03 * Math.sin(timeSec * 0.27 + s[p + 5] * 1.7)));
      const y = spec.y0 + v * spec.height;
      const drop = y * t;
      pa[i * 3] = spec.x - spec.sunDx * drop;
      pa[i * 3 + 1] = y - drop + 0.03 * t;
      pa[i * 3 + 2] = spec.z + (u - 0.5) * (spec.width - 0.16) + spec.sunDz * drop;
      const fade = Math.sin(Math.PI * t);
      const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 1.3 + s[p + 5] * 3.1);
      const b = Math.sqrt(fade) * twinkle;
      ca[i * 3] = b;
      ca[i * 3 + 1] = b * 0.95;
      ca[i * 3 + 2] = b * 0.8;
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
