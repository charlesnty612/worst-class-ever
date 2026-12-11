import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  DOOR_HEIGHT,
  LUNCH_SPOT,
  OFFICE,
  OFFICE_CABINET,
  OFFICE_DESK,
  OFFICE_DOORS,
  PLIERS_SPOT,
  ROOM,
} from '../data/maps';
import { CurtainSway, DustMotes } from './ambient';
import { ellipsoid, merge, tinted } from './figureGeometry';
import { PAL, SUN_DIR } from './palette';
import { Batch, box, clockParts, curtainPanel, cyl, cylX, cylZ, rbox, withSway } from './staticGeo';
import { pliersGeometry } from './propGeometry';
import {
  calendarTexture,
  curtainTexture,
  dustTexture,
  laptopScreenTexture,
  lightShaftTexture,
  paperTexture,
  pennantTexture,
  posterTexture,
  rugTexture,
  signTexture,
  sunPatchTexture,
  terrazzoTexture,
  windowViewTexture,
  woodTexture,
} from './textures';
import type { DoorEntity } from '../types/game';

export interface OfficeView {
  /**
   * 每帧把门扇转到当前开合角度；
   * state.pliersTaken = 钳子已被拿走（文件柜上的模型隐藏）；
   * state.lunchEaten = 午饭已被偷吃（饭盒里的饭菜清空，只剩空盒）；
   * timeSec = 引擎时间（秒），驱动窗帘轻摆与光柱浮尘；不传就保持静止。
   */
  update(
    doors: readonly DoorEntity[],
    state?: { pliersTaken?: boolean; lunchEaten?: boolean },
    timeSec?: number,
  ): void;
  dispose(): void;
}

/** 太阳方向：光从 +x 上方斜射进来，z 分量为 0（原因见 palette.ts 的 SUN_DIR）。 */
const SUN_DX = SUN_DIR.dx;
const SUN_DZ = SUN_DIR.dz;
const WIN = { z: 14.35, w: 1.1, y0: 1.05, h: 1.25 };

/** 确定性伪随机：书架上的书每次摆得一样。 */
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

/** 地毯尺寸（纯平面装饰，厚 1.2cm，不参与碰撞）。导出出来是为了让测试钉住「厚度 ≤ 2cm」。 */
export const RUG = { w: 2.3, d: 1.63, h: 0.012 } as const;

/**
 * 挂在衣帽钩上的外套（纯装饰）：收腰衣身 + 斜肩 + 两只垂下的袖子 + 翻领 + 门襟纽扣 + 口袋盖。
 * 全部建在世界坐标里、贴在墙的 -z 一侧；凸出墙面 ≤ 0.11m（D62 贴墙件上限 0.2m）。
 * 上一版是两片圆角板（看着像毛巾），这一版按外套的轮廓拆件。
 * @param x 领口中心 x
 * @param topY 领口高度
 * @param wallZ 墙面 z（外套朝 -z 挂）
 * @param len 衣长
 */
export function coatParts(
  x: number,
  topY: number,
  wallZ: number,
  len: number,
  body: number,
  trim: number,
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const zc = wallZ - 0.05;
  const torso = new RoundedBoxGeometry(0.36, len, 0.07, 3, 0.03);
  const tp = torso.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    // 上宽下窄：领口 1.0 → 下摆 0.86
    const t = 0.5 - tp.getY(i) / len;
    tp.setX(i, tp.getX(i) * (1 - 0.14 * t));
  }
  parts.push(tinted(torso.translate(x, topY - len / 2, zc), body));
  for (const s of [-1, 1]) {
    // 斜肩：外侧向下斜
    parts.push(
      tinted(
        new RoundedBoxGeometry(0.15, 0.07, 0.074, 2, 0.03)
          .rotateZ(s * -0.38)
          .translate(x + s * 0.145, topY - 0.04, zc),
        body,
      ),
    );
    // 袖子：从肩头垂下，略向外撇；压扁成贴墙的扁筒
    parts.push(
      tinted(
        new THREE.CylinderGeometry(0.055, 0.046, len * 0.72, 12)
          .scale(1, 1, 0.62)
          .translate(0, -len * 0.36, 0)
          .rotateZ(s * 0.06)
          .translate(x + s * 0.19, topY - 0.06, zc - 0.004),
        body,
      ),
    );
    parts.push(
      tinted(
        new THREE.CylinderGeometry(0.049, 0.049, 0.034, 12)
          .scale(1, 1, 0.66)
          .translate(0, -len * 0.72, 0)
          .rotateZ(s * 0.06)
          .translate(x + s * 0.19, topY - 0.06, zc - 0.004),
        trim,
      ),
    );
    // 翻领：上窄下宽的 V 形
    parts.push(
      tinted(
        new THREE.BoxGeometry(0.07, 0.22, 0.012)
          .rotateZ(s * 0.3)
          .translate(x + s * 0.048, topY - 0.13, zc - 0.041),
        trim,
      ),
    );
    parts.push(tinted(new THREE.BoxGeometry(0.1, 0.032, 0.01).translate(x + s * 0.1, topY - len * 0.7, zc - 0.04), trim));
  }
  parts.push(tinted(new RoundedBoxGeometry(0.18, 0.055, 0.078, 2, 0.024).translate(x, topY + 0.004, zc + 0.002), trim));
  parts.push(tinted(new THREE.BoxGeometry(0.028, len * 0.6, 0.01).translate(x, topY - len * 0.57, zc - 0.04), trim));
  for (let i = 0; i < 3; i++) {
    parts.push(
      tinted(
        new THREE.CylinderGeometry(0.011, 0.011, 0.01, 10)
          .rotateX(Math.PI / 2)
          .translate(x + 0.032, topY - 0.3 - i * 0.12, zc - 0.046),
        0x2b2e33,
      ),
    );
  }
  return parts;
}

/**
 * 办公室内部（D40）：地板、办公桌（两侧柜体 + 膝洞）、转椅、桌面杂物、文件柜、午饭、钳子、
 * 窗与窗帘、墙上挂历 / 奖状 / 书架 / 衣帽钩、门套与两扇门扇。
 * 墙体 / 吊顶 / 灯 / 墙裙由 ClassroomBuilder 从碰撞盒与同一套材质生成，这里不重复画。
 * **只画外观，不改任何碰撞**；门扇角度由 DoorSystem 的 open 值驱动。
 *
 * 尺寸纪律：家具本体严格落在 OFFICE_DESK / OFFICE_CABINET 碰撞盒内；椅子塞在办公桌膝洞里
 * （碰撞盒内部，谁也走不到）；其余装饰件贴墙（凸出 ≤ 0.2m）或放在桌 / 柜顶面上。
 */
export function buildOffice(scene: THREE.Scene): OfficeView {
  const group = new THREE.Group();
  group.name = 'office';
  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const batch = new Batch();

  const paintMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }));
  const metalMat = own(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.2, vertexColors: true }),
  );
  const paint = (geo: THREE.BufferGeometry, hex: number): void => {
    batch.add('paint', paintMat, tinted(geo, hex));
  };
  const metal = (geo: THREE.BufferGeometry, hex: number): void => {
    batch.add('metal', metalMat, tinted(geo, hex));
  };

  const w = OFFICE.maxX - OFFICE.minX;
  const d = OFFICE.maxZ - OFFICE.minZ;
  const cx = (OFFICE.minX + OFFICE.maxX) / 2;
  const cz = (OFFICE.minZ + OFFICE.maxZ) / 2;

  // 地板
  const floor = new THREE.Mesh(
    own(new THREE.PlaneGeometry(w, d)),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, map: own(terrazzoTexture(w / 0.9, d / 0.9)) })),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0, cz);
  floor.receiveShadow = true;
  group.add(floor);

  // ---------- 办公桌：桌面 + 两侧柜体 + 膝洞 + 背板 ----------
  const deskW = OFFICE_DESK.maxX - OFFICE_DESK.minX;
  const deskD = OFFICE_DESK.maxZ - OFFICE_DESK.minZ;
  const deskCX = (OFFICE_DESK.minX + OFFICE_DESK.maxX) / 2;
  const deskCZ = (OFFICE_DESK.minZ + OFFICE_DESK.maxZ) / 2;
  const deskTex = own(woodTexture('#8f6239', '#5a3a1f', 2, 1));
  const deskMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, map: deskTex }));
  const top = new THREE.Mesh(own(new RoundedBoxGeometry(deskW, 0.045, deskD, 2, 0.012)), deskMat);
  top.position.set(deskCX, OFFICE_DESK.topY - 0.0225, deskCZ);
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);
  const pedW = 0.44;
  const pedH = OFFICE_DESK.topY - 0.045;
  const pedD = deskD - 0.08;
  for (const px of [OFFICE_DESK.minX + 0.02 + pedW / 2, OFFICE_DESK.maxX - 0.02 - pedW / 2]) {
    paint(box(pedW, pedH, pedD, px, pedH / 2, deskCZ), PAL.woodMid);
    // 抽屉面板朝老师一侧（+z）
    for (let i = 0; i < 3; i++) {
      const y = 0.14 + i * 0.215;
      paint(box(pedW - 0.05, 0.19, 0.014, px, y, deskCZ + pedD / 2 + 0.007), PAL.woodLight);
      metal(box(0.12, 0.014, 0.02, px, y + 0.03, deskCZ + pedD / 2 + 0.022), PAL.alu);
    }
  }
  // 背板：朝门一侧，挡住膝洞。只做两只柜体之间那一段：整幅背板会与柜体正面共面（z 相同），有闪烁风险
  paint(box(deskW - 0.1 - 2 * pedW, 0.5, 0.02, deskCX, 0.46, OFFICE_DESK.minZ + 0.05), PAL.woodDeep);

  // ---------- 转椅：塞在膝洞里，椅背贴后墙 ----------
  const chairX = deskCX;
  const chairZ = OFFICE_DESK.maxZ + 0.12;
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.BoxGeometry(0.24, 0.02, 0.032)
      .translate(0.13, 0.035, 0)
      .rotateY((i * Math.PI * 2) / 5)
      .translate(chairX, 0, chairZ);
    paint(spoke, PAL.rubber);
  }
  paint(cyl(0.03, 0.03, 0.05, 12, chairX, 0.035, chairZ), PAL.rubber);
  metal(cyl(0.02, 0.02, 0.36, 12, chairX, 0.24, chairZ), PAL.steel);
  paint(rbox(0.46, 0.07, 0.44, 0.03, chairX, 0.47, chairZ - 0.02), 0x3a4a5c);
  paint(rbox(0.42, 0.5, 0.06, 0.03, chairX, 0.82, chairZ + 0.22), 0x3a4a5c);
  for (const px of [chairX - 0.15, chairX + 0.15]) {
    paint(box(0.03, 0.2, 0.03, px, 0.56, chairZ + 0.21), PAL.rubber);
  }

  // 地毯：纯平面装饰（厚 1.2cm，不参与碰撞），把办公桌从水磨石地面上托起来，补上房间的中景
  const rug = new THREE.Mesh(
    own(new THREE.BoxGeometry(RUG.w, RUG.h, RUG.d)),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, map: own(rugTexture()) })),
  );
  rug.position.set(deskCX, RUG.h / 2, OFFICE_DESK.minZ - 0.55 + RUG.d / 2);
  rug.receiveShadow = true;
  group.add(rug);

  // ---------- 桌面杂物 ----------
  const TRAY_Y = OFFICE_DESK.topY;
  // 老师的午饭（偷午饭任务的靶子，2026-12-11 美化）：
  // 托盘 + 分格饭盒 + 筷子 + 汤碗 + 保温杯是一组常驻件；饭菜单独一组，被偷吃后隐藏。
  const tray = new RoundedBoxGeometry(0.36, 0.012, 0.26, 2, 0.005).translate(0, 0.006, 0);
  const lunchBox = new RoundedBoxGeometry(0.2, 0.055, 0.15, 3, 0.012).translate(-0.06, 0.0395, 0.01);
  const boxInner = new THREE.BoxGeometry(0.184, 0.004, 0.134).translate(-0.06, 0.0655, 0.01);
  const bowl = new THREE.CylinderGeometry(0.05, 0.03, 0.04, 20).translate(0.135, 0.032, -0.06);
  const flaskBody = new THREE.CylinderGeometry(0.032, 0.032, 0.17, 18).translate(0.135, 0.097, 0.07);
  const flaskCap = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 18).translate(0.135, 0.197, 0.07);
  const sticks = [0.075, 0.088].map((x) => new THREE.BoxGeometry(0.006, 0.006, 0.2).translate(x, 0.015, 0));
  const lunchSet = new THREE.Mesh(
    own(
      merge([
        tinted(tray, 0xe6dcc6),
        tinted(lunchBox, 0xf2b84b),
        tinted(boxInner, 0x8a5a2b),
        tinted(bowl, 0xf7f7f4),
        tinted(flaskBody, 0x4d7ea8),
        tinted(flaskCap, 0x2f3640),
        ...sticks.map((g) => tinted(g, 0x8a5a2b)),
      ]),
    ),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, vertexColors: true })),
  );
  lunchSet.position.set(LUNCH_SPOT.x, TRAY_Y, LUNCH_SPOT.z);
  lunchSet.castShadow = true;
  lunchSet.receiveShadow = true;
  group.add(lunchSet);

  // 饭菜：白米饭（撒黑芝麻）、鸡腿、青菜、番茄炒蛋、汤面（撒葱花）
  const rice = ellipsoid(0.045, 0.03, 0.05, -0.105, 0.075, 0.01, 14, 10);
  const drumstick = ellipsoid(0.036, 0.026, 0.028, -0.02, 0.082, -0.028, 12, 8);
  const bone = new THREE.CylinderGeometry(0.006, 0.006, 0.04, 8).rotateZ(Math.PI / 2).translate(-0.058, 0.078, -0.028);
  const greens = [
    [-0.03, 0.045],
    [-0.005, 0.055],
    [-0.045, 0.062],
  ].map(([x, z]) => ellipsoid(0.02, 0.014, 0.018, x, 0.076, z, 10, 6));
  const egg = ellipsoid(0.018, 0.012, 0.016, 0.01, 0.076, 0.02, 10, 6);
  const tomato = ellipsoid(0.014, 0.012, 0.014, -0.002, 0.078, 0.012, 10, 6);
  const soup = new THREE.CylinderGeometry(0.045, 0.045, 0.004, 20).translate(0.135, 0.0525, -0.06);
  const scallion = [
    [0.125, -0.055],
    [0.142, -0.068],
  ].map(([x, z]) => new THREE.BoxGeometry(0.008, 0.003, 0.008).translate(x, 0.0555, z));
  const sesame = [
    [-0.115, 0.0],
    [-0.098, 0.022],
    [-0.092, -0.008],
  ].map(([x, z]) => new THREE.BoxGeometry(0.005, 0.003, 0.005).translate(x, 0.103, z));
  const lunchFood = new THREE.Mesh(
    own(
      merge([
        tinted(rice, 0xfafaf5),
        tinted(drumstick, 0xa8622d),
        tinted(bone, 0xf2ead8),
        ...greens.map((g) => tinted(g, 0x4f9a3f)),
        tinted(egg, 0xf5c542),
        tinted(tomato, 0xd9452f),
        tinted(soup, 0xe8a23a),
        ...scallion.map((g) => tinted(g, 0x5fae4a)),
        ...sesame.map((g) => tinted(g, 0x2a2422)),
      ]),
    ),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true })),
  );
  lunchFood.position.set(LUNCH_SPOT.x, TRAY_Y, LUNCH_SPOT.z);
  lunchFood.castShadow = true;
  group.add(lunchFood);

  // 笔记本电脑：屏幕朝老师（+z），学生从门口看到的是机盖背面
  const lapX = OFFICE_DESK.maxX - 0.3;
  const lapZ = deskCZ + 0.02;
  paint(rbox(0.32, 0.018, 0.22, 0.006, lapX, TRAY_Y + 0.009, lapZ), 0x9aa3ab);
  paint(new THREE.BoxGeometry(0.32, 0.2, 0.012).translate(0, 0.1, 0).rotateX(-0.35).translate(lapX, TRAY_Y + 0.018, lapZ - 0.1), 0x8a939b);
  const screenMat = own(new THREE.MeshBasicMaterial({ map: own(laptopScreenTexture()) }));
  batch.add(
    'screen',
    screenMat,
    new THREE.PlaneGeometry(0.29, 0.175).translate(0, 0.1, 0.0075).rotateX(-0.35).translate(lapX, TRAY_Y + 0.018, lapZ - 0.1),
  );
  // 笔筒 + 三支笔
  const holderX = OFFICE_DESK.minX + 0.1;
  const holderZ = OFFICE_DESK.maxZ - 0.12;
  paint(cyl(0.036, 0.036, 0.1, 14, holderX, TRAY_Y + 0.05, holderZ), PAL.steelDark);
  [
    [0.012, 0.1, 0.3, 0x2b2e33],
    [-0.014, -0.12, 0.9, 0xc23a2e],
    [0.0, 0.2, 2.1, 0x3f76b5],
  ].forEach(([dx, tilt, yaw, hex]) => {
    const pen = new THREE.CylinderGeometry(0.005, 0.005, 0.15, 8)
      .translate(0, 0.075, 0)
      .rotateX(tilt as number)
      .rotateY(yaw as number)
      .translate(holderX + (dx as number), TRAY_Y + 0.02, holderZ);
    paint(pen, hex as number);
  });
  // 文件堆
  const stackX = OFFICE_DESK.minX + 0.24;
  const stackZ = deskCZ - 0.03;
  const r = seeded(5);
  for (let i = 0; i < 4; i++) {
    const paper = new THREE.BoxGeometry(0.21, 0.006, 0.297)
      .rotateY((r() - 0.5) * 0.3)
      .translate(stackX + (r() - 0.5) * 0.02, TRAY_Y + 0.003 + i * 0.006, stackZ + (r() - 0.5) * 0.02);
    paint(paper, i % 2 === 0 ? PAL.paper : PAL.paperShade);
  }
  const paperMat = own(new THREE.MeshStandardMaterial({ map: own(paperTexture()), roughness: 0.9 }));
  batch.add(
    'paper',
    paperMat,
    new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2).translate(stackX, TRAY_Y + 0.0265, stackZ),
  );
  // 桌牌：朝门（-z）
  const plateX = OFFICE_DESK.minX + 0.36;
  const plateZ = OFFICE_DESK.minZ + 0.07;
  paint(rbox(0.2, 0.06, 0.03, 0.006, plateX, TRAY_Y + 0.03, plateZ), PAL.woodDeep);
  const plateMat = own(new THREE.MeshStandardMaterial({ map: own(signTexture('班主任', '#7a2a22')), roughness: 0.7 }));
  batch.add(
    'plate',
    plateMat,
    new THREE.PlaneGeometry(0.18, 0.05).rotateY(Math.PI).translate(plateX, TRAY_Y + 0.032, plateZ - 0.016),
  );
  // 茶杯
  paint(cyl(0.036, 0.03, 0.08, 14, OFFICE_DESK.maxX - 0.08, TRAY_Y + 0.04, OFFICE_DESK.maxZ - 0.1), 0xf4f2ea);
  paint(cyl(0.03, 0.03, 0.006, 14, OFFICE_DESK.maxX - 0.08, TRAY_Y + 0.078, OFFICE_DESK.maxZ - 0.1), 0x7a4a2a);

  // ---------- 文件柜 + 钳子 ----------
  const cabW = OFFICE_CABINET.maxX - OFFICE_CABINET.minX;
  const cabD = OFFICE_CABINET.maxZ - OFFICE_CABINET.minZ;
  const cabCX = (OFFICE_CABINET.minX + OFFICE_CABINET.maxX) / 2;
  const cabCZ = (OFFICE_CABINET.minZ + OFFICE_CABINET.maxZ) / 2;
  const cabFront = OFFICE_CABINET.minX;
  paint(rbox(cabW, OFFICE_CABINET.topY, cabD, 0.015, cabCX, OFFICE_CABINET.topY / 2, cabCZ), 0x8695a5);
  for (let i = 0; i < 3; i++) {
    const y = 0.32 + i * 0.58;
    paint(box(0.02, 0.55, cabD - 0.06, cabFront - 0.01, y, cabCZ), 0x98a7b7);
    // 两只拉手分在两侧，中间留给钳子
    for (const hz of [cabCZ - 0.28, cabCZ + 0.28]) {
      metal(box(0.022, 0.026, 0.16, cabFront - 0.03, y - 0.16, hz), PAL.alu);
    }
    paint(box(0.006, 0.07, 0.16, cabFront - 0.023, y + 0.17, cabCZ - 0.28), PAL.paper);
  }
  // 钳子：挂在文件柜正面（拿走之前一直挂在那儿）。扁平的一面贴着柜门。
  const pliers = new THREE.Mesh(
    own(pliersGeometry()),
    own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, vertexColors: true })),
  );
  pliers.position.set(PLIERS_SPOT.x, PLIERS_SPOT.y, PLIERS_SPOT.z);
  pliers.rotation.y = Math.PI / 2;
  pliers.castShadow = true;
  group.add(pliers);
  const hook = new THREE.Mesh(
    own(new THREE.BoxGeometry(0.03, 0.012, 0.012)),
    own(new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.4 })),
  );
  hook.position.set(PLIERS_SPOT.x + 0.02, PLIERS_SPOT.y + 0.1, PLIERS_SPOT.z);
  group.add(hook);
  // 柜顶：绿萝 + 一摞文件夹
  const potX = cabCX - 0.12;
  const potZ = OFFICE_CABINET.minZ + 0.25;
  const topY = OFFICE_CABINET.topY;
  paint(cyl(0.09, 0.065, 0.12, 14, potX, topY + 0.06, potZ), PAL.pot);
  paint(cyl(0.08, 0.08, 0.012, 14, potX, topY + 0.118, potZ), PAL.soil);
  const rp = seeded(23);
  for (let i = 0; i < 9; i++) {
    const len = 0.09 + rp() * 0.07;
    const leaf = ellipsoid(0.035, 0.006, len, 0, 0, len * 0.85, 8, 6)
      .rotateX(-(0.3 + rp() * 0.7))
      .rotateY((i / 9) * Math.PI * 2 + rp() * 0.5)
      .translate(potX, topY + 0.13 + rp() * 0.03, potZ);
    paint(leaf, i % 2 === 0 ? PAL.leaf : PAL.leafDeep);
  }
  [0x3f76b5, 0xc23a2e, 0xe8c35a, 0x4f9a5a].forEach((hex, i) => {
    paint(
      box(0.24, 0.03, 0.32, cabCX + 0.05, topY + 0.015 + i * 0.031, OFFICE_CABINET.maxZ - 0.26 + (i % 2) * 0.012),
      hex,
    );
  });

  // ---------- 右墙的窗、窗帘与光斑 ----------
  const glassMat = own(new THREE.MeshBasicMaterial({ map: own(windowViewTexture(false)) }));
  const curtainMat = own(
    new THREE.MeshStandardMaterial({ map: own(curtainTexture()), roughness: 0.92, side: THREE.DoubleSide }),
  );
  {
    const wx = OFFICE.maxX;
    const cy = WIN.y0 + WIN.h / 2;
    const fx = wx - 0.02;
    paint(box(0.06, WIN.h + 0.12, 0.09, fx, cy, WIN.z - WIN.w / 2 - 0.045), PAL.frameWhite);
    paint(box(0.06, WIN.h + 0.12, 0.09, fx, cy, WIN.z + WIN.w / 2 + 0.045), PAL.frameWhite);
    paint(box(0.06, 0.09, WIN.w + 0.18, fx, WIN.y0 + WIN.h + 0.045, WIN.z), PAL.frameWhite);
    paint(box(0.06, 0.09, WIN.w + 0.18, fx, WIN.y0 - 0.045, WIN.z), PAL.frameWhite);
    paint(box(0.045, WIN.h, 0.05, fx, cy, WIN.z), PAL.frameWhite);
    paint(box(0.045, 0.05, WIN.w, fx, WIN.y0 + WIN.h * 0.68, WIN.z), PAL.frameWhite);
    batch.add(
      'glass',
      glassMat,
      new THREE.PlaneGeometry(WIN.w, WIN.h).rotateY(-Math.PI / 2).translate(wx - 0.012, cy, WIN.z),
    );
    paint(box(0.17, 0.045, WIN.w + 0.36, wx - 0.085, WIN.y0 - 0.09, WIN.z), PAL.sill);
    metal(cylZ(0.013, WIN.w + 0.5, 10, wx - 0.075, WIN.y0 + WIN.h + 0.16, WIN.z), PAL.steel);
    for (const side of [-1, 1]) {
      batch.add(
        'curtain',
        curtainMat,
        withSway(
          curtainPanel(0.3, 1.42, 0.05, 3, wx - 0.05, cy + 0.06, WIN.z + side * (WIN.w / 2 + 0.08), -1, 6),
          cy + 0.06 + 0.71,
          1.42,
        ),
      );
    }
  }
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
      // 第二轮：办公室的窗小、镜头又常从门口斜着看，光柱片在墙上糊成一大片斜向涂抹，压到 0.24
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  {
    const midY = WIN.y0 + WIN.h / 2;
    batch.add(
      'sun',
      sunMat,
      new THREE.PlaneGeometry(WIN.w, WIN.h * SUN_DX * 1.15)
        .rotateX(-Math.PI / 2)
        .rotateY(Math.PI / 2)
        .translate(OFFICE.maxX - SUN_DX * midY, 0.006, WIN.z + SUN_DZ * midY),
    );
    for (const y of [WIN.y0 + WIN.h, midY, WIN.y0]) {
      const x0 = OFFICE.maxX - 0.03;
      const x1 = OFFICE.maxX - SUN_DX * y;
      const z1 = WIN.z + SUN_DZ * y;
      const hw = WIN.w / 2 - 0.05;
      const pos = [
        x0, y, WIN.z - hw, x0, y, WIN.z + hw, x1, 0.02, z1 + hw,
        x0, y, WIN.z - hw, x1, 0.02, z1 + hw, x1, 0.02, z1 - hw,
      ];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
      g.computeVertexNormals();
      batch.add('shaft', shaftMat, g);
    }
  }

  // ---------- 墙上：挂历、奖状、书架、衣帽钩 ----------
  const calMat = own(new THREE.MeshStandardMaterial({ map: own(calendarTexture()), roughness: 0.85 }));
  batch.add('calendar', calMat, new THREE.PlaneGeometry(0.36, 0.5).translate(-0.32, 1.72, OFFICE.minZ + 0.014));
  paint(box(0.4, 0.54, 0.01, -0.32, 1.72, OFFICE.minZ + 0.006), PAL.frameWhite);
  const awardMat = own(new THREE.MeshStandardMaterial({ map: own(posterTexture('award')), roughness: 0.85 }));
  batch.add('award', awardMat, new THREE.PlaneGeometry(0.42, 0.52).translate(0.3, 1.78, OFFICE.minZ + 0.014));
  paint(box(0.46, 0.56, 0.01, 0.3, 1.78, OFFICE.minZ + 0.006), PAL.woodDark);
  // 后墙（老师身后）：两张奖状 + 衣帽钩与外套
  for (const fx of [deskCX - 0.42, deskCX + 0.42]) {
    batch.add('award', awardMat, new THREE.PlaneGeometry(0.42, 0.52).rotateY(Math.PI).translate(fx, 2.02, OFFICE.maxZ - 0.014));
    paint(box(0.46, 0.56, 0.01, fx, 2.02, OFFICE.maxZ - 0.006), PAL.woodDark);
  }
  const hookX = OFFICE.minX + 0.78;
  paint(box(1.0, 0.05, 0.02, hookX, 1.74, OFFICE.maxZ - 0.011), PAL.woodDeep);
  for (const hx of [-0.3, 0, 0.3]) metal(cylZ(0.008, 0.05, 8, hookX + hx, 1.74, OFFICE.maxZ - 0.04), PAL.alu);
  for (const g of coatParts(hookX - 0.3, 1.71, OFFICE.maxZ, 0.62, 0x34465a, 0x263545)) batch.add('paint', paintMat, g);
  for (const g of coatParts(hookX + 0.3, 1.71, OFFICE.maxZ, 0.74, 0xa67c52, 0x7d5a3a)) batch.add('paint', paintMat, g);
  // 挂钟：两张奖状正上方
  for (const g of clockParts(deskCX, 2.64, OFFICE.maxZ - 0.04, -1)) batch.add('paint', paintMat, g);
  // 流动红旗：后墙靠窗一侧（透明底，alphaTest 裁出旗形）
  const pennantMat = own(
    new THREE.MeshStandardMaterial({
      map: own(pennantTexture()),
      alphaTest: 0.5,
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  batch.add(
    'pennant',
    pennantMat,
    new THREE.PlaneGeometry(0.44, 0.66).rotateY(Math.PI).translate(1.65, 1.97, OFFICE.maxZ - 0.012),
  );
  metal(cylX(0.008, 0.5, 8, 1.65, 2.32, OFFICE.maxZ - 0.014), PAL.gold);
  // 左墙书架：一块 0.2m 深的层板 + 一排书 + 两只托架
  const shelfZ0 = 13.05;
  const shelfZ1 = 14.45;
  const shelfY = 1.48;
  const shelfX = OFFICE.minX + 0.1;
  paint(box(0.2, 0.03, shelfZ1 - shelfZ0, shelfX, shelfY, (shelfZ0 + shelfZ1) / 2), PAL.woodMid);
  for (const bz of [shelfZ0 + 0.12, shelfZ1 - 0.12]) {
    paint(box(0.16, 0.14, 0.025, shelfX - 0.02, shelfY - 0.085, bz), PAL.woodDeep);
  }
  const rb = seeded(41);
  const bookColors = [0x2f5d8a, 0xa33b32, 0x3d7a5a, 0xc07a35, 0x6b4a8f, 0x8f7a35, 0x4a5a6b];
  let cursor = shelfZ0 + 0.08;
  while (cursor < shelfZ1 - 0.12) {
    const thick = 0.022 + rb() * 0.03;
    const height = 0.19 + rb() * 0.07;
    const lean = rb() < 0.15 ? 0.18 : 0;
    paint(
      new THREE.BoxGeometry(0.15, height, thick)
        .translate(0, height / 2, 0)
        .rotateX(lean)
        .translate(shelfX + 0.01, shelfY + 0.015, cursor + thick / 2),
      bookColors[Math.floor(rb() * bookColors.length)],
    );
    cursor += thick + 0.004 + (lean > 0 ? 0.03 : 0);
  }
  // 书架上的一盆小绿植
  paint(cyl(0.05, 0.038, 0.07, 12, shelfX, shelfY + 0.05, shelfZ1 - 0.1), PAL.pot);
  for (let i = 0; i < 5; i++) {
    const len = 0.05 + rb() * 0.04;
    paint(
      ellipsoid(0.02, 0.004, len, 0, 0, len * 0.85, 8, 6)
        .rotateX(-(0.4 + rb() * 0.6))
        .rotateY((i / 5) * Math.PI * 2)
        .translate(shelfX, shelfY + 0.09, shelfZ1 - 0.1),
      i % 2 === 0 ? PAL.leaf : PAL.leafDeep,
    );
  }

  // ---------- 门套 + 门扇（合页在 minX 一侧，向办公室内开） ----------
  const doorWood = own(woodTexture('#9a6b42', '#5d3d22', 1, 2));
  const doorMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, map: doorWood }));
  const doorZ = (ROOM.maxZ + OFFICE.minZ) / 2;
  const thick = OFFICE.minZ - ROOM.maxZ + 0.04;
  const leaves = new Map<string, THREE.Group>();
  for (const door of OFFICE_DOORS) {
    const dcx = (door.minX + door.maxX) / 2;
    const width = door.maxX - door.minX;
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(0.07, DOOR_HEIGHT, thick).translate(door.minX + 0.035, DOOR_HEIGHT / 2, doorZ));
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(0.07, DOOR_HEIGHT, thick).translate(door.maxX - 0.035, DOOR_HEIGHT / 2, doorZ));
    batch.add('doorWood', doorMat, new THREE.BoxGeometry(width + 0.14, 0.08, thick).translate(dcx, DOOR_HEIGHT + 0.04, doorZ));
    paint(box(width, 0.012, thick, dcx, 0.006, doorZ), PAL.baseboard);

    const hinge = new THREE.Group();
    hinge.position.set(door.minX + 0.07, 0, doorZ);
    const leafW = width - 0.14;
    const leafH = DOOR_HEIGHT - 0.04;
    const leaf = new THREE.Mesh(own(new RoundedBoxGeometry(leafW, leafH, 0.05, 2, 0.01)), doorMat);
    leaf.position.set(leafW / 2, leafH / 2 + 0.02, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    hinge.add(leaf);
    // 门扇细节：两面的凹槽面板 + 上方小玻璃 + 执手
    const detail: THREE.BufferGeometry[] = [];
    for (const side of [1, -1]) {
      detail.push(tinted(new THREE.BoxGeometry(leafW - 0.2, 0.74, 0.012).translate(leafW / 2, 0.5, side * 0.026), PAL.woodDark));
      detail.push(tinted(new THREE.BoxGeometry(leafW - 0.2, 0.86, 0.012).translate(leafW / 2, 1.5, side * 0.026), PAL.woodDark));
      detail.push(tinted(new THREE.BoxGeometry(leafW - 0.34, 0.5, 0.014).translate(leafW / 2, 1.56, side * 0.027), PAL.sky));
      detail.push(tinted(new THREE.BoxGeometry(0.13, 0.026, 0.05).translate(leafW - 0.13, 1.0, side * 0.05), PAL.alu));
    }
    const detailMesh = new THREE.Mesh(own(merge(detail)), paintMat);
    hinge.add(detailMesh);
    group.add(hinge);
    leaves.set(door.id, hinge);
  }

  batch.build(group, owned);

  // 窗帘轻摆与光柱浮尘（办公室只有一扇窗，30 粒）
  const curtainMesh = group.getObjectByName('curtain') as THREE.Mesh;
  const sway = new CurtainSway(curtainMesh.geometry, 0.016);
  const dust = new DustMotes(
    [
      {
        x: OFFICE.maxX - 0.04,
        z: WIN.z,
        y0: WIN.y0,
        height: WIN.h,
        width: WIN.w,
        count: 30,
        sunDx: SUN_DX,
        sunDz: SUN_DZ,
      },
    ],
    own(dustTexture()),
  );
  group.add(dust.points);
  scene.add(group);

  return {
    update(doors, state, timeSec) {
      for (const d of doors) {
        const hinge = leaves.get(d.id);
        if (!hinge) continue;
        // open: 0 = 全关，1 = 全开；向办公室内（+z）转开约 83°
        hinge.rotation.y = -d.open * 1.45;
      }
      pliers.visible = !(state?.pliersTaken ?? false);
      lunchFood.visible = !(state?.lunchEaten ?? false);
      if (timeSec !== undefined) {
        sway.update(timeSec);
        dust.update(timeSec);
      }
    },
    dispose() {
      dust.dispose();
      for (const o of owned) o.dispose();
      scene.remove(group);
    },
  };
}
