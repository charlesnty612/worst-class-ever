import type { ItemId, ProjectileType } from '../types/game';

export interface ItemDef {
  id: ItemId;
  name: string;
  /** 每局可用次数 */
  uses: number;
  /** 投掷初速 */
  speed: number;
  description: string;
}

export const ITEMS: Record<ItemId, ItemDef> = {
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
};

/** 道具槽位顺序（对应键盘 1 / 2 / 3）。 */
export const ITEM_SLOTS: readonly ItemId[] = ['paper_plane', 'smoke_grenade', 'flashbang'];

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
};
