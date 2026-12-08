import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DESK, HEIGHTS } from '../data/maps';
import type { DeskDef } from '../types/game';
import { bookCoverTexture, contactShadowTexture, woodTexture } from './textures';

/** 书堆每本的厚度与本数：总高必须等于碰撞盒高度（bookPileTop - topY）。 */
const BOOK_H = 0.095;
const BOOK_COUNT = 3;
/** 书堆总高必须等于 book_pile 碰撞盒高度，否则视觉与碰撞不一致（躲藏判定会错）。 */
if (Math.abs(BOOK_COUNT * (BOOK_H + 0.005) - (HEIGHTS.bookPileTop - DESK.topY)) > 0.02) {
  throw new Error('书堆总高与 book_pile 碰撞盒不一致');
}
// 教材配色：饱和度压低。玩家自己的书堆离眼睛只有 20cm，太亮的颜色会糊住半个画面。
const BOOK_COLORS = [0x2f5d8a, 0xa33b32, 0x3d7a5a, 0xc07a35, 0x6b4a8f, 0x8f7a35];

/** 确定性伪随机：同一张课桌每次生成的书堆朝向一致。 */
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
 * 36 套课桌：桌面 / 桌腿 / 前挡板 / 横档 / 抽屉面板 / 书堆，全部走 InstancedMesh。
 *
 * 尺寸与位置严格对齐碰撞盒（`DESK`、`HEIGHTS.bookPileTop`），**不改变任何碰撞**：
 * 前挡板仍在 minZ 侧、panelMinY~underY；书堆仍占满 book_pile 碰撞盒。
 * 横档与抽屉面板是纯装饰件，藏在桌面下方，不进入可行走空间。
 *
 * @returns 释放几何 / 材质 / 贴图的清理函数
 */
export function buildDesks(scene: THREE.Scene, desks: readonly DeskDef[]): () => void {
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const instanced = (geo: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(own(geo), own(material), Math.max(count, 1));
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  const topH = DESK.topY - DESK.underY;
  const panelH = DESK.underY - DESK.panelMinY;
  const withBooks = desks.filter((d) => d.hasBookPile);

  const topTex = own(woodTexture('#c8a06c', '#96703f', 1, 1));
  const deskWood = new THREE.MeshStandardMaterial({ color: 0xe0d8cc, map: topTex, roughness: 0.62 });
  const panelWood = new THREE.MeshStandardMaterial({ color: 0xc79a63, roughness: 0.6 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x4d5157, roughness: 0.42, metalness: 0.55 });
  const bookMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: own(bookCoverTexture()),
    roughness: 0.78,
  });

  const tops = instanced(new RoundedBoxGeometry(DESK.width, topH, DESK.depth, 3, 0.02), deskWood, desks.length);
  const legs = instanced(new THREE.BoxGeometry(DESK.legSize, DESK.underY, DESK.legSize), metal, desks.length * 4);
  const panels = instanced(new THREE.BoxGeometry(DESK.width - 0.02, panelH, DESK.panelThickness), panelWood, desks.length);
  const rails = instanced(
    new THREE.BoxGeometry(0.025, 0.025, DESK.depth - DESK.legSize),
    metal,
    desks.length * 2,
  );
  const drawers = instanced(new RoundedBoxGeometry(DESK.width - 0.16, 0.09, 0.02, 2, 0.008), panelWood, desks.length);
  const books = instanced(
    new THREE.BoxGeometry(0.5, BOOK_H, 0.1875),
    bookMat,
    withBooks.length * BOOK_COUNT,
  );
  // 椅子：纯视觉件（maps.ts 明确「椅子为纯视觉件，不做碰撞」），学生臀部坐在座面上。
  const chairSeats = instanced(new RoundedBoxGeometry(0.4, 0.04, 0.38, 2, 0.012), panelWood, desks.length);
  const chairBacks = instanced(new RoundedBoxGeometry(0.4, 0.3, 0.035, 2, 0.012), panelWood, desks.length);
  const chairLegs = instanced(new THREE.BoxGeometry(0.035, 0.4, 0.035), metal, desks.length * 4);
  // 接地暗斑（烘焙式 AO）：纯黑软边椭圆，垫在课桌 + 椅子脚下，不投影也不受光。
  const blobMat = own(
    new THREE.MeshBasicMaterial({
      map: own(contactShadowTexture()),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const blobGeo = own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const blobs = new THREE.InstancedMesh(blobGeo, blobMat, Math.max(desks.length, 1));
  blobs.count = 0;
  blobs.renderOrder = -1;
  scene.add(blobs);
  const blobScale = new THREE.Vector3();

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  let legIdx = 0;
  let railIdx = 0;
  let bookIdx = 0;
  let chairIdx = 0;

  desks.forEach((d, i) => {
    const cx = (d.minX + d.maxX) / 2;
    const cz = (d.minZ + d.maxZ) / 2;

    pos.set(cx, DESK.underY + topH / 2, cz);
    m.compose(pos, q.identity(), one);
    tops.setMatrixAt(i, m);

    pos.set(cx, DESK.panelMinY + panelH / 2, d.minZ + DESK.panelThickness / 2);
    m.compose(pos, q.identity(), one);
    panels.setMatrixAt(i, m);

    // 抽屉面板：朝学生一侧（+z），贴在桌面下方，纯装饰
    pos.set(cx, DESK.underY - 0.05, d.maxZ - 0.012);
    m.compose(pos, q.identity(), one);
    drawers.setMatrixAt(i, m);

    const legOffsets: Array<[number, number]> = [
      [d.minX + DESK.legSize / 2, d.minZ + DESK.legSize / 2],
      [d.maxX - DESK.legSize / 2, d.minZ + DESK.legSize / 2],
      [d.minX + DESK.legSize / 2, d.maxZ - DESK.legSize / 2],
      [d.maxX - DESK.legSize / 2, d.maxZ - DESK.legSize / 2],
    ];
    for (const [lx, lz] of legOffsets) {
      pos.set(lx, DESK.underY / 2, lz);
      m.compose(pos, q.identity(), one);
      legs.setMatrixAt(legIdx++, m);
    }

    // 左右两根横档：连接前后桌腿
    for (const rx of [d.minX + DESK.legSize / 2, d.maxX - DESK.legSize / 2]) {
      pos.set(rx, 0.14, cz);
      m.compose(pos, q.identity(), one);
      rails.setMatrixAt(railIdx++, m);
    }

    if (d.hasBookPile) {
      const r = seeded(d.index + 11);
      for (let b = 0; b < BOOK_COUNT; b++) {
        const y = DESK.topY + BOOK_H / 2 + b * (BOOK_H + 0.005);
        euler.set(0, (r() - 0.5) * 0.16, 0);
        pos.set(d.minX + 0.375 + (r() - 0.5) * 0.03, y, d.minZ + 0.0625 + 0.09375 + (r() - 0.5) * 0.02);
        m.compose(pos, q.setFromEuler(euler), one);
        books.setMatrixAt(bookIdx, m);
        books.setColorAt(bookIdx, color.setHex(BOOK_COLORS[(d.index + b * 2) % BOOK_COLORS.length]));
        bookIdx++;
      }
    }

    // 接地暗斑：盖住课桌 + 椅子占地，略微外扩
    pos.set(cx, 0.005, cz + 0.14);
    m.compose(pos, q.identity(), blobScale.set(DESK.width * 1.6, 1, (DESK.depth + 0.6) * 1.45));
    blobs.setMatrixAt(i, m);

    // 座位 z 与 maps.ts buildSeats 一致（课桌后缘内侧 0.175m）；靠背在学生背后（+z）。
    const seatZ = d.minZ + DESK.depth - 0.175;
    pos.set(cx, 0.42, seatZ + 0.02);
    m.compose(pos, q.identity(), one);
    chairSeats.setMatrixAt(i, m);
    pos.set(cx, 0.7, seatZ + 0.2);
    m.compose(pos, q.identity(), one);
    chairBacks.setMatrixAt(i, m);
    const chairCorners: Array<[number, number]> = [
      [cx - 0.17, seatZ - 0.14],
      [cx + 0.17, seatZ - 0.14],
      [cx - 0.17, seatZ + 0.19],
      [cx + 0.17, seatZ + 0.19],
    ];
    for (const [lx, lz] of chairCorners) {
      pos.set(lx, 0.2, lz);
      m.compose(pos, q.identity(), one);
      chairLegs.setMatrixAt(chairIdx++, m);
    }
  });

  const all = [tops, legs, panels, rails, drawers, books, chairSeats, chairBacks, chairLegs, blobs];
  for (const mesh of all) {
    mesh.count =
      mesh === books
        ? bookIdx
        : mesh === legs
          ? legIdx
          : mesh === rails
            ? railIdx
            : mesh === chairLegs
              ? chairIdx
              : desks.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  return () => {
    for (const mesh of all) {
      scene.remove(mesh);
      mesh.dispose();
    }
    for (const o of owned) o.dispose();
  };
}
