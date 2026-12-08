import type { DifficultyLevel } from '../types/game';

export interface TeacherDifficulty {
  id: DifficultyLevel;
  name: string;
  fovDeg: number;
  visionRange: number;
  /** 怀疑度满格到真正进入追捕的反应延迟 */
  reactionDelaySec: number;
  /** 回马枪概率。**必须与玩家状态无关**（纯随机），否则构成读取玩家状态作弊。 */
  feintProb: number;
  hearingMult: number;
}

export const TEACHERS: Record<DifficultyLevel, TeacherDifficulty> = {
  intern: { id: 'intern', name: '实习老师', fovDeg: 85, visionRange: 13, reactionDelaySec: 0.8, feintProb: 0, hearingMult: 1 },
  homeroom: { id: 'homeroom', name: '严厉班主任', fovDeg: 105, visionRange: 13, reactionDelaySec: 0.35, feintProb: 0.25, hearingMult: 1 },
  dean: { id: 'dean', name: '魔鬼教导主任', fovDeg: 120, visionRange: 13, reactionDelaySec: 0.15, feintProb: 0.45, hearingMult: 1.3 },
};

export const TEACHER_MOVE = { walk: 2.4, sprint: 4.2 } as const;

export const STAMINA = {
  max: 100,
  sprintPerSec: 12,
  chalkCost: 18,
  boardRegenPerSec: 28,
  arrestReward: 30,
  rageSpeedSec: 2,
  rageSpeedMult: 1.25,
} as const;

export const CHALK = {
  speed: 22,
  range: 14,
  cooldownSec: 0.6,
  hitRadius: 0.25,
  gravity: 9.8,
  handHeight: 1.4,
} as const;

export const PACING = {
  patrolMinSec: 8,
  patrolMaxSec: 14,
  boardMinSec: 5,
  boardMaxSec: 7,
  /** 距上次写板书超过该值必须回讲台 */
  boardDutyMaxSec: 14,
  feintAfterSec: 2,
  feintLookSec: 1.2,
  /** 讲台站位 */
  podiumSpot: { x: 5.125, z: 1.0 },
} as const;

export const DETENTION = {
  timerSec: 30,
  maxRescues: 2,
  escapeHoldSec: 4,
  escapeScorePenalty: 80,
  escapeSoundRadius: 6,
  escapeSoundLoudness: 70,
  /** 假装反省让倒计时流速 ×0.8；队友全灭时失效 */
  pretendSlowFactor: 0.8,
  /** 开溜要求老师已连续写板书 ≥1s */
  escapeRequiresBoardSec: 1,
  /** 「全军覆没」需要同时罚站的人数下限（少于 2 人时该规则不适用） */
  wipeAllMinPranksters: 2,
  wipeAllSec: 3,
  /** 罚站位：讲台左右两侧 */
  zones: [
    { x: 2.875, z: 1.25 },
    { x: 7.375, z: 1.25 },
  ],
  arrestRange: 1.2,
} as const;

/**
 * 听觉阈值。方案 §4.1 状态图里挂在「写板书」上的打断条件写的是「听到**高分贝**声源」，
 * 而「视觉发现异常」只从「讲台扫视」分出——因此板书承诺期内普通声波与凝视都不能打断，
 * 只有高分贝声源（开溜声 70）可以。偷吃咬碎声（60）低于该阈值。
 */
export const HEARING = {
  /** 低于该响度的声波直接忽略 */
  ignoreBelow: 30,
  /** 板书承诺期内，只有达到该响度的声源才能打断 */
  boardInterruptLoudness: 70,
} as const;

export const SUSPICION = {
  /** 端坐且手部可见（手抬到书堆之上） */
  seatedHandPerSec: 60,
  walkingPerSec: 80,
  crawlingPerSec: 60,
  decayPerSec: 12,
  stareThreshold: 60,
  chaseThreshold: 100,
} as const;

export const STUDENT = {
  handIdleY: 0.85,
  handRaisedY: 1.0,
  sitRange: 0.8,
} as const;
