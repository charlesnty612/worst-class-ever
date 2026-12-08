import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CORRIDOR, DOORS, DOOR_HEIGHT, PODIUM, ROOM, WALL_HEIGHT } from '../data/maps';
import type { ColliderBox } from '../types/game';
import {
  bannerTexture,
  blackboardReportTexture,
  blackboardTexture,
  ceilingTileTexture,
  posterTexture,
  terrazzoTexture,
  woodFloorTexture,
  woodTexture,
} from './textures';

/** 墙裙高度与厚度（纯视觉，贴在墙体内侧）。 */
const WAINSCOT_H = 1.1;
const WAINSCOT_T = 0.02;
const SKIRT_H = 0.1;

/**
 * 教室与走廊环境：地板、墙体、墙裙、踢脚线、天花板与灯具、窗、门套、黑板与板书、
 * 讲台、挂图与黑板报、地面阳光光斑。
 *
 * 约束：**只画外观，不改任何碰撞**。墙体仍然直接由碰撞盒生成；
 * 墙裙 / 窗 / 黑板等装饰都贴在墙体内侧（凸出 ≤3cm），不进入可行走区域。
 *
 * @returns 释放全部几何 / 材质 / 贴图的清理函数
 */
export function buildClassroom(scene: THREE.Scene, colliders: readonly ColliderBox[]): () => void {
  const group = new THREE.Group();
  group.name = 'classroom';
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };

  const mat = (color: number, roughness = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
    own(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra }));

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts: { cast?: boolean; receive?: boolean; rounded?: number } = {},
  ): THREE.Mesh => {
    const geo = own(
      opts.rounded
        ? new RoundedBoxGeometry(w, h, d, 3, opts.rounded)
        : new THREE.BoxGeometry(w, h, d),
    );
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = opts.cast ?? false;
    mesh.receiveShadow = opts.receive ?? true;
    group.add(mesh);
    return mesh;
  };

  const roomW = ROOM.maxX - ROOM.minX;
  const roomD = ROOM.maxZ - ROOM.minZ;
  const roomCX = (ROOM.minX + ROOM.maxX) / 2;
  const roomCZ = (ROOM.minZ + ROOM.maxZ) / 2;
  const corW = CORRIDOR.maxX - CORRIDOR.minX;
  const corCX = (CORRIDOR.minX + CORRIDOR.maxX) / 2;

  // ---------- 地板 ----------
  const floorTex = own(woodFloorTexture(roomW / 1.25, roomD / 1.25));
  const roomFloor = new THREE.Mesh(
    own(new THREE.PlaneGeometry(roomW, roomD)),
    mat(0xffffff, 0.62, { map: floorTex }),
  );
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.set(roomCX, 0, roomCZ);
  roomFloor.receiveShadow = true;
  group.add(roomFloor);

  const corTex = own(terrazzoTexture(corW / 0.8, roomD / 0.8));
  const corFloor = new THREE.Mesh(
    own(new THREE.PlaneGeometry(corW, roomD)),
    mat(0xffffff, 0.55, { map: corTex }),
  );
  corFloor.rotation.x = -Math.PI / 2;
  corFloor.position.set(corCX, 0, roomCZ);
  corFloor.receiveShadow = true;
  group.add(corFloor);

  // 门洞地面（隔墙厚度范围内）
  const doorFloorMat = mat(0x8f8a80, 0.7);
  for (const d of DOORS) {
    const mesh = new THREE.Mesh(own(new THREE.PlaneGeometry(ROOM.minX - CORRIDOR.maxX, d.maxZ - d.minZ)), doorFloorMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((ROOM.minX + CORRIDOR.maxX) / 2, 0, (d.minZ + d.maxZ) / 2);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---------- 墙体（由碰撞盒生成，保证视觉与碰撞一致） ----------
  const wallMat = mat(0xf1ece0, 0.95);
  for (const c of colliders) {
    if (c.tag !== 'wall') continue;
    const sx = c.max.x - c.min.x;
    const sy = c.max.y - c.min.y;
    const sz = c.max.z - c.min.z;
    const mesh = new THREE.Mesh(own(new THREE.BoxGeometry(sx, sy, sz)), wallMat);
    mesh.position.set((c.min.x + c.max.x) / 2, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---------- 墙裙与踢脚线 ----------
  const wainscotMat = mat(0x9fc4b4, 0.8);
  const skirtMat = mat(0x6b5a4a, 0.7);
  /** 沿 z 方向贴一条墙裙（x 固定）。 */
  const wainscotAlongZ = (x: number, z0: number, z1: number): void => {
    if (z1 - z0 < 0.05) return;
    const len = z1 - z0;
    addBox(WAINSCOT_T, WAINSCOT_H, len, x, WAINSCOT_H / 2, (z0 + z1) / 2, wainscotMat);
    addBox(WAINSCOT_T + 0.01, SKIRT_H, len, x, SKIRT_H / 2, (z0 + z1) / 2, skirtMat);
  };
  /** 沿 x 方向贴一条墙裙（z 固定）。 */
  const wainscotAlongX = (z: number, x0: number, x1: number): void => {
    const len = x1 - x0;
    addBox(len, WAINSCOT_H, WAINSCOT_T, (x0 + x1) / 2, WAINSCOT_H / 2, z, wainscotMat);
    addBox(len, SKIRT_H, WAINSCOT_T + 0.01, (x0 + x1) / 2, SKIRT_H / 2, z, skirtMat);
  };
  // 教室前墙 / 后墙
  wainscotAlongX(ROOM.minZ + WAINSCOT_T / 2, ROOM.minX, ROOM.maxX);
  wainscotAlongX(ROOM.maxZ - WAINSCOT_T / 2, ROOM.minX, ROOM.maxX);
  // 教室右墙（外墙，开窗）
  wainscotAlongZ(ROOM.maxX - WAINSCOT_T / 2, ROOM.minZ, ROOM.maxZ);
  // 教室左墙（隔墙）：在门洞处断开
  {
    let cursor: number = ROOM.minZ;
    for (const d of DOORS) {
      wainscotAlongZ(ROOM.minX + WAINSCOT_T / 2, cursor, d.minZ);
      cursor = d.maxZ;
    }
    wainscotAlongZ(ROOM.minX + WAINSCOT_T / 2, cursor, ROOM.maxZ);
  }
  // 走廊两侧
  wainscotAlongZ(CORRIDOR.minX + WAINSCOT_T / 2, ROOM.minZ, ROOM.maxZ);
  {
    let cursor: number = ROOM.minZ;
    for (const d of DOORS) {
      wainscotAlongZ(CORRIDOR.maxX - WAINSCOT_T / 2, cursor, d.minZ);
      cursor = d.maxZ;
    }
    wainscotAlongZ(CORRIDOR.maxX - WAINSCOT_T / 2, cursor, ROOM.maxZ);
  }
  wainscotAlongX(ROOM.minZ + WAINSCOT_T / 2, CORRIDOR.minX, CORRIDOR.maxX);
  wainscotAlongX(ROOM.maxZ - WAINSCOT_T / 2, CORRIDOR.minX, CORRIDOR.maxX);

  // ---------- 天花板与灯具 ----------
  // 天花板朝下，太阳光打不到背面：靠自发光模拟日光灯照亮，否则会变成一片暗灰。
  // 矿棉板吊顶：贴图同时用作 map 与 emissiveMap —— 天花板靠自发光才不暗，
  // 只给 map 的话板缝会被自发光冲掉，仍然是一片纯白。
  const ceilRoomTex = own(ceilingTileTexture(roomW / 0.6, roomD / 0.6));
  const ceilRoomMat = mat(0xffffff, 0.95, {
    map: ceilRoomTex,
    emissive: 0xfff8ee,
    emissiveMap: ceilRoomTex,
    emissiveIntensity: 0.5,
  });
  const ceilCorTex = own(ceilingTileTexture(corW / 0.6, roomD / 0.6));
  const ceilCorMat = mat(0xffffff, 0.95, {
    map: ceilCorTex,
    emissive: 0xfff8ee,
    emissiveMap: ceilCorTex,
    emissiveIntensity: 0.5,
  });
  const ceilRoom = new THREE.Mesh(own(new THREE.PlaneGeometry(roomW, roomD)), ceilRoomMat);
  ceilRoom.rotation.x = Math.PI / 2;
  ceilRoom.position.set(roomCX, WALL_HEIGHT, roomCZ);
  group.add(ceilRoom);
  const ceilCor = new THREE.Mesh(own(new THREE.PlaneGeometry(corW, roomD)), ceilCorMat);
  ceilCor.rotation.x = Math.PI / 2;
  ceilCor.position.set(corCX, WALL_HEIGHT, roomCZ);
  group.add(ceilCor);

  const lampMat = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 1.6, roughness: 0.4 }),
  );
  const lampHousing = mat(0xe6e6e2, 0.6);
  const addLamp = (x: number, z: number, alongZ: boolean): void => {
    const w = alongZ ? 0.16 : 1.3;
    const d = alongZ ? 1.3 : 0.16;
    addBox(w + 0.04, 0.05, d + 0.04, x, WALL_HEIGHT - 0.025, z, lampHousing);
    addBox(w, 0.03, d, x, WALL_HEIGHT - 0.06, z, lampMat);
  };
  for (const lx of [roomCX - 2.6, roomCX + 2.6]) {
    for (const lz of [roomCZ - 3.2, roomCZ, roomCZ + 3.2]) addLamp(lx, lz, false);
  }
  for (const lz of [3.0, 8.8]) addLamp(corCX, lz, true);

  // ---------- 窗（外墙内侧，纯装饰） ----------
  const frameMat = mat(0xf6f4ee, 0.6);
  const glassMat = own(
    new THREE.MeshStandardMaterial({
      color: 0xcfe9ff,
      emissive: 0x8fc8f5,
      emissiveIntensity: 0.95,
      roughness: 0.15,
      transparent: true,
      opacity: 0.86,
    }),
  );
  const sillMat = mat(0xe9e4d8, 0.7);
  const addWindow = (x: number, z: number, facing: 1 | -1): void => {
    const w = 1.8;
    const h = 1.35;
    const y0 = 0.98;
    const cy = y0 + h / 2;
    const fx = x + facing * 0.015;
    addBox(0.05, h + 0.1, 0.08, fx, cy, z - w / 2 - 0.04, frameMat);
    addBox(0.05, h + 0.1, 0.08, fx, cy, z + w / 2 + 0.04, frameMat);
    addBox(0.05, 0.08, w + 0.16, fx, y0 + h + 0.04, z, frameMat);
    addBox(0.05, 0.08, w + 0.16, fx, y0 - 0.04, z, frameMat);
    addBox(0.04, h, 0.05, fx, cy, z, frameMat);
    addBox(0.04, 0.05, w, fx, cy + 0.12, z, frameMat);
    const glass = new THREE.Mesh(own(new THREE.PlaneGeometry(w, h)), glassMat);
    glass.rotation.y = facing === 1 ? -Math.PI / 2 : Math.PI / 2;
    glass.position.set(x + facing * 0.01, cy, z);
    group.add(glass);
    addBox(0.14, 0.04, w + 0.3, x + facing * 0.07, y0 - 0.08, z, sillMat);
  };
  const windowZs = [2.0, 4.9, 7.8, 10.7];
  for (const z of windowZs) addWindow(ROOM.maxX, z, -1);
  for (const z of [2.6, 5.9, 9.2]) addWindow(CORRIDOR.minX, z, 1);

  // ---------- 门套 ----------
  const doorWood = own(woodTexture('#9a6b42', '#5d3d22', 1, 2));
  const doorMat = mat(0xffffff, 0.6, { map: doorWood });
  for (const d of DOORS) {
    const cx = (ROOM.minX + CORRIDOR.maxX) / 2;
    const thick = ROOM.minX - CORRIDOR.maxX + 0.04;
    addBox(thick, DOOR_HEIGHT, 0.07, cx, DOOR_HEIGHT / 2, d.minZ + 0.035, doorMat);
    addBox(thick, DOOR_HEIGHT, 0.07, cx, DOOR_HEIGHT / 2, d.maxZ - 0.035, doorMat);
    addBox(thick, 0.08, d.maxZ - d.minZ + 0.14, cx, DOOR_HEIGHT + 0.04, (d.minZ + d.maxZ) / 2, doorMat);
  }

  // ---------- 黑板、板槽、粉笔 ----------
  const boardW = 4.6;
  const boardH = 1.3;
  const boardY = 1.55;
  const boardTex = own(blackboardTexture());
  const board = new THREE.Mesh(
    own(new THREE.PlaneGeometry(boardW, boardH)),
    mat(0xffffff, 0.85, { map: boardTex }),
  );
  board.position.set(roomCX, boardY, ROOM.minZ + 0.035);
  group.add(board);
  const frameWood = mat(0x8a5a3a, 0.6);
  addBox(boardW + 0.16, 0.07, 0.07, roomCX, boardY + boardH / 2 + 0.035, ROOM.minZ + 0.035, frameWood);
  addBox(boardW + 0.16, 0.07, 0.07, roomCX, boardY - boardH / 2 - 0.035, ROOM.minZ + 0.035, frameWood);
  addBox(0.07, boardH + 0.14, 0.07, roomCX - boardW / 2 - 0.035, boardY, ROOM.minZ + 0.035, frameWood);
  addBox(0.07, boardH + 0.14, 0.07, roomCX + boardW / 2 + 0.035, boardY, ROOM.minZ + 0.035, frameWood);
  addBox(boardW + 0.16, 0.03, 0.1, roomCX, boardY - boardH / 2 - 0.08, ROOM.minZ + 0.06, frameWood);
  const chalkColors = [0xffffff, 0xffe08a, 0xff9a9a, 0xa8d8ff];
  chalkColors.forEach((c, i) => {
    const chalk = new THREE.Mesh(
      own(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 8)),
      mat(c, 0.9),
    );
    chalk.rotation.z = Math.PI / 2;
    chalk.position.set(roomCX - 1.6 + i * 0.1, boardY - boardH / 2 - 0.055, ROOM.minZ + 0.07);
    group.add(chalk);
  });

  // 横幅与挂钟
  const banner = new THREE.Mesh(
    own(new THREE.PlaneGeometry(4.0, 0.5)),
    mat(0xffffff, 0.8, { map: own(bannerTexture('好好学习天天向上')) }),
  );
  banner.position.set(roomCX, 2.52, ROOM.minZ + 0.03);
  group.add(banner);

  const clockBody = new THREE.Mesh(own(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 28)), mat(0x2b2b2b, 0.5));
  clockBody.rotation.x = Math.PI / 2;
  clockBody.position.set(roomCX + 3.1, 2.5, ROOM.minZ + 0.04);
  group.add(clockBody);
  const clockFace = new THREE.Mesh(own(new THREE.CylinderGeometry(0.17, 0.17, 0.045, 28)), mat(0xfafaf5, 0.6));
  clockFace.rotation.x = Math.PI / 2;
  clockFace.position.set(roomCX + 3.1, 2.5, ROOM.minZ + 0.045);
  group.add(clockFace);
  const hand = (len: number, angle: number, color: number): void => {
    const h = new THREE.Mesh(own(new THREE.BoxGeometry(0.014, len, 0.01)), mat(color, 0.5));
    h.geometry.translate(0, len / 2, 0);
    h.rotation.z = angle;
    h.position.set(roomCX + 3.1, 2.5, ROOM.minZ + 0.07);
    group.add(h);
  };
  hand(0.13, -0.5, 0x1a1a1a);
  hand(0.09, 2.0, 0x1a1a1a);

  // ---------- 后墙黑板报与挂图 ----------
  const report = new THREE.Mesh(
    own(new THREE.PlaneGeometry(4.2, 1.5)),
    mat(0xffffff, 0.85, { map: own(blackboardReportTexture()) }),
  );
  report.rotation.y = Math.PI;
  report.position.set(roomCX, 1.6, ROOM.maxZ - 0.035);
  group.add(report);
  addBox(4.36, 0.07, 0.06, roomCX, 2.38, ROOM.maxZ - 0.035, frameWood);
  addBox(4.36, 0.07, 0.06, roomCX, 0.82, ROOM.maxZ - 0.035, frameWood);

  const addPoster = (kind: 'award' | 'schedule' | 'motto', x: number, z: number, y: number, rotY: number): void => {
    const poster = new THREE.Mesh(
      own(new THREE.PlaneGeometry(0.5, 0.62)),
      mat(0xffffff, 0.9, { map: own(posterTexture(kind)) }),
    );
    poster.rotation.y = rotY;
    poster.position.set(x, y, z);
    group.add(poster);
    addBox(0.54, 0.66, 0.012, x - Math.sin(rotY) * 0.008, y, z - Math.cos(rotY) * 0.008, frameWood).rotation.y = rotY;
  };
  addPoster('schedule', ROOM.maxX - 0.03, 0.9, 1.75, -Math.PI / 2);
  addPoster('motto', ROOM.minX + 0.03, 0.75, 1.75, Math.PI / 2);
  addPoster('award', ROOM.minX + 0.03, 11.2, 1.8, Math.PI / 2);
  addPoster('award', ROOM.maxX - 0.03, 11.3, 1.8, -Math.PI / 2);

  // ---------- 讲台 ----------
  const podiumTex = own(woodTexture('#a9773f', '#6d4423', 3, 1));
  const podium = new THREE.Mesh(
    own(
      new RoundedBoxGeometry(
        PODIUM.maxX - PODIUM.minX,
        PODIUM.height,
        PODIUM.maxZ - PODIUM.minZ,
        3,
        0.02,
      ),
    ),
    mat(0xffffff, 0.55, { map: podiumTex }),
  );
  podium.position.set(
    (PODIUM.minX + PODIUM.maxX) / 2,
    PODIUM.height / 2,
    (PODIUM.minZ + PODIUM.maxZ) / 2,
  );
  podium.castShadow = true;
  podium.receiveShadow = true;
  group.add(podium);

  // ---------- 地面阳光光斑（加色贴花，模拟窗格投影） ----------
  const sunPatchMat = own(
    new THREE.MeshBasicMaterial({
      color: 0xfff0c8,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  for (const z of windowZs) {
    for (let i = 0; i < 2; i++) {
      const patch = new THREE.Mesh(own(new THREE.PlaneGeometry(1.5, 0.62)), sunPatchMat);
      patch.rotation.x = -Math.PI / 2;
      patch.rotation.z = 0.18;
      patch.position.set(ROOM.maxX - 1.5 - i * 0.05, 0.004, z - 0.4 + i * 0.72);
      group.add(patch);
    }
  }

  scene.add(group);
  return () => {
    for (const o of owned) o.dispose();
    scene.remove(group);
  };
}
