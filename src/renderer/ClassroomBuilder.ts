import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  CHALK_BOX_SPOT,
  CORRIDOR,
  DOORS,
  DOOR_HEIGHT,
  OFFICE,
  OFFICE_DOORS,
  PODIUM,
  ROOM,
  WALL_HEIGHT,
} from '../data/maps';
import { CCTV_CAMERAS } from '../data/teachers';
import type { ColliderBox } from '../types/game';
import { CurtainSway, DustMotes } from './ambient';
import { ellipsoid, merge, tinted } from './figureGeometry';
import { PAL, SUN_DIR } from './palette';
import { Batch, box, clockParts, curtainPanel, cyl, cylX, cylZ, rbox, withSway, worldUV } from './staticGeo';
import {
  bannerTexture,
  blackboardReportTexture,
  blackboardTexture,
  ceilingTileTexture,
  curtainTexture,
  dustTexture,
  lightShaftTexture,
  lampGlowTexture,
  noticeBoardTexture,
  posterTexture,
  signTexture,
  speakerGrilleTexture,
  sunPatchTexture,
  terrazzoTexture,
  wallPaintTexture,
  windowViewTexture,
  woodFloorTexture,
  woodTexture,
} from './textures';

/**
 * 吊顶材质：**不受光**。上一版是「受光 + map + emissiveMap」，教室补光（离天花板只有 0.3m）
 * 和黑板灯（0.15m）会在板面上烧出一大块下面没有灯具的白斑。
 * 导出出来是为了让测试钉住「不受光」这条。
 */
export function ceilingMaterial(tex: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: 0xdedad0, map: tex });
}

export interface ClassroomView {
  /** 每帧推进环境动画（吊扇慢转、挂钟秒针、窗帘轻摆、光柱浮尘） */
  update(timeSec: number): void;
  dispose(): void;
}

/** 墙裙高度与厚度（纯视觉，贴在墙体内侧）。 */
const WAINSCOT_H = 1.1;
const WAINSCOT_T = 0.02;
const RAIL_H = 0.045;
const SKIRT_H = 0.1;

/** 教室窗（外墙内侧，纯装饰）的位置与尺寸。 */
const WINDOW_ZS = [2.0, 4.9, 7.8, 10.7];
const WINDOW_W = 1.8;
const WINDOW_H = 1.35;
const WINDOW_Y0 = 0.98;

/** 太阳方向：光从 +x 上方斜射进来，z 分量为 0（原因见 palette.ts 的 SUN_DIR）。 */
const SUN_DX = SUN_DIR.dx;
const SUN_DZ = SUN_DIR.dz;

/** 确定性伪随机：绿植 / 粉笔的摆放每次一致。 */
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
 * 教室 / 走廊 / 办公室外壳：地板、墙体、墙裙腰线、天花板与灯具、吊扇、窗与窗帘、暖气片、
 * 窗台绿植、门套与敞开的门扇、班级牌、黑板与板槽、粉笔盒、挂钟、喇叭、探头、后墙黑板报、
 * 讲台、公告栏、阳光光斑与光柱、窗帘轻摆与光柱浮尘（ambient.ts）。
 *
 * 约束：**只画外观，不改任何碰撞**。墙体仍然直接由碰撞盒生成；所有装饰件要么贴墙
 * （凸出 ≤ 0.2m，人物碰撞半径 0.28m，镜头不会穿进去）、要么在天花板 / 2m 以上、
 * 要么落在窗台 / 黑板槽上，不进入可行走区域。墙体与天花板不投影（否则阳光进不来）。
 */
export function buildClassroom(scene: THREE.Scene, colliders: readonly ColliderBox[]): ClassroomView {
  const group = new THREE.Group();
  group.name = 'classroom';
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const batch = new Batch();

  const paintMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, vertexColors: true }));
  const metalMat = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.18, vertexColors: true }),
  );
  const paint = (geo: THREE.BufferGeometry, hex: number): void => {
    batch.add('paint', paintMat, tinted(geo, hex));
  };
  const metal = (geo: THREE.BufferGeometry, hex: number): void => {
    batch.add('metal', metalMat, tinted(geo, hex));
  };

  const roomW = ROOM.maxX - ROOM.minX;
  const roomD = ROOM.maxZ - ROOM.minZ;
  const roomCX = (ROOM.minX + ROOM.maxX) / 2;
  const roomCZ = (ROOM.minZ + ROOM.maxZ) / 2;
  const corW = CORRIDOR.maxX - CORRIDOR.minX;
  const corCX = (CORRIDOR.minX + CORRIDOR.maxX) / 2;

  // ---------- 地板 ----------
  const roomFloor = new THREE.Mesh(
    own(new THREE.PlaneGeometry(roomW, roomD)),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, map: own(woodFloorTexture(roomW / 1.6, roomD / 1.6)) })),
  );
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.set(roomCX, 0, roomCZ);
  roomFloor.receiveShadow = true;
  group.add(roomFloor);

  const corFloor = new THREE.Mesh(
    own(new THREE.PlaneGeometry(corW, roomD)),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, map: own(terrazzoTexture(corW / 0.9, roomD / 0.9)) })),
  );
  corFloor.rotation.x = -Math.PI / 2;
  corFloor.position.set(corCX, 0, roomCZ);
  corFloor.receiveShadow = true;
  group.add(corFloor);

  // 门洞地面（隔墙厚度范围内）+ 门槛条
  for (const d of DOORS) {
    const len = d.maxZ - d.minZ;
    const mid = (d.minZ + d.maxZ) / 2;
    const mesh = new THREE.Mesh(
      own(new THREE.PlaneGeometry(ROOM.minX - CORRIDOR.maxX, len)),
      own(new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.7 })),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((ROOM.minX + CORRIDOR.maxX) / 2, 0, mid);
    mesh.receiveShadow = true;
    group.add(mesh);
    paint(box(ROOM.minX - CORRIDOR.maxX, 0.012, len, (ROOM.minX + CORRIDOR.maxX) / 2, 0.006, mid), PAL.baseboard);
  }

  // ---------- 墙体（由碰撞盒生成，保证视觉与碰撞一致） ----------
  const wallMat = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, map: own(wallPaintTexture()) }),
  );
  for (const c of colliders) {
    if (c.tag !== 'wall') continue;
    const sx = c.max.x - c.min.x;
    const sy = c.max.y - c.min.y;
    const sz = c.max.z - c.min.z;
    const geo = worldUV(
      new THREE.BoxGeometry(sx, sy, sz).translate(
        (c.min.x + c.max.x) / 2,
        (c.min.y + c.max.y) / 2,
        (c.min.z + c.max.z) / 2,
      ),
      3,
    );
    batch.add('wall', wallMat, geo);
  }

  // ---------- 墙裙、腰线与踢脚线 ----------
  /** 沿 z 方向贴一条墙裙（x 固定，dir = 墙裙朝哪一侧凸出）。 */
  const wainscotAlongZ = (x: number, z0: number, z1: number, dir: 1 | -1, hex: number = PAL.wainscot): void => {
    if (z1 - z0 < 0.05) return;
    const len = z1 - z0;
    const mid = (z0 + z1) / 2;
    paint(box(WAINSCOT_T, WAINSCOT_H, len, x + dir * (WAINSCOT_T / 2), WAINSCOT_H / 2, mid), hex);
    paint(box(WAINSCOT_T + 0.014, RAIL_H, len, x + dir * (WAINSCOT_T / 2 + 0.007), WAINSCOT_H + RAIL_H / 2, mid), PAL.rail);
    paint(box(WAINSCOT_T + 0.008, SKIRT_H, len, x + dir * (WAINSCOT_T / 2 + 0.004), SKIRT_H / 2, mid), PAL.baseboard);
  };
  /** 沿 x 方向贴一条墙裙（z 固定，dir = 墙裙朝哪一侧凸出）。 */
  const wainscotAlongX = (z: number, x0: number, x1: number, dir: 1 | -1, hex: number = PAL.wainscot): void => {
    const len = x1 - x0;
    const mid = (x0 + x1) / 2;
    paint(box(len, WAINSCOT_H, WAINSCOT_T, mid, WAINSCOT_H / 2, z + dir * (WAINSCOT_T / 2)), hex);
    paint(box(len, RAIL_H, WAINSCOT_T + 0.014, mid, WAINSCOT_H + RAIL_H / 2, z + dir * (WAINSCOT_T / 2 + 0.007)), PAL.rail);
    paint(box(len, SKIRT_H, WAINSCOT_T + 0.008, mid, SKIRT_H / 2, z + dir * (WAINSCOT_T / 2 + 0.004)), PAL.baseboard);
  };
  // 教室前墙 / 后墙 / 右墙
  wainscotAlongX(ROOM.minZ, ROOM.minX, ROOM.maxX, 1);
  wainscotAlongX(ROOM.maxZ, ROOM.minX, ROOM.maxX, -1);
  wainscotAlongZ(ROOM.maxX, ROOM.minZ, ROOM.maxZ, -1);
  // 教室左墙（隔墙）：在门洞处断开
  {
    let cursor: number = ROOM.minZ;
    for (const d of DOORS) {
      wainscotAlongZ(ROOM.minX, cursor, d.minZ, 1);
      cursor = d.maxZ;
    }
    wainscotAlongZ(ROOM.minX, cursor, ROOM.maxZ, 1);
  }
  // 走廊两侧
  wainscotAlongZ(CORRIDOR.minX, ROOM.minZ, ROOM.maxZ, 1);
  {
    let cursor: number = ROOM.minZ;
    for (const d of DOORS) {
      wainscotAlongZ(CORRIDOR.maxX, cursor, d.minZ, -1);
      cursor = d.maxZ;
    }
    wainscotAlongZ(CORRIDOR.maxX, cursor, ROOM.maxZ, -1);
  }
  wainscotAlongX(ROOM.minZ, CORRIDOR.minX, CORRIDOR.maxX, 1);
  wainscotAlongX(ROOM.maxZ, CORRIDOR.minX, CORRIDOR.maxX, -1);
  // 办公室：木饰面墙裙（门洞处断开）
  {
    let cursor: number = OFFICE.minX;
    for (const d of OFFICE_DOORS) {
      wainscotAlongX(OFFICE.minZ, cursor, d.minX, 1, PAL.officePanel);
      cursor = d.maxX;
    }
    wainscotAlongX(OFFICE.minZ, cursor, OFFICE.maxX, 1, PAL.officePanel);
  }
  wainscotAlongX(OFFICE.maxZ, OFFICE.minX, OFFICE.maxX, -1, PAL.officePanel);
  wainscotAlongZ(OFFICE.minX, OFFICE.minZ, OFFICE.maxZ, 1, PAL.officePanel);
  wainscotAlongZ(OFFICE.maxX, OFFICE.minZ, OFFICE.maxZ, -1, PAL.officePanel);

  // ---------- 天花板与灯具 ----------
  // 矿棉板吊顶用**不受光**材质（2026-12-12 第二轮）：上一版是「受光 + map + emissiveMap」，
  // 教室补光（离天花板只有 0.3m）和黑板灯（0.15m）会在板面上烧出一大块下面没有灯具的白斑。
  // 吊顶的亮度本来就该是均匀的（灯盘自己发光），所以改成固定亮度，灯盘周围另贴一圈光晕交代「亮从哪来」。
  const addCeiling = (w: number, d: number, cx: number, cz: number): void => {
    const tex = own(ceilingTileTexture(w / 0.6, d / 0.6));
    const mat = own(ceilingMaterial(tex));
    const mesh = new THREE.Mesh(own(new THREE.PlaneGeometry(w, d)), mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(cx, WALL_HEIGHT, cz);
    group.add(mesh);
  };
  addCeiling(roomW, roomD, roomCX, roomCZ);
  addCeiling(corW, roomD, corCX, roomCZ);
  addCeiling(OFFICE.maxX - OFFICE.minX, OFFICE.maxZ - OFFICE.minZ, (OFFICE.minX + OFFICE.maxX) / 2, (OFFICE.minZ + OFFICE.maxZ) / 2);

  const lampMat = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 1.7, roughness: 0.4 }),
  );
  // 灯盘在天花板上的光晕（加色贴花）：吊顶不受光之后，靠这圈光晕交代「亮从哪来」
  const glowMat = own(
    new THREE.MeshBasicMaterial({
      map: own(lampGlowTexture()),
      color: 0xfff3dc,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  /** 日光灯盘：白色灯盘 + 两根灯管 + 天花板光晕。alongZ = 灯管沿 z 方向。 */
  const addLamp = (x: number, z: number, alongZ: boolean): void => {
    const w = alongZ ? 0.22 : 1.32;
    const d = alongZ ? 1.32 : 0.22;
    paint(box(w, 0.04, d, x, WALL_HEIGHT - 0.02, z), PAL.frameWhite);
    batch.add(
      'lampGlow',
      glowMat,
      new THREE.PlaneGeometry(alongZ ? 1.3 : 2.7, alongZ ? 2.7 : 1.3)
        .rotateX(Math.PI / 2)
        .translate(x, WALL_HEIGHT - 0.004, z),
    );
    for (const off of [-0.05, 0.05]) {
      const tube = alongZ
        ? cylZ(0.017, 1.22, 10, x + off, WALL_HEIGHT - 0.058, z)
        : cylX(0.017, 1.22, 10, x, WALL_HEIGHT - 0.058, z + off);
      batch.add('lamp', lampMat, tube);
    }
  };
  for (const lx of [roomCX - 2.6, roomCX + 2.6]) {
    for (const lz of [roomCZ - 3.2, roomCZ, roomCZ + 3.2]) addLamp(lx, lz, false);
  }
  for (const lz of [3.0, 8.8]) addLamp(corCX, lz, true);
  addLamp((OFFICE.minX + OFFICE.maxX) / 2, (OFFICE.minZ + OFFICE.maxZ) / 2, false);

  // ---------- 吊扇（静止叶片会显得教室没通电，慢转由 update 驱动） ----------
  const fans: THREE.Mesh[] = [];
  const addFan = (x: number, z: number): void => {
    paint(cyl(0.018, 0.018, 0.3, 10, x, WALL_HEIGHT - 0.15, z), PAL.steelDark);
    paint(cyl(0.1, 0.075, 0.07, 18, x, WALL_HEIGHT - 0.33, z), PAL.frameWhite);
    const parts: THREE.BufferGeometry[] = [tinted(cyl(0.06, 0.06, 0.05, 16, 0, 0, 0), PAL.frameWhite)];
    for (let i = 0; i < 3; i++) {
      parts.push(
        tinted(
          new THREE.BoxGeometry(0.6, 0.012, 0.13).translate(0.36, 0, 0).rotateY((i * Math.PI * 2) / 3),
          PAL.frameWhite,
        ),
      );
    }
    // 叶片朝下的一面晒不到太阳、也够不着灯：给一点暖色自发光当作地面 / 课桌的反光，否则叶片会黑成一片
    const fanMat = own(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.6, emissive: 0xa39a8a, emissiveIntensity: 0.8 }),
    );
    const rotor = new THREE.Mesh(own(merge(parts)), fanMat);
    rotor.position.set(x, WALL_HEIGHT - 0.39, z);
    rotor.castShadow = false;
    group.add(rotor);
    fans.push(rotor);
  };
  addFan(roomCX - 2.6, roomCZ - 1.6);
  addFan(roomCX + 2.6, roomCZ + 1.6);

  // ---------- 窗、窗帘、暖气片、窗台绿植 ----------
  const glassA = own(new THREE.MeshBasicMaterial({ map: own(windowViewTexture(false)) }));
  const glassB = own(new THREE.MeshBasicMaterial({ map: own(windowViewTexture(true)) }));
  const curtainMat = own(
    new THREE.MeshStandardMaterial({ map: own(curtainTexture()), roughness: 0.92, side: THREE.DoubleSide }),
  );

  const addPlant = (x: number, y: number, z: number, seed: number): void => {
    const r = seeded(seed);
    paint(cyl(0.06, 0.044, 0.08, 12, x, y + 0.04, z), PAL.pot);
    paint(cyl(0.052, 0.052, 0.012, 12, x, y + 0.078, z), PAL.soil);
    const leaves = 5 + Math.floor(r() * 3);
    for (let i = 0; i < leaves; i++) {
      const len = 0.06 + r() * 0.05;
      const leaf = ellipsoid(0.024, 0.004, len, 0, 0, len * 0.9, 8, 6)
        .rotateX(-(0.45 + r() * 0.5))
        .rotateY((i / leaves) * Math.PI * 2 + r() * 0.6)
        .translate(x, y + 0.085 + r() * 0.02, z);
      paint(leaf, i % 2 === 0 ? PAL.leaf : PAL.leafDeep);
    }
  };

  const addRadiator = (x: number, z: number, dir: 1 | -1): void => {
    const fins = 10;
    const gap = 0.075;
    const total = fins * gap;
    for (let i = 0; i < fins; i++) {
      paint(
        rbox(0.09, 0.55, 0.05, 0.016, x + dir * 0.07, 0.42, z - total / 2 + gap * (i + 0.5)),
        PAL.radiator,
      );
    }
    metal(cylZ(0.018, total + 0.12, 10, x + dir * 0.07, 0.2, z), PAL.steel);
    metal(cylZ(0.018, total + 0.12, 10, x + dir * 0.07, 0.64, z), PAL.steel);
    metal(cyl(0.014, 0.014, 0.2, 8, x + dir * 0.07, 0.1, z - total / 2 - 0.04), PAL.steel);
  };

  const addWindow = (x: number, z: number, facing: 1 | -1, index: number, decorate: boolean): void => {
    const cy = WINDOW_Y0 + WINDOW_H / 2;
    const fx = x + facing * 0.02;
    // 窗框：外框 + 两根竖梃 + 一道横档
    paint(box(0.06, WINDOW_H + 0.12, 0.09, fx, cy, z - WINDOW_W / 2 - 0.045), PAL.frameWhite);
    paint(box(0.06, WINDOW_H + 0.12, 0.09, fx, cy, z + WINDOW_W / 2 + 0.045), PAL.frameWhite);
    paint(box(0.06, 0.09, WINDOW_W + 0.18, fx, WINDOW_Y0 + WINDOW_H + 0.045, z), PAL.frameWhite);
    paint(box(0.06, 0.09, WINDOW_W + 0.18, fx, WINDOW_Y0 - 0.045, z), PAL.frameWhite);
    for (const dz of [-WINDOW_W / 6, WINDOW_W / 6]) paint(box(0.045, WINDOW_H, 0.05, fx, cy, z + dz), PAL.frameWhite);
    paint(box(0.045, 0.05, WINDOW_W, fx, WINDOW_Y0 + WINDOW_H * 0.68, z), PAL.frameWhite);
    // 玻璃：窗外景色（不受光，自带亮度）
    const glass = new THREE.PlaneGeometry(WINDOW_W, WINDOW_H)
      .rotateY(facing === 1 ? Math.PI / 2 : -Math.PI / 2)
      .translate(x + facing * 0.012, cy, z);
    batch.add(index % 2 === 0 ? 'glassA' : 'glassB', index % 2 === 0 ? glassA : glassB, glass);
    // 窗台板
    paint(box(0.17, 0.045, WINDOW_W + 0.36, x + facing * 0.085, WINDOW_Y0 - 0.09, z), PAL.sill);
    if (!decorate) return;
    // 窗帘杆 + 两侧窗帘
    metal(cylZ(0.013, WINDOW_W + 0.56, 10, x + facing * 0.075, WINDOW_Y0 + WINDOW_H + 0.16, z), PAL.steel);
    for (const side of [-1, 1]) {
      batch.add(
        'curtain',
        curtainMat,
        withSway(
          curtainPanel(0.36, 1.52, 0.055, 3, x + facing * 0.05, cy + 0.06, z + side * (WINDOW_W / 2 + 0.1), facing, 6),
          cy + 0.06 + 0.76,
          1.52,
        ),
      );
    }
    addRadiator(x, z, facing);
    // 窗台绿植：每扇窗摆 1~2 盆，位置由种子决定
    const r = seeded(index * 7 + 3);
    const count = 1 + (r() < 0.6 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const pz = z + (count === 1 ? (r() - 0.5) * 0.9 : i === 0 ? -0.45 : 0.5);
      addPlant(x + facing * 0.1, WINDOW_Y0 - 0.068, pz, index * 31 + i * 17 + 5);
    }
  };
  WINDOW_ZS.forEach((z, i) => addWindow(ROOM.maxX, z, -1, i, true));
  [2.6, 5.9, 9.2].forEach((z, i) => addWindow(CORRIDOR.minX, z, 1, i + 1, false));

  // ---------- 门套、敞开的门扇、班级牌 ----------
  const doorWood = own(woodTexture('#9a6b42', '#5d3d22', 1, 2));
  const doorMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, map: doorWood }));
  const classSign = own(new THREE.MeshStandardMaterial({ map: own(signTexture('高二（3）班')), roughness: 0.7 }));
  for (const d of DOORS) {
    const cx = (ROOM.minX + CORRIDOR.maxX) / 2;
    const thick = ROOM.minX - CORRIDOR.maxX + 0.04;
    const len = d.maxZ - d.minZ;
    const mid = (d.minZ + d.maxZ) / 2;
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(thick, DOOR_HEIGHT, 0.07).translate(cx, DOOR_HEIGHT / 2, d.minZ + 0.035));
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(thick, DOOR_HEIGHT, 0.07).translate(cx, DOOR_HEIGHT / 2, d.maxZ - 0.035));
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(thick, 0.08, len + 0.14).translate(cx, DOOR_HEIGHT + 0.04, mid));
    // 敞开的门扇：180° 贴在教室一侧的隔墙上（凸出 5cm，不进可行走区）
    const front = d.id === 'front';
    const dir = front ? -1 : 1;
    const leafW = 0.96;
    const lz = front ? d.minZ - 0.02 - leafW / 2 : d.maxZ + 0.02 + leafW / 2;
    const lx = ROOM.minX + 0.032;
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(0.045, DOOR_HEIGHT - 0.06, leafW).translate(lx, (DOOR_HEIGHT - 0.06) / 2 + 0.02, lz));
    paint(box(0.012, 0.72, 0.72, lx + 0.026, 0.56, lz), PAL.woodDark);
    paint(box(0.012, 0.82, 0.72, lx + 0.026, 1.52, lz), PAL.woodDark);
    paint(box(0.014, 0.62, 0.52, lx + 0.028, 1.56, lz), PAL.sky);
    metal(box(0.05, 0.03, 0.14, lx + 0.05, 1.0, lz - dir * 0.36), PAL.alu);
    // 走廊一侧的班级牌
    const signZ = front ? d.minZ - 0.34 : d.maxZ + 0.34;
    batch.add(
      'classSign',
      classSign,
      new THREE.PlaneGeometry(0.44, 0.15).rotateY(-Math.PI / 2).translate(CORRIDOR.maxX - 0.012, 1.95, signZ),
    );
    paint(box(0.012, 0.19, 0.48, CORRIDOR.maxX - 0.006, 1.95, signZ), PAL.woodDeep);
  }
  // 办公室门牌（教室 / 走廊一侧的门楣上）
  const officeSign = own(new THREE.MeshStandardMaterial({ map: own(signTexture('教师办公室', '#2b3f5c')), roughness: 0.7 }));
  for (const d of OFFICE_DOORS) {
    const sx = (d.minX + d.maxX) / 2;
    batch.add('officeSign', officeSign, new THREE.PlaneGeometry(0.62, 0.2).rotateY(Math.PI).translate(sx, 2.34, ROOM.maxZ - 0.012));
    paint(box(0.66, 0.24, 0.012, sx, 2.34, ROOM.maxZ - 0.006), PAL.woodDeep);
  }

  // ---------- 黑板、板槽、粉笔盒、板擦 ----------
  const boardW = 4.6;
  const boardH = 1.3;
  const boardY = 1.55;
  // 黑板自带一点自发光（贴图同时当 emissiveMap）：黑板灯为了不把讲台上的老师打成过曝白团，
  // 强度已经压低，粉笔字靠这点自发光保持清楚。
  const boardTex = own(blackboardTexture());
  const board = new THREE.Mesh(
    own(new THREE.PlaneGeometry(boardW, boardH)),
    own(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        map: boardTex,
        emissive: 0xffffff,
        emissiveMap: boardTex,
        emissiveIntensity: 0.28,
      }),
    ),
  );
  board.position.set(roomCX, boardY, ROOM.minZ + 0.035);
  group.add(board);
  const frameZ = ROOM.minZ + 0.035;
  paint(box(boardW + 0.16, 0.07, 0.07, roomCX, boardY + boardH / 2 + 0.035, frameZ), PAL.woodDark);
  paint(box(boardW + 0.16, 0.07, 0.07, roomCX, boardY - boardH / 2 - 0.035, frameZ), PAL.woodDark);
  paint(box(0.07, boardH + 0.14, 0.07, roomCX - boardW / 2 - 0.035, boardY, frameZ), PAL.woodDark);
  paint(box(0.07, boardH + 0.14, 0.07, roomCX + boardW / 2 + 0.035, boardY, frameZ), PAL.woodDark);
  // 板槽：比旧版深一点，粉笔盒能放得稳
  const trayY = boardY - boardH / 2 - 0.08;
  paint(box(boardW + 0.16, 0.03, 0.14, roomCX, trayY, ROOM.minZ + 0.08), PAL.woodDark);
  paint(box(boardW + 0.16, 0.05, 0.016, roomCX, trayY + 0.02, ROOM.minZ + 0.142), PAL.woodDeep);
  const chalkTrayTop = trayY + 0.015;
  // 粉笔盒（调包任务的靶子，位置对齐 CHALK_BOX_SPOT）
  paint(rbox(0.17, 0.055, 0.1, 0.008, CHALK_BOX_SPOT.x, chalkTrayTop + 0.0275, ROOM.minZ + 0.09), 0xf2d06b);
  paint(box(0.15, 0.006, 0.08, CHALK_BOX_SPOT.x, chalkTrayTop + 0.052, ROOM.minZ + 0.09), 0x6b5a3a);
  const chalkColors = [0xffffff, 0xffe08a, 0xff9a9a, 0xa8d8ff, 0xffffff, 0xb8f0b0];
  chalkColors.forEach((c, i) => {
    paint(
      cylX(0.011, 0.075, 8, CHALK_BOX_SPOT.x - 0.05 + (i % 3) * 0.05, chalkTrayTop + 0.062 + Math.floor(i / 3) * 0.012, ROOM.minZ + 0.075 + Math.floor(i / 3) * 0.03),
      c,
    );
  });
  // 散在板槽里的粉笔 + 板擦
  [0xffffff, 0xffe08a, 0xff9a9a].forEach((c, i) => {
    paint(cylX(0.011, 0.07, 8, roomCX - 1.7 + i * 0.13, chalkTrayTop + 0.011, ROOM.minZ + 0.1 + (i % 2) * 0.02), c);
  });
  paint(rbox(0.15, 0.03, 0.065, 0.008, roomCX + 1.35, chalkTrayTop + 0.03, ROOM.minZ + 0.09), PAL.blue);
  paint(box(0.15, 0.016, 0.066, roomCX + 1.35, chalkTrayTop + 0.008, ROOM.minZ + 0.09), 0xf4f2ea);

  // ---------- 横幅、挂钟、喇叭 ----------
  const banner = new THREE.Mesh(
    own(new THREE.PlaneGeometry(4.0, 0.5)),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, map: own(bannerTexture('好好学习天天向上')) })),
  );
  banner.position.set(roomCX, 2.52, ROOM.minZ + 0.03);
  group.add(banner);

  const clockX = roomCX + 3.1;
  const clockY = 2.5;
  const clockZ = ROOM.minZ + 0.04;
  for (const g of clockParts(clockX, clockY, clockZ, 1)) batch.add('paint', paintMat, g);
  const secondHand = new THREE.Mesh(
    own(tinted(new THREE.BoxGeometry(0.006, 0.16, 0.006).translate(0, 0.06, 0), PAL.red)),
    paintMat,
  );
  secondHand.position.set(clockX, clockY, clockZ + 0.037);
  group.add(secondHand);

  const grilleMat = own(new THREE.MeshStandardMaterial({ map: own(speakerGrilleTexture()), roughness: 0.8 }));
  for (const sx of [0.55, ROOM.maxX - 0.55]) {
    paint(rbox(0.32, 0.24, 0.16, 0.02, sx, 2.72, ROOM.minZ + 0.085), 0xdedbd2);
    batch.add('grille', grilleMat, new THREE.PlaneGeometry(0.27, 0.19).translate(sx, 2.72, ROOM.minZ + 0.167));
  }

  // ---------- 后墙黑板报、卫生角、监控探头 ----------
  const reportTex = own(blackboardReportTexture());
  const report = new THREE.Mesh(
    own(new THREE.PlaneGeometry(4.2, 1.5)),
    own(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        map: reportTex,
        emissive: 0xffffff,
        emissiveMap: reportTex,
        emissiveIntensity: 0.2,
      }),
    ),
  );
  report.rotation.y = Math.PI;
  report.position.set(roomCX, 1.6, ROOM.maxZ - 0.035);
  group.add(report);
  paint(box(4.36, 0.07, 0.06, roomCX, 2.38, ROOM.maxZ - 0.035), PAL.woodDark);
  paint(box(4.36, 0.07, 0.06, roomCX, 0.82, ROOM.maxZ - 0.035), PAL.woodDark);
  paint(box(0.07, 1.63, 0.06, roomCX - 2.15, 1.6, ROOM.maxZ - 0.035), PAL.woodDark);
  paint(box(0.07, 1.63, 0.06, roomCX + 2.15, 1.6, ROOM.maxZ - 0.035), PAL.woodDark);
  // 卫生角：扫把 + 拖把贴墙（凸出 ≤ 9cm）
  const cornerX = 9.4;
  paint(cyl(0.012, 0.012, 1.25, 8, cornerX, 0.63, ROOM.maxZ - 0.06), PAL.woodMid);
  paint(rbox(0.26, 0.16, 0.05, 0.012, cornerX, 0.09, ROOM.maxZ - 0.06), 0xc9a25a);
  paint(cyl(0.012, 0.012, 1.3, 8, cornerX + 0.32, 0.65, ROOM.maxZ - 0.06), PAL.woodMid);
  paint(cyl(0.055, 0.04, 0.15, 12, cornerX + 0.32, 0.08, ROOM.maxZ - 0.06), 0xd8d2c4);
  // 监控探头：机身放在取景位置的后方，监控画面不会拍到自己
  for (const cam of CCTV_CAMERAS) {
    const x = cam.position.x;
    paint(box(0.1, 0.1, 0.02, x, 2.68, ROOM.maxZ - 0.011), PAL.frameWhite);
    paint(cylZ(0.013, 0.26, 8, x, 2.66, ROOM.maxZ - 0.14), PAL.steel);
    paint(new THREE.CylinderGeometry(0.046, 0.052, 0.17, 16).rotateX(Math.PI / 2).translate(x, 2.63, cam.position.z + 0.16), PAL.frameWhite);
    paint(new THREE.CylinderGeometry(0.03, 0.036, 0.03, 16).rotateX(Math.PI / 2).translate(x, 2.63, cam.position.z + 0.065), PAL.steelDark);
    paint(box(0.012, 0.012, 0.012, x + 0.024, 2.665, cam.position.z + 0.075), PAL.red);
  }

  // ---------- 挂图（课程表 / 校训 / 奖状）与开关 ----------
  type PosterKind = 'award' | 'schedule' | 'motto';
  const posterMats: Record<PosterKind, THREE.Material> = {
    award: own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, map: own(posterTexture('award')) })),
    schedule: own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, map: own(posterTexture('schedule')) })),
    motto: own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, map: own(posterTexture('motto')) })),
  };
  /** 挂在 x 墙面上的挂图：facing = 朝哪一侧凸出（教室左墙 +1，右墙 -1）。 */
  const addPoster = (kind: PosterKind, x: number, z: number, y: number, facing: 1 | -1): void => {
    batch.add(
      'poster_' + kind,
      posterMats[kind],
      new THREE.PlaneGeometry(0.5, 0.62)
        .rotateY(facing === 1 ? Math.PI / 2 : -Math.PI / 2)
        .translate(x + facing * 0.016, y, z),
    );
    paint(box(0.012, 0.66, 0.54, x + facing * 0.007, y, z), PAL.woodDark);
  };
  addPoster('schedule', ROOM.minX, 3.3, 1.75, 1);
  addPoster('motto', ROOM.minX, 6.1, 1.75, 1);
  addPoster('award', ROOM.minX, 8.9, 1.75, 1);
  addPoster('motto', ROOM.maxX, 3.45, 1.75, -1);
  addPoster('award', ROOM.maxX, 6.35, 1.75, -1);
  addPoster('schedule', ROOM.maxX, 9.25, 1.75, -1);
  // 开关面板
  paint(rbox(0.014, 0.09, 0.09, 0.004, ROOM.minX + 0.008, 1.3, 2.78), PAL.frameWhite);
  paint(box(0.006, 0.03, 0.03, ROOM.minX + 0.016, 1.3, 2.78), PAL.alu);

  // ---------- 走廊：公告栏与消防箱 ----------
  const notice = new THREE.Mesh(
    own(new THREE.PlaneGeometry(1.5, 0.94)),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, map: own(noticeBoardTexture()) })),
  );
  notice.rotation.y = Math.PI / 2;
  notice.position.set(CORRIDOR.minX + 0.03, 1.62, 4.25);
  group.add(notice);
  paint(box(0.03, 1.0, 1.56, CORRIDOR.minX + 0.015, 1.62, 4.25), PAL.woodDark);
  paint(rbox(0.16, 0.56, 0.4, 0.02, CORRIDOR.minX + 0.09, 0.62, 7.55), PAL.red);
  paint(box(0.02, 0.2, 0.2, CORRIDOR.minX + 0.172, 0.72, 7.55), 0xf4f2ea);
  metal(cyl(0.02, 0.02, 0.3, 10, CORRIDOR.minX + 0.13, 0.24, 7.55), PAL.steelDark);
  // 走廊内墙（教室隔墙的走廊一侧）也挂三张，免得整面墙空着
  addPoster('motto', CORRIDOR.maxX, 4.0, 1.75, -1);
  addPoster('award', CORRIDOR.maxX, 6.1, 1.75, -1);
  addPoster('motto', CORRIDOR.maxX, 8.2, 1.75, -1);

  // ---------- 讲台 ----------
  const podiumTex = own(woodTexture('#a9773f', '#6d4423', 3, 1));
  const podium = new THREE.Mesh(
    own(
      new RoundedBoxGeometry(
        PODIUM.maxX - PODIUM.minX,
        PODIUM.height - 0.02,
        PODIUM.maxZ - PODIUM.minZ,
        3,
        0.02,
      ),
    ),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, map: podiumTex })),
  );
  const podCX = (PODIUM.minX + PODIUM.maxX) / 2;
  const podCZ = (PODIUM.minZ + PODIUM.maxZ) / 2;
  podium.position.set(podCX, (PODIUM.height - 0.02) / 2, podCZ);
  podium.castShadow = true;
  podium.receiveShadow = true;
  group.add(podium);
  // 台面 + 前沿防滑条
  paint(
    rbox(PODIUM.maxX - PODIUM.minX + 0.03, 0.024, PODIUM.maxZ - PODIUM.minZ + 0.03, 0.008, podCX, PODIUM.height - 0.012, podCZ),
    PAL.woodLight,
  );
  paint(box(PODIUM.maxX - PODIUM.minX, 0.014, 0.03, podCX, PODIUM.height - 0.006, PODIUM.maxZ - 0.03), PAL.woodDeep);

  // ---------- 阳光光斑与光柱（加色，模拟窗格投影与空气里的光） ----------
  const sunMat = own(
    new THREE.MeshBasicMaterial({
      map: own(sunPatchTexture()),
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const shaftMat = own(
    new THREE.MeshBasicMaterial({
      map: own(lightShaftTexture()),
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const midY = WINDOW_Y0 + WINDOW_H / 2;
  for (const z of WINDOW_ZS) {
    const patchX = ROOM.maxX - SUN_DX * midY;
    const patchZ = z + SUN_DZ * midY;
    batch.add(
      'sun',
      sunMat,
      new THREE.PlaneGeometry(WINDOW_W, WINDOW_H * SUN_DX * 1.15)
        .rotateX(-Math.PI / 2)
        .rotateY(Math.PI / 2)
        .translate(patchX, 0.006, patchZ),
    );
    // 三片光柱：窗口上沿 / 中线 / 下沿各自连到地面对应位置
    for (const y of [WINDOW_Y0 + WINDOW_H, midY, WINDOW_Y0]) {
      const x0 = ROOM.maxX - 0.03;
      const x1 = ROOM.maxX - SUN_DX * y;
      const z1 = z + SUN_DZ * y;
      const hw = WINDOW_W / 2 - 0.06;
      const pos = [
        x0, y, z - hw, x0, y, z + hw, x1, 0.02, z1 + hw,
        x0, y, z - hw, x1, 0.02, z1 + hw, x1, 0.02, z1 - hw,
      ];
      const uv = [0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      batch.add('shaft', shaftMat, g);
    }
  }

  batch.build(group, owned);

  // 窗帘轻摆（合批后的窗帘网格逐顶点位移）与光柱浮尘（每扇窗 26 粒）
  const curtainMesh = group.getObjectByName('curtain') as THREE.Mesh;
  const sway = new CurtainSway(curtainMesh.geometry, 0.02);
  const dust = new DustMotes(
    WINDOW_ZS.map((z) => ({
      x: ROOM.maxX - 0.04,
      z,
      y0: WINDOW_Y0,
      height: WINDOW_H,
      width: WINDOW_W,
      count: 26,
      sunDx: SUN_DX,
      sunDz: SUN_DZ,
    })),
    own(dustTexture()),
  );
  group.add(dust.points);
  scene.add(group);

  return {
    update(timeSec: number): void {
      for (let i = 0; i < fans.length; i++) fans[i].rotation.y = timeSec * (2.2 + i * 0.15);
      secondHand.rotation.z = -Math.floor(timeSec) * ((Math.PI * 2) / 60);
      sway.update(timeSec);
      dust.update(timeSec);
    },
    dispose(): void {
      dust.dispose();
      for (const o of owned) o.dispose();
      scene.remove(group);
    },
  };
}
