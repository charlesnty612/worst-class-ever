import * as THREE from 'three';
import { DESK, HEIGHTS } from '../data/maps';
import type { DeskDef } from '../types/game';

/** 36 套课桌椅：桌面 / 桌腿 / 前挡板 / 书堆全部走 InstancedMesh。 */
export function buildDesks(scene: THREE.Scene, desks: readonly DeskDef[]): void {
  const topH = DESK.topY - DESK.underY;
  const tops = new THREE.InstancedMesh(
    new THREE.BoxGeometry(DESK.width, topH, DESK.depth),
    new THREE.MeshLambertMaterial({ color: 0xc89b5e }),
    desks.length,
  );

  const legs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(DESK.legSize, DESK.underY, DESK.legSize),
    new THREE.MeshLambertMaterial({ color: 0x5b4636 }),
    desks.length * 4,
  );

  const panelH = DESK.underY - DESK.panelMinY;
  const panels = new THREE.InstancedMesh(
    new THREE.BoxGeometry(DESK.width, panelH, DESK.panelThickness),
    new THREE.MeshLambertMaterial({ color: 0xa9783f }),
    desks.length,
  );

  const bookH = HEIGHTS.bookPileTop - DESK.topY;
  const bookDepth = 0.1875;
  const withBooks = desks.filter((d) => d.hasBookPile);
  const books = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.5, bookH, bookDepth),
    new THREE.MeshLambertMaterial({ color: 0x3f6fb5 }),
    withBooks.length,
  );

  const m = new THREE.Matrix4();
  let legIdx = 0;
  let bookIdx = 0;

  desks.forEach((d, i) => {
    const cx = (d.minX + d.maxX) / 2;
    const cz = (d.minZ + d.maxZ) / 2;

    m.makeTranslation(cx, DESK.underY + topH / 2, cz);
    tops.setMatrixAt(i, m);

    m.makeTranslation(cx, DESK.panelMinY + panelH / 2, d.minZ + DESK.panelThickness / 2);
    panels.setMatrixAt(i, m);

    const legOffsets: Array<[number, number]> = [
      [d.minX + DESK.legSize / 2, d.minZ + DESK.legSize / 2],
      [d.maxX - DESK.legSize / 2, d.minZ + DESK.legSize / 2],
      [d.minX + DESK.legSize / 2, d.maxZ - DESK.legSize / 2],
      [d.maxX - DESK.legSize / 2, d.maxZ - DESK.legSize / 2],
    ];
    for (const [lx, lz] of legOffsets) {
      m.makeTranslation(lx, DESK.underY / 2, lz);
      legs.setMatrixAt(legIdx++, m);
    }

    if (d.hasBookPile) {
      m.makeTranslation(d.minX + 0.375, DESK.topY + bookH / 2, d.minZ + 0.0625 + bookDepth / 2);
      books.setMatrixAt(bookIdx++, m);
    }
  });

  for (const mesh of [tops, legs, panels, books]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
