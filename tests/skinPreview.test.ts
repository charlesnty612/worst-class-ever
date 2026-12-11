import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __clearSkinPreviewCacheForTest, getSkinPreviews } from '../src/renderer/skinPreview';

/**
 * 主菜单预览的 WebGL 上下文纪律（2026-12-11 修：六张共用一个 renderer）。
 * 真实 WebGL 在 node 里起不来，这里只把 three 的 WebGLRenderer 换成计数替身，
 * 场景/几何/材质/实例化部件/老师 figure 全部走真实实现；
 * 断言的是本模块自己的资源行为：建几个 renderer、几块 canvas、render 几次、是否统一释放。
 */
const h = vi.hoisted(() => {
  class FakeCanvas {
    width = 0;
    height = 0;
    toDataURL(): string {
      return 'data:image/png;base64,SHOT' + state.renderCalls;
    }
  }
  class FakeRenderer {
    readonly domElement: FakeCanvas;
    shadowMap = { enabled: true };
    toneMapping = 0;
    disposed = 0;
    contextLost = 0;
    renders = 0;
    constructor(opts: { canvas: FakeCanvas }) {
      if (state.failConstruct) throw new Error('模拟开不出 WebGL 上下文');
      this.domElement = opts.canvas;
      state.instances.push(this);
      state.created++;
    }
    setPixelRatio(_v: number): void {}
    setSize(_w: number, _h: number): void {}
    render(_scene: unknown, _camera: unknown): void {
      this.renders++;
      state.renderCalls++;
      if (state.failRenderAt > 0 && state.renderCalls === state.failRenderAt) {
        throw new Error('模拟单张渲染失败');
      }
    }
    getContext(): { isContextLost: () => boolean } {
      return { isContextLost: () => state.lostAfter > 0 && this.renders >= state.lostAfter };
    }
    dispose(): void {
      this.disposed++;
    }
    forceContextLoss(): void {
      this.contextLost++;
    }
  }
  const state = {
    created: 0,
    canvases: 0,
    renderCalls: 0,
    failRenderAt: -1,
    lostAfter: -1,
    failConstruct: false,
    instances: [] as FakeRenderer[],
  };
  return { state, FakeCanvas, FakeRenderer };
});

vi.mock('three', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, WebGLRenderer: h.FakeRenderer };
});

const SKINS = ['baby', 'doubao', 'fish'] as const;

function reset(): void {
  h.state.created = 0;
  h.state.canvases = 0;
  h.state.renderCalls = 0;
  h.state.failRenderAt = -1;
  h.state.lostAfter = -1;
  h.state.failConstruct = false;
  h.state.instances.length = 0;
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error('预览只该创建 canvas，实际传入 ' + tag);
      h.state.canvases++;
      return new h.FakeCanvas();
    },
  };
  __clearSkinPreviewCacheForTest();
}

describe('主菜单预览：六张共用一个 renderer', () => {
  beforeEach(reset);
  afterEach(() => {
    delete (globalThis as unknown as { document?: unknown }).document;
    __clearSkinPreviewCacheForTest();
  });

  it('只建 1 个 WebGLRenderer / 1 块 canvas，render 6 次，拍完统一 dispose + forceContextLoss', () => {
    const p = getSkinPreviews();
    expect(h.state.created).toBe(1);
    expect(h.state.canvases).toBe(1);
    expect(h.state.renderCalls).toBe(6);
    for (const s of SKINS) {
      expect(p.student[s]).toMatch(/^data:image\/png/);
      expect(p.teacher[s]).toMatch(/^data:image\/png/);
    }
    const r = h.state.instances[0];
    expect(r.disposed).toBe(1);
    expect(r.contextLost).toBe(1);
  });

  it('缓存命中：再调用不新建 renderer、不重拍', () => {
    const a = getSkinPreviews();
    const b = getSkinPreviews();
    expect(b).toBe(a);
    expect(h.state.created).toBe(1);
    expect(h.state.renderCalls).toBe(6);
  });

  it('单张渲染失败只让该张回 null，其余五张照常拍完', () => {
    h.state.failRenderAt = 2; // 顺序：baby 学生 → baby 老师 → doubao 学生 → doubao 老师 → fish 学生 → fish 老师
    const p = getSkinPreviews();
    expect(p.teacher.baby).toBeNull();
    expect(p.student.baby).toMatch(/^data:image\/png/);
    expect(p.student.doubao).toMatch(/^data:image\/png/);
    expect(p.teacher.doubao).toMatch(/^data:image\/png/);
    expect(p.student.fish).toMatch(/^data:image\/png/);
    expect(p.teacher.fish).toMatch(/^data:image\/png/);
    expect(h.state.created).toBe(1);
    expect(h.state.renderCalls).toBe(6);
    expect(h.state.instances[0].disposed).toBe(1);
  });

  it('开不出上下文：六张全回 null 且不抛（降级结果进缓存）', () => {
    h.state.failConstruct = true;
    expect(() => getSkinPreviews()).not.toThrow();
    const p = getSkinPreviews();
    expect(h.state.created).toBe(0);
    expect(h.state.renderCalls).toBe(0);
    for (const s of SKINS) {
      expect(p.student[s]).toBeNull();
      expect(p.teacher[s]).toBeNull();
    }
  });

  it('上下文中途丢失：丢失后的款不再硬拍空白图，直接回 null', () => {
    h.state.lostAfter = 2; // 拍完 baby 两张后上下文丢失
    const p = getSkinPreviews();
    expect(h.state.renderCalls).toBe(2);
    expect(p.student.baby).toMatch(/^data:image\/png/);
    expect(p.teacher.baby).toMatch(/^data:image\/png/);
    for (const s of ['doubao', 'fish'] as const) {
      expect(p.student[s]).toBeNull();
      expect(p.teacher[s]).toBeNull();
    }
  });
});
