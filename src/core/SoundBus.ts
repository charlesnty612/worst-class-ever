import type { SoundEvent, Vec3 } from '../types/game';

/** 声波事件总线：AI 听觉与 HUD 方向提示都消费这里的事件。 */
export class SoundBus {
  private pending: SoundEvent[] = [];
  private nextId = 1;
  /** 累计发出过的事件数（仿真统计用） */
  emittedCount = 0;

  emit(
    sourceEntityId: string,
    position: Vec3,
    radius: number,
    loudness: number,
    tag: SoundEvent['tag'],
    now: number,
  ): SoundEvent {
    const ev: SoundEvent = {
      id: 'snd_' + this.nextId++,
      sourceEntityId,
      position: { ...position },
      radius,
      loudness,
      tag,
      timestamp: now,
    };
    this.pending.push(ev);
    this.emittedCount++;
    return ev;
  }

  /** 取走本 tick 产生的事件并清空。 */
  drain(): SoundEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }
}
