import type { ColliderBox, DeskDef, FloorRegion, SeatDef, Vec3 } from '../types/game';

/** 网格边长。所有布局尺寸都是它的整数倍，保证过道中心落在格中心。 */
export const CELL = 0.125;

export const ROOM = { minX: 0, maxX: 10.25, minZ: 0, maxZ: 11.75 } as const;
export const CORRIDOR = { minX: -2.25, maxX: -0.25, minZ: 0, maxZ: 11.75 } as const;
export const WALL_THICKNESS = 0.25;
export const WALL_HEIGHT = 3.0;

/** 寻路网格覆盖范围（含墙体与走廊）。 */
export const GRID = { minX: -2.5, minZ: -0.25, maxX: 10.5, maxZ: 12.0 } as const;

export const DESK = {
  width: 0.75,
  depth: 0.625,
  topY: 0.75,
  underY: 0.62,
  legSize: 0.05,
  panelMinY: 0.25,
  panelThickness: 0.04,
} as const;
export const DESK_COLS = 6;
export const DESK_ROWS = 6;
export const DESK_GAP = 0.75;
export const DESK_ORIGIN = { x: 1.0, z: 2.75 } as const;
export const DESK_PITCH_X = DESK.width + DESK_GAP; // 1.5
export const DESK_PITCH_Z = DESK.depth + DESK_GAP; // 1.375

export const PODIUM: FloorRegion = { minX: 3.5, maxX: 6.75, minZ: 0.25, maxZ: 1.5, height: 0.25 };

/** 3D 垂直几何尺标（单位：米）。 */
export const HEIGHTS = {
  floor: 0,
  teacherEyeGround: 1.65,
  teacherEyePodium: 1.9,
  seatedHead: 1.2,
  seatedHand: 0.85,
  standingEye: 1.55,
  standingHeight: 1.6,
  crawlingTop: 0.5,
  crawlingEye: 0.36,
  bookPileTop: 1.05,
  peekOffset: 0.3,
} as const;

/** 碰撞半径与移速。半径由桌腿净开与过道宽度反推。 */
export const BODY = {
  standing: { radius: 0.28, height: HEIGHTS.standingHeight, eye: HEIGHTS.standingEye, speed: 2.8 },
  crawling: { radius: 0.18, height: HEIGHTS.crawlingTop, eye: HEIGHTS.crawlingEye, speed: 1.4 },
} as const;

/** v0.5：门是永久开口，没有门实体。 */
export const DOORS = [
  { id: 'front', minZ: 1.5, maxZ: 2.5 },
  { id: 'back', minZ: 9.75, maxZ: 10.75 },
] as const;
export const DOOR_HEIGHT = 2.1;

export const SEAT_COUNT = DESK_COLS * DESK_ROWS; // 36 = 24 NPC + 4 捣蛋 + 8 空位

/**
 * 端坐时面向黑板的 yaw（**学生朝向的唯一事实源**）。
 *
 * 引擎朝向约定：forward = (-sin yaw, -cos yaw)。
 * 黑板在 z = 0，因此「面向黑板」= 朝 -z = yaw 0。
 * yaw = π 是朝 +z（教室后墙），那是**老师**面向全班的方向，两者不可混用。
 *
 * 2026-12-08 修正：此前学生初始朝向写成 π，浏览器实测开局视角背对黑板和讲台。
 */
export const SEAT_FACING_YAW = 0;
export const EMPTY_SEATS: readonly number[] = [0, 5, 8, 11, 20, 23, 30, 35];
export const PRANKSTER_SEATS: readonly number[] = [13, 16, 22, 25];

/** 可玩区域 = 教室 ∪ 走廊 ∪ 两个门洞。墙外虚空一律不可走。 */
export function isInsidePlayArea(x: number, z: number): boolean {
  if (x >= ROOM.minX && x <= ROOM.maxX && z >= ROOM.minZ && z <= ROOM.maxZ) return true;
  if (x >= CORRIDOR.minX && x <= CORRIDOR.maxX && z >= CORRIDOR.minZ && z <= CORRIDOR.maxZ) return true;
  return DOORS.some((d) => x >= CORRIDOR.maxX && x <= ROOM.minX && z >= d.minZ && z <= d.maxZ);
}

export function floorHeightAt(x: number, z: number): number {
  if (x >= PODIUM.minX && x <= PODIUM.maxX && z >= PODIUM.minZ && z <= PODIUM.maxZ) {
    return PODIUM.height;
  }
  return 0;
}

export function deskMinX(col: number): number {
  return DESK_ORIGIN.x + col * DESK_PITCH_X;
}

export function deskMinZ(row: number): number {
  return DESK_ORIGIN.z + row * DESK_PITCH_Z;
}

export function buildDesks(): DeskDef[] {
  const desks: DeskDef[] = [];
  for (let row = 0; row < DESK_ROWS; row++) {
    for (let col = 0; col < DESK_COLS; col++) {
      const minX = deskMinX(col);
      const minZ = deskMinZ(row);
      desks.push({
        index: row * DESK_COLS + col,
        col,
        row,
        minX,
        maxX: minX + DESK.width,
        minZ,
        maxZ: minZ + DESK.depth,
        // 约 2/3 的课桌带《五三》书堆，确定性规则便于测试复现
        hasBookPile: (col + row * 2) % 3 !== 0,
      });
    }
  }
  return desks;
}

export function seatRole(index: number): 'npc' | 'prankster' | 'empty' {
  if (EMPTY_SEATS.includes(index)) return 'empty';
  if (PRANKSTER_SEATS.includes(index)) return 'prankster';
  return 'npc';
}

/** 端坐位置：课桌后缘内侧（椅子为纯视觉件，不做碰撞）。 */
export function buildSeats(): SeatDef[] {
  const desks = buildDesks();
  return desks.map((desk) => {
    const index = desk.index;
    return {
      index,
      deskIndex: desk.index,
      position: { x: desk.minX + DESK.width / 2, y: 0, z: desk.minZ + DESK.depth - 0.175 },
      /** 起身/落座时站的位置：课桌后方过道中线 */
      standPoint: { x: desk.minX + DESK.width / 2, y: 0, z: desk.maxZ + DESK_GAP / 2 },
      facingY: SEAT_FACING_YAW, // 面向 -z（黑板）
      role: seatRole(index),
    };
  });
}

function box(
  id: string,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  tag: ColliderBox['tag'],
  blocksVision: boolean,
): ColliderBox {
  return {
    id,
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
    blocksStanding: true,
    blocksCrawling: true,
    blocksVision,
    tag,
  };
}

export function buildColliders(): ColliderBox[] {
  const out: ColliderBox[] = [];
  const gx0 = GRID.minX;
  const gx1 = GRID.maxX;
  const gz0 = GRID.minZ;
  const gz1 = GRID.maxZ;

  // 外墙
  out.push(box('wall_front', gx0, 0, gz0, gx1, WALL_HEIGHT, ROOM.minZ, 'wall', true));
  out.push(box('wall_back', gx0, 0, ROOM.maxZ, gx1, WALL_HEIGHT, gz1, 'wall', true));
  out.push(box('wall_right', ROOM.maxX, 0, gz0, gx1, WALL_HEIGHT, gz1, 'wall', true));
  out.push(box('wall_corridor_far', gx0, 0, gz0, CORRIDOR.minX, WALL_HEIGHT, gz1, 'wall', true));

  // 教室/走廊隔墙：在两个门洞处断开
  const dividerX0 = CORRIDOR.maxX; // -0.25
  const dividerX1 = ROOM.minX; // 0
  let cursor: number = gz0;
  DOORS.forEach((door, i) => {
    out.push(box(`wall_divider_${i}`, dividerX0, 0, cursor, dividerX1, WALL_HEIGHT, door.minZ, 'wall', true));
    // 门楣：高于站立身高，不挡人，但挡视线
    out.push({
      id: `door_lintel_${door.id}`,
      min: { x: dividerX0, y: DOOR_HEIGHT, z: door.minZ },
      max: { x: dividerX1, y: WALL_HEIGHT, z: door.maxZ },
      blocksStanding: false,
      blocksCrawling: false,
      blocksVision: true,
      tag: 'wall',
    });
    cursor = door.maxZ;
  });
  out.push(box('wall_divider_tail', dividerX0, 0, cursor, dividerX1, WALL_HEIGHT, gz1, 'wall', true));

  // 课桌
  for (const desk of buildDesks()) {
    const { minX, maxX, minZ, maxZ, index } = desk;
    out.push({
      id: `desk_top_${index}`,
      min: { x: minX, y: DESK.underY, z: minZ },
      max: { x: maxX, y: DESK.topY, z: maxZ },
      blocksStanding: true,
      blocksCrawling: false,
      blocksVision: true,
      tag: 'desk_top',
    });
    // 前挡板（课桌抽屉挡板）：挡住从讲台方向射向桌底的低角度视线，
    // 否则桌底在正面几乎不提供隐蔽（实测：低角度射线会从桌沿下方穿入）。
    out.push({
      id: `desk_panel_${index}`,
      min: { x: minX, y: DESK.panelMinY, z: minZ },
      max: { x: maxX, y: DESK.underY, z: minZ + DESK.panelThickness },
      blocksStanding: true,
      blocksCrawling: true,
      blocksVision: true,
      tag: 'desk_panel',
    });
    const legs: Array<[number, number]> = [
      [minX, minZ],
      [maxX - DESK.legSize, minZ],
      [minX, maxZ - DESK.legSize],
      [maxX - DESK.legSize, maxZ - DESK.legSize],
    ];
    legs.forEach(([lx, lz], li) => {
      out.push({
        id: `desk_leg_${index}_${li}`,
        min: { x: lx, y: 0, z: lz },
        max: { x: lx + DESK.legSize, y: DESK.underY, z: lz + DESK.legSize },
        blocksStanding: true,
        blocksCrawling: true,
        blocksVision: false,
        tag: 'desk_leg',
      });
    });
    if (desk.hasBookPile) {
      out.push({
        id: `book_pile_${index}`,
        min: { x: minX + 0.125, y: DESK.topY, z: minZ + 0.0625 },
        max: { x: minX + 0.625, y: HEIGHTS.bookPileTop, z: minZ + 0.25 },
        blocksStanding: true,
        blocksCrawling: false,
        blocksVision: true,
        tag: 'book_pile',
      });
    }
  }
  return out;
}

/** 出生点：教室前排左侧过道（Slice 0 调试用）。 */
export const PLAYER_SPAWN: Vec3 = { x: 0.5, y: 0, z: 2.0 };
