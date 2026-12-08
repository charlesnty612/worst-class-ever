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
