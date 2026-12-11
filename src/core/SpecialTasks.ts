import { CHALK_BOX_SPOT, LUNCH_SPOT } from '../data/maps';
import { SPECIAL_TASKS, type SpecialTaskDef } from '../data/tasks';
import type { EngineEvent, SoundEvent, StudentEntity, Vec3 } from '../types/game';

/** 特殊任务需要的引擎能力（只声明用得到的，避免与 World 循环依赖）。 */
/** 纸条的皮肤速率（大肥鱼 ×1.25 ⇒ 写 2s 变 1.6s；仅玩家控制的实体传入）。 */
export interface NoteSkinRates {
  /** 写纸条速率倍率 */
  rate?: number;
  /** 传纸条声波响度附加（大肥鱼 +9，第二轮调参后口径） */
  soundBonus?: number;
}

export interface SpecialTaskHost {
  readonly time: number;
  readonly pranksters: readonly StudentEntity[];
  addScore(delta: number): void;
  pushEvent(ev: EngineEvent): void;
  /** 粉笔盒调包生效：老师下一次粉笔哑火 */
  swapChalkBox(): void;
  /** 纸条飞出去（纯表现，不参与判定） */
  spawnNote(from: Vec3, to: Vec3): void;
  emitSound(sourceId: string, position: Vec3, radius: number, loudness: number, tag: SoundEvent['tag']): void;
}

interface NoteState {
  writing: boolean;
  seconds: number;
  written: boolean;
  cooldown: number;
}

interface HoldState {
  taskId: SpecialTaskDef['id'] | null;
  seconds: number;
}

/**
 * v1.0 三个特殊任务（D43：只对玩家开放）。
 *
 * - **跨排传小纸条**：端坐按 `G` 开始写（自动 2s，**不抬手**，所以不涨怀疑度），
 *   写完再按 `G` 传给最近的自由队友。成功 +180，失败（没有合格队友）纸条作废。
 * - **讲台粉笔盒调包**：站上讲台靠近黑板槽按住 `E` 3s，+220，且老师下一次粉笔哑火。
 * - **偷吃老师午饭**：站在办公室办公桌旁按住 `E` 5s，+350。
 *
 * 三个任务全部**限次**（note 3 次 / 其余各 1 次）：不限次会把 6500 分的既有标定直接冲掉。
 */
export class SpecialTasks {
  private readonly notes = new Map<string, NoteState>();
  private readonly holds = new Map<string, HoldState>();
  private readonly done = new Map<string, number>();
  constructor(private readonly host: SpecialTaskHost) {}

  private noteState(s: StudentEntity): NoteState {
    let st = this.notes.get(s.id);
    if (!st) {
      st = { writing: false, seconds: 0, written: false, cooldown: 0 };
      this.notes.set(s.id, st);
    }
    return st;
  }

  private holdState(s: StudentEntity): HoldState {
    let st = this.holds.get(s.id);
    if (!st) {
      st = { taskId: null, seconds: 0 };
      this.holds.set(s.id, st);
    }
    return st;
  }

  /** 本局该特殊任务还剩几次（全队共享上限，防止 Tab 切人绕过）。 */
  left(_s: StudentEntity, id: SpecialTaskDef['id']): number {
    return SPECIAL_TASKS[id].maxPerMatch - (this.done.get(id) ?? 0);
  }

  private bump(_s: StudentEntity, id: SpecialTaskDef['id']): void {
    this.done.set(id, (this.done.get(id) ?? 0) + 1);
  }

  /** 站姿 + 在范围内 + 还有次数 ⇒ 当前可做的位置任务；否则 null。 */
  holdTaskAt(s: StudentEntity): SpecialTaskDef | null {
    if (s.posture !== 'walking') return null;
    const p = s.position;
    const swap = SPECIAL_TASKS.chalk_swap;
    if (
      this.left(s, 'chalk_swap') > 0 &&
      Math.hypot(p.x - CHALK_BOX_SPOT.x, p.z - CHALK_BOX_SPOT.z) <= (swap.range ?? 1)
    ) {
      return swap;
    }
    const lunch = SPECIAL_TASKS.lunch;
    if (
      this.left(s, 'lunch') > 0 &&
      Math.hypot(p.x - LUNCH_SPOT.x, p.z - LUNCH_SPOT.z) <= (lunch.range ?? 1)
    ) {
      return lunch;
    }
    return null;
  }

  /** 最近的合格队友：未退场 / 未罚站 / 未押送 / 未击晕，且不能是同桌（距离 ≥ minTargetDist）。 */
  private pickTarget(s: StudentEntity): StudentEntity | null {
    const min = SPECIAL_TASKS.note.minTargetDist ?? 0;
    let best: StudentEntity | null = null;
    let bestD = Infinity;
    for (const o of this.host.pranksters) {
      if (o.id === s.id) continue;
      if (o.posture === 'expelled' || o.posture === 'detention' || o.posture === 'escort' || o.posture === 'stunned') {
        continue;
      }
      const d = Math.hypot(o.position.x - s.position.x, o.position.z - s.position.z);
      if (d < min || d >= bestD) continue;
      bestD = d;
      best = o;
    }
    return best;
  }

  /**
   * 纸条交互（`G` 边沿）：没写就开写，写好了就传。
   * @param rates 当前控制者的纸条皮肤速率，由调用方按实体传入。
   *   禁止用实例字段缓存：notePress 在同 tick 里先于 tick 执行，读缓存会拿到
   *   「上一个被 tick 的实体」的速率 —— 2026-12-11 修复的串味缺陷（承载者切人回来丢 +9、非承载者白拿 +9）。
   */
  notePress(s: StudentEntity, rates?: NoteSkinRates): void {
    const def = SPECIAL_TASKS.note;
    const st = this.noteState(s);
    if (s.posture !== 'seated') return;
    if (this.left(s, 'note') <= 0 || st.cooldown > 0 || st.writing) return;

    if (!st.written) {
      st.writing = true;
      st.seconds = 0;
      return;
    }

    const target = this.pickTarget(s);
    st.written = false;
    st.seconds = 0;
    if (!target) {
      this.host.pushEvent({ type: 'note_failed', studentId: s.id, time: this.host.time });
      return;
    }
    st.cooldown = def.cooldownSec ?? 0;
    this.bump(s, 'note');
    this.host.addScore(def.score);
    this.host.emitSound(s.id, s.position, def.soundRadius ?? 4, (def.soundLoudness ?? 45) + (rates?.soundBonus ?? 0), 'note');
    this.host.spawnNote(
      { x: s.position.x, y: s.position.y + 0.95, z: s.position.z },
      { x: target.position.x, y: target.position.y + 0.95, z: target.position.z },
    );
    this.host.pushEvent({ type: 'note_passed', studentId: s.id, targetId: target.id, time: this.host.time });
    this.host.pushEvent({
      type: 'task_done',
      taskId: 'note',
      score: def.score,
      studentId: s.id,
      time: this.host.time,
    });
  }

  /**
   * 每 tick 推进。
   * @param interact 该学生本 tick 是否按住 E（位置任务）
   */
  tick(s: StudentEntity, dt: number, interact: boolean, rates?: NoteSkinRates): void {
    const ns = this.noteState(s);
    ns.cooldown = Math.max(0, ns.cooldown - dt);
    if (ns.writing) {
      if (s.posture !== 'seated') {
        ns.writing = false;
        ns.seconds = 0;
      } else {
        ns.seconds += dt * (rates?.rate ?? 1);
        // 减一个极小量：固定步长累加 180 次 1/60 会得到 2.9999999999999996，
        // 直接比大小会让读条永远差最后一 tick（实测：粉笔盒调包与偷午饭都卡在这里）
        if (ns.seconds >= (SPECIAL_TASKS.note.writeSec ?? 2) - 1e-6) {
          ns.writing = false;
          ns.seconds = 0;
          ns.written = true;
          this.host.pushEvent({ type: 'note_written', studentId: s.id, time: this.host.time });
        }
      }
    }
    if (ns.written && s.posture !== 'seated') ns.written = false;

    const hs = this.holdState(s);
    const def = this.holdTaskAt(s);
    if (def && interact) {
      if (hs.taskId !== def.id) {
        hs.taskId = def.id;
        hs.seconds = 0;
      }
      hs.seconds += dt;
      if (hs.seconds >= (def.holdSec ?? 1) - 1e-6) {
        hs.seconds = 0;
        hs.taskId = null;
        this.bump(s, def.id);
        this.host.addScore(def.score);
        if (def.id === 'chalk_swap') this.host.swapChalkBox();
        this.host.pushEvent({
          type: def.id === 'lunch' ? 'lunch_eaten' : 'chalk_swapped',
          studentId: s.id,
          time: this.host.time,
        });
        this.host.pushEvent({
          type: 'task_done',
          taskId: def.id,
          score: def.score,
          studentId: s.id,
          time: this.host.time,
        });
      }
    } else {
      hs.seconds = 0;
      hs.taskId = null;
    }
  }

  /** HUD 用：当前可做的特殊任务、进度与操作提示。 */
  describe(s: StudentEntity, rates?: NoteSkinRates): { name: string; progress: number; hint: string } | null {
    const ns = this.noteState(s);
    const noteDef = SPECIAL_TASKS.note;
    const noteLeft = this.left(s, 'note');
    if (s.posture === 'seated' && noteLeft > 0) {
      if (ns.writing) {
        return {
          name: noteDef.name,
          progress: Math.min(1, ns.seconds / ((noteDef.writeSec ?? 2) / (rates?.rate ?? 1))),
          hint: '正在写纸条…（不抬手，老师看不出来）',
        };
      }
      if (ns.written) {
        return { name: noteDef.name, progress: 1, hint: '纸条写好了：按 G 传给队友' };
      }
      if (ns.cooldown > 0) {
        return {
          name: noteDef.name,
          progress: 0,
          hint: '刚传过，' + ns.cooldown.toFixed(0) + 's 后可以再写（剩 ' + noteLeft + ' 次）',
        };
      }
      return { name: noteDef.name, progress: 0, hint: '按 G 写纸条（剩 ' + noteLeft + ' 次）' };
    }

    const def = this.holdTaskAt(s);
    if (def) {
      const hs = this.holdState(s);
      const seconds = hs.taskId === def.id ? hs.seconds : 0;
      return {
        name: def.name,
        progress: seconds / (def.holdSec ?? 1),
        hint: '按住 E ' + (def.holdSec ?? 1) + ' 秒',
      };
    }
    return null;
  }
}
