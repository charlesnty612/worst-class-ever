import { BOARD_DUTY, CHALK, DETENTION, PACING, STAMINA, TEACHER_MOVE, TEACHERS } from '../data/teachers';
import { HEIGHTS, PODIUM } from '../data/maps';
import { isPointVisible } from './Physics3D';
import { mulberry32 } from './rng';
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
  /** 各道具被使用的次数（按 item id）。用来看守「AI 队友会不会把新道具用成死代码」。 */
  itemUses: Record<string, number>;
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
  const itemUses: Record<string, number> = {};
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
          itemUses[ev.item] = (itemUses[ev.item] ?? 0) + 1;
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
    itemUses,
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

// ---- 老师模式（Slice 3）----

/** 巡逻回路（全部是站立可走点，与 TeacherAI 的回路一致）。 */
const TEACHER_PATROL: readonly Vec3[] = [
  { x: 0.5, y: 0, z: 5.0 },
  { x: 0.5, y: 0, z: 10.6 },
  { x: 5.0, y: 0, z: 11.0 },
  { x: 9.75, y: 0, z: 10.6 },
  { x: 9.75, y: 0, z: 5.0 },
  { x: 5.0, y: 0, z: 2.2 },
];

function teacherSteer(engine: GameEngine, goal: Vec3): number {
  const t = engine.teacher;
  const path = engine.nav.findPath(t.position, goal, 'standing');
  const next = path && path.length > 1 ? path[1] : goal;
  return Math.atan2(-(next.x - t.position.x), -(next.z - t.position.z));
}

function onPodium(x: number, z: number): boolean {
  return x >= PODIUM.minX && x <= PODIUM.maxX && z >= PODIUM.minZ && z <= PODIUM.maxZ;
}

/** 按 E 会抓谁：老师身边最近的学生（引擎的逮捕规则）。 */
function isNearestStudent(engine: GameEngine, s: { id: string; position: Vec3 }): boolean {
  const t = engine.teacher;
  const d = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
  for (const o of engine.students) {
    if (o.id === s.id) continue;
    if (o.posture === 'expelled' || o.posture === 'escort' || o.posture === 'detention') continue;
    if (Math.hypot(o.position.x - t.position.x, o.position.z - t.position.z) < d) return false;
  }
  return true;
}

/**
 * 称职的老师玩家：押送 > 抓被击晕的 > 写板书 > 朝监控标记的可疑学生扔粉笔 > 巡逻。
 *
 * 用工厂函数是因为巡逻下标要跨 tick 保留。
 */
export function makeTeacherPolicy(): Policy {
  let patrolIdx = 0;
  return (engine) => {
    const t = engine.teacher;
    const input: InputSnapshot = { ...IDLE_INPUT, yaw: t.rotationY };

    // 1) 押送中：把学生带到罚站位
    if (t.targetId) {
      const s = engine.findStudent(t.targetId);
      if (s && s.posture === 'escort') {
        const zone = engine.detentionZoneOf(s);
        input.yaw = teacherSteer(engine, { x: zone.x, y: 0, z: zone.z });
        input.forward = 1;
        return input;
      }
    }

    // 2) 板书快超时：硬约束优先于抓人（超时要扣 25 体力）
    if (t.boardDutyTimer > BOARD_DUTY.maxSec - 5) {
      if (onPodium(t.position.x, t.position.z)) {
        input.writeBoard = true;
        return input;
      }
      input.yaw = teacherSteer(engine, { x: PACING.podiumSpot.x, y: 0, z: PACING.podiumSpot.z });
      input.forward = 1;
      input.sprint = t.stamina > 40;
      return input;
    }

    // 3) 有被击晕的捣蛋学生：走到他身边，确认「他就是最近的人」再按 E（否则会误抓 NPC）
    const stunned = engine.pranksters.find((s) => s.posture === 'stunned');
    if (stunned) {
      const d = Math.hypot(stunned.position.x - t.position.x, stunned.position.z - t.position.z);
      if (d <= DETENTION.arrestRange - 0.1 && isNearestStudent(engine, stunned)) {
        input.arrest = true;
        return input;
      }
      const seat = engine.seats[stunned.seatIndex];
      const atSeat =
        Math.hypot(seat.position.x - stunned.position.x, seat.position.z - stunned.position.z) < 0.3;
      input.yaw = teacherSteer(engine, atSeat ? seat.standPoint : stunned.position);
      input.forward = 1;
      input.sprint = true;
      return input;
    }

    // 3) 板书硬约束：快超时或体力见底就回讲台写
    const needBoard = t.boardDutyTimer > BOARD_DUTY.maxSec - 8 || t.stamina < 30;
    if (needBoard) {
      if (onPodium(t.position.x, t.position.z)) {
        input.writeBoard = true;
        return input;
      }
      input.yaw = teacherSteer(engine, { x: PACING.podiumSpot.x, y: 0, z: PACING.podiumSpot.z });
      input.forward = 1;
      input.sprint = t.stamina > 40;
      return input;
    }

    // 4) 监控标记了可疑学生：朝他扔粉笔
    if (t.chalkCooldown <= 0 && t.stamina >= STAMINA.chalkCost) {
      let suspect = null;
      let best = 59.9;
      for (const s of engine.pranksters) {
        if (s.suspicionLevel <= best) continue;
        if (s.posture === 'detention' || s.posture === 'escort' || s.posture === 'expelled') continue;
        best = s.suspicionLevel;
        suspect = s;
      }
      if (suspect) {
        const dx = suspect.position.x - t.position.x;
        const dz = suspect.position.z - t.position.z;
        const d = Math.hypot(dx, dz);
        if (d <= CHALK.range * 0.85 && d > 0.5) {
          const eye: Vec3 = {
            x: t.position.x,
            y: t.position.y + HEIGHTS.teacherEyeGround,
            z: t.position.z,
          };
          const head: Vec3 = {
            x: suspect.position.x,
            y:
              suspect.position.y +
              (suspect.posture === 'crawling'
                ? HEIGHTS.crawlingTop
                : suspect.posture === 'seated'
                  ? HEIGHTS.seatedHead
                  : HEIGHTS.standingEye),
            z: suspect.position.z,
          };
          // 看得见才扔：被课桌 / 烟雾挡住时，扔出去的粉笔只会打在桌子上
          if (!isPointVisible(eye, head, CHALK.range, engine.colliders, engine.smokes)) {
            input.yaw = teacherSteer(engine, suspect.position);
            input.forward = 1;
            return input;
          }
          input.yaw = Math.atan2(-dx, -dz);
          input.pitch = Math.atan2(head.y - eye.y, d);
          input.throwChalk = true;
          return input;
        }
      }
    }

    // 5) 巡逻
    const goal = TEACHER_PATROL[patrolIdx];
    if (Math.hypot(goal.x - t.position.x, goal.z - t.position.z) < 0.4) {
      patrolIdx = (patrolIdx + 1) % TEACHER_PATROL.length;
    }
    const next = TEACHER_PATROL[patrolIdx];
    input.yaw = teacherSteer(engine, next);
    input.forward = 1;
    return input;
  };
}

/**
 * 人类化老师替身：在「称职」策略之上叠加三种人类弱点，用来标定老师模式的目标分。
 * - 反应延迟：每 0.4~0.8s 才重新决策一次，期间保持上一次的移动意图；
 * - 瞄准噪声：粉笔/黑板擦出手时对 yaw/pitch 加随机偏移，命中率下降；
 * - 偶尔误抓：本该逮捕时以 misjudgeRate 概率改为朝附近 NPC 走位再按 E。
 */
export interface HumanTeacherOptions {
  seed?: number
  reactionMinSec?: number
  reactionMaxSec?: number
  aimNoiseDeg?: number
  misjudgeRate?: number
}

export function makeHumanTeacherPolicy(options: HumanTeacherOptions = {}): Policy {
  const rng = mulberry32(options.seed ?? 1);
  const reactionMin = options.reactionMinSec ?? 0.4;
  const reactionMax = options.reactionMaxSec ?? 0.8;
  const aimNoise = ((options.aimNoiseDeg ?? 8) * Math.PI) / 180;
  const misjudgeRate = options.misjudgeRate ?? 0.25;

  const perfect = makeTeacherPolicy();
  let nextDecisionAt = -1;
  let held: InputSnapshot = { ...IDLE_INPUT };
  let edgeOnce: InputSnapshot | null = null;
  let noiseYaw = 0;
  let noisePitch = 0;
  let misjudgeSteps = 0;
  let misjudgeYaw = 0;

  return (engine) => {
    const now = engine.time;

    // 误抓走位优先：连续几 tick 朝 NPC 走，最后一步按 E（此时最近的人往往不是被击晕者）。
    if (misjudgeSteps > 0) {
      misjudgeSteps -= 1;
      const out: InputSnapshot = {
        ...IDLE_INPUT,
        yaw: misjudgeYaw,
        forward: misjudgeSteps > 0 ? 1 : 0,
        sprint: true,
        arrest: misjudgeSteps === 0,
      };
      return out;
    }

    if (now >= nextDecisionAt) {
      const d = perfect(engine);
      nextDecisionAt = now + reactionMin + rng() * (reactionMax - reactionMin);
      noiseYaw = (rng() * 2 - 1) * aimNoise;
      noisePitch = (rng() * 2 - 1) * aimNoise * 0.5;

      if (d.arrest && rng() < misjudgeRate) {
        const t = engine.teacher;
        let bestD = Infinity;
        let target: { position: Vec3 } | null = null;
        for (const s of engine.students) {
          if (s.role !== 'npc') continue;
          if (s.posture === 'expelled' || s.posture === 'escort' || s.posture === 'detention') continue;
          const dist = Math.hypot(s.position.x - t.position.x, s.position.z - t.position.z);
          if (dist < bestD) { bestD = dist; target = s; }
        }
        if (target) {
          misjudgeYaw = Math.atan2(-(target.position.x - t.position.x), -(target.position.z - t.position.z));
          misjudgeSteps = Math.max(2, Math.ceil(bestD / (TEACHER_MOVE.sprint * GameEngine.FIXED_DT)));
          d.arrest = false;
        }
      }

      held = {
        ...d,
        throwChalk: false,
        arrest: false,
        throwEraser: false,
        switchNext: false,
        toggleSit: false,
        toggleCrawl: false,
        useItem: -1,
      };
      edgeOnce = {
        ...IDLE_INPUT,
        throwChalk: d.throwChalk,
        arrest: d.arrest,
        throwEraser: d.throwEraser,
        switchNext: d.switchNext,
        toggleSit: d.toggleSit,
        toggleCrawl: d.toggleCrawl,
        useItem: d.useItem,
      };
    }

    const out: InputSnapshot = { ...held };
    if (edgeOnce) {
      if (edgeOnce.throwChalk) out.throwChalk = true;
      if (edgeOnce.arrest) out.arrest = true;
      if (edgeOnce.throwEraser) out.throwEraser = true;
      if (edgeOnce.switchNext) out.switchNext = true;
      if (edgeOnce.toggleSit) out.toggleSit = true;
      if (edgeOnce.toggleCrawl) out.toggleCrawl = true;
      if (edgeOnce.useItem >= 0) out.useItem = edgeOnce.useItem;
      edgeOnce = null;
    }
    if (out.throwChalk || out.throwEraser) {
      out.yaw += noiseYaw;
      out.pitch += noisePitch;
    }
    return out;
  };
}

export interface TeacherMatchResult {
  seed: number;
  winner: 'teacher' | 'prankster';
  endReason: string;
  durationSec: number;
  score: number;
  targetScore: number;
  arrests: number;
  escapes: number;
  rescues: number;
  expelledCount: number;
  chalkThrown: number;
  chalkHits: number;
  misjudges: number;
  itemsUsed: number;
  /** 各道具被使用的次数（按 item id）。用来看守「AI 队友会不会把新道具用成死代码」。 */
  itemUses: Record<string, number>;
  smokes: number;
  /** 开局 60 秒内消耗的烟雾弹数量（防止 AI 开场烧光库存） */
  smokesFirstMinute: number;
  /** 为遮挡监控而丢在脚下的烟雾弹；最后一颗必须保留给逃生 */
  cameraSmokes: number;
  cameraSmokesFirstMinute: number;
  blinds: number;
  boardSessions: number;
  boardOverdue: number;
  stuckTotal: number;
  /** 卡死现场（诊断用） */
  stuckLog: string[];
  /** AI 捣蛋鬼一共发起过多少次作案（Slice 3 DoD：不能为 0） */
  prankStarts: number;
  /** 其中「老师背身」时发起的次数 */
  prankStartsBackTurned: number;
  /** 「老师背身」时发起并最终完成的次数 */
  prankDoneBackTurned: number;
  /** 老师背身时的作案成功率（Slice 3 DoD：必须 < 1，不能开挂） */
  backTurnedSuccessRate: number;
}

/** 老师此刻的视锥是否罩住某个学生。 */
function teacherSees(engine: GameEngine, s: { position: Vec3 }): boolean {
  const t = engine.teacher;
  const dx = s.position.x - t.position.x;
  const dz = s.position.z - t.position.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return true;
  const fx = -Math.sin(t.rotationY);
  const fz = -Math.cos(t.rotationY);
  const cos = (dx * fx + dz * fz) / d;
  return cos >= Math.cos((TEACHERS[engine.config.difficulty].fovDeg * Math.PI) / 360);
}

export function runTeacherMatch(
  config: Partial<MatchConfig>,
  policy: Policy,
  maxSeconds = 300,
): TeacherMatchResult {
  const engine = new GameEngine({ ...config, playerRole: 'teacher' });
  let arrests = 0;
  let escapes = 0;
  let rescues = 0;
  let chalkThrown = 0;
  let chalkHits = 0;
  let misjudges = 0;
  let itemsUsed = 0;
  const itemUses: Record<string, number> = {};
  let smokes = 0;
  let smokesFirstMinute = 0;
  let cameraSmokes = 0;
  let cameraSmokesFirstMinute = 0;
  let blinds = 0;
  let boardSessions = 0;
  let boardOverdue = 0;
  let prankStarts = 0;
  let prankStartsBackTurned = 0;
  let prankDoneBackTurned = 0;
  const prevTask = new Map<string, string | null>();
  const startedBackTurned = new Map<string, boolean>();

  while (engine.match.phase === 'playing') {
    engine.step(policy(engine));

    for (const s of engine.pranksters) {
      const cur = s.activeTaskId;
      const prev = prevTask.get(s.id) ?? null;
      if (prev === null && cur !== null) {
        prankStarts++;
        const back = !teacherSees(engine, s);
        startedBackTurned.set(s.id, back);
        if (back) prankStartsBackTurned++;
      }
      prevTask.set(s.id, cur);
    }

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
        case 'chalk_thrown':
          chalkThrown++;
          break;
        case 'student_hit':
          chalkHits++;
          break;
        case 'misjudge':
          misjudges++;
          break;
        case 'item_used':
          itemsUsed++;
          itemUses[ev.item] = (itemUses[ev.item] ?? 0) + 1;
          if (ev.item === 'smoke_grenade' && ev.atFeet) {
            cameraSmokes++;
            if (ev.time <= 60) cameraSmokesFirstMinute++;
          }
          break;
        case 'smoke':
          smokes++;
          if (ev.time <= 60) smokesFirstMinute++;
          break;
        case 'teacher_blind':
          blinds++;
          break;
        case 'board_duty_done':
          boardSessions++;
          break;
        case 'board_duty_overdue':
          boardOverdue++;
          break;
        case 'task_done':
          if (startedBackTurned.get(ev.studentId)) prankDoneBackTurned++;
          break;
        default:
          break;
      }
    }

    if (engine.time > maxSeconds) {
      throw new Error('老师模式对局在 ' + maxSeconds + ' 秒内没有结束（可能存在死锁）');
    }
  }

  const winner = engine.match.winner;
  if (!winner) throw new Error('对局结束但没有胜者');

  return {
    seed: engine.config.seed,
    winner,
    endReason: engine.match.endReason,
    durationSec: engine.time,
    score: engine.match.prankScore,
    targetScore: engine.match.targetPrankScore,
    arrests,
    escapes,
    rescues,
    expelledCount: engine.match.expelledCount,
    chalkThrown,
    chalkHits,
    misjudges,
    itemsUsed,
    itemUses,
    smokes,
    smokesFirstMinute,
    cameraSmokes,
    cameraSmokesFirstMinute,
    blinds,
    boardSessions,
    boardOverdue,
    stuckTotal: engine.stuckTotal,
    stuckLog: engine.stuckLog,
    prankStarts,
    prankStartsBackTurned,
    prankDoneBackTurned,
    backTurnedSuccessRate:
      prankStartsBackTurned > 0 ? prankDoneBackTurned / prankStartsBackTurned : 0,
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
