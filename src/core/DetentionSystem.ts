import { DETENTION } from '../data/teachers';
import type { World } from './World';
import type { TeacherEntity } from '../types/game';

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
  return (
    t.aiState === 'write_board' &&
    t.stateTime >= DETENTION.escapeRequiresBoardSec &&
    t.feintTurnTimer <= 0
  );
}

/**
 * 抓捕 → 押送 → 罚站 → 开溜 / 退场。
 * Slice 1 没有队友，所以「拍肩解救」不适用，只剩开溜一条路。
 */
export class DetentionSystem {
  constructor(private readonly world: World) {}

  /** 第 3 次被抓直接请家长退场；否则进入押送。 */
  startArrest(): void {
    const s = this.world.student;
    s.caughtCount += 1;
    s.activeTaskId = null;
    s.handRaised = false;
    s.escapeProgress = 0;
    s.stunTimer = 0;
    this.world.pushEvent({ type: 'arrest', time: this.world.time });

    if (s.caughtCount >= DETENTION.maxRescues + 1) {
      this.world.expelStudent();
      return;
    }
    s.posture = 'escort';
  }

  beginDetention(): void {
    const s = this.world.student;
    s.posture = 'detention';
    s.detentionTimer = DETENTION.timerSec;
    s.escapeProgress = 0;
    this.world.pushEvent({ type: 'detention_start', time: this.world.time });
  }

  /**
   * @param interact 玩家是否按住 E（开溜读条）
   * @param pretend 玩家是否按住 Space（假装反省）
   * @param hasFreeTeammate 是否还有自由队友（假装反省在队友全灭时失效）
   */
  tick(dt: number, interact: boolean, pretend: boolean, hasFreeTeammate: boolean): void {
    const s = this.world.student;
    const t = this.world.teacher;
    if (s.posture !== 'detention') return;

    const slow = pretend && hasFreeTeammate ? DETENTION.pretendSlowFactor : 1;
    s.detentionTimer -= dt * slow;

    if (isEscapeWindowOpen(t) && interact) {
      s.escapeProgress += dt / DETENTION.escapeHoldSec;
    } else {
      s.escapeProgress = Math.max(0, s.escapeProgress - dt * 2);
    }

    if (s.escapeProgress >= 1) {
      s.posture = 'walking';
      s.escapeProgress = 0;
      s.detentionTimer = 0;
      this.world.addScore(-DETENTION.escapeScorePenalty);
      this.world.sound.emit(
        s.id,
        s.position,
        DETENTION.escapeSoundRadius,
        DETENTION.escapeSoundLoudness,
        'detention_escape',
        this.world.time,
      );
      this.world.pushEvent({ type: 'escape', time: this.world.time });
      return;
    }

    if (s.detentionTimer <= 0) {
      this.world.expelStudent();
    }
  }
}
