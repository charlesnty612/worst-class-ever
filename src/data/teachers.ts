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

/**
 * 老师模式独立目标分（不能沿用学生模式的 6500）。
 * 2026-12-08 最终行为复测（8 种子，3000 分）：完美老师替身 5 胜 / 学生 3 胜、平均 118s；
 * 带反应延迟 / 瞄准噪声 / 偶尔误抓的人类化替身老师 3 胜 / 学生 5 胜、平均 208s。
 */
export const TEACHER_MODE = { targetScore: 3000 } as const;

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

/** 黑板擦（方案 §3.3.4：右键 AOE，35 体力 / 次，冷却 3s，半径 1.8m）。 */
export const ERASER = {
  speed: 18,
  range: 12,
  cooldownSec: 3,
  hitRadius: 1.8,
  gravity: 9.8,
  handHeight: 1.4,
  staminaCost: 35,
} as const;

/**
 * 教室监控探头（方案 §3.5「贴后墙 / 走廊」）。
 * 两台都放在后墙两角、沿教室两侧朝前看。早期版本前后对角交叉覆盖，36 席中 33 席端坐可见、
 * 4 个捣蛋座位全被罩住，老师模式因此近乎自动获胜。平行后视布局实测为 24 席端坐可见、
 * 11 席匍匐可见，并留下捣蛋座位 25 等真实盲区；被罩座位仍可用烟雾弹创造作案窗口。
 */
export const CCTV_CAMERAS: readonly { id: string; position: { x: number; y: number; z: number }; lookAt: { x: number; y: number; z: number } }[] = [
  { id: 'cam_back_left', position: { x: 0.6, y: 2.6, z: 11.3 }, lookAt: { x: 0.6, y: 0.6, z: 4.0 } },
  { id: 'cam_back_right', position: { x: 9.65, y: 2.6, z: 11.3 }, lookAt: { x: 9.65, y: 0.6, z: 4.0 } },
];

/**
 * AI 老师办公室巡逻（D42）。
 * 每次进入巡逻状态时按概率改走办公室回路；随机数走独立流，不消耗课堂节拍的 rng。
 */
export const TEACHER_AI = {
  officePatrolProb: 0.35,
  /** 走廊 → 门 A → 办公室 → 门 B → 教室后过道 */
  officeLoop: [
    { x: -1.25, y: 0, z: 10.9 },
    { x: -1.25, y: 0, z: 13.0 },
    { x: 1.25, y: 0, z: 13.0 },
    { x: 1.25, y: 0, z: 11.1 },
  ] as readonly { x: number; y: number; z: number }[],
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
  /** 桌底偷玩手机时头的高度（低于桌面 0.75m） */
  headLoweredY: 0.45,
} as const;

/** 拍肩解救（方案 §3.2 方式 1）。方案未给读条时长，这里取 1s，避免路过即秒救。 */
export const RESCUE = {
  range: 1.3,
  holdSec: 1,
} as const;

/** 误抓普通 NPC 的代价（方案 §3.3.4）。 */
export const MISJUDGE = {
  staminaCost: 45,
  stunSec: 1.5,
} as const;

/** 玩家老师的板书硬约束（方案 §3.1）。 */
export const BOARD_DUTY = {
  /** 每 35s 内必须回讲台写一段板书 */
  maxSec: 35,
  writeSec: 4,
  /** 超时扣体力 */
  penalty: 25,
} as const;

/** 教室监控探头（方案 §3.3.4）。 */
export const CCTV = {
  /** 水平视锥；Visibility.inCone 与实体探头共用此语义 */
  fovDeg: 70,
  range: 12,
  width: 256,
  height: 144,
  /** Three.js PerspectiveCamera 使用垂直 FOV；换算后水平视角仍为 70°。 */
  verticalFovDeg: (2 * Math.atan(Math.tan((70 * Math.PI) / 360) / (256 / 144)) * 180) / Math.PI,
  fps: 8,
} as const;

/** AI 捣蛋队友的反侦察参数（方案 §4.2）。 */
export const PRANKSTER_AI = {
  /** 被书堆遮挡 / 老师背身超过该秒数才下手 */
  safeWindowSec: 1,
  /** 老师走近这个距离内一律停手装乖 */
  nervousDist: 2.5,
  /** 停手后微破绽动画持续秒数（表现层） */
  tellSec: 1.5,
  /** 互救：队友罚站后，扔纸飞机的延迟 */
  decoyDelaySec: 2,
  /**
   * 反应延迟：安全窗口关闭后还会继续作案这么久（真人来不及收手）。
   * 仿真实测：不加这个参数时 AI 队友永远零破绽，240s 内抓捕 0 次，
   * 罚站 / 切人 / 解救整条链路在无头仿真里走不到。
   */
  reactionMinSec: 0.3,
  reactionMaxSec: 0.9,
  /**
   * 失手：每秒触发概率。触发后不管安不安全都继续作案 mistakeMin~MaxSec。
   * 方案 Slice 3 DoD 要求「AI 捣蛋鬼不送人头也不开挂」，完美 AI 属于开挂。
   */
  mistakePerSec: 0.05,
  /** 角色承诺：在座位上至少待这么久才重新评估「要不要去救人 / 扔飞机」 */
  roleHoldSec: 1.5,
  /**
   * 作案后的装乖时间：真人不會一直吃，AI 也不该 100% 效率。
   * 仿真实测：不给队友歇息时，3 名 AI 队友自己就能打 7520~9920 分，
   * 玩家全程躺平也能赢——玩家的贡献被稀释到 1/4，等于没有。
   */
  restAfterTaskSec: 5,
  mistakeMinSec: 1.0,
  mistakeMaxSec: 2.5,
  /**
   * 为作案遮挡监控而丢烟雾弹的最短间隔。
   * 烟雾 6s + 偷吃 4s + 作案后装乖 5s = 15s；冷却低于 15s 会让 AI 在上一次收益结束前续烟。
   */
  cameraSmokeCooldownSec: 16,
} as const;
