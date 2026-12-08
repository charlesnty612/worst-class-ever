import { BODY, PLAYER_SPAWN, buildColliders, floorHeightAt } from '../data/maps';
import { canStandUp, moveBody } from './Physics3D';
import { DualLayerGridNav } from './DualLayerGridNav';
import type { ColliderBox, Vec3 } from '../types/game';

export type MovePosture = 'walking' | 'crawling';

export interface PlayerBody {
  position: Vec3;
  yaw: number;
  pitch: number;
  posture: MovePosture;
  isPeeking: boolean;
}

export interface InputSnapshot {
  forward: number; // -1..1（W/S）
  strafe: number; // -1..1（D/A）
  yaw: number;
  pitch: number;
  peek: boolean;
}

export interface StepEvents {
  standUpDenied: boolean;
}

/**
 * Slice 0 引擎：固定步长 + 玩家移动 + 双层碰撞。
 * 零 DOM / 零 Three 依赖，可在 Node 里无头跑。
 */
export class GameEngine {
  static readonly FIXED_DT = 1 / 60;
  static readonly MAX_FRAME_DT = 0.05;

  readonly colliders: readonly ColliderBox[];
  readonly nav: DualLayerGridNav;
  readonly player: PlayerBody;

  private accumulator = 0;
  private crawlToggleQueued = false;
  private events: StepEvents = { standUpDenied: false };

  constructor() {
    this.colliders = buildColliders();
    this.nav = new DualLayerGridNav(this.colliders);
    this.player = {
      position: { ...PLAYER_SPAWN },
      yaw: Math.PI, // 面向教室后方
      pitch: 0,
      posture: 'walking',
      isPeeking: false,
    };
  }

  queueCrawlToggle(): void {
    this.crawlToggleQueued = true;
  }

  /** 累计真实时间并按固定步长推进。返回本次执行的 tick 数。 */
  advance(realDt: number, input: InputSnapshot): number {
    const clamped = Math.min(Math.max(realDt, 0), GameEngine.MAX_FRAME_DT);
    this.accumulator += clamped;
    this.events = { standUpDenied: false };
    let ticks = 0;
    while (this.accumulator >= GameEngine.FIXED_DT) {
      this.step(input);
      this.accumulator -= GameEngine.FIXED_DT;
      ticks++;
    }
    return ticks;
  }

  step(input: InputSnapshot): StepEvents {
    const events: StepEvents = { standUpDenied: false };
    const p = this.player;
    p.yaw = input.yaw;
    p.pitch = input.pitch;
    p.isPeeking = input.peek && p.posture === 'crawling';

    if (this.crawlToggleQueued) {
      this.crawlToggleQueued = false;
      if (p.posture === 'walking') {
        p.posture = 'crawling';
      } else if (canStandUp(p.position, BODY.standing.radius, BODY.standing.height, this.colliders)) {
        p.posture = 'walking';
      } else {
        events.standUpDenied = true;
      }
    }

    const spec = p.posture === 'crawling' ? BODY.crawling : BODY.standing;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    // 相机朝向：yaw=0 时看向 -z
    const fx = -sin;
    const fz = -cos;
    const rx = cos;
    const rz = -sin;

    let mx = fx * input.forward + rx * input.strafe;
    let mz = fz * input.forward + rz * input.strafe;
    const len = Math.hypot(mx, mz);
    if (len > 1e-6) {
      mx /= len;
      mz /= len;
      const dist = spec.speed * GameEngine.FIXED_DT;
      const next = moveBody(p.position, spec.radius, spec.height, mx * dist, mz * dist, this.colliders);
      p.position.x = next.x;
      p.position.z = next.z;
    }
    p.position.y = floorHeightAt(p.position.x, p.position.z);
    this.events.standUpDenied = this.events.standUpDenied || events.standUpDenied;
    return events;
  }

  /** 取走自上次 advance 以来的事件并清空。 */
  drainEvents(): StepEvents {
    const out = this.events;
    this.events = { standUpDenied: false };
    return out;
  }

  /** 当前姿态下的相机眼高（相对脚底）。 */
  eyeHeight(): number {
    const p = this.player;
    if (p.posture === 'crawling') {
      return BODY.crawling.eye + (p.isPeeking ? 0.3 : 0);
    }
    return BODY.standing.eye;
  }
}
