import { afterEach, describe, expect, it } from 'vitest';
import { InputController } from '../src/renderer/InputController';

type Handler = (event: any) => void;

function installDom() {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWin = g.window;
  const prevDoc = g.document;
  const windowHandlers = new Map<string, Handler>();
  const documentHandlers = new Map<string, Handler>();
  const doc = {
    pointerLockElement: null as unknown,
    addEventListener(type: string, fn: Handler) { documentHandlers.set(type, fn); },
    removeEventListener(type: string) { documentHandlers.delete(type); },
  };
  g.window = {
    addEventListener(type: string, fn: Handler) { windowHandlers.set(type, fn); },
    removeEventListener(type: string) { windowHandlers.delete(type); },
  };
  g.document = doc;
  const canvas = { requestPointerLock: () => undefined } as unknown as HTMLCanvasElement;
  return {
    canvas,
    fire(type: string, event: any) { documentHandlers.get(type)?.(event); },
    restore() {
      if (prevWin === undefined) delete g.window;
      else g.window = prevWin;
      if (prevDoc === undefined) delete g.document;
      else g.document = prevDoc;
    },
  };
}

let cleanup: (() => void) | null = null;
afterEach(() => cleanup?.());

describe('PointerLock 降级输入', () => {
  it('左键单击在松开时投掷一次', () => {
    const dom = installDom();
    cleanup = dom.restore;
    const input = new InputController(dom.canvas);
    input.activateFallback();
    dom.fire('mousedown', { button: 0 });
    expect(input.snapshot().throwChalk).toBe(false);
    dom.fire('mouseup', { button: 0 });
    expect(input.snapshot().throwChalk).toBe(true);
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });

  it('左键拖动只转视角，不顺便扔粉笔', () => {
    const dom = installDom();
    cleanup = dom.restore;
    const input = new InputController(dom.canvas);
    input.activateFallback();
    const yaw = input.yaw;
    dom.fire('mousedown', { button: 0 });
    dom.fire('mousemove', { buttons: 1, movementX: 20, movementY: 0 });
    dom.fire('mouseup', { button: 0 });
    expect(input.yaw).not.toBe(yaw);
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });

  it('多次慢速微移也累计为拖动，不在松手时误投', () => {
    const dom = installDom();
    cleanup = dom.restore;
    const input = new InputController(dom.canvas);
    input.activateFallback();
    dom.fire('mousedown', { button: 0 });
    for (let i = 0; i < 4; i++) dom.fire('mousemove', { buttons: 1, movementX: 1, movementY: 0 });
    dom.fire('mouseup', { button: 0 });
    expect(input.snapshot().throwChalk).toBe(false);
    input.dispose();
  });
});
