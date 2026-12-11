import { SEAT_FACING_YAW } from '../data/maps';
import type { InputSnapshot } from '../core/GameEngine';

const SENSITIVITY = 0.0022;
/** 触摸拖动转视角灵敏度：略高于鼠标（手指移动距离比鼠标活动范围大） */
const TOUCH_SENSITIVITY = 0.0045;
const PITCH_LIMIT = 1.45;
/** Tab 切人防抖（方案 §8：浏览器默认 Tab 跳焦点，playing 阶段全局 preventDefault + 400ms 冷却） */
const SWITCH_DEBOUNCE_MS = 400;
const HANDLED_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyC',
  'KeyF',
  'KeyQ',
  'KeyE',
  'Space',
  'Tab',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'KeyG',
  'KeyX',
  'ShiftLeft',
  'ShiftRight',
  'KeyR',
]);

const ITEM_KEYS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5 };

/**
 * 键鼠输入 + PointerLock 管理。
 * 暂停时用代码 exitPointerLock()（规范保证程序化退出后可立即重入，无 1.25s 冷却）；
 * 由 ESC 触发退出时，把 userInitiated 置 true，由 UI 层禁用恢复按钮 1.3s。
 */
export class InputController {
  /** 开局面向黑板（-z），与引擎的学生朝向保持一致。 */
  yaw = SEAT_FACING_YAW;
  pitch = 0;
  onLockChange: ((locked: boolean, userInitiated: boolean) => void) | null = null;
  /** 降级模式：PointerLock 不可用时，按住左键拖动转视角 */
  onPause: (() => void) | null = null;
  /**
   * 触摸模式（D54）：手机浏览器没有 PointerLock，触摸版控件直接驱动同一份状态。
   * 摇杆走连续值（引擎 forward/strafe 本就是浮点，归一化后等价），拖动区转视角与
   * 降级模式共用 fallback 拖动仲裁（拖动 >2px 不误触发投掷）。
   */
  touchMode = false;
  /** 触摸摇杆连续值，[-1, 1]，由 TouchControls 写、snapshot() 读（与键位取「更极端」的那个） */
  touchMoveX = 0;
  touchMoveY = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly keys = new Set<string>();
  private pendingCrawl = false;
  private pendingSit = false;
  private pendingSwitch = false;
  private pendingItem = -1;
  private pendingChalk = false;
  private pendingEraser = false;
  private pendingArrest = false;
  private pendingPassNote = false;
  private pendingSkin = false;
  private lastSwitchAt = -Infinity;
  private rightMouse = false;
  private expectingProgrammaticExit = false;
  private skipNextMove = false;
  private fallback = false;
  private fallbackPrimaryDown = false;
  private fallbackDragged = false;
  private fallbackDragDistance = 0;
  private touchDragged = false;
  private touchDragDistance = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onLockChangeInternal);
    document.addEventListener('pointerlockerror', this.onLockError);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 是否有输入生效（锁定 / 降级 / 触摸模式）。 */
  get active(): boolean {
    return this.locked || this.fallback || this.touchMode;
  }

  activateFallback(): void {
    this.fallback = true;
    this.skipNextMove = false;
  }

  deactivateFallback(): void {
    this.fallback = false;
    this.clearHeld();
  }

  /** 触摸模式开关（D54）：关掉时停掉摇杆并清空全部按住状态，防手指滑出后卡住。 */
  setTouchMode(enabled: boolean): void {
    this.touchMode = enabled;
    if (!enabled) {
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.clearHeld();
    }
  }

  /** TouchControls 摇杆写入（归一化后 x=strafe 右正、y=forward 前正）。 */
  setTouchMove(strafe: number, forward: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, strafe));
    this.touchMoveY = Math.max(-1, Math.min(1, forward));
  }

  /** 触摸按住类状态（E / Q / 空格 / 右键记笔记 / R 板书 / Shift 冲刺）。 */
  setTouchHold(code: 'KeyE' | 'KeyQ' | 'Space' | 'KeyR' | 'ShiftLeft', down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    if (code === 'KeyE' && down) this.pendingArrest = true;
  }

  setTouchNote(down: boolean): void {
    this.rightMouse = down;
  }

  /** 触摸一次性键（C 匍匐 / F 落座 / G 传纸条 / 道具槽 / 投掷；切人自带 400ms 防抖）。 */
  pressTouch(code: 'KeyC' | 'KeyF' | 'KeyG' | 'KeyX' | 'Tab' | 'chalk' | 'eraser' | { itemSlot: number }): void {
    if (code === 'KeyC') this.pendingCrawl = true;
    else if (code === 'KeyF') this.pendingSit = true;
    else if (code === 'KeyG') this.pendingPassNote = true;
    else if (code === 'KeyX') this.pendingSkin = true;
    else if (code === 'chalk') this.pendingChalk = true;
    else if (code === 'eraser') this.pendingEraser = true;
    else if (code === 'Tab') {
      const now = performance.now();
      if (now - this.lastSwitchAt >= SWITCH_DEBOUNCE_MS) {
        this.lastSwitchAt = now;
        this.pendingSwitch = true;
      }
    } else {
      this.pendingItem = code.itemSlot;
    }
  }

  /** 右侧拖动区转视角（TouchControls 以 pointermove 增量喂入，像素→弧度）。 */
  applyTouchDrag(dx: number, dy: number): void {
    this.touchDragDistance += Math.abs(dx) + Math.abs(dy);
    if (this.touchDragDistance > 2) this.touchDragged = true;
    this.yaw -= dx * TOUCH_SENSITIVITY;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - dy * TOUCH_SENSITIVITY));
  }

  /**
   * 拖动区抬手：没拖动过的轻点算一次投掷（与降级模式左键同款仲裁）。
   * pointercancel 传 false——被系统手势打断的触摸不算「点了一下」。
   */
  endTouchDrag(tap = true): void {
    if (tap && this.touchMode && !this.touchDragged) this.pendingChalk = true;
    this.touchDragged = false;
    this.touchDragDistance = 0;
  }

  /** 切人 / 被救回后把视角对齐到新角色。 */
  resetView(yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0;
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

  /**
   * 取一帧输入。C / F / Tab / 道具键是边沿输入：取走后清零。
   * 若这一帧引擎没有推进任何 tick，GameEngine 会把边沿输入暂存到下一帧。
   */
  snapshot(): InputSnapshot {
    const k = this.keys;
    const keyForward = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const keyStrafe = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    // 触摸摇杆是连续值：键盘给 -1/0/1 时与摇杆取更极端的那个（桌面端摇杆恒 0，零影响）
    const pickExtreme = (key: number, touch: number): number =>
      Math.abs(touch) > Math.abs(key) ? touch : key;
    const snap: InputSnapshot = {
      forward: pickExtreme(keyForward, this.touchMoveY),
      strafe: pickExtreme(keyStrafe, this.touchMoveX),
      yaw: this.yaw,
      pitch: this.pitch,
      peek: k.has('KeyQ'),
      note: this.rightMouse,
      interact: k.has('KeyE'),
      pretend: k.has('Space'),
      toggleCrawl: this.pendingCrawl,
      toggleSit: this.pendingSit,
      switchNext: this.pendingSwitch,
      useItem: this.pendingItem,
      passNote: this.pendingPassNote,
      useSkin: this.pendingSkin,
      sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
      throwChalk: this.pendingChalk,
      throwEraser: this.pendingEraser,
      arrest: this.pendingArrest,
      writeBoard: k.has('KeyR'),
    };
    this.pendingCrawl = false;
    this.pendingSit = false;
    this.pendingSwitch = false;
    this.pendingItem = -1;
    this.pendingChalk = false;
    this.pendingEraser = false;
    this.pendingArrest = false;
    this.pendingPassNote = false;
    this.pendingSkin = false;
    return snap;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onLockChangeInternal);
    document.removeEventListener('pointerlockerror', this.onLockError);
  }

  private clearHeld(): void {
    this.keys.clear();
    this.rightMouse = false;
    this.pendingCrawl = false;
    this.pendingSit = false;
    this.pendingSwitch = false;
    this.pendingItem = -1;
    this.pendingPassNote = false;
    this.pendingSkin = false;
    this.pendingChalk = false;
    this.pendingEraser = false;
    this.pendingArrest = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchDragged = false;
    this.touchDragDistance = 0;
    this.fallbackPrimaryDown = false;
    this.fallbackDragged = false;
    this.fallbackDragDistance = 0;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;
    if (HANDLED_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' && (this.fallback || this.touchMode)) {
      this.onPause?.();
      return;
    }
    this.keys.add(e.code);
    if (e.code === 'KeyC') this.pendingCrawl = true;
    if (e.code === 'KeyF') this.pendingSit = true;
    if (e.code === 'Tab') {
      const now = performance.now();
      if (now - this.lastSwitchAt >= SWITCH_DEBOUNCE_MS) {
        this.lastSwitchAt = now;
        this.pendingSwitch = true;
      }
    }
    if (e.code === 'KeyE') this.pendingArrest = true;
    if (e.code === 'KeyG') this.pendingPassNote = true;
    if (e.code === 'KeyX') this.pendingSkin = true;
    const slot = ITEM_KEYS[e.code];
    if (slot !== undefined) this.pendingItem = slot;
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  /** 窗口失焦时清空按住的键，否则切回来会「卡键」一直走。 */
  private readonly onBlur = (): void => {
    this.clearHeld();
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this.active) return;
    if (e.button === 0) {
      if (this.fallback) {
        // 降级模式：按下先用于拖动视角；只有未拖动的一次点击才在松开时投掷。
        this.fallbackPrimaryDown = true;
        this.fallbackDragged = false;
        this.fallbackDragDistance = 0;
      } else {
        this.pendingChalk = true;
      }
    }
    if (e.button === 2) {
      this.rightMouse = true;
      this.pendingEraser = true;
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0 && this.fallbackPrimaryDown) {
      if (this.fallback && !this.fallbackDragged) this.pendingChalk = true;
      this.fallbackPrimaryDown = false;
    }
    if (e.button === 2) this.rightMouse = false;
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    if (this.active) e.preventDefault();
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
      this.fallbackDragDistance += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (this.fallbackDragDistance > 2) this.fallbackDragged = true;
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
      this.clearHeld();
    }
    this.onLockChange?.(isLocked, !isLocked && !this.expectingProgrammaticExit);
    if (!isLocked) this.expectingProgrammaticExit = false;
  };

  private readonly onLockError = (): void => {
    this.onLockChange?.(false, true);
  };
}
