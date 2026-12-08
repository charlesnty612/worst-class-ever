export interface TaskDef {
  id: string;
  name: string;
  /** 完成所需累计秒数（可分段） */
  durationSec: number;
  score: number;
  /** 每咬一口产生的声波半径 */
  soundRadius: number;
  soundLoudness: number;
  /** 每隔多少秒「咬一口」（产生一次声波） */
  biteIntervalSec: number;
}

export const TASKS: Record<string, TaskDef> = {
  snack: {
    id: 'snack',
    name: '偷吃干脆面',
    durationSec: 4,
    score: 120,
    soundRadius: 5.5,
    soundLoudness: 60,
    biteIntervalSec: 1,
  },
};

/** Slice 1 只有这一个任务。 */
export const SLICE1_TASK_ID = 'snack';
