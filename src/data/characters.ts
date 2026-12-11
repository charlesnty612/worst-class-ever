import type { DifficultyLevel } from '../types/game';

/**
 * 批 1（角色选择与能力切分）：皮肤目录与能力数值表。
 * 引擎只认这里导出的常量；文案（Menu 卡）与引擎共读同一张表，避免文案/实现漂移。
 * classic = 不传皮肤时的经典路径（无特有），供无头标定与存量测试零改动走通。
 */
export type SkinId = 'baby' | 'doubao' | 'fish';

export const SKIN_IDS = ['baby', 'doubao', 'fish'] as const;
export const DEFAULT_SKIN_ID: SkinId = 'baby';

export function isSkinId(v: unknown): v is SkinId {
  return v === 'baby' || v === 'doubao' || v === 'fish';
}

export function resolveSkinId(v: unknown): SkinId {
  return isSkinId(v) ? v : DEFAULT_SKIN_ID;
}

export interface SkinAbilityText {
  name: string;
  hint: string;
}

export interface StudentSkinDef {
  id: SkinId;
  displayName: string;
  intro: string;
  ability: SkinAbilityText;
}

export interface TeacherSkinDef {
  id: SkinId;
  displayName: string;
  intro: string;
  ability: SkinAbilityText;
}

export const STUDENT_SKINS: readonly StudentSkinDef[] = [
  {
    id: 'baby',
    displayName: '奶娃',
    intro: '梗图里最野的那个，钻桌底先笑出声。',
    ability: { name: '桌底工', hint: '桌底更快、玩手机更快，站立却更慢。' },
  },
  {
    id: 'doubao',
    displayName: '豆包拟人',
    intro: '嘴甜手更快，哄老师比哄同桌还顺。',
    ability: { name: '豆姐哄人', hint: '按 X（触屏点「哄人」）给最近的罚站队友 +5 秒，自身发声 70。' }
  },
  {
    id: 'fish',
    displayName: '大肥鱼',
    intro: '我是吃白饭的蓝色大肥鱼（梗），任务我来扛。',
    ability: { name: '大胃口', hint: '任务做得更快，但声音更大。' },
  },
];

export const TEACHER_SKINS: readonly TeacherSkinDef[] = [
  {
    id: 'baby',
    displayName: '奶娃老师',
    intro: '梗图里最野的那个，追人却一点不含糊。',
    ability: { name: '小跑追人', hint: '冲刺更快、更省体力。' },
  },
  {
    id: 'doubao',
    displayName: '豆包老师',
    intro: '黑高领一穿，点名都带工牌味儿。',
    ability: { name: '加码点名', hint: '点名多点一人、冷却更短，多耗体力。' }
  },
  {
    id: 'fish',
    displayName: '大肥鱼老师',
    intro: '腮帮子一鼓，全班先安静三秒。',
    ability: { name: '吃字如山', hint: '板书记得快、回体力多，走路却更慢。' },
  },
];

export function studentSkinDisplayName(id: SkinId | undefined): string | undefined {
  return STUDENT_SKINS.find((s) => s.id === id)?.displayName;
}

export function teacherSkinDisplayName(id: SkinId | undefined): string | undefined {
  return TEACHER_SKINS.find((s) => s.id === id)?.displayName;
}

export function skinDisplayName(role: 'teacher' | 'prankster', id: SkinId | undefined): string | undefined {
  return role === 'teacher' ? teacherSkinDisplayName(id) : studentSkinDisplayName(id);
}

/** S1 奶娃（被动）：匍速 1.4→1.65、手机 6s→5s（速率 ×1.2）、匍匐怀疑 ×0.75；代价站速 2.8→2.55。仅当玩家选中 baby 且正控制 stu_p0 时生效。 */
export const BABY_SKILL = {
  crawlSpeed: 1.65,
  standingSpeed: 2.55,
  crawlTaskRate: 1.2,
  crawlingSuspicionMult: 0.75,
} as const;

/** S3 大肥鱼（被动）：任务速率 ×1.25（偷吃/手机/写纸条）；代价任务声波响度 +9。调包/午饭按住时长不加速。 */
export const FISH_SKILL = {
  taskRate: 1.25,
  soundLoudnessBonus: 9,
} as const;

/** S2 豆包学生（主动新增）：最近罚站队友拘留 +5s，冷却 50s；代价自身在原地发出 decoy 声波 70/6m。仅承载者可用；无目标不耗冷却。 */
export const DOUBAO_STUDENT_SKILL = {
  detentionBonusSec: 5,
  cooldownSec: 50,
  soundRadius: 6,
  soundLoudness: 70,
} as const;

/** T1 奶娃老师（被动）：冲刺耗体 12→10.5/s、冲速 4.2→4.35；粉笔冷却 0.6s 不变，代价是冲刺增益收窄。 */
export const BABY_TEACHER_SKILL = {
  sprintCostPerSec: 10.5,
  sprintSpeed: 4.35,
  chalkCooldownSec: 0.6,
} as const;

/** T2 豆包老师（批 3 已接线）：点名 2→3 人、冷却 35→25s、额外 -15 体力。仅玩家老师 doubao 生效，AI 老师不走道具入口。 */
export const DOUBAO_TEACHER_SKILL = {
  rollCallCount: 3,
  rollCallCooldownSec: 25,
  extraStaminaCost: 15,
} as const;

/** T3 大肥鱼老师（被动）：板书回复 28→34/s、完成段 4s→3.2s；代价步行 2.4→2.2、冲刺 4.2→3.95。 */
export const FISH_TEACHER_SKILL = {
  boardRegenPerSec: 34,
  boardWriteSec: 3.2,
  walkSpeed: 2.2,
  sprintSpeed: 3.95,
} as const;

/** 本地持久化键（带版本号；读取白名单校验在 resolveSkinId）。 */
export const SKIN_STORAGE_KEYS = {
  student: 'worst-class-ever:skin:student:v1',
  teacher: 'worst-class-ever:skin:teacher:v1',
} as const;

export function readStoredSkin(key: string): SkinId {
  try {
    return resolveSkinId(globalThis.localStorage?.getItem(key));
  } catch {
    return DEFAULT_SKIN_ID;
  }
}

export function writeStoredSkin(key: string, id: SkinId): void {
  try {
    globalThis.localStorage?.setItem(key, id);
  } catch {
    // 隐私模式/配额异常：吞掉，不让选角崩游戏
  }
}

export interface PersistedSkins {
  student: SkinId;
  teacher: SkinId;
}

export function readPersistedSkins(): PersistedSkins {
  return {
    student: readStoredSkin(SKIN_STORAGE_KEYS.student),
    teacher: readStoredSkin(SKIN_STORAGE_KEYS.teacher),
  };
}

export function writePersistedSkins(skins: PersistedSkins): void {
  writeStoredSkin(SKIN_STORAGE_KEYS.student, skins.student);
  writeStoredSkin(SKIN_STORAGE_KEYS.teacher, skins.teacher);
}

/** 难度文案镜像（与 TEACHERS 同名，避免 App 反复拼串）。 */
export function difficultyLabel(d: DifficultyLevel): string {
  return d === 'intern' ? '实习老师' : d === 'dean' ? '魔鬼教导主任' : '严厉班主任';
}
