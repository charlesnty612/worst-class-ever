import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputController } from '../src/renderer/InputController';
import { STICK_DEADZONE, stickVector } from '../src/renderer/touch';

type Handler = (event: any) => void;

/** 与 input.test.ts 同款最小 DOM 替身：InputController 只挂 window/document 监听 + canvas。 */
function installDom() {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWin = g.window;
  const prevDoc = g.document;
  const windowHandlers = new Map<string, Handler>();
  const documentHandlers = new Map<string, Handler>();
  const doc = {
    pointerLockElement: null as unknown,
    addEventListener(type: string, fn: Handler) {
      documentHandlers.set(type, fn);
    },
    removeEventListener(type: string) {
      documentHandlers.delete(type);
    },
  };
  g.window = {
    addEventListener(type: string, fn: Handler) {
      windowHandlers.set(type, fn);
    },
    removeEventListener(type: string) {
      windowHandlers.delete(type);
    },
  };
  g.document = doc;
  const canvas = { requestPointerLock: () => undefined } as unknown as HTMLCanvasElement;
  return {
    canvas,
    fire(type: string, event: any) {
      documentHandlers.get(type)?.(event);
    },
    restore() {
      if (prevWin === undefined) delete g.window;
      else g.window = prevWin;
      if (prevDoc === undefined) delete g.document;
      else g.document = prevDoc;
    },
  };
}

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  vi.restoreAllMocks();
});

function makeInput(): InputController {
  const dom = installDom();
  cleanup = dom.restore;
  const input = new InputController(dom.canvas);
  input.setTouchMode(true);
  return input;
}

describe('摇杆数学', () => {
  const R = 44;

  it('中心与死区内输出 0', () => {
    expect(stickVector(0, 0, R)).toEqual({ x: 0, y: 0 });
    const inside = stickVector(R * STICK_DEADZONE * 0.9, 0, R);
    expect(inside).toEqual({ x: 0, y: 0 });
  });

  it('向上推到底：forward 为正、strafe 为 0', () => {
    const v = stickVector(0, -R, R);
    expect(v.y).toBeCloseTo(1, 6);
    expect(Math.abs(v.x)).toBeLessThan(1e-9);
  });

  it('向右推到底：strafe = 1', () => {
    const v = stickVector(R, 0, R);
    expect(v.x).toBeCloseTo(1, 6);
    expect(Math.abs(v.y)).toBeLessThan(1e-9);
  });

  it('超出半径仍夹到 1', () => {
    const v = stickVector(0, -R * 3, R);
    expect(v.y).toBeCloseTo(1, 6);
    expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('斜向 45°：两轴等幅且方向正确', () => {
    const v = stickVector(R, -R, R);
    expect(v.x).toBeGreaterThan(0);
    expect(v.y).toBeGreaterThan(0);
    expect(v.x).toBeCloseTo(v.y, 6);
  });

  it('刚离开死区不突跳到满幅', () => {
    const v = stickVector(0, -(R * (STICK_DEADZONE + 0.02)), R);
    expect(v.y).toBeGreaterThan(0);
    expect(v.y).toBeLessThan(0.1);
  });

  it('半径非正不产生 NaN', () => {
    expect(stickVector(10, 10, 0)).toEqual({ x: 0, y: 0 });
    expect(stickVector(10, 10, -5)).toEqual({ x: 0, y: 0 });
  });
});

describe('触屏输入通道', () => {
  it('摇杆写入后 snapshot 给出连续值', () => {
    const input = makeInput();
    input.setTouchMove(0.6, -0.8);
    const snap = input.snapshot();
    expect(snap.strafe).toBeCloseTo(0.6, 6);
    expect(snap.forward).toBeCloseTo(-0.8, 6);
    input.dispose();
  });

  it('摇杆越界被夹到 [-1, 1]', () => {
    const input = makeInput();
    input.setTouchMove(5, -5);
    const snap = input.snapshot();
    expect(snap.strafe).toBe(1);
    expect(snap.forward).toBe(-1);
    input.dispose();
  });

  it('键盘与摇杆取更极端者', () => {
    const input = makeInput();
    input.setTouchMove(0.3, 0.2);
    // 没有键盘输入时取摇杆
    expect(input.snapshot().forward).toBeCloseTo(0.2, 6);
    input.dispose();
  });

  it('一次性键只生效一帧', () => {
    const input = makeInput();
    input.pressTouch('KeyC');
    input.pressTouch('KeyF');
    input.pressTouch('KeyG');
    const snap = input.snapshot();
    expect(snap.toggleCrawl).toBe(true);
    expect(snap.toggleSit).toBe(true);
    expect(snap.passNote).toBe(true);
    const next = input.snapshot();
    expect(next.toggleCrawl).toBe(false);
    expect(next.toggleSit).toBe(false);
    expect(next.passNote).toBe(false);
    input.dispose();
  });

  it('道具槽位写入 useItem', () => {
    const input = makeInput();
    input.pressTouch({ itemSlot: 3 });
    expect(input.snapshot().useItem).toBe(3);
    expect(input.snapshot().useItem).toBe(-1);
    input.dispose();
  });

  it('Tab 切人 400ms 防抖', () => {
    const input = makeInput();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    input.pressTouch('Tab');
    expect(input.snapshot().switchNext).toBe(true);
    input.pressTouch('Tab');
    expect(input.snapshot().switchNext).toBe(false);
    now.mockReturnValue(1400);
    input.pressTouch('Tab');
    expect(input.snapshot().switchNext).toBe(true);
    input.dispose();
  });

  it('按住 E 同时给 interact 与 arrest 边沿', () => {
    const input = makeInput();
    input.setTouchHold('KeyE', true);
    const snap = input.snapshot();
    expect(snap.interact).toBe(true);
    expect(snap.arrest).toBe(true);
    expect(input.snapshot().arrest).toBe(false);
    input.setTouchHold('KeyE', false);
    expect(input.snapshot().interact).toBe(false);
    input.dispose();
  });

  it('按住类：笔记 / 板书 / 冲刺 / 探头 / 空格', () => {
    const input = makeInput();
    input.setTouchNote(true);
    input.setTouchHold('KeyR', true);
    input.setTouchHold('ShiftLeft', true);
    input.setTouchHold('KeyQ', true);
    input.setTouchHold('Space', true);
    const snap = input.snapshot();
    expect(snap.note).toBe(true);
    expect(snap.writeBoard).toBe(true);
    expect(snap.sprint).toBe(true);
    expect(snap.peek).toBe(true);
    expect(snap.pretend).toBe(true);
    input.dispose();
  });

  it('拖动转视角，松手不误投', () => {
    const input = makeInput();
    const yaw = input.yaw;
    input.applyTouchDrag(20, 0);
    expect(input.yaw).not.toBe(yaw);
    input.endTouchDrag(true);
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });

  it('多次慢速微移也累计为拖动', () => {
    const input = makeInput();
    for (let i = 0; i < 4; i++) input.applyTouchDrag(1, 0);
    input.endTouchDrag(true);
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });

  it('轻点（未拖动）算一次投掷', () => {
    const input = makeInput();
    input.endTouchDrag(true);
    expect(input.snapshot().throwChalk).toBe(true);
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });

  it('pointercancel 不算投掷', () => {
    const input = makeInput();
    input.endTouchDrag(false);
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });

  it('板擦按钮走独立边沿', () => {
    const input = makeInput();
    input.pressTouch('eraser');
    const snap = input.snapshot();
    expect(snap.throwEraser).toBe(true);
    expect(snap.throwChalk).toBe(false);
    input.dispose();
  });

  it('俯仰被夹在 ±1.45 弧度内', () => {
    const input = makeInput();
    input.applyTouchDrag(0, -100000);
    expect(input.pitch).toBeCloseTo(1.45, 6);
    input.applyTouchDrag(0, 100000);
    expect(input.pitch).toBeCloseTo(-1.45, 6);
    input.dispose();
  });

  it('退出触摸模式清空摇杆与按住键', () => {
    const input = makeInput();
    input.setTouchMove(1, 1);
    input.setTouchHold('KeyE', true);
    input.setTouchNote(true);
    input.setTouchMode(false);
    const snap = input.snapshot();
    expect(snap.forward).toBe(0);
    expect(snap.strafe).toBe(0);
    expect(snap.interact).toBe(false);
    expect(snap.note).toBe(false);
    expect(input.active).toBe(false);
    input.dispose();
  });
});
