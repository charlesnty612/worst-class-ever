import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ProjectileType, SmokeZone } from '../types/game';
import { smokePuffTexture } from './textures';

/** 每个烟雾区用多少个烟团。 */
const PUFFS_PER_ZONE = 10;

/** 整数 -> [0,1) 的确定性哈希：烟团布局每次进教室都一样，不会闪。 */
function hash01(seed: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface SmokePuffs {
  update(smokes: readonly SmokeZone[], timeSec: number): void;
  dispose(): void;
}

/**
 * 烟雾弹表现：每个烟雾区 10 个软边 Sprite 缓慢绕中心漂移。
 *
 * **纯表现**——遮挡判定在 core 里（`CctvSystem` / AI 视线），这里只负责「看起来像一团粉笔灰」。
 * 旧的单个半透明白球硬边、糊满整屏，已经废弃。
 */
export function createSmokePuffs(scene: THREE.Scene, zoneCount: number): SmokePuffs {
  const tex = smokePuffTexture();
  const sprites: THREE.Sprite[] = [];
  const mats: THREE.SpriteMaterial[] = [];
  for (let i = 0; i < zoneCount * PUFFS_PER_ZONE; i++) {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      color: 0xf4f2ee,
    });
    const s = new THREE.Sprite(mat);
    s.visible = false;
    s.renderOrder = 5;
    scene.add(s);
    sprites.push(s);
    mats.push(mat);
  }
  /** 每个区第一次出现的时间，用来算淡入；不活动时置 -1。 */
  const startedAt: number[] = new Array<number>(zoneCount).fill(-1);

  return {
    update(smokes, timeSec) {
      for (let z = 0; z < zoneCount; z++) {
        const zone = smokes[z];
        const active = zone !== undefined && zone.remainingTime > 0;
        if (active && startedAt[z] < 0) startedAt[z] = timeSec;
        if (!active) startedAt[z] = -1;
        const age = active ? timeSec - startedAt[z] : 0;
        // 0.35s 淡入；最后 1.2s 淡出
        const fade = active ? Math.min(1, age / 0.35) * Math.min(1, zone.remainingTime / 1.2) : 0;

        for (let k = 0; k < PUFFS_PER_ZONE; k++) {
          const idx = z * PUFFS_PER_ZONE + k;
          const s = sprites[idx];
          const mat = mats[idx];
          if (!active || fade <= 0.001) {
            s.visible = false;
            continue;
          }
          const seed = z * 131 + k * 17 + 3;
          const a = hash01(seed) * Math.PI * 2;
          const d = hash01(seed + 1) * zone.radius * 0.62;
          const h = 0.35 + hash01(seed + 2) * 1.5;
          const drift = timeSec * (0.12 + hash01(seed + 3) * 0.14);
          const bob = Math.sin(timeSec * (0.7 + hash01(seed + 4) * 0.6) + seed) * 0.08;
          s.position.set(
            zone.position.x + Math.cos(a + drift) * d,
            zone.position.y + h + bob,
            zone.position.z + Math.sin(a + drift) * d,
          );
          const scale = zone.radius * (0.85 + hash01(seed + 5) * 0.75);
          s.scale.set(scale, scale, 1);
          mat.rotation = timeSec * (hash01(seed + 6) - 0.5) * 0.5;
          mat.opacity = fade * (0.55 + hash01(seed + 7) * 0.35);
          s.visible = true;
        }
      }
    },
    dispose() {
      for (const s of sprites) scene.remove(s);
      for (const m of mats) m.dispose();
      tex.dispose();
    },
  };
}

// ---------------------------------------------------------------- 抛射物

type P3 = [number, number, number];

/** 刷顶点色；k > 1 时把颜色推到 HDR（配合后处理泛光，只有不受光的材质用）。 */
function paint(geo: THREE.BufferGeometry, hex: number, k = 1): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r * k;
    arr[i * 3 + 1] = c.g * k;
    arr[i * 3 + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** 合并前统一属性：全部转非索引，补齐 normal / uv / color，丢掉其余属性（否则 mergeGeometries 会返回 null）。 */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.attributes.normal) out.computeVertexNormals();
    const n = out.attributes.position.count;
    if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!out.attributes.color) out.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    for (const name of Object.keys(out.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') out.deleteAttribute(name);
    }
    return out;
  });
  const merged = mergeGeometries(list, false);
  if (!merged) throw new Error('抛射物几何合并失败');
  return merged;
}

/** 沿 Y 轴的圆柱 / 圆台（rTop 在 +Y 端），刷色后返回。 */
function cylY(rTop: number, rBottom: number, h: number, y: number, hex: number, seg = 12, k = 1): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg);
  g.translate(0, y, 0);
  return paint(g, hex, k);
}

function triGeo(a: P3, b: P3, c: P3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]], 3));
  g.computeVertexNormals();
  return g;
}

/** 四边形 a-b-c-d（对角线 a-c），同色。 */
function quadGeo(a: P3, b: P3, c: P3, d: P3, hex: number): THREE.BufferGeometry {
  return mergeParts([paint(triGeo(a, b, c), hex), paint(triGeo(a, c, d), hex)]);
}

/** 粉笔：一头磨圆、一头带倒角的白粉笔。半径 0.4、全长 3.8（单位尺寸，真实大小由 SceneRenderer 的缩放决定）。 */
function chalkGeometry(): THREE.BufferGeometry {
  return mergeParts([
    cylY(0.4, 0.33, 0.12, -1.84, 0xe2ddd0, 16),
    cylY(0.4, 0.4, 3.1, -0.23, 0xf4f1e8, 16),
    cylY(0.3, 0.4, 0.52, 1.58, 0xfbfaf5, 16),
    paint(new THREE.SphereGeometry(0.3, 16, 6).scale(1, 0.37, 1).translate(0, 1.84, 0), 0xffffff),
  ]);
}

/** 板擦：木柄 + 蓝色腰带 + 毛毡 + 底下沾的粉笔灰。长边横在飞行方向上（2.2 × 1 × 1.2）。 */
function eraserGeometry(): THREE.BufferGeometry {
  const ridge = (z: number): THREE.BufferGeometry =>
    paint(new RoundedBoxGeometry(1.96, 0.08, 0.26, 1, 0.04).translate(0, 0.47, z), 0xd9a468);
  return mergeParts([
    paint(new RoundedBoxGeometry(2.14, 0.1, 1.14, 1, 0.04).translate(0, -0.45, 0), 0xd9d6cd),
    paint(new RoundedBoxGeometry(2.2, 0.46, 1.2, 2, 0.08).translate(0, -0.25, 0), 0x36404d),
    paint(new THREE.BoxGeometry(2.22, 0.08, 1.22).translate(0, 0.02, 0), 0x3f76b5),
    paint(new RoundedBoxGeometry(2.2, 0.42, 1.2, 2, 0.1).translate(0, 0.27, 0), 0xc58a4f),
    ridge(0.36),
    ridge(-0.36),
  ]);
}

/**
 * 纸飞机：机头朝 +Y。练习本纸折的镖形——中间一道折痕把机翼分成内外两片（外片上反）、
 * 底下龙骨、翼尖各立一条小翼，纸面上还留着蓝色横格线。双面渲染。
 */
function paperPlaneGeometry(): THREE.BufferGeometry {
  const FOLD = 0.45;
  const TIP = 0.95;
  const Z_FOLD = 0.05;
  const Z_TIP = 0.22;
  /** 机尾横截面上，离中线 u 处的机翼高度（折痕处折一下）。 */
  const wingZ = (u: number): number =>
    u <= FOLD ? (Z_FOLD * u) / FOLD : Z_FOLD + ((Z_TIP - Z_FOLD) * (u - FOLD)) / (TIP - FOLD);
  /** 机翼表面上的点：u 是机尾截面的横向坐标，y 是纵向位置（机头 1 → 机尾 -1），lift 抬高一点贴线条。 */
  const surf = (u: number, y: number, lift = 0): P3 => {
    const s = (1 - y) / 2;
    return [u * s, y, wingZ(u) * s + lift];
  };
  const N: P3 = [0, 1, 0];
  const T: P3 = [0, -1, 0];
  const K: P3 = [0, -1, -0.3];
  const parts: THREE.BufferGeometry[] = [];
  const LINE_W = 0.045;
  const LIFT = 0.012;
  for (const side of [1, -1]) {
    const F: P3 = [side * FOLD, -1, Z_FOLD];
    const L: P3 = [side * TIP, -1, Z_TIP];
    // 内翼（挨着中线，颜色略深）与外翼；左翼镜像后绕序反过来，保证正面朝上
    parts.push(paint(triGeo(N, side > 0 ? T : F, side > 0 ? F : T), 0xefeadd));
    parts.push(paint(triGeo(N, side > 0 ? F : L, side > 0 ? L : F), 0xf9f6ee));
    // 翼尖小翼：沿外缘折起来的一条
    const p0 = surf(side * TIP * 0.55, -0.1);
    const p1 = surf(side * TIP, -1);
    const up0: P3 = [p0[0] + side * 0.02, p0[1], p0[2] + 0.2];
    const up1: P3 = [p1[0] + side * 0.05, p1[1], p1[2] + 0.2];
    parts.push(side > 0 ? quadGeo(p0, p1, up1, up0, 0xfdfbf5) : quadGeo(up0, up1, p1, p0, 0xfdfbf5));
    // 横格线：每条在折痕处断开，贴着翼面走
    for (const y0 of [-0.2, -0.5, -0.8]) {
      const xs = [0.06, FOLD, TIP * 0.94];
      for (let i = 0; i < xs.length - 1; i++) {
        const a = surf(side * xs[i], y0 - LINE_W / 2, LIFT);
        const b = surf(side * xs[i + 1], y0 - LINE_W / 2, LIFT);
        const c = surf(side * xs[i + 1], y0 + LINE_W / 2, LIFT);
        const d = surf(side * xs[i], y0 + LINE_W / 2, LIFT);
        parts.push(side > 0 ? quadGeo(a, b, c, d, 0x8fb4dc) : quadGeo(d, c, b, a, 0x8fb4dc));
      }
    }
  }
  parts.push(paint(triGeo(N, K, T), 0xe2dccd));
  return mergeParts(parts);
}

/** 烟雾弹：橄榄灰筒身 + 黄腰带 + 引信座 + 保险握片 + 拉环。筒轴沿飞行方向。 */
function smokeGrenadeGeometry(): THREE.BufferGeometry {
  return mergeParts([
    cylY(0.8, 0.62, 0.16, -1.08, 0x596255, 18),
    cylY(0.78, 0.78, 1.8, -0.1, 0x7c8a7a, 18),
    cylY(0.82, 0.82, 0.24, -0.25, 0xe8c35a, 18),
    cylY(0.64, 0.78, 0.16, 0.88, 0x4c554a, 18),
    cylY(0.34, 0.34, 0.24, 1.08, 0x3d444b, 12),
    paint(new THREE.BoxGeometry(0.1, 1.1, 0.34).translate(0.84, 0.45, 0), 0xb9c0c4),
    paint(new THREE.TorusGeometry(0.24, 0.045, 8, 16).translate(-0.42, 1.02, 0), 0xd9c36a),
  ]);
}

/**
 * 闪光弹：发光筒身（顶点色推到 HDR，交给泛光晕开）+ 暗色箍 / 端盖 / 一圈散热槽。
 * 用不受光材质：整只都得自发光，暗部才不会被环境光冲淡。
 */
function flashbangGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    cylY(0.8, 0.8, 1.9, 0, 0xfff0a0, 18, 2.0),
    cylY(0.84, 0.84, 0.2, 0.7, 0x3a3f45, 18),
    cylY(0.84, 0.84, 0.2, -0.7, 0x3a3f45, 18),
    cylY(0.62, 0.8, 0.12, 1.01, 0x2b2e33, 18),
    cylY(0.8, 0.62, 0.12, -1.01, 0x2b2e33, 18),
    cylY(0.2, 0.2, 0.2, 1.16, 0x2b2e33, 10),
  ];
  for (let i = 0; i < 8; i++) {
    const slot = new THREE.BoxGeometry(0.16, 0.9, 0.06);
    slot.translate(0, 0, 0.79);
    slot.rotateY((i * Math.PI * 2) / 8 + Math.PI / 8);
    parts.push(paint(slot, 0x6b5a1e));
  }
  return mergeParts(parts);
}

/** 麻醉针：针尖 + 针管 + 绿色针筒（带刻度环）+ 推杆 + 三片尾翼。针尖朝 +Y。 */
function sleepDartGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    cylY(0, 0.05, 0.16, 2.42, 0xe6ebef, 8),
    cylY(0.05, 0.05, 1.3, 1.69, 0xdfe5ea, 8),
    cylY(0.2, 0.2, 0.3, 0.9, 0x2f8f4a),
    cylY(0.22, 0.22, 2.3, -0.4, 0x7ee081),
    cylY(0.42, 0.42, 0.1, -1.6, 0x2f8f4a, 16),
    cylY(0.12, 0.12, 0.5, -1.9, 0xe9eef2, 10),
  ];
  for (const y of [-0.9, -0.4, 0.1]) parts.push(cylY(0.235, 0.235, 0.06, y, 0x2f8f4a));
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.BoxGeometry(0.42, 0.7, 0.03);
    fin.translate(0.33, -2.05, 0);
    fin.rotateY((i * Math.PI * 2) / 3);
    parts.push(paint(fin, 0xff6b8a));
  }
  return mergeParts(parts);
}

/** 纸条：对折的练习本纸（中间一道折痕、两片微微翘起），带蓝色横格线和一枚红色小印章。 */
function noteGeometry(): THREE.BufferGeometry {
  const tilt = Math.atan2(0.2, 0.8);
  const len = Math.hypot(0.8, 0.2);
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const deco: THREE.BufferGeometry[] = [paint(new RoundedBoxGeometry(len, 2.4, 0.03, 1, 0.012), 0xf8f5ec)];
    for (const y of [0.8, 0.45, 0.1, -0.25, -0.6]) {
      deco.push(paint(new THREE.BoxGeometry(len * 0.78, 0.035, 0.006).translate(side * len * 0.06, y, 0.018), 0x8fb4dc));
    }
    deco.push(paint(new THREE.BoxGeometry(0.26, 0.26, 0.006).rotateZ(Math.PI / 4).translate(side * len * 0.28, -0.92, 0.018), 0xc23a2e));
    const sheet = mergeParts(deco);
    sheet.translate(side * (len / 2), 0, 0);
    sheet.rotateY(-side * tilt);
    sheet.translate(0, 0, -0.1);
    parts.push(sheet);
  }
  return mergeParts(parts);
}

export interface ProjectileKit {
  geometries: Record<ProjectileType, THREE.BufferGeometry>;
  materials: Record<ProjectileType, THREE.Material>;
  dispose(): void;
}

/**
 * 抛射物几何与材质：每种道具一套带顶点色的专属模型（不再全是单色几何体）。
 * **所有几何的「前进方向」都是 +Y**，这样 SceneRenderer 可以用同一个四元数对齐速度方向。
 * 外形尺寸沿用上一版的包围盒，飞行中的可读性不变；差别只在细节与配色。
 */
export function createProjectileKit(): ProjectileKit {
  const geometries: Record<ProjectileType, THREE.BufferGeometry> = {
    chalk: chalkGeometry(),
    eraser: eraserGeometry(),
    paper_plane: paperPlaneGeometry(),
    smoke_grenade: smokeGrenadeGeometry(),
    flashbang: flashbangGeometry(),
    sleep_dart: sleepDartGeometry(),
    note: noteGeometry(),
  };
  const lit = (roughness: number, metalness = 0): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness, metalness });
  const materials: Record<ProjectileType, THREE.Material> = {
    chalk: lit(0.92),
    eraser: lit(0.85),
    paper_plane: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }),
    smoke_grenade: lit(0.55, 0.15),
    // 闪光弹不受光：筒身顶点色已经推到 HDR，泛光会把它晕开
    flashbang: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
    sleep_dart: lit(0.4, 0.2),
    note: lit(0.88),
  };
  return {
    geometries,
    materials,
    dispose() {
      for (const g of Object.values(geometries)) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
