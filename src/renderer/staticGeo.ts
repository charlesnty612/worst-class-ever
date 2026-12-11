import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 静态场景几何工具（2026-12-11 美术重构）。
 *
 * 约定：所有几何都**直接建在世界坐标里**（先 translate 再合并），
 * 这样一批装饰件可以按材质合并成极少的 draw call，也方便按世界坐标重算 UV。
 */

/** 按世界坐标重算 UV（按面法线的主轴选投影面）：同一张平铺贴图可以贴在任意尺寸的盒子上。 */
export function worldUV(geo: THREE.BufferGeometry, tile = 1): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !nor || !uv) throw new Error('worldUV 需要带 position / normal / uv 的几何');
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else if (nx >= nz) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
  return geo;
}

/** 世界坐标里的方盒。 */
export function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** 世界坐标里的圆角盒（seg 越大越圆，默认 2 段足够家具倒角）。 */
export function rbox(
  w: number,
  h: number,
  d: number,
  r: number,
  x: number,
  y: number,
  z: number,
  seg = 2,
): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, r).translate(x, y, z);
}

/** 世界坐标里的竖直圆柱（默认轴朝 +y）。 */
export function cyl(
  rTop: number,
  rBottom: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rTop, rBottom, h, seg).translate(x, y, z);
}

/** 沿 z 轴的圆柱（横档、窗帘杆、门把手）。 */
export function cylZ(
  r: number,
  len: number,
  seg: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
}

/** 沿 x 轴的圆柱。 */
export function cylX(
  r: number,
  len: number,
  seg: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z);
}

/**
 * 竖褶窗帘：一张带正弦起伏的竖直薄片，褶深 depth、褶数 folds。
 * facing = 1 时朝 +x（走廊外墙），-1 时朝 -x（教室外墙）；宽度方向沿 z。
 */
export function curtainPanel(
  w: number,
  h: number,
  depth: number,
  folds: number,
  x: number,
  y: number,
  z: number,
  facing: 1 | -1,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, folds * 6, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / w + 0.5;
    pos.setZ(i, (Math.sin(u * Math.PI * 2 * folds) * 0.5 + 0.5) * depth);
  }
  g.computeVertexNormals();
  g.rotateY(facing === 1 ? Math.PI / 2 : -Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/**
 * 静态件合批：按 key 把几何攒起来，最后每种材质合并成一个 Mesh。
 * 合并要求属性集一致 —— 同一个 key 里要么全是 `tinted()` 过的（带 color），要么全不带。
 */
export class Batch {
  private readonly buckets = new Map<
    string,
    { parts: THREE.BufferGeometry[]; material: THREE.Material; cast: boolean; receive: boolean }
  >();

  add(
    key: string,
    material: THREE.Material,
    geo: THREE.BufferGeometry,
    opts: { cast?: boolean; receive?: boolean } = {},
  ): void {
    let b = this.buckets.get(key);
    if (!b) {
      b = { parts: [], material, cast: opts.cast ?? false, receive: opts.receive ?? true };
      this.buckets.set(key, b);
    }
    b.parts.push(geo);
  }

  /** 合并并挂到 group 上；合并出的几何登记进 owned 以便释放。 */
  build(group: THREE.Group, owned: Array<{ dispose(): void }>): void {
    for (const [key, b] of this.buckets) {
      const list = b.parts.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = mergeGeometries(list, false);
      if (!merged) throw new Error('静态几何合并失败：' + key);
      const mesh = new THREE.Mesh(merged, b.material);
      mesh.name = key;
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.receive;
      group.add(mesh);
      owned.push(merged);
    }
    this.buckets.clear();
  }
}
