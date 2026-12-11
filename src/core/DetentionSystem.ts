import { DETENTION, RESCUE } from '../data/teachers';
import type { World } from './World';
import type { StudentEntity, TeacherEntity } from '../types/game';

/**
 * 罚站开溜窗口是否打开。
 *
 * 方案 §3.2-4 原文：条件为「老师处于 write_board 状态持续 ≥1s」，
 * 「老师一旦转身（scan/patrol/investigate/chase）读条清零」——清零条件枚举的是**状态切换**。
 * 因此走回讲台的那段路属于窗口内；额外要求「确实在写」会把窗口砍掉 1.65~4.65s
 * 的走路时间（实测），让开溜成功率取决于老师巡逻到哪。
 *
 * 例外：回马枪期间（feintTurnTimer > 0）老师正回头盯着全班，窗口关闭。
 */
export function isEscapeWindowOpen(t: TeacherEntity): boolean {
  if (t.feintTurnTimer > 0) return false;
  // 玩家老师没有 TeacherAI，aiState 恒为 'scan'——只能读真实板书与连续板书时长。
  // 与 AI 老师同样先写满 1s 才开窗；开溜还需 4s，因此老师写 4s 就停不会必然放走学生。
  if (t.isPlayer) return t.isWritingBoard && t.boardWriteTime >= DETENTION.escapeRequiresBoardSec;
  return t.aiState === 'write_board' && t.stateTime >= DETENTION.escapeRequiresBoardSec;
}

/**
 * 老师此刻是否处在「学生眼里已经背身写板书」的时段。
 * AI 老师把「走回讲台」也算进去（承诺期）；玩家老师只能读「真的在写」这个肉眼可见的事实。
 */
export function isBoardWriting(t: TeacherEntity): boolean {
  return t.isPlayer ? t.isWritingBoard : t.aiState === 'write_board' && t.isWritingBoard;
}

/** 学生本 tick 的意图（玩家来自输入，AI 队友来自 PranksterAI）。 */
export interface StudentIntent {
  interact: boolean;
  pretend: boolean;
}

/**
 * 抓捕 → 押送 → 罚站 → 开溜 / 拍肩解救 / 退场，以及「全军覆没」判定。
 */
export class DetentionSystem {
  /** 罚站位占用表：zoneIndex -> studentId */
  private readonly zoneOwner: Array<string | null> = DETENTION.zones.map(() => null);

  constructor(private readonly world: World) {}

  /** 分配一个没人站的罚站位。 */
  private claimZone(s: StudentEntity): number {
    for (let i = 0; i < this.zoneOwner.length; i++) {
      if (this.zoneOwner[i] === null || this.zoneOwner[i] === s.id) {
        this.zoneOwner[i] = s.id;
        return i;
      }
    }
    // 全占满时退回按被抓次数取模（理论上不会发生：罚站位数量 >= 捣蛋学生数）
    return (s.caughtCount - 1) % DETENTION.zones.length;
  }

  private releaseZone(s: StudentEntity): void {
    for (let i = 0; i < this.zoneOwner.length; i++) {
      if (this.zoneOwner[i] === s.id) this.zoneOwner[i] = null;
    }
  }

  zoneOf(s: StudentEntity): { x: number; z: number } {
    const idx = this.zoneOwner.findIndex((id) => id === s.id);
    const zone = DETENTION.zones[idx >= 0 ? idx : 0];
    return { x: zone.x, z: zone.z };
  }

  /** 第 3 次被抓直接请家长退场；否则进入押送。 */
  startArrest(s: StudentEntity): void {
    s.caughtCount += 1;
    s.activeTaskId = null;
    s.handRaised = false;
    s.headLowered = false;
    s.escapeProgress = 0;
    s.rescueProgress = 0;
    s.stunTimer = 0;
    this.world.pushEvent({ type: 'arrest', studentId: s.id, time: this.world.time });

    if (s.caughtCount >= DETENTION.maxRescues + 1) {
      this.world.expelStudent(s);
      return;
    }
    this.claimZone(s);
    s.posture = 'escort';
  }

  beginDetention(s: StudentEntity): void {
    s.posture = 'detention';
    s.detentionTimer = DETENTION.timerSec;
    s.escapeProgress = 0;
    s.rescueProgress = 0;
    this.world.pushEvent({ type: 'detention_start', studentId: s.id, time: this.world.time });
  }

  /**
   * S2 豆姐哄人：给指定罚站者拘留计时 +5s（只延长尚未到期的罚站，不复活已退场者）。
   * 目标选择与冷却/声波由引擎侧处理；这里只改计时并返回新值。
   */
  extendDetention(s: StudentEntity, bonusSec: number): number | null {
    if (s.posture !== 'detention' || s.detentionTimer <= 0) return null;
    s.detentionTimer += bonusSec;
    return s.detentionTimer;
  }

  /** 罚站位坐标（押送终点）。 */
  escortTarget(s: StudentEntity): { x: number; z: number } {
    return this.zoneOf(s);
  }

  /**
   * 推进所有罚站中的学生。
   * @param intents 每个学生的意图
   */
  tick(dt: number, intents: ReadonlyMap<string, StudentIntent>): void {
    const t = this.world.teacher;

    for (const s of this.world.pranksters) {
      if (s.posture !== 'detention') continue;
      const intent = intents.get(s.id);
      const interact = intent?.interact ?? false;
      const pretend = intent?.pretend ?? false;
      const hasFree = this.world.hasFreeTeammate(s);

      const slow = pretend && hasFree ? DETENTION.pretendSlowFactor : 1;
      s.detentionTimer -= dt * slow;

      if (isEscapeWindowOpen(t) && interact) {
        s.escapeProgress += dt / DETENTION.escapeHoldSec;
      } else {
        s.escapeProgress = Math.max(0, s.escapeProgress - dt * 2);
      }

      // 拍肩解救：任意自由队友站在旁边按住 E
      let beingRescued = false;
      for (const other of this.world.pranksters) {
        if (other.id === s.id) continue;
        if (other.posture !== 'walking' && other.posture !== 'crawling') continue;
        if (!intents.get(other.id)?.interact) continue;
        const d = Math.hypot(other.position.x - s.position.x, other.position.z - s.position.z);
        if (d <= RESCUE.range) {
          beingRescued = true;
          break;
        }
      }
      if (beingRescued) s.rescueProgress += dt / RESCUE.holdSec;
      else s.rescueProgress = Math.max(0, s.rescueProgress - dt * 2);

      if (s.rescueProgress >= 1) {
        const rescuer = this.world.pranksters.find(
          (o) =>
            o.id !== s.id &&
            (o.posture === 'walking' || o.posture === 'crawling') &&
            Math.hypot(o.position.x - s.position.x, o.position.z - s.position.z) <= RESCUE.range + 0.5,
        );
        this.freeStudent(s);
        this.world.pushEvent({
          type: 'rescue',
          studentId: s.id,
          rescuerId: rescuer?.id ?? '',
          time: this.world.time,
        });
        continue;
      }

      if (s.escapeProgress >= 1) {
        this.freeStudent(s);
        this.world.addScore(-DETENTION.escapeScorePenalty);
        this.world.sound.emit(
          s.id,
          s.position,
          DETENTION.escapeSoundRadius,
          DETENTION.escapeSoundLoudness,
          'detention_escape',
          this.world.time,
        );
        this.world.pushEvent({ type: 'escape', studentId: s.id, time: this.world.time });
        continue;
      }

      if (s.detentionTimer <= 0) {
        this.world.expelStudent(s);
      }
    }
  }

  /** 离开罚站（开溜或被救）。 */
  freeStudent(s: StudentEntity): void {
    this.releaseZone(s);
    s.posture = 'walking';
    s.escapeProgress = 0;
    s.rescueProgress = 0;
    s.detentionTimer = 0;
  }

  /**
   * 「全军覆没」：所有未退场的捣蛋学生同时处于罚站状态持续 3 秒 ⇒ 老师提前获胜。
   * 单人局不适用（需要 >= 2 名捣蛋学生）。
   */
  updateWipeAll(dt: number): boolean {
    const alive = this.world.pranksters.filter((s) => s.posture !== 'expelled');
    if (alive.length < DETENTION.wipeAllMinPranksters) {
      this.world.match.wipeAllTimer = 0;
      return false;
    }
    const allDetained = alive.every((s) => s.posture === 'detention');
    if (!allDetained) {
      this.world.match.wipeAllTimer = 0;
      return false;
    }
    this.world.match.wipeAllTimer += dt;
    return this.world.match.wipeAllTimer >= DETENTION.wipeAllSec;
  }
}
