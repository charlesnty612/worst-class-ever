import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { SEAT_FACING_YAW, buildDesks } from '../src/data/maps';
import { InputController } from '../src/renderer/InputController';

/** 引擎朝向约定：forward = (-sin yaw, -cos yaw)。黑板在 z = 0，讲台在 z ≈ 1。 */
function forwardZ(yaw: number): number {
  return -Math.cos(yaw);
}

/** InputController 依赖 window / document，node 环境下用最小 stub 包一层。 */
function withDomStub<T>(fn: () => T): T {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWin = g.window;
  const prevDoc = g.document;
  g.window = { addEventListener() {}, removeEventListener() {} };
  g.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
  try {
    return fn();
  } finally {
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
  }
}

describe('开局朝向：学生面向黑板与讲台', () => {
  it('SEAT_FACING_YAW 的前向朝 -z（黑板侧）', () => {
    expect(forwardZ(SEAT_FACING_YAW)).toBeLessThan(0);
  });

  it('每个座位：课桌都在学生正前方，且 facingY 与常量一致', () => {
    const desks = buildDesks();
    const engine = new GameEngine({ teacherAI: false });
    expect(engine.seats.length).toBeGreaterThan(0);
    for (const seat of engine.seats) {
      const desk = desks[seat.deskIndex];
      // 端坐位置在课桌后缘内侧，所以课桌中心必须在学生更小的 z 上（= 前方）
      expect((desk.minZ + desk.maxZ) / 2).toBeLessThan(seat.position.z);
      expect(seat.facingY).toBe(SEAT_FACING_YAW);
      // 朝前走到底必须撞黑板墙（z = 0），而不是教室后墙
      expect(seat.position.z + forwardZ(seat.facingY) * 100).toBeLessThan(0);
    }
  });

  it('IDLE_INPUT 与引擎初始学生朝向都面向黑板', () => {
    const engine = new GameEngine({ teacherAI: false });
    expect(IDLE_INPUT.yaw).toBe(SEAT_FACING_YAW);
    expect(engine.activeStudent.rotationY).toBe(SEAT_FACING_YAW);
  });

  it('开局时讲台（老师）就在学生前方视野内', () => {
    const engine = new GameEngine({ teacherAI: false });
    const s = engine.activeStudent;
    const t = engine.teacher;
    const dx = t.position.x - s.position.x;
    const dz = t.position.z - s.position.z;
    const fx = -Math.sin(s.rotationY);
    const fz = -Math.cos(s.rotationY);
    const cos = (dx * fx + dz * fz) / Math.hypot(dx, dz);
    // 2026-12-08 回归：此前学生初始 yaw = π，开局背对黑板和老师，cos 为负
    expect(cos).toBeGreaterThan(0.7);
  });

  it('InputController 开局 yaw 与学生朝向一致', () => {
    const yaw = withDomStub(() => {
      const canvas = { requestPointerLock: () => undefined } as unknown as HTMLCanvasElement;
      const input = new InputController(canvas);
      const y = input.yaw;
      input.dispose();
      return y;
    });
    expect(yaw).toBe(SEAT_FACING_YAW);
  });
});

describe('老师朝向没有被误改', () => {
  it('老师开局面向全班（+z），与学生朝向相反', () => {
    const engine = new GameEngine({ teacherAI: false });
    expect(forwardZ(engine.teacher.rotationY)).toBeGreaterThan(0);
    expect(engine.teacher.rotationY).not.toBe(engine.activeStudent.rotationY);
  });
});
