import { CRAWL_TASK_ID, SEATED_TASK_ID, TASKS } from '../data/tasks';
import type { World } from './World';
import type { StudentEntity } from '../types/game';

interface TaskState {
  taskId: string | null;
  seconds: number;
  soundAcc: number;
  wasDoing: boolean;
}

/** 皮肤对普通任务的影响（由引擎按「玩家所选皮肤 + 当前控制该实体」解析后传入；缺省 = classic 无特有）。 */
export interface TaskSkinRates {
  /** 进度速率倍率（>1 更快） */
  rate?: number;
  /** 任务声波响度附加 */
  soundBonus?: number;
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

  /**
   * @param active 该学生本 tick 是否按住 E
   * @param rates 皮肤速率/响度调整（仅玩家控制的实体传入；AI 与 classic 一律缺省）
   */
  tick(s: StudentEntity, dt: number, active: boolean, rates?: TaskSkinRates): void {
    const st = this.stateOf(s);
    const taskId = TaskSystem.taskFor(s.posture);
    const task = taskId ? TASKS[taskId] : null;
    // 经典路径：rate=1、bonus=0 时与原实现等价（标定零漂移）
    const rate = rates?.rate ?? 1;
    const soundBonus = rates?.soundBonus ?? 0;
    // 速率只作用在进度累加（seconds += dt*rate）一处：完成阈值与进度分母都用原生 durationSec。
    // 若再对阈值除以 rate 会双重生效（×1.2 变 ×1.44，实测奶娃手机 250 tick 而非名义 300）。
    // 完成判定保持原样 `>= durationSec`（不加 epsilon）：加 -1e-9 会让经典路径提前 1 tick 完成、
    // 污染已标定的 6500/3000 门（2026-12-11 全量复跑实测：不谨慎下限 8280<8450、完美老师胜场 4<5）。
    const effectiveDuration = task ? task.durationSec : 0;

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
      s.taskProgress = task ? (st.seconds / effectiveDuration) * 100 : 0;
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

    // seconds 是「进度秒」（可被速率放大）；soundAcc 必须按真实秒走——
    // 皮肤只加速进度与响度，不加密声波节拍（否则 S3 偷吃的声波次数会被悄悄改多）。
    st.seconds += dt * rate;
    st.soundAcc += dt;
    if (task.soundIntervalSec > 0 && st.soundAcc >= task.soundIntervalSec) {
      st.soundAcc -= task.soundIntervalSec;
      this.world.sound.emit(
        s.id,
        s.position,
        task.soundRadius,
        task.soundLoudness + soundBonus,
        task.soundTag,
        this.world.time,
      );
      // 表现层钩子：吃零食是咬碎声，玩手机是发消息的提示音（声波本身不变）
      this.world.pushEvent(
        task.soundTag === 'phone'
          ? { type: 'phone_ping', studentId: s.id, time: this.world.time }
          : { type: 'bite', studentId: s.id, time: this.world.time },
      );
    }

    if (st.seconds >= effectiveDuration) {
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
    s.taskProgress = (st.seconds / effectiveDuration) * 100;
  }

  reset(s: StudentEntity): void {
    this.states.delete(s.id);
    s.activeTaskId = null;
    s.handRaised = false;
    s.headLowered = false;
    s.taskProgress = 0;
  }
}
