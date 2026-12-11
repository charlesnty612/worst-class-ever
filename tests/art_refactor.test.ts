import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createProjectileKit } from '../src/renderer/effects';
import { Batch, box, curtainPanel, worldUV } from '../src/renderer/staticGeo';
import { tinted } from '../src/renderer/figureGeometry';
import type { ProjectileType } from '../src/types/game';

const TYPES: ProjectileType[] = ['chalk', 'eraser', 'paper_plane', 'smoke_grenade', 'flashbang', 'sleep_dart', 'note'];

const kit = createProjectileKit();

/** 某一端（+Y 或 -Y）那 5% 高度里的最大水平半径。 */
function endRadius(g: THREE.BufferGeometry, top: boolean): number {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const y = top ? b.max.y : b.min.y;
  const band = (b.max.y - b.min.y) * 0.05;
  const pos = g.attributes.position;
  let r = 0;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getY(i) - y) <= band) r = Math.max(r, Math.hypot(pos.getX(i), pos.getZ(i)));
  }
  return r;
}

describe('抛射物模型（美术重构）', () => {
  it('七种道具各有一套带顶点色的专属几何，属性集一致', () => {
    for (const t of TYPES) {
      const g = kit.geometries[t];
      expect(g.attributes.position.count).toBeGreaterThan(0);
      expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position', 'uv']);
      expect(g.attributes.color.count).toBe(g.attributes.position.count);
    }
  });

  it('外形沿用单位尺寸约定：最长边 2~5、中心在原点附近（SceneRenderer 再乘各自的缩放）', () => {
    for (const t of TYPES) {
      const g = kit.geometries[t];
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const size = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
      expect(Math.max(...size)).toBeGreaterThanOrEqual(1.9);
      expect(Math.max(...size)).toBeLessThanOrEqual(5);
      expect(Math.abs(b.max.x + b.min.x)).toBeLessThan(1.3);
      expect(Math.abs(b.max.y + b.min.y)).toBeLessThan(0.3);
      expect(Math.abs(b.max.z + b.min.z)).toBeLessThan(0.3);
    }
  });

  it('纸飞机机头、麻醉针针尖朝 +Y（SceneRenderer 用同一个四元数对齐速度方向）', () => {
    const plane = kit.geometries.paper_plane;
    expect(endRadius(plane, true)).toBeLessThan(0.12);
    expect(endRadius(plane, false)).toBeGreaterThan(0.9);
    const dart = kit.geometries.sleep_dart;
    expect(endRadius(dart, true)).toBeLessThan(0.06);
    expect(endRadius(dart, false)).toBeGreaterThan(0.4);
  });

  it('只有闪光弹的顶点色推到 HDR（>1），交给泛光晕开；其余都在 0~1', () => {
    for (const t of TYPES) {
      const c = kit.geometries[t].attributes.color;
      let max = 0;
      for (let i = 0; i < c.count; i++) max = Math.max(max, c.getX(i), c.getY(i), c.getZ(i));
      if (t === 'flashbang') expect(max).toBeGreaterThan(1.5);
      else expect(max).toBeLessThanOrEqual(1);
    }
  });

  it('闪光弹用不受光材质，其余受光并开顶点色；纸飞机双面渲染', () => {
    expect(kit.materials.flashbang).toBeInstanceOf(THREE.MeshBasicMaterial);
    for (const t of TYPES) {
      if (t === 'flashbang') continue;
      const m = kit.materials[t] as THREE.MeshStandardMaterial;
      expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(m.vertexColors).toBe(true);
      // 场景环境贴图强度只有 0.32（SceneRenderer），金属度再高在背光面会发黑；道具统一压在 0.25 以内
      expect(m.metalness).toBeLessThanOrEqual(0.25);
    }
    expect((kit.materials.paper_plane as THREE.MeshStandardMaterial).side).toBe(THREE.DoubleSide);
  });

  it('释放不抛', () => {
    expect(() => kit.dispose()).not.toThrow();
  });
});

describe('静态几何工具（美术重构）', () => {
  it('worldUV 按世界坐标平铺：顶面 u=x/tile、v=z/tile', () => {
    const g = worldUV(box(2, 3, 4, 10, 1.5, 6), 2);
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = g.attributes.uv;
    let checked = 0;
    for (let i = 0; i < pos.count; i++) {
      if (nor.getY(i) < 0.9) continue;
      expect(uv.getX(i)).toBeCloseTo(pos.getX(i) / 2, 6);
      expect(uv.getY(i)).toBeCloseTo(pos.getZ(i) / 2, 6);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('Batch：同一 key 的几何合并成一个 Mesh，顶点数等于各部分之和', () => {
    const group = new THREE.Group();
    const owned: Array<{ dispose(): void }> = [];
    const mat = new THREE.MeshStandardMaterial();
    const batch = new Batch();
    const a = tinted(box(1, 1, 1, 0, 0, 0), 0xff0000);
    const b = tinted(box(1, 1, 1, 3, 0, 0), 0x00ff00);
    batch.add('paint', mat, a, { cast: true });
    batch.add('paint', mat, b);
    batch.build(group, owned);
    expect(group.children).toHaveLength(1);
    const mesh = group.children[0] as THREE.Mesh;
    expect(mesh.name).toBe('paint');
    expect(mesh.castShadow).toBe(true);
    expect(mesh.geometry.attributes.position.count).toBe(a.attributes.position.count + b.attributes.position.count);
    expect(owned).toHaveLength(1);
  });

  it('Batch：同一 key 里混了带顶点色和不带顶点色的几何会报错，而不是静默丢件', () => {
    const batch = new Batch();
    const mat = new THREE.MeshStandardMaterial();
    batch.add('paint', mat, tinted(box(1, 1, 1, 0, 0, 0), 0xff0000));
    batch.add('paint', mat, box(1, 1, 1, 3, 0, 0));
    expect(() => batch.build(new THREE.Group(), [])).toThrow(/静态几何合并失败/);
  });

  it('窗帘薄片：褶深不超过设定值，且朝指定一侧鼓出', () => {
    const g = curtainPanel(1, 2, 0.06, 4, 5, 1, 3, -1);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.x - b.min.x).toBeLessThanOrEqual(0.06 + 1e-6);
    // facing = -1：朝 -x 鼓出，整片都在墙面的 -x 一侧；褶是按 6 段 / 褶采样的，采样点不一定正好落在褶峰上
    expect(b.max.x).toBeLessThanOrEqual(5 + 1e-6);
    expect(b.min.x).toBeLessThan(5 - 0.05);
    const flipped = curtainPanel(1, 2, 0.06, 4, 5, 1, 3, 1);
    flipped.computeBoundingBox();
    expect(flipped.boundingBox!.min.x).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(flipped.boundingBox!.max.x).toBeGreaterThan(5 + 0.05);
    expect(b.max.z - b.min.z).toBeCloseTo(1, 6);
  });
});
