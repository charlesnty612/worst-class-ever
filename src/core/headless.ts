import { TEACHERS } from '../data/teachers';
import { GameEngine, IDLE_INPUT, type InputSnapshot, type MatchConfig } from './GameEngine';
import { isEscapeWindowOpen } from './DetentionSystem';
import type { SeatDef, Vec3 } from '../types/game';

export type Policy = (engine: GameEngine) => InputSnapshot;

export interface MatchResult {
  winner: 'teacher' | 'prankster';
  endReason: string;
  durationSec: number;
  score: number;
  targetScore: number;
  caughtCount: number;
  expelled: boolean;
  escapes: number;
  chalkThrown: number;
  chalkHits: number;
  sounds: number;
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
}

function inTeacherCone(engine: GameEngine): boolean {
  const t = engine.teacher;
  const s = engine.student;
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
  const s = engine.student;
  const path = engine.nav.findPath(s.position, goal, 'standing');
  const next = path && path.length > 1 ? path[1] : goal;
  const dx = next.x - s.position.x;
  const dz = next.z - s.position.z;
  return { forward: 1, yaw: Math.atan2(-dx, -dz) };
}

function nearestSeat(engine: GameEngine): SeatDef | null {
  const s = engine.student;
  let best: SeatDef | null = null;
  let bestDist = Infinity;
  for (const seat of engine.seats) {
    const d = Math.hypot(seat.standPoint.x - s.position.x, seat.standPoint.z - s.position.z);
    if (d < bestDist) {
      bestDist = d;
      best = seat;
    }
  }
  return best;
}

/** 稳健型玩家：只在老师看不到自己时吃，被抓后趁老师写板书开溜，然后回座位。 */
export const greedyPolicy: Policy = (engine) => {
  const s = engine.student;
  const t = engine.teacher;
  const input: InputSnapshot = { ...IDLE_INPUT, yaw: s.rotationY };

  if (s.posture === 'detention') {
    input.interact = isEscapeWindowOpen(t);
    return input;
  }

  if (s.posture === 'seated') {
    const teacherBusy = t.aiState === 'investigate' || t.aiState === 'chase' || t.aiState === 'escort';
    input.interact = !teacherBusy && !inTeacherCone(engine) && s.suspicionLevel < 55;
    input.note = !input.interact && s.suspicionLevel >= 30;
    return input;
  }

  if (s.posture === 'walking' || s.posture === 'crawling') {
    const seat = nearestSeat(engine);
    if (seat) {
      const d = Math.hypot(seat.standPoint.x - s.position.x, seat.standPoint.z - s.position.z);
      if (d < 0.4) {
        input.toggleSit = true;
        return input;
      }
      const steer = steerTo(engine, seat.standPoint);
      input.forward = steer.forward;
      input.yaw = steer.yaw;
    }
  }
  return input;
};

/** 莽夫型玩家：只要坐着就吃，不管老师看不看。用来验证抓捕→罚站→退场链路。 */
export const recklessPolicy: Policy = (engine) => {
  const s = engine.student;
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
  const s = engine.student;
  if (s.caughtCount === 0 && s.posture === 'seated') {
    return { ...IDLE_INPUT, yaw: s.rotationY, interact: true };
  }
  return greedyPolicy(engine);
};

/** 躺平型玩家：什么都不做。用来验证「未达标老师获胜」。 */
export const passivePolicy: Policy = (engine) => {
  const s = engine.student;
  return { ...IDLE_INPUT, yaw: s.rotationY };
};

export function runMatch(config: Partial<MatchConfig>, policy: Policy, maxSeconds = 300): MatchResult {
  const engine = new GameEngine(config);
  const dt = GameEngine.FIXED_DT;
  const teacherStateSeconds: Record<string, number> = {};
  let escapes = 0;
  let chalkThrown = 0;
  let chalkHits = 0;
  let boardSessions = 0;
  let boardWritingSeconds = 0;
  let lastState = engine.teacher.aiState;

  while (engine.match.phase === 'playing') {
    engine.step(policy(engine));
    const st = engine.teacher.aiState;
    teacherStateSeconds[st] = (teacherStateSeconds[st] ?? 0) + dt;
    if (engine.teacher.isWritingBoard) boardWritingSeconds += dt;
    if (st === 'write_board' && lastState !== 'write_board') boardSessions++;
    lastState = st;

    for (const ev of engine.drainEvents()) {
      if (ev.type === 'escape') escapes++;
      else if (ev.type === 'chalk_thrown') chalkThrown++;
      else if (ev.type === 'student_hit') chalkHits++;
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
    caughtCount: engine.student.caughtCount,
    expelled: engine.student.posture === 'expelled',
    escapes,
    chalkThrown,
    chalkHits,
    sounds: engine.sound.emittedCount,
    teacherStateSeconds,
    boardSessions,
    feintPlanned: engine.teacherAI?.stats.feintPlanned ?? 0,
    feintFired: engine.teacherAI?.stats.feintFired ?? 0,
    boardWritingSeconds,
  };
}
