import type { Vec3 } from '../types/game';

/**
 * 3D 空间音效（D45）。
 *
 * - 全部**程序化合成**（振荡器 + 噪声缓冲），不引入任何外部音频包（D32 / D39）；
 * - 每个声音走 `PannerNode`（equalpower + inverse 距离衰减），监听者跟随相机；
 * - **纯表现层**：只读引擎事件与状态，不产生任何仿真事件，引擎与无头仿真不知道它存在。
 *
 * 浏览器自动播放策略要求由用户手势启动，所以必须在点击「进入教室」时调用 `resume()`。
 */

export type SoundName =
  | 'crunch'
  | 'chalk'
  | 'chalk_tick'
  | 'eraser'
  | 'plane'
  | 'smoke'
  | 'flash'
  | 'arrest'
  | 'misjudge'
  | 'escape'
  | 'door'
  | 'step'
  | 'radar'
  | 'rollcall'
  | 'dart'
  | 'note'
  | 'spray'
  /** 桌底玩手机：发消息的提示音 */
  | 'message'
  /** 钳子夹住人 */
  | 'clamp'
  /** 拿到钳子 */
  | 'pickup';

interface ToneSpec {
  type: OscillatorType;
  freq: number;
  /** 终点频率（滑音）；省略 = 不滑 */
  freqEnd?: number;
  duration: number;
  gain: number;
}

interface NoiseSpec {
  duration: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
}

/** 每种声音 = 若干个音 + 若干段噪声。 */
const SOUNDS: Record<SoundName, { tones?: ToneSpec[]; noises?: NoiseSpec[] }> = {
  crunch: { noises: [{ duration: 0.11, gain: 0.5, filter: 'bandpass', freq: 2200, q: 1.2 }] },
  chalk: { tones: [{ type: 'sine', freq: 1900, freqEnd: 1200, duration: 0.07, gain: 0.25 }] },
  chalk_tick: { noises: [{ duration: 0.04, gain: 0.18, filter: 'highpass', freq: 3000 }] },
  eraser: { noises: [{ duration: 0.16, gain: 0.5, filter: 'lowpass', freq: 380 }] },
  plane: { noises: [{ duration: 0.28, gain: 0.22, filter: 'bandpass', freq: 900, freqEnd: 2400, q: 0.8 }] },
  smoke: { noises: [{ duration: 0.7, gain: 0.3, filter: 'highpass', freq: 1800 }] },
  flash: {
    tones: [{ type: 'sine', freq: 900, freqEnd: 120, duration: 0.35, gain: 0.4 }],
    noises: [{ duration: 0.3, gain: 0.5, filter: 'lowpass', freq: 2500 }],
  },
  arrest: {
    tones: [
      { type: 'triangle', freq: 520, duration: 0.1, gain: 0.3 },
      { type: 'triangle', freq: 780, duration: 0.16, gain: 0.3 },
    ],
  },
  misjudge: { tones: [{ type: 'square', freq: 150, duration: 0.38, gain: 0.25 }] },
  escape: {
    tones: [
      { type: 'sine', freq: 660, duration: 0.08, gain: 0.25 },
      { type: 'sine', freq: 880, duration: 0.08, gain: 0.25 },
      { type: 'sine', freq: 1170, duration: 0.14, gain: 0.25 },
    ],
  },
  door: {
    tones: [{ type: 'sawtooth', freq: 110, freqEnd: 180, duration: 0.3, gain: 0.16 }],
    noises: [{ duration: 0.08, gain: 0.25, filter: 'lowpass', freq: 500 }],
  },
  step: { noises: [{ duration: 0.05, gain: 0.35, filter: 'lowpass', freq: 260 }] },
  radar: { tones: [{ type: 'sine', freq: 980, freqEnd: 700, duration: 0.45, gain: 0.22 }] },
  rollcall: {
    tones: [
      { type: 'sine', freq: 1320, duration: 0.18, gain: 0.25 },
      { type: 'sine', freq: 990, duration: 0.28, gain: 0.25 },
    ],
  },
  dart: { tones: [{ type: 'sawtooth', freq: 1400, freqEnd: 500, duration: 0.12, gain: 0.18 }] },
  note: { noises: [{ duration: 0.09, gain: 0.3, filter: 'bandpass', freq: 3200, q: 0.7 }] },
  spray: { noises: [{ duration: 0.45, gain: 0.22, filter: 'highpass', freq: 4200 }] },
  // 发消息：两声「叮咚」，一高一低
  message: {
    tones: [
      { type: 'sine', freq: 1318, duration: 0.07, gain: 0.22 },
      { type: 'sine', freq: 1760, duration: 0.11, gain: 0.22 },
    ],
  },
  // 钳子：金属咔哒 + 一声闷响
  clamp: {
    tones: [{ type: 'square', freq: 220, freqEnd: 140, duration: 0.09, gain: 0.2 }],
    noises: [{ duration: 0.05, gain: 0.35, filter: 'highpass', freq: 2500 }],
  },
  // 拿到钳子：两声上行的提示音
  pickup: {
    tones: [
      { type: 'triangle', freq: 660, duration: 0.07, gain: 0.25 },
      { type: 'triangle', freq: 990, duration: 0.12, gain: 0.25 },
    ],
  },
};

/**
 * 捣蛋音乐（2026-12-11 需求）：程序化合成的 A 小调循环曲，8 小节一轮。
 * 非定位声（不接 PannerNode），直接进 master；音量压低，不盖住 3D 音效。
 */
const MUSIC = {
  /** 八分音符时值（秒）：132 BPM */
  stepSec: 60 / 132 / 2,
  /** 一轮 8 小节 × 8 个八分音符 */
  steps: 64,
  /** 每次排程往前看多久（秒） */
  lookaheadSec: 1.2,
  /** 排程定时器间隔（毫秒） */
  pumpMs: 300,
  volume: 0.55,
} as const;

/** 旋律（MIDI 音高，0 = 休止）：鬼鬼祟祟的断奏。 */
const MELODY: readonly number[] = [
  69, 0, 72, 0, 76, 0, 72, 0,
  74, 0, 72, 0, 69, 0, 0, 0,
  74, 0, 77, 0, 81, 0, 77, 0,
  76, 0, 74, 0, 69, 0, 0, 0,
  76, 0, 80, 0, 83, 0, 80, 0,
  77, 0, 76, 0, 74, 0, 71, 0,
  69, 0, 72, 0, 76, 0, 81, 0,
  80, 0, 83, 0, 76, 0, 0, 0,
];

/** 低音（MIDI 音高，0 = 休止）：Am Am Dm Dm E E Am E，根音 + 五度来回。 */
const BASS: readonly number[] = [
  45, 0, 52, 0, 45, 0, 52, 0,
  45, 0, 52, 0, 45, 0, 52, 0,
  50, 0, 57, 0, 50, 0, 57, 0,
  50, 0, 57, 0, 50, 0, 57, 0,
  52, 0, 59, 0, 52, 0, 59, 0,
  52, 0, 59, 0, 52, 0, 59, 0,
  45, 0, 52, 0, 45, 0, 52, 0,
  52, 0, 59, 0, 52, 0, 47, 0,
];

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  /** 累计播放次数（诊断用） */
  played = 0;
  /** 捣蛋音乐：当前这一轮的总线（每次起播新建，停播时掐掉已排程的音符） */
  private musicBus: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicStartAt = 0;
  private musicStep = 0;
  private musicPlaying = false;

  /** 由用户手势触发：创建 / 恢复 AudioContext。 */
  resume(): void {
    try {
      if (!this.ctx) {
        const Ctor =
          (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
            .AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
        this.master.connect(this.ctx.destination);
        this.noiseBuffer = this.makeNoise(this.ctx);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      // 没有音频设备 / 被策略禁用：静默降级，游戏照常
      this.ctx = null;
      this.master = null;
    }
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // 确定性伪随机：不需要真随机，测试与复现都稳定
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 0x3fffffff) - 1;
    }
    return buf;
  }

  /** 监听者 = 相机。yaw 沿用引擎约定 forward = (-sin yaw, -cos yaw)。 */
  setListener(eye: Vec3, yaw: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = eye.x;
      l.positionY.value = eye.y;
      l.positionZ.value = eye.z;
      l.forwardX.value = fx;
      l.forwardY.value = 0;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      // 老接口（Safari）
      l.setPosition(eye.x, eye.y, eye.z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** 在世界坐标 position 处播放一个声音。 */
  play(name: SoundName, position: Vec3, volume = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || volume <= 0) return;
    const spec = SOUNDS[name];
    if (!spec) return;
    const now = ctx.currentTime;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1.5;
    panner.maxDistance = 40;
    panner.rolloffFactor = 1.2;
    if (panner.positionX) {
      panner.positionX.value = position.x;
      panner.positionY.value = position.y;
      panner.positionZ.value = position.z;
    } else {
      panner.setPosition(position.x, position.y, position.z);
    }
    panner.connect(this.master);

    let lastNode: AudioScheduledSourceNode | null = null;
    let maxEnd = now;

    // 多音调按顺序串行排程（arrest / escape / rollcall），避免所有音符同时叠响
    let cursor = now;
    for (const t of spec.tones ?? []) {
      const osc = ctx.createOscillator();
      osc.type = t.type;
      osc.frequency.setValueAtTime(t.freq, cursor);
      if (t.freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, t.freqEnd), cursor + t.duration);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.0001, t.gain * volume), cursor);
      g.gain.exponentialRampToValueAtTime(0.0001, cursor + t.duration);
      osc.connect(g);
      g.connect(panner);
      osc.start(cursor);
      const end = cursor + t.duration + 0.02;
      osc.stop(end);
      cursor += t.duration;
      if (end >= maxEnd) {
        maxEnd = end;
        lastNode = osc;
      }
    }

    for (const n of spec.noises ?? []) {
      if (!this.noiseBuffer) continue;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = n.filter;
      filter.frequency.setValueAtTime(n.freq, now);
      if (n.freqEnd !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, n.freqEnd), now + n.duration);
      }
      if (n.q !== undefined) filter.Q.value = n.q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.0001, n.gain * volume), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + n.duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(panner);
      src.start(now);
      const end = now + n.duration + 0.02;
      src.stop(end);
      if (end >= maxEnd) {
        maxEnd = end;
        lastNode = src;
      }
    }

    if (lastNode) {
      lastNode.onended = () => {
        panner.disconnect();
      };
    } else {
      panner.disconnect();
    }
    this.played++;
  }

  /** 捣蛋音乐是否在放（表现层状态；没起过 AudioContext 时恒 false）。 */
  get musicOn(): boolean {
    return this.musicPlaying;
  }

  /**
   * 起播捣蛋音乐。幂等：已经在放就什么都不做；没有 AudioContext（还没 resume / 被策略禁用）时静默跳过。
   * 由 App 在「学生模式 + 开局 100 秒后 + 对局进行中」时调用。
   */
  startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.musicPlaying) return;
    const bus = ctx.createGain();
    bus.gain.value = MUSIC.volume;
    bus.connect(this.master);
    this.musicBus = bus;
    this.musicPlaying = true;
    this.musicStartAt = ctx.currentTime + 0.06;
    this.musicStep = 0;
    this.pumpMusic();
    this.musicTimer = window.setInterval(() => this.pumpMusic(), MUSIC.pumpMs);
  }

  /** 停播：摘定时器 + 掐总线（已排程的音符最多再响 lookaheadSec 秒，但总线已静音）。 */
  stopMusic(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicPlaying = false;
    const bus = this.musicBus;
    this.musicBus = null;
    if (bus && this.ctx) {
      bus.gain.setValueAtTime(0, this.ctx.currentTime);
      bus.disconnect();
    }
  }

  /** 把 horizon 之前的音符排进总线。定时器被节流（后台标签页）时最多晚一个 lookahead，不会漏拍。 */
  private pumpMusic(): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || !this.musicPlaying) return;
    const horizon = ctx.currentTime + MUSIC.lookaheadSec;
    while (this.musicStartAt + this.musicStep * MUSIC.stepSec < horizon) {
      const at = this.musicStartAt + this.musicStep * MUSIC.stepSec;
      const i = this.musicStep % MUSIC.steps;
      const mel = MELODY[i];
      if (mel > 0) this.musicNote(bus, 'square', mel, at, MUSIC.stepSec * 0.8, 0.05);
      const bass = BASS[i];
      if (bass > 0) this.musicNote(bus, 'triangle', bass, at, MUSIC.stepSec * 1.6, 0.11);
      if (i % 4 === 0) this.musicKick(bus, at);
      if (i % 2 === 1) this.musicHat(bus, at);
      this.musicStep++;
    }
  }

  private musicNote(
    bus: GainNode,
    type: OscillatorType,
    midi: number,
    at: number,
    dur: number,
    gain: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(440 * Math.pow(2, (midi - 69) / 12), at);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(bus);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  private musicKick(bus: GainNode, at: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, at);
    osc.frequency.exponentialRampToValueAtTime(50, at + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
    osc.connect(g);
    g.connect(bus);
    osc.start(at);
    osc.stop(at + 0.16);
  }

  private musicHat(bus: GainNode, at: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6000, at);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.03, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    src.start(at);
    src.stop(at + 0.05);
  }

  dispose(): void {
    this.stopMusic();
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
  }
}
