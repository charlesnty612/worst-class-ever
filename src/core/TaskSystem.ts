import { CRAWL_TASK_ID, SEATED_TASK_ID, TASKS } from '../data/tasks';
import type { World } from './World';
import type { StudentEntity } from '../types/game';

interface TaskState {
  taskId: string | null;
  seconds: number;
  soundAcc: number;
  wasDoing: boolean;
}

/**
 * 任务系统：每个学生一份进度。进度可分段——中途松手不会丢进度，
 * 但每次松手身体姿势都会复原（手放回桌面 / 抬头）。
 */
export class TaskSystem {
  private readonly states = new Map<string, TaskState>();

  constructor(private readonly world: World) {}

  private stateOf(s: StudentEntity): TaskState {
    let st = this.states.get(s.id);
    if (!st) {
      st = { taskId: null, seconds: 0, soundAcc: 0, wasDoing: false };
      this.states.set(s.id, st);
    }
    return st;
  }

  /** 当前姿态下可做的任务；姿态不匹配返回 null。 */
  static taskFor(posture: StudentEntity['posture']): string | null {
    if (posture === 'seated') return SEATED_TASK_ID;
    if (posture === 'crawling') return CRAWL_TASK_ID;
    return null;
  }

  /** @param active 该学生本 tick 是否按住 E */
  tick(s: StudentEntity, dt: number, active: boolean): void {
    const st = this.stateOf(s);
    const taskId = TaskSystem.taskFor(s.posture);
    const task = taskId ? TASKS[taskId] : null;

    if (!active || !task) {
      if (st.wasDoing) {
        s.lastPrankEndTime = this.world.time;
        st.wasDoing = false;
      }
      s.activeTaskId = null;
      s.handRaised = false;
      s.headLowered = false;
      // 换姿态时进度清零：端坐的吃面进度不该带进桌底玩手机
      if (taskId !== st.taskId) st.seconds = 0;
      st.taskId = taskId;
      s.taskProgress = task ? (st.seconds / task.durationSec) * 100 : 0;
      return;
    }

    if (st.taskId !== taskId) {
      st.seconds = 0;
      st.soundAcc = 0;
      st.taskId = taskId;
    }
    st.wasDoing = true;
    s.activeTaskId = task.id;
    // 身体姿势：端坐吃面 = 手抬到嘴边；桌底玩手机 = 低头。都是可被观察的几何事实。
    s.handRaised = task.posture === 'seated';
    s.headLowered = task.posture === 'crawling';

    st.seconds += dt;
    st.soundAcc += dt;
    if (task.soundIntervalSec > 0 && st.soundAcc >= task.soundIntervalSec) {
      st.soundAcc -= task.soundIntervalSec;
      this.world.sound.emit(
        s.id,
        s.position,
        task.soundRadius,
        task.soundLoudness,
        task.soundTag,
        this.world.time,
      );
      this.world.pushEvent({ type: 'bite', studentId: s.id, time: this.world.time });
    }

    if (st.seconds >= task.durationSec) {
      st.seconds = 0;
      st.soundAcc = 0;
      s.activeTaskId = null;
      s.handRaised = false;
      s.headLowered = false;
      s.lastPrankEndTime = this.world.time;
      st.wasDoing = false;
      this.world.addScore(task.score);
      this.world.pushEvent({
        type: 'task_done',
        taskId: task.id,
        score: task.score,
        studentId: s.id,
        time: this.world.time,
      });
    }
    s.taskProgress = (st.seconds / task.durationSec) * 100;
  }

  reset(s: StudentEntity): void {
    this.states.delete(s.id);
    s.activeTaskId = null;
    s.handRaised = false;
    s.headLowered = false;
    s.taskProgress = 0;
  }
}
