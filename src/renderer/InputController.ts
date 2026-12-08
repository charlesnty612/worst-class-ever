import type { InputSnapshot } from '../core/GameEngine';

const SENSITIVITY = 0.0022;
const PITCH_LIMIT = 1.45;
const HANDLED_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyQ', 'Tab', 'Space']);

/**
 * 键鼠输入 + PointerLock 管理。
 * 暂停时用代码 exitPointerLock()（规范保证程序化退出后可立即重入，无 1.25s 冷却）；
 * 由 ESC 触发退出时，把 userInitiated 置 true，由 UI 层禁用恢复按钮 1.3s。
 */
export class InputController {
  yaw = Math.PI;
  pitch = 0;
  onToggleCrawl: (() => void) | null = null;
  onLockChange: ((locked: boolean, userInitiated: boolean) => void) | null = null;

  /** 降级模式：PointerLock 不可用时，按住左键拖动转视角 */
  onPause: (() => void) | null = null;

  private readonly canvas: HTMLCanvasElement;
  private readonly keys = new Set<string>();
  private expectingProgrammaticExit = false;
  private skipNextMove = false;
  private fallback = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onLockChangeInternal);
    document.addEventListener('pointerlockerror', this.onLockError);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 是否有输入生效（锁定或降级模式）。 */
  get active(): boolean {
    return this.locked || this.fallback;
  }

  activateFallback(): void {
    this.fallback = true;
    this.skipNextMove = false;
  }

  deactivateFallback(): void {
    this.fallback = false;
    this.keys.clear();
  }

  requestLock(): void {
    const result = this.canvas.requestPointerLock() as unknown;
    if (result instanceof Promise) {
      result.catch(() => {
        this.onLockChange?.(false, true);
      });
    }
  }

  exitLock(): void {
    if (this.locked) {
      this.expectingProgrammaticExit = true;
      document.exitPointerLock();
    }
  }

  snapshot(): InputSnapshot {
    const k = this.keys;
    return {
      forward: (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0),
      strafe: (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0),
      yaw: this.yaw,
      pitch: this.pitch,
      peek: k.has('KeyQ'),
    };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onLockChangeInternal);
    document.removeEventListener('pointerlockerror', this.onLockError);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;
    if (HANDLED_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' && this.fallback) {
      this.onPause?.();
      return;
    }
    this.keys.add(e.code);
    if (e.code === 'KeyC') this.onToggleCrawl?.();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.locked) {
      if (this.skipNextMove) {
        // 锁定后的第一帧在部分平台上带有巨大的位移增量，直接丢弃
        this.skipNextMove = false;
        return;
      }
    } else if (this.fallback) {
      if ((e.buttons & 1) === 0) return; // 降级模式：按住左键拖动才转视角
    } else {
      return;
    }
    this.yaw -= e.movementX * SENSITIVITY;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - e.movementY * SENSITIVITY));
  };

  private readonly onLockChangeInternal = (): void => {
    const isLocked = this.locked;
    if (isLocked) {
      this.skipNextMove = true;
      this.expectingProgrammaticExit = false;
    } else {
      this.keys.clear();
    }
    this.onLockChange?.(isLocked, !isLocked && !this.expectingProgrammaticExit);
    if (!isLocked) this.expectingProgrammaticExit = false;
  };

  private readonly onLockError = (): void => {
    this.onLockChange?.(false, true);
  };
}
