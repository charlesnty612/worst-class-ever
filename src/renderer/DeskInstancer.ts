import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DESK, HEIGHTS } from '../data/maps';
import type { DeskDef } from '../types/game';
import { merge, tinted } from './figureGeometry';
import { FURNITURE } from './palette';
import { bookCoverTexture, bookPagesTexture, contactShadowTexture, woodTexture } from './textures';

/** 书堆每本的厚度与本数：总高必须等于碰撞盒高度（bookPileTop - topY）。 */
const BOOK_H = 0.095;
const BOOK_COUNT = 3;
/** 书堆总高必须等于 book_pile 碰撞盒高度，否则视觉与碰撞不一致（躲藏判定会错）。 */
if (Math.abs(BOOK_COUNT * (BOOK_H + 0.005) - (HEIGHTS.bookPileTop - DESK.topY)) > 0.02) {
  throw new Error('书堆总高与 book_pile 碰撞盒不一致');
}
// 教材配色：饱和度压低。玩家自己的书堆离眼睛只有 20cm，太亮的颜色会糊住半个画面。
const BOOK_COLORS = [0x2f5d8a, 0xa33b32, 0x3d7a5a, 0xc07a35, 0x6b4a8f, 0x8f7a35];
const CASE_COLORS = [0x3f76b5, 0xd9452f, 0x4f9a5a, 0xe8c35a, 0x8a5ac9];
const NOTE_COLORS = [0x2f5d8a, 0xa33b32, 0x3d7a5a, 0xc07a35];
const PEN_COLORS = [0x2b2e33, 0x1f4d8a, 0x8f2a22];
const BOTTLE_COLORS = [0x7fb8e0, 0xf2a65a, 0x9ad0a8];

/** 确定性伪随机：同一张课桌每次生成的书堆朝向 / 文具摆放一致。 */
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

/** 课本外壳：上下封面 + 书脊（左 / -x 侧）。会被 instanceColor 染成书皮颜色。 */
function bookCoverGeometry(): THREE.BufferGeometry {
  return merge([
    new THREE.BoxGeometry(0.5, 0.007, 0.1875).translate(0, BOOK_H / 2 - 0.0035, 0),
    new THREE.BoxGeometry(0.5, 0.007, 0.1875).translate(0, -BOOK_H / 2 + 0.0035, 0),
    new THREE.BoxGeometry(0.014, BOOK_H, 0.1875).translate(-0.243, 0, 0),
  ]);
}

/** 课本纸页：比外壳小一圈，从三面露出来。 */
function bookPagesGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(0.482, BOOK_H - 0.016, 0.172).translate(0.007, 0, 0);
}

/** 文具盒：盒体（白底，被染色）+ 拉链 + 拉头。 */
function pencilCaseGeometry(): THREE.BufferGeometry {
  return merge([
    tinted(new RoundedBoxGeometry(0.2, 0.032, 0.075, 2, 0.008).translate(0, 0.016, 0), 0xffffff),
    tinted(new THREE.BoxGeometry(0.19, 0.006, 0.012).translate(0, 0.033, 0), 0x555b63),
    tinted(new THREE.BoxGeometry(0.02, 0.008, 0.02).translate(0.085, 0.034, 0), 0xc9d1d8),
  ]);
}

/** 练习册：封面（被染色）+ 略小一圈的纸页 + 标签。 */
function notebookGeometry(): THREE.BufferGeometry {
  return merge([
    tinted(new THREE.BoxGeometry(0.16, 0.004, 0.22).translate(0, 0.011, 0), 0xffffff),
    tinted(new THREE.BoxGeometry(0.156, 0.009, 0.216).translate(0, 0.0045, 0), 0xf4f0e6),
    tinted(new THREE.BoxGeometry(0.09, 0.002, 0.045).translate(-0.02, 0.0135, -0.055), 0xffffff),
  ]);
}

/** 笔：笔杆（被染色）+ 笔尖 + 笔帽，躺平朝 +x。 */
function penGeometry(): THREE.BufferGeometry {
  return merge([
    tinted(new THREE.CylinderGeometry(0.005, 0.005, 0.13, 8).rotateZ(Math.PI / 2).translate(0, 0.005, 0), 0xffffff),
    tinted(new THREE.CylinderGeometry(0.002, 0.005, 0.016, 8).rotateZ(-Math.PI / 2).translate(0.073, 0.005, 0), 0x2b2e33),
    tinted(new THREE.CylinderGeometry(0.0056, 0.0056, 0.03, 8).rotateZ(Math.PI / 2).translate(-0.058, 0.005, 0), 0x2b2e33),
  ]);
}

/** 水杯：杯身（被染色）+ 杯盖 + 盖顶。 */
function bottleGeometry(): THREE.BufferGeometry {
  return merge([
    tinted(new THREE.CylinderGeometry(0.032, 0.03, 0.15, 14).translate(0, 0.075, 0), 0xffffff),
    tinted(new THREE.CylinderGeometry(0.026, 0.032, 0.02, 14).translate(0, 0.16, 0), 0x2b2e33),
    tinted(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 14).translate(0, 0.176, 0), 0xc9d1d8),
  ]);
}

/**
 * 36 套课桌椅：桌面 / 桌腿 / 前挡板 / 横档 / 抽屉 + 拉手 / 书堆（外壳 + 纸页）/ 椅子（座面、靠背、
 * 靠背立柱、椅腿、横撑）/ 桌面文具 / 接地暗斑，全部走 InstancedMesh。
 *
 * 尺寸与位置严格对齐碰撞盒（DESK、HEIGHTS.bookPileTop），**不改变任何碰撞**：
 * 前挡板仍在 minZ 侧、panelMinY~underY；书堆仍占满 book_pile 碰撞盒。
 * 抽屉、椅子、文具都是纯装饰件：椅子不做碰撞（maps.ts 明确），文具只放在桌面后半块
 * （书堆之外的区域），不进入可行走空间。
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
    const mesh = new THREE.InstancedMesh(own(geo), material, Math.max(count, 1));
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  const topH = DESK.topY - DESK.underY;
  const panelH = DESK.underY - DESK.panelMinY;
  const withBooks = desks.filter((d) => d.hasBookPile);

  const topTex = own(woodTexture(FURNITURE.deskTop, '#96703f', 1, 1));
  const deskWood = own(new THREE.MeshStandardMaterial({ color: 0xe0d8cc, map: topTex, roughness: 0.62 }));
  const panelWood = own(new THREE.MeshStandardMaterial({ color: 0xc79a63, roughness: 0.6 }));
  // 椅子改成深胡桃木（2026-12-12 第二轮）：地板浅、课桌中、椅子深，三层明度拉开
  const chairWood = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: own(woodTexture(FURNITURE.chair, '#3f2a1a', 1, 1)), roughness: 0.6 }),
  );
  const metal = own(new THREE.MeshStandardMaterial({ color: 0x6b7480, roughness: 0.45, metalness: 0.25 }));
  const dark = own(new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.5 }));
  const bookMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, map: own(bookCoverTexture()), roughness: 0.78 }));
  const pagesMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, map: own(bookPagesTexture()), roughness: 0.9 }));
  const itemMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55 }));

  const tops = instanced(new RoundedBoxGeometry(DESK.width, topH, DESK.depth, 3, 0.02), deskWood, desks.length);
  const legs = instanced(new THREE.BoxGeometry(DESK.legSize, DESK.underY, DESK.legSize), metal, desks.length * 4);
  const panels = instanced(new THREE.BoxGeometry(DESK.width - 0.02, panelH, DESK.panelThickness), panelWood, desks.length);
  const rails = instanced(new THREE.BoxGeometry(0.025, 0.025, DESK.depth - DESK.legSize), metal, desks.length * 2);
  const drawers = instanced(new RoundedBoxGeometry(DESK.width - 0.16, 0.09, 0.02, 2, 0.008), panelWood, desks.length);
  const handles = instanced(new THREE.BoxGeometry(0.14, 0.018, 0.02), dark, desks.length);
  const bookCovers = instanced(bookCoverGeometry(), bookMat, withBooks.length * BOOK_COUNT);
  const bookPages = instanced(bookPagesGeometry(), pagesMat, withBooks.length * BOOK_COUNT);
  // 椅子：纯视觉件（maps.ts 明确「椅子为纯视觉件，不做碰撞」），学生臀部坐在座面上。
  const chairSeats = instanced(new RoundedBoxGeometry(0.4, 0.04, 0.38, 2, 0.012), chairWood, desks.length);
  const chairBacks = instanced(new RoundedBoxGeometry(0.4, 0.3, 0.035, 2, 0.012), chairWood, desks.length);
  const chairPosts = instanced(new THREE.BoxGeometry(0.032, 0.36, 0.032), chairWood, desks.length * 2);
  const chairLegs = instanced(new THREE.BoxGeometry(0.035, 0.4, 0.035), metal, desks.length * 4);
  const chairBars = instanced(new THREE.BoxGeometry(0.024, 0.024, 0.33), metal, desks.length * 3);
  // 桌面文具（书堆之外的后半块桌面）
  const cases = instanced(pencilCaseGeometry(), itemMat, desks.length);
  const notes = instanced(notebookGeometry(), itemMat, desks.length);
  const pens = instanced(penGeometry(), itemMat, desks.length);
  const bottles = instanced(bottleGeometry(), itemMat, desks.length);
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
  /** 往 InstancedMesh 里追加一个实例，返回它的下标。 */
  const put = (mesh: THREE.InstancedMesh, scale?: THREE.Vector3): number => {
    const i = mesh.count++;
    m.compose(pos, q, scale ?? one);
    mesh.setMatrixAt(i, m);
    return i;
  };

  for (const d of desks) {
    const cx = (d.minX + d.maxX) / 2;
    const cz = (d.minZ + d.maxZ) / 2;
    q.identity();

    pos.set(cx, DESK.underY + topH / 2, cz);
    put(tops);

    // 前挡板比桌腿正面靠后 4mm：两者正面原本共面（都在 minZ），桌腿会被前挡板「咬」出横条纹
    pos.set(cx, DESK.panelMinY + panelH / 2, d.minZ + DESK.panelThickness / 2 + 0.004);
    put(panels);

    // 抽屉面板：朝学生一侧（+z），贴在桌面下方，纯装饰
    pos.set(cx, DESK.underY - 0.05, d.maxZ - 0.012);
    put(drawers);
    pos.set(cx, DESK.underY - 0.05, d.maxZ + 0.004);
    put(handles);

    const legOffsets: Array<[number, number]> = [
      [d.minX + DESK.legSize / 2, d.minZ + DESK.legSize / 2],
      [d.maxX - DESK.legSize / 2, d.minZ + DESK.legSize / 2],
      [d.minX + DESK.legSize / 2, d.maxZ - DESK.legSize / 2],
      [d.maxX - DESK.legSize / 2, d.maxZ - DESK.legSize / 2],
    ];
    for (const [lx, lz] of legOffsets) {
      pos.set(lx, DESK.underY / 2, lz);
      put(legs);
    }

    // 左右两根横档：连接前后桌腿
    for (const rx of [d.minX + DESK.legSize / 2, d.maxX - DESK.legSize / 2]) {
      pos.set(rx, 0.14, cz);
      put(rails);
    }

    if (d.hasBookPile) {
      const r = seeded(d.index + 11);
      for (let b = 0; b < BOOK_COUNT; b++) {
        const y = DESK.topY + BOOK_H / 2 + b * (BOOK_H + 0.005);
        euler.set(0, (r() - 0.5) * 0.16, 0);
        pos.set(d.minX + 0.375 + (r() - 0.5) * 0.03, y, d.minZ + 0.0625 + 0.09375 + (r() - 0.5) * 0.02);
        q.setFromEuler(euler);
        const hex = BOOK_COLORS[(d.index + b * 2) % BOOK_COLORS.length];
        bookCovers.setColorAt(put(bookCovers), color.setHex(hex));
        put(bookPages);
      }
      q.identity();
    }

    // 桌面文具：只放在书堆之后（靠学生一侧）的空位上
    const r = seeded(d.index * 13 + 7);
    const top = DESK.topY;
    if (r() < 0.75) {
      euler.set(0, (r() - 0.5) * 0.5, 0);
      pos.set(cx + 0.2 + (r() - 0.5) * 0.04, top, d.maxZ - 0.1);
      q.setFromEuler(euler);
      cases.setColorAt(put(cases), color.setHex(CASE_COLORS[Math.floor(r() * CASE_COLORS.length)]));
    }
    if (r() < 0.7) {
      euler.set(0, (r() - 0.5) * 0.4, 0);
      pos.set(cx - 0.14 + (r() - 0.5) * 0.04, top, d.maxZ - 0.14);
      q.setFromEuler(euler);
      notes.setColorAt(put(notes), color.setHex(NOTE_COLORS[Math.floor(r() * NOTE_COLORS.length)]));
    }
    if (r() < 0.8) {
      euler.set(0, (r() - 0.5) * 1.6, 0);
      pos.set(cx - 0.02 + (r() - 0.5) * 0.06, top, d.maxZ - 0.05);
      q.setFromEuler(euler);
      pens.setColorAt(put(pens), color.setHex(PEN_COLORS[Math.floor(r() * PEN_COLORS.length)]));
    }
    if (r() < 0.45) {
      q.identity();
      pos.set(cx - 0.3, top, d.maxZ - 0.3);
      bottles.setColorAt(put(bottles), color.setHex(BOTTLE_COLORS[Math.floor(r() * BOTTLE_COLORS.length)]));
    }
    q.identity();

    // 接地暗斑：盖住课桌 + 椅子占地，略微外扩
    pos.set(cx, 0.005, cz + 0.14);
    put(blobs, blobScale.set(DESK.width * 1.6, 1, (DESK.depth + 0.6) * 1.45));

    // 座位 z 与 maps.ts buildSeats 一致（课桌后缘内侧 0.175m）；靠背在学生背后（+z）。
    const seatZ = d.minZ + DESK.depth - 0.175;
    pos.set(cx, 0.42, seatZ + 0.02);
    put(chairSeats);
    pos.set(cx, 0.7, seatZ + 0.2);
    put(chairBacks);
    // 靠背立柱：把靠背和座面连起来（旧版靠背是悬空的）
    for (const px of [cx - 0.165, cx + 0.165]) {
      pos.set(px, 0.58, seatZ + 0.2);
      put(chairPosts);
    }
    const chairCorners: Array<[number, number]> = [
      [cx - 0.17, seatZ - 0.14],
      [cx + 0.17, seatZ - 0.14],
      [cx - 0.17, seatZ + 0.19],
      [cx + 0.17, seatZ + 0.19],
    ];
    for (const [lx, lz] of chairCorners) {
      pos.set(lx, 0.2, lz);
      put(chairLegs);
    }
    // 横撑：两根侧撑 + 一根前撑
    pos.set(cx - 0.17, 0.16, seatZ + 0.025);
    put(chairBars);
    pos.set(cx + 0.17, 0.16, seatZ + 0.025);
    put(chairBars);
    euler.set(0, Math.PI / 2, 0);
    q.setFromEuler(euler);
    pos.set(cx, 0.16, seatZ - 0.14);
    put(chairBars);
    q.identity();
  }

  const all = [
    tops,
    legs,
    panels,
    rails,
    drawers,
    handles,
    bookCovers,
    bookPages,
    chairSeats,
    chairBacks,
    chairPosts,
    chairLegs,
    chairBars,
    cases,
    notes,
    pens,
    bottles,
    blobs,
  ];
  for (const mesh of all) {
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
