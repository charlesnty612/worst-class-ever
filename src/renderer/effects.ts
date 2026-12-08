import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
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

/** 纸飞机：机头朝 +Y，两片机翼 + 一片龙骨，双面渲染。 */
function paperPlaneGeometry(): THREE.BufferGeometry {
  const nose = [0, 1, 0];
  const left = [-0.9, -1, 0.15];
  const right = [0.9, -1, 0.15];
  const top = [0, -1, 0];
  const keel = [0, -1, -0.28];
  const tris = [nose, left, top, nose, top, right, nose, keel, top];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  return geo;
}

export interface ProjectileKit {
  geometries: Record<ProjectileType, THREE.BufferGeometry>;
  materials: Record<ProjectileType, THREE.Material>;
  dispose(): void;
}

/**
 * 抛射物几何与材质：每种道具一个专属形状（不再全是小球）。
 * **所有几何的「前进方向」都是 +Y**，这样 SceneRenderer 可以用同一个四元数对齐速度方向。
 */
export function createProjectileKit(): ProjectileKit {
  const geometries: Record<ProjectileType, THREE.BufferGeometry> = {
    chalk: new THREE.CylinderGeometry(0.5, 0.5, 4, 8),
    eraser: new RoundedBoxGeometry(2.2, 1, 1.2, 2, 0.18),
    paper_plane: paperPlaneGeometry(),
    smoke_grenade: new THREE.SphereGeometry(1, 14, 10),
    flashbang: new THREE.SphereGeometry(1, 14, 10),
    sleep_dart: new THREE.CylinderGeometry(0.22, 0.22, 5, 6),
    note: new RoundedBoxGeometry(1.6, 2.4, 0.2, 2, 0.05),
  };
  const std = (color: number, roughness = 0.6): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, roughness });
  const materials: Record<ProjectileType, THREE.Material> = {
    chalk: std(0xffffff, 0.9),
    eraser: std(0x4a6fa5, 0.85),
    paper_plane: new THREE.MeshStandardMaterial({ color: 0xf7f7f2, roughness: 0.8, side: THREE.DoubleSide }),
    smoke_grenade: std(0x9aa0a6, 0.5),
    // 闪光弹自发光 > 1，后处理泛光会把它晕开
    flashbang: new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xffc830,
      emissiveIntensity: 3,
      roughness: 0.4,
    }),
    sleep_dart: std(0x7ee081, 0.5),
    note: std(0xfffbe8, 0.85),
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