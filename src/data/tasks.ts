export interface TaskDef {
  id: string;
  name: string;
  /** 完成所需累计秒数（可分段） */
  durationSec: number;
  score: number;
  /** 要求的姿态：seated = 端坐作案；crawling = 必须钻到桌底 */
  posture: 'seated' | 'crawling';
  /** 每隔多少秒产生一次声波（0 = 无声） */
  soundIntervalSec: number;
  soundRadius: number;
  soundLoudness: number;
  soundTag: 'snack' | 'phone';
}

export const TASKS: Record<string, TaskDef> = {
  snack: {
    id: 'snack',
    name: '偷吃干脆面',
    durationSec: 4,
    score: 120,
    posture: 'seated',
    soundIntervalSec: 1,
    soundRadius: 5.5,
    soundLoudness: 60,
    soundTag: 'snack',
  },
  phone: {
    id: 'phone',
    name: '桌底偷玩手机',
    durationSec: 6,
    score: 160,
    posture: 'crawling',
    // 方案 §3.5：低头动作明显，小概率外放提示音——这里做成每 2s 一次低声波
    soundIntervalSec: 2,
    soundRadius: 3.5,
    soundLoudness: 45,
    soundTag: 'phone',
  },
};

/** 端坐时按住 E 做哪个任务。 */
export const SEATED_TASK_ID = 'snack';
/** 匍匐时按住 E 做哪个任务。 */
export const CRAWL_TASK_ID = 'phone';

/** Slice 1 只有 snack 一个任务；Slice 2 起两个都可用。 */
export const SLICE1_TASK_ID = SEATED_TASK_ID;

/**
 * v1.0 新增的三个「特殊任务」（D43：只对玩家开放，AI 队友不做）。
 *
 * 与 snack / phone 的区别：它们不是「按住 E 攒进度」，而是需要**位置**或**两次交互**，
 * 并且全部**限次**——否则新任务会把 6500 分的标定直接冲掉（见 DESIGN_PLAN §13）。
 */
export interface SpecialTaskDef {
  id: 'note' | 'chalk_swap' | 'lunch';
  name: string;
  score: number;
  /** 每局最多做几次 */
  maxPerMatch: number;
  /** note：写纸条要多久（写完才能传） */
  writeSec?: number;
  /** note：两次传纸条之间的冷却 */
  cooldownSec?: number;
  /** note：目标队友至少要离这么远（不能传给同桌） */
  minTargetDist?: number;
  /** chalk_swap / lunch：按住 E 的秒数 */
  holdSec?: number;
  /** chalk_swap / lunch：离交互点多近才能做 */
  range?: number;
  /** 传纸条的声波 */
  soundRadius?: number;
  soundLoudness?: number;
}

export const SPECIAL_TASKS: Record<SpecialTaskDef['id'], SpecialTaskDef> = {
  note: {
    id: 'note',
    name: '跨排传小纸条',
    score: 180,
    maxPerMatch: 3,
    writeSec: 2,
    cooldownSec: 8,
    minTargetDist: 1.5,
    soundRadius: 4,
    soundLoudness: 45,
  },
  chalk_swap: {
    id: 'chalk_swap',
    name: '讲台粉笔盒调包',
    score: 220,
    maxPerMatch: 1,
    holdSec: 3,
    range: 1.0,
  },
  lunch: {
    id: 'lunch',
    name: '偷吃老师午饭',
    score: 350,
    maxPerMatch: 1,
    holdSec: 5,
    range: 1.2,
  },
};
