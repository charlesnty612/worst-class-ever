import { SLICE1_TASK_ID, TASKS } from '../data/tasks';
import type { World } from './World';

const TASK = TASKS[SLICE1_TASK_ID];

/**
 * 任务系统（Slice 1 只有「偷吃干脆面」）。
 * 进度可分段：中途松手不会丢进度，但每次松手手都会放回桌面。
 */
export class TaskSystem {
  private eatSeconds = 0;
  private biteAcc = 0;
  private wasEating = false;

  constructor(private readonly world: World) {}

  tick(dt: number, eating: boolean): void {
    const s = this.world.student;

    if (!eating || s.posture !== 'seated') {
      if (this.wasEating) {
        s.lastPrankEndTime = this.world.time;
        this.wasEating = false;
      }
      s.activeTaskId = null;
      s.handRaised = false;
      s.taskProgress = (this.eatSeconds / TASK.durationSec) * 100;
      return;
    }

    this.wasEating = true;
    s.activeTaskId = TASK.id;
    // 手抬到嘴边：这是**身体姿势**，感知层据此看见「书堆上方有手」
    s.handRaised = true;

    this.eatSeconds += dt;
    this.biteAcc += dt;
    if (this.biteAcc >= TASK.biteIntervalSec) {
      this.biteAcc -= TASK.biteIntervalSec;
      this.world.sound.emit(s.id, s.position, TASK.soundRadius, TASK.soundLoudness, 'snack', this.world.time);
      this.world.pushEvent({ type: 'bite', time: this.world.time });
    }

    if (this.eatSeconds >= TASK.durationSec) {
      this.eatSeconds = 0;
      this.biteAcc = 0;
      s.activeTaskId = null;
      s.handRaised = false;
      s.lastPrankEndTime = this.world.time;
      this.wasEating = false;
      this.world.addScore(TASK.score);
      this.world.pushEvent({ type: 'task_done', score: TASK.score, time: this.world.time });
    }
    s.taskProgress = (this.eatSeconds / TASK.durationSec) * 100;
  }

  reset(): void {
    this.eatSeconds = 0;
    this.biteAcc = 0;
    this.wasEating = false;
  }
}
