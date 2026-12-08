import { DETENTION, TEACHERS } from '../data/teachers';
import { GameEngine, IDLE_INPUT, type InputSnapshot, type MatchConfig } from './GameEngine';
import { isEscapeWindowOpen } from './DetentionSystem';
import type { Vec3 } from '../types/game';

export type Policy = (engine: GameEngine) => InputSnapshot;

export interface MatchResult {
  winner: 'teacher' | 'prankster';
  endReason: string;
  durationSec: number;
  score: number;
  targetScore: number;
  /** 抓捕次数（全体） */
  arrests: number;
  /** 开溜成功次数 */
  escapes: number;
  /** 拍肩解救成功次数 */
  rescues: number;
  /** Tab 切人成功次数 */
  switches: number;
  /** Tab 无效次数 */
  switchDenied: number;
  expelledCount: number;
  chalkThrown: number;
  chalkHits: number;
  itemsUsed: number;
  smokes: number;
  blinds: number;
  sounds: number;
  /** AI 队友卡死次数（Slice 2 DoD 的回归门：必须为 0） */
  stuckTotal: number;
  /** 卡死现场（诊断用） */
  stuckLog: string[];
  /** 老师各状态累计秒数 */
  teacherStateSeconds: Record<string, number>;
  /** 老师写板书次数（防死锁检查） */
  boardSessions: number;
  /** 进入板书状态时抽到回马枪的次数（公平性断言：应≈难度档概率，与玩家行为无关） */
  feintPlanned: number;
  /** 回马枪真正触发（板书写够 feintAfterSec）的次数 */
  feintFired: number;
  /** 老师真正背身写板书的秒数（不含走回讲台的路程） */
  boardWritingSeconds: number;
  /** 每名捣蛋学生的终局状态 */
  pranksters: Array<{ id: string; posture: string; caughtCount: number }>;
  /** 标定探针：每个捣蛋学生各姿态累计秒数 */
  postureSeconds: Record<string, Record<string, number>>;
  /** 标定探针：每个 AI 队友各模式累计秒数 */
  aiModeSeconds: Record<string, Record<string, number>>;
}

/** 老师此刻的视锥是否罩住玩家控制的学生（玩家肉眼也能判断）。 */
export function inTeacherCone(engine: GameEngine): boolean {
  const t = engine.teacher;
  const s = engine.activeStudent;
  const dx = s.position.x - t.position.x;
  const dz = s.position.z - t.position.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return true;
  const fx = -Math.sin(t.rotationY);
  const fz = -Math.cos(t.rotationY);
  const cos = (dx * fx + dz * fz) / d;
  return cos >= Math.cos((TEACHERS[engine.config.difficulty].fovDeg * Math.PI) / 360);
}

function steerTo(engine: GameEngine, goal: Vec3): { forward: number; yaw: number } {
  const s = engine.activeStudent;
  const path = engine.nav.findPath(s.position, goal, 'standing');
  const next = path && path.length > 1 ? path[1] : goal;
  const dx = next.x - s.position.x;
  const dz = next.z - s.position.z;
  return { forward: 1, yaw: Math.atan2(-dx, -dz) };
}

/** 稳健型玩家：只在老师看不到自己时吃，被抓后趁老师写板书开溜，然后回座位。 */
export const greedyPolicy: Policy = (engine) => {
  const s = engine.activeStudent;
  const t = engine.teacher;
  const input: InputSnapshot = { ...IDLE_INPUT, yaw: s.rotationY };

  if (s.posture === 'detention') {
    input.interact = isEscapeWindowOpen(t);
    input.pretend = !input.interact && engine.hasFreeTeammate(s);
    return input;
  }

  if (s.posture === 'seated') {
    const teacherBusy = t.aiState === 'investigate' || t.aiState === 'chase' || t.aiState === 'escort';
    input.interact = !teacherBusy && !inTeacherCone(engine) && s.suspicionLevel < 55;
    input.note = !input.interact && s.suspicionLevel >= 30;
    return input;
  }

  if (s.posture === 'walking' || s.posture === 'crawling') {
    if (s.posture === 'crawling') {
      // 先站起来再走回座位
      input.toggleCrawl = true;
      return input;
    }
    const seat = engine.seats[s.seatIndex];
    const d = Math.hypot(seat.standPoint.x - s.position.x, seat.standPoint.z - s.position.z);
    if (d < 0.4) {
      input.toggleSit = true;
      return input;
    }
    const steer = steerTo(engine, seat.standPoint);
    input.forward = steer.forward;
    input.yaw = steer.yaw;
  }
  return input;
};

/** 莽夫型玩家：只要坐着就吃，不管老师看不看。用来验证抓捕→罚站→退场链路。 */
export const recklessPolicy: Policy = (engine) => {
  const s = engine.activeStudent;
  const input: InputSnapshot = { ...IDLE_INPUT, yaw: s.rotationY };
  if (s.posture === 'seated') input.interact = true;
  return input;
};

/**
 * 「先栽后改」型玩家：第一次被抓前莽吃（必然被抓），被抓后转为稳健，
 * 并在罚站时趁板书窗口长按 E 开溜。
 * 用来覆盖 greedy / reckless 都走不到的「抓捕→罚站→开溜→回座位」链路。
 */
export const escapeePolicy: Policy = (engine) => {
  const s = engine.activeStudent;
  if (s.caughtCount === 0 && s.posture === 'seated') {
    return { ...IDLE_INPUT, yaw: s.rotationY, interact: true };
  }
  return greedyPolicy(engine);
};

/**
 * 不谨慎型玩家：只管「老师有没有朝我这边」，不管自己的暴露度。
 * 这是很自然的人类打法，也是标定里「会玩的玩家」的上限参考。
 */
export const sloppyPolicy: Policy = (engine) => {
  const s = engine.activeStudent;
  const input: InputSnapshot = { ...IDLE_INPUT, yaw: s.rotationY };
  if (s.posture === 'detention') {
    input.interact = isEscapeWindowOpen(engine.teacher);
    return input;
  }
  if (s.posture === 'seated') {
    input.interact = !inTeacherCone(engine);
    return input;
  }
  return greedyPolicy(engine);
};

/** 躺平型玩家：什么都不做。用来验证「未达标老师获胜」。 */
export const passivePolicy: Policy = (engine) => {
  const s = engine.activeStudent;
  return { ...IDLE_INPUT, yaw: s.rotationY };
};

/**
 * 救人型玩家：自己罚站超过 2s 就按 Tab 切到自由队友，
 * 走过去按住 E 拍肩救人（救回后引擎会自动把控制权切回被救者）。
 * 用来覆盖「Tab 切人 + 拍肩解救 + 控制权切回」这条链路。
 */
export const rescuerPolicy: Policy = (engine) => {
  const s = engine.activeStudent;
  const t = engine.teacher;
  const idle: InputSnapshot = { ...IDLE_INPUT, yaw: s.rotationY };

  // 先莽吃保证被抓一次，否则罚站 / Tab / 拍肩这条链路根本走不到
  if (s.caughtCount === 0 && s.posture === 'seated') {
    return { ...idle, interact: true };
  }

  if (s.posture === 'detention') {
    if (s.detentionTimer < DETENTION.timerSec - 2 && engine.hasFreeTeammate(s)) {
      return { ...idle, switchNext: true };
    }
    return { ...idle, interact: isEscapeWindowOpen(t) };
  }

  const detained = engine.pranksters.find((o) => o.id !== s.id && o.posture === 'detention');
  if (detained && isFree(s.posture)) {
    if (s.posture === 'seated') return { ...idle, toggleSit: true };
    if (s.posture === 'crawling') return { ...idle, toggleCrawl: true };
    const goal = { x: detained.position.x, y: 0, z: detained.position.z + 0.8 };
    const d = Math.hypot(goal.x - s.position.x, goal.z - s.position.z);
    if (d < 0.5) return { ...idle, interact: true };
    const steer = steerTo(engine, goal);
    return { ...idle, forward: steer.forward, yaw: steer.yaw };
  }
  return greedyPolicy(engine);
};

function isFree(p: string): boolean {
  return p === 'seated' || p === 'walking' || p === 'crawling';
}

export function runMatch(config: Partial<MatchConfig>, policy: Policy, maxSeconds = 300): MatchResult {
  const engine = new GameEngine(config);
  const dt = GameEngine.FIXED_DT;
  const teacherStateSeconds: Record<string, number> = {};
  let arrests = 0;
  let escapes = 0;
  let rescues = 0;
  let switches = 0;
  let switchDenied = 0;
  let chalkThrown = 0;
  let chalkHits = 0;
  let itemsUsed = 0;
  let smokes = 0;
  let blinds = 0;
  let boardSessions = 0;
  let boardWritingSeconds = 0;
  let lastState = engine.teacher.aiState;
  const postureSeconds: Record<string, Record<string, number>> = {};
  const aiModeSeconds: Record<string, Record<string, number>> = {};

  while (engine.match.phase === 'playing') {
    engine.step(policy(engine));
    for (const s of engine.pranksters) {
      const bucket = (postureSeconds[s.id] ??= {});
      bucket[s.posture] = (bucket[s.posture] ?? 0) + dt;
    }
    for (const [id, mode] of engine.pranksterAiModes()) {
      const bucket = (aiModeSeconds[id] ??= {});
      bucket[mode] = (bucket[mode] ?? 0) + dt;
    }
    const st = engine.teacher.aiState;
    teacherStateSeconds[st] = (teacherStateSeconds[st] ?? 0) + dt;
    if (engine.teacher.isWritingBoard) boardWritingSeconds += dt;
    if (st === 'write_board' && lastState !== 'write_board') boardSessions++;
    lastState = st;

    for (const ev of engine.drainEvents()) {
      switch (ev.type) {
        case 'arrest':
          arrests++;
          break;
        case 'escape':
          escapes++;
          break;
        case 'rescue':
          rescues++;
          break;
        case 'switch_student':
          switches++;
          break;
        case 'switch_denied':
          switchDenied++;
          break;
        case 'chalk_thrown':
          chalkThrown++;
          break;
        case 'student_hit':
          chalkHits++;
          break;
        case 'item_used':
          itemsUsed++;
          break;
        case 'smoke':
          smokes++;
          break;
        case 'teacher_blind':
          blinds++;
          break;
        default:
          break;
      }
    }

    if (engine.time > maxSeconds) {
      throw new Error('对局在 ' + maxSeconds + ' 秒内没有结束（可能存在死锁）');
    }
  }

  const winner = engine.match.winner;
  if (!winner) throw new Error('对局结束但没有胜者');

  return {
    winner,
    endReason: engine.match.endReason,
    durationSec: engine.time,
    score: engine.match.prankScore,
    targetScore: engine.match.targetPrankScore,
    arrests,
    escapes,
    rescues,
    switches,
    switchDenied,
    expelledCount: engine.match.expelledCount,
    chalkThrown,
    chalkHits,
    itemsUsed,
    smokes,
    blinds,
    sounds: engine.sound.emittedCount,
    stuckTotal: engine.stuckTotal,
    stuckLog: engine.stuckLog,
    teacherStateSeconds,
    boardSessions,
    feintPlanned: engine.teacherAI?.stats.feintPlanned ?? 0,
    feintFired: engine.teacherAI?.stats.feintFired ?? 0,
    boardWritingSeconds,
    postureSeconds,
    aiModeSeconds,
    pranksters: engine.pranksters.map((s) => ({
      id: s.id,
      posture: s.posture,
      caughtCount: s.caughtCount,
    })),
  };
}

/** 单人局配置（Slice 1 语义：1 名学生、没有 NPC、没有队友 AI）。 */
export const SOLO_CONFIG: Partial<MatchConfig> = {
  pranksterCount: 1,
  withNpcs: false,
  teammateAI: false,
  targetScore: 2400,
};

/** 4 人团队局配置（Slice 2 语义）。 */
export const TEAM_CONFIG: Partial<MatchConfig> = {
  pranksterCount: 4,
  withNpcs: true,
  teammateAI: true,
};
