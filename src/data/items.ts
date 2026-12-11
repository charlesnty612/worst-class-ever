import type { ItemId, ProjectileType, StudentItemId, TeacherItemId } from '../types/game';

export interface ItemDef {
  id: StudentItemId;
  name: string;
  /** 每局可用次数 */
  uses: number;
  /** 投掷初速；0 = 不投掷，原地生效 */
  speed: number;
  description: string;
}

export const ITEMS: Record<StudentItemId, ItemDef> = {
  paper_plane: {
    id: 'paper_plane',
    name: '声东击西纸飞机',
    uses: 3,
    speed: 11,
    description: '落点制造假声波，引诱老师离开讲台或看守区',
  },
  smoke_grenade: {
    id: 'smoke_grenade',
    name: '粉笔灰烟雾弹',
    uses: 2,
    speed: 10,
    description: '半径 2.2m 浓烟区，物理阻断视线射线 6 秒',
  },
  flashbang: {
    id: 'flashbang',
    name: '亮瞎眼闪光弹',
    uses: 1,
    speed: 12,
    description: '致盲老师 3 秒',
  },
  invisible_spray: {
    id: 'invisible_spray',
    name: '隐身喷雾',
    uses: 1,
    speed: 0,
    description: '6 秒半透明：老师与监控都看不见你（声波照常）',
  },
  sleep_dart: {
    id: 'sleep_dart',
    name: '催眠麻醉针',
    uses: 1,
    speed: 16,
    description: '命中老师定身 4 秒',
  },
  pliers: {
    id: 'pliers',
    name: '钳子',
    // 次数无限：开局不发，得自己去老师办公室文件柜那儿拿
    uses: Number.POSITIVE_INFINITY,
    speed: 0,
    description: '从老师办公室拿的，次数无限：夹住最近的同学，让他定身 5 秒',
  },
};

/** 事件里的道具名（学生道具与老师道具共用一个事件字段）。 */
export function itemName(id: ItemId): string {
  return id in ITEMS
    ? ITEMS[id as StudentItemId].name
    : TEACHER_ITEMS[id as TeacherItemId].name;
}

/** 学生道具槽位顺序（对应键盘 1~6；钳子不在开局发放）。 */
export const ITEM_SLOTS: readonly StudentItemId[] = [
  'paper_plane',
  'smoke_grenade',
  'flashbang',
  'invisible_spray',
  'sleep_dart',
  'pliers',
];

export interface TeacherItemDef {
  id: TeacherItemId;
  name: string;
  cooldownSec: number;
  description: string;
}

/** 老师道具（D44：只给玩家老师，AI 老师不使用）。 */
export const TEACHER_ITEMS: Record<TeacherItemId, TeacherItemDef> = {
  roll_call: {
    id: 'roll_call',
    name: '随机点名册',
    cooldownSec: 35,
    description: '随机点 2 人起立背课文，正在作案的当场呛咳暴露',
  },
  sound_radar: {
    id: 'sound_radar',
    name: '声源定位雷达',
    cooldownSec: 25,
    description: '3 秒内高亮所有声波扩散圆环',
  },
};

/** 老师道具槽位顺序（对应键盘 1 / 2）。 */
export const TEACHER_ITEM_SLOTS: readonly TeacherItemId[] = ['roll_call', 'sound_radar'];

export const ITEM_EFFECT = {
  /** 纸飞机落点假声波 */
  decoyRadius: 7,
  decoyLoudness: 75,
  /** 烟雾弹 */
  smokeRadius: 2.2,
  smokeSec: 6,
  /** 闪光弹：落点半径内致盲老师 */
  flashRadius: 6,
  blindSec: 3,
  /** 隐身喷雾 */
  invisSec: 6,
  /** 麻醉针 */
  sleepSec: 4,
  /** 麻醉针命中老师的判定半径（含老师身体半径） */
  dartHitRadius: 0.45,
  /** 钳子：夹人距离（米）、定身秒数、两次夹击的最短间隔（秒） */
  pliersRange: 1.6,
  pliersStunSec: 5,
  pliersCooldownSec: 0.4,
  /** 钳子：离办公室文件柜上的钳子多近就自动拿到（米） */
  pliersPickRange: 0.9,
  /** 点名册 */
  rollCallCount: 2,
  coughRadius: 8,
  coughLoudness: 75,
  /** 声源雷达 */
  radarSec: 3,
} as const;

export interface ProjectileParam {
  gravity: number;
  range: number;
  hitRadius: number;
  /** 是否会命中并击晕学生（只有老师的粉笔 / 黑板擦会） */
  hitsStudents: boolean;
  /** 命中判定是否为范围伤害（黑板擦 AOE） */
  areaDamage: boolean;
}

export const PROJECTILE_PARAMS: Record<ProjectileType, ProjectileParam> = {
  chalk: { gravity: 9.8, range: 14, hitRadius: 0.25, hitsStudents: true, areaDamage: false },
  eraser: { gravity: 9.8, range: 12, hitRadius: 1.8, hitsStudents: true, areaDamage: true },
  paper_plane: { gravity: 4, range: 12, hitRadius: 0.1, hitsStudents: false, areaDamage: false },
  smoke_grenade: { gravity: 9.8, range: 10, hitRadius: 0.1, hitsStudents: false, areaDamage: false },
  flashbang: { gravity: 9.8, range: 10, hitRadius: 0.1, hitsStudents: false, areaDamage: false },
  sleep_dart: { gravity: 2, range: 12, hitRadius: 0.15, hitsStudents: false, areaDamage: false },
  note: { gravity: 3, range: 12, hitRadius: 0.05, hitsStudents: false, areaDamage: false },
};