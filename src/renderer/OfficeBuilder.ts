import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  DOOR_HEIGHT,
  LUNCH_SPOT,
  OFFICE,
  OFFICE_CABINET,
  OFFICE_DESK,
  OFFICE_DOORS,
  ROOM,
  WALL_HEIGHT,
} from '../data/maps';
import { ceilingTileTexture, terrazzoTexture, woodTexture } from './textures';
import type { DoorEntity } from '../types/game';

export interface OfficeView {
  /** 每帧把门扇转到当前开合角度 */
  update(doors: readonly DoorEntity[]): void;
  dispose(): void;
}

/**
 * 办公室外观（D40）：地板、吊顶、灯、办公桌、文件柜、午饭盒、门套与两扇门扇。
 * 墙体由 ClassroomBuilder 从碰撞盒生成，这里只补房间内部与门。
 * **只画外观，不改任何碰撞**；门扇角度由 DoorSystem 的 open 值驱动。
 */
export function buildOffice(scene: THREE.Scene): OfficeView {
  const group = new THREE.Group();
  group.name = 'office';
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const mat = (color: number, roughness = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
    own(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra }));

  const w = OFFICE.maxX - OFFICE.minX;
  const d = OFFICE.maxZ - OFFICE.minZ;
  const cx = (OFFICE.minX + OFFICE.maxX) / 2;
  const cz = (OFFICE.minZ + OFFICE.maxZ) / 2;

  // 地板
  const floor = new THREE.Mesh(
    own(new THREE.PlaneGeometry(w, d)),
    mat(0xffffff, 0.55, { map: own(terrazzoTexture(w / 0.8, d / 0.8)) }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0, cz);
  floor.receiveShadow = true;
  group.add(floor);

  // 吊顶（与教室同一套矿棉板）
  const ceilTex = own(ceilingTileTexture(w / 0.6, d / 0.6));
  const ceil = new THREE.Mesh(
    own(new THREE.PlaneGeometry(w, d)),
    mat(0xffffff, 0.95, {
      map: ceilTex,
      emissive: 0xfff8ee,
      emissiveMap: ceilTex,
      emissiveIntensity: 0.5,
    }),
  );
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(cx, WALL_HEIGHT, cz);
  group.add(ceil);

  // 灯
  const lampMat = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 1.6, roughness: 0.4 }),
  );
  const housing = mat(0xe6e6e2, 0.6);
  const lamp = new THREE.Mesh(own(new THREE.BoxGeometry(1.3, 0.03, 0.16)), lampMat);
  lamp.position.set(cx, WALL_HEIGHT - 0.06, cz);
  group.add(lamp);
  const lampBox = new THREE.Mesh(own(new THREE.BoxGeometry(1.34, 0.05, 0.2)), housing);
  lampBox.position.set(cx, WALL_HEIGHT - 0.025, cz);
  group.add(lampBox);

  // 办公桌
  const deskTex = own(woodTexture('#8f6239', '#5a3a1f', 2, 1));
  const deskMat = mat(0xffffff, 0.55, { map: deskTex });
  const deskW = OFFICE_DESK.maxX - OFFICE_DESK.minX;
  const deskD = OFFICE_DESK.maxZ - OFFICE_DESK.minZ;
  const deskTop = new THREE.Mesh(
    own(new RoundedBoxGeometry(deskW, 0.05, deskD, 2, 0.015)),
    deskMat,
  );
  deskTop.position.set(
    (OFFICE_DESK.minX + OFFICE_DESK.maxX) / 2,
    OFFICE_DESK.topY - 0.025,
    (OFFICE_DESK.minZ + OFFICE_DESK.maxZ) / 2,
  );
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  group.add(deskTop);
  const body = new THREE.Mesh(
    own(new THREE.BoxGeometry(deskW - 0.06, OFFICE_DESK.topY - 0.05, deskD - 0.06)),
    mat(0x6f4a2b, 0.7),
  );
  body.position.set(
    (OFFICE_DESK.minX + OFFICE_DESK.maxX) / 2,
    (OFFICE_DESK.topY - 0.05) / 2,
    (OFFICE_DESK.minZ + OFFICE_DESK.maxZ) / 2,
  );
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 午饭盒 + 保温杯（偷午饭任务的靶子）
  const lunch = new THREE.Mesh(
    own(new RoundedBoxGeometry(0.22, 0.1, 0.16, 3, 0.03)),
    mat(0xf2b84b, 0.5),
  );
  lunch.position.set(LUNCH_SPOT.x, LUNCH_SPOT.y + 0.03, LUNCH_SPOT.z);
  lunch.castShadow = true;
  group.add(lunch);
  const flask = new THREE.Mesh(
    own(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 14)),
    mat(0x4d7ea8, 0.4),
  );
  flask.position.set(LUNCH_SPOT.x + 0.22, LUNCH_SPOT.y + 0.08, LUNCH_SPOT.z + 0.02);
  flask.castShadow = true;
  group.add(flask);

  // 文件柜
  const cabW = OFFICE_CABINET.maxX - OFFICE_CABINET.minX;
  const cabD = OFFICE_CABINET.maxZ - OFFICE_CABINET.minZ;
  const cabinet = new THREE.Mesh(
    own(new RoundedBoxGeometry(cabW, OFFICE_CABINET.topY, cabD, 2, 0.02)),
    mat(0x8b99a8, 0.5),
  );
  cabinet.position.set(
    (OFFICE_CABINET.minX + OFFICE_CABINET.maxX) / 2,
    OFFICE_CABINET.topY / 2,
    (OFFICE_CABINET.minZ + OFFICE_CABINET.maxZ) / 2,
  );
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  group.add(cabinet);
  for (let i = 0; i < 3; i++) {
    const handle = new THREE.Mesh(
      own(new THREE.BoxGeometry(0.02, 0.03, 0.3)),
      mat(0x2f3640, 0.4),
    );
    handle.position.set(
      OFFICE_CABINET.minX - 0.011,
      0.35 + i * 0.5,
      (OFFICE_CABINET.minZ + OFFICE_CABINET.maxZ) / 2,
    );
    group.add(handle);
  }

  // 门套 + 门扇（合页在 minX 一侧，向办公室内开）
  const doorWood = own(woodTexture('#9a6b42', '#5d3d22', 1, 2));
  const doorMat = mat(0xffffff, 0.6, { map: doorWood });
  const doorZ = (ROOM.maxZ + OFFICE.minZ) / 2;
  const thick = OFFICE.minZ - ROOM.maxZ + 0.04;
  const leaves = new Map<string, THREE.Group>();
  for (const door of OFFICE_DOORS) {
    const dcx = (door.minX + door.maxX) / 2;
    const width = door.maxX - door.minX;
    const jambL = new THREE.Mesh(own(new THREE.BoxGeometry(0.07, DOOR_HEIGHT, thick)), doorMat);
    jambL.position.set(door.minX + 0.035, DOOR_HEIGHT / 2, doorZ);
    const jambR = new THREE.Mesh(own(new THREE.BoxGeometry(0.07, DOOR_HEIGHT, thick)), doorMat);
    jambR.position.set(door.maxX - 0.035, DOOR_HEIGHT / 2, doorZ);
    const head = new THREE.Mesh(own(new THREE.BoxGeometry(width + 0.14, 0.08, thick)), doorMat);
    head.position.set(dcx, DOOR_HEIGHT + 0.04, doorZ);
    group.add(jambL, jambR, head);

    const hinge = new THREE.Group();
    hinge.position.set(door.minX + 0.07, 0, doorZ);
    const leaf = new THREE.Mesh(
      own(new RoundedBoxGeometry(width - 0.14, DOOR_HEIGHT - 0.04, 0.05, 2, 0.01)),
      doorMat,
    );
    leaf.position.set((width - 0.14) / 2, (DOOR_HEIGHT - 0.04) / 2 + 0.02, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    hinge.add(leaf);
    const knob = new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 12, 10)), mat(0xd9c27a, 0.3));
    knob.position.set(width - 0.26, 1.0, 0.04);
    hinge.add(knob);
    group.add(hinge);
    leaves.set(door.id, hinge);
  }

  scene.add(group);
  return {
    update(doors) {
      for (const d of doors) {
        const hinge = leaves.get(d.id);
        if (!hinge) continue;
        // open: 0 = 全关，1 = 全开；向办公室内（+z）转开约 83°
        hinge.rotation.y = -d.open * 1.45;
      }
    },
    dispose() {
      for (const o of owned) o.dispose();
      scene.remove(group);
    },
  };
}
