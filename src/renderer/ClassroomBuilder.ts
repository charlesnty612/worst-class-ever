import * as THREE from 'three';
import { CORRIDOR, PODIUM, ROOM } from '../data/maps';
import type { ColliderBox } from '../types/game';

/** 白盒教室：地板、讲台、墙体（直接由碰撞盒生成）、黑板。 */
export function buildClassroom(scene: THREE.Scene, colliders: readonly ColliderBox[]): void {
  const group = new THREE.Group();
  group.name = 'classroom';

  const roomFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM.maxX - ROOM.minX, ROOM.maxZ - ROOM.minZ),
    new THREE.MeshLambertMaterial({ color: 0xb9b2a5 }),
  );
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.set((ROOM.minX + ROOM.maxX) / 2, 0, (ROOM.minZ + ROOM.maxZ) / 2);
  group.add(roomFloor);

  const corridorFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(CORRIDOR.maxX - CORRIDOR.minX, CORRIDOR.maxZ - CORRIDOR.minZ),
    new THREE.MeshLambertMaterial({ color: 0x8f8f8f }),
  );
  corridorFloor.rotation.x = -Math.PI / 2;
  corridorFloor.position.set((CORRIDOR.minX + CORRIDOR.maxX) / 2, 0, (CORRIDOR.minZ + CORRIDOR.maxZ) / 2);
  group.add(corridorFloor);

  const podium = new THREE.Mesh(
    new THREE.BoxGeometry(PODIUM.maxX - PODIUM.minX, PODIUM.height, PODIUM.maxZ - PODIUM.minZ),
    new THREE.MeshLambertMaterial({ color: 0x9b6b43 }),
  );
  podium.position.set((PODIUM.minX + PODIUM.maxX) / 2, PODIUM.height / 2, (PODIUM.minZ + PODIUM.maxZ) / 2);
  group.add(podium);

  const wallMat = new THREE.MeshLambertMaterial({ color: 0xd8d2c4 });
  for (const c of colliders) {
    if (c.tag !== 'wall') continue;
    const sx = c.max.x - c.min.x;
    const sy = c.max.y - c.min.y;
    const sz = c.max.z - c.min.z;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), wallMat);
    mesh.position.set((c.min.x + c.max.x) / 2, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
    group.add(mesh);
  }

  // 黑板：前墙 z=0
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(4.25, 1.2, 0.04),
    new THREE.MeshLambertMaterial({ color: 0x1f3a2e }),
  );
  board.position.set(5.125, 1.5, 0.02);
  group.add(board);

  scene.add(group);
}
