import { describe, expect, it } from 'vitest';
import { GameEngine, IDLE_INPUT } from '../src/core/GameEngine';
import { TEAM_CONFIG } from '../src/core/headless';
import { CctvSystem } from '../src/core/CctvSystem';
import { isEscapeWindowOpen } from '../src/core/DetentionSystem';
import { solveBallistic } from '../src/ai/TeacherAI';
import { BOARD_DUTY, CHALK, DETENTION, ERASER, MISJUDGE, STAMINA, TEACHER_MODE } from '../src/data/teachers';
import { PODIUM } from '../src/data/maps';
import type { StudentEntity, Vec3 } from '../src/types/game';

/** 老师模式 + 关掉捣蛋学生 AI，只测玩家老师的操作本身。 */
function teacherEngine(): GameEngine {
  return new GameEngine({ ...TEAM_CONFIG, playerRole: 'teacher', teammateAI: false, seed: 1 });
}

/** 直接朝某个学生的胸口扔一发粉笔（绕开准星解算，专测命中链路）。 */
function throwChalkAt(engine: GameEngine, s: StudentEntity): void {
  const t = engine.teacher;
  const origin: Vec3 = { x: t.position.x, y: t.position.y + CHALK.handHeight, z: t.position.z };
  const target: Vec3 = { x: s.position.x, y: s.position.y + 0.9, z: s.position.z };
  const v = solveBallistic(origin, target, CHALK.speed, CHALK.gravity);
  if (!v) throw new Error('解不出抛物线');
  engine.projectiles.spawn('chalk', t.id, origin, v);
}

function stepUntilLanded(engine: GameEngine, maxTicks = 600): void {
  for (let i = 0; i < maxTicks && engine.projectiles.active.length > 0; i++) engine.step(IDLE_INPUT);
}

/**
 * 把受测学生挪到教室后排空地（没有其他学生 1.2m 内），再把老师放到他身边 0.4m。
 *
 * 教室里座位很密：直接在座位上测「贴身逮捕」时，身边常有更近的 NPC，
 * 而逮捕判定是**就近取人**——那会让测试变成误抓（判定本身是对的，是摆位不对）。
 */
function isolate(engine: GameEngine, s: StudentEntity): void {
  s.position = { x: 5.0, y: 0, z: 11.0 };
  engine.teacher.position = { x: 5.0, y: 0, z: 10.6 };
}

/** 把老师放到某个学生身边 0.4m（不改学生位置）。 */
function standNextTo(engine: GameEngine, s: StudentEntity): void {
  const t = engine.teacher;
  t.position = { x: s.position.x, y: 0, z: s.position.z - 0.4 };
}

describe('老师模式：角色分流', () => {
  it('玩家是老师，四名捣蛋学生全部由 AI 接管', () => {
    const engine = teacherEngine();
    expect(engine.match.playerRole).toBe('teacher');
    expect(engine.match.activeControlledStudentId).toBeNull();
    expect(engine.teacher.isPlayer).toBe(true);
    expect(engine.pranksters.every((s) => !s.isPlayer)).toBe(true);
    expect(engine.teacherAI).toBeNull();
  });

  it('相机眼位是老师的眼高', () => {
    const engine = teacherEngine();
    expect(engine.cameraEye().y).toBeCloseTo(engine.teacher.position.y + 1.65, 5);
  });

  it('老师模式使用独立目标分，学生模式仍是 6500', () => {
    expect(teacherEngine().match.targetPrankScore).toBe(TEACHER_MODE.targetScore);
    expect(new GameEngine({ ...TEAM_CONFIG, playerRole: 'prankster' }).match.targetPrankScore).toBe(6500);
    expect(new GameEngine({ playerRole: 'teacher', targetScore: 1234 }).match.targetPrankScore).toBe(1234);
  });

  it('老师模式禁止灵魂切人与自动接管，activeControlledStudentId 恒为 null', () => {
    const engine = teacherEngine();
    expect(engine.switchToNext()).toBe(false);
    engine.expelStudent(engine.pranksters[0]);
    expect(engine.match.activeControlledStudentId).toBeNull();
    expect(engine.pranksters.every((s) => !s.isPlayer)).toBe(true);
    expect(engine.drainEvents().some((e) => e.type === 'switch_student')).toBe(false);
  });
});

describe('老师模式：移动与体力', () => {
  it('冲刺比步行快，并按 12/s 消耗体力', () => {
    const walk = teacherEngine();
    walk.step({ ...IDLE_INPUT, forward: 1, yaw: Math.PI });
    const walkDist = walk.teacher.position.z - 1.0;

    const run = teacherEngine();
    run.step({ ...IDLE_INPUT, forward: 1, yaw: Math.PI, sprint: true });
    const runDist = run.teacher.position.z - 1.0;

    expect(runDist).toBeGreaterThan(walkDist * 1.5);
    expect(run.teacher.stamina).toBeLessThan(STAMINA.max);
    expect(walk.teacher.stamina).toBe(STAMINA.max);
  });

  it('误抓僵直期间动不了', () => {
    const engine = teacherEngine();
    engine.teacher.misjudgeStunTimer = MISJUDGE.stunSec;
    const before = { ...engine.teacher.position };
    engine.step({ ...IDLE_INPUT, forward: 1, yaw: Math.PI });
    expect(engine.teacher.position.x).toBe(before.x);
    expect(engine.teacher.position.z).toBe(before.z);
  });
});

describe('老师模式：板书硬约束（方案 §3.1）', () => {
  it('必须站在讲台上按住 R 才算写板书，写满 4s 才算完成一段', () => {
    const engine = teacherEngine();
    expect(engine.teacher.position.x).toBeGreaterThanOrEqual(PODIUM.minX);
    engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.teacher.isWritingBoard).toBe(true);

    // 只写 1s：不算完成，板书计时器仍在累计
    for (let i = 0; i < 59; i++) engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.drainEvents().some((e) => e.type === 'board_duty_done')).toBe(false);

    for (let i = 0; i < Math.ceil(BOARD_DUTY.writeSec * 60); i++) {
      engine.step({ ...IDLE_INPUT, writeBoard: true });
    }
    expect(engine.drainEvents().some((e) => e.type === 'board_duty_done')).toBe(true);
    expect(engine.teacher.boardDutyTimer).toBe(0);
  });

  it('走下讲台按 R 无效', () => {
    const engine = teacherEngine();
    engine.teacher.position = { x: 5.0, y: 0, z: 11.0 };
    engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.teacher.isWritingBoard).toBe(false);
  });

  it('面向全班按 R 不算板书，必须转身面向黑板', () => {
    const engine = teacherEngine();
    engine.step({ ...IDLE_INPUT, yaw: Math.PI, writeBoard: true });
    expect(engine.teacher.isWritingBoard).toBe(false);
    engine.step({ ...IDLE_INPUT, yaw: 0, writeBoard: true });
    expect(engine.teacher.isWritingBoard).toBe(true);
  });

  it('玩家老师连续板书满 1 秒才开放开溜窗口，停笔立即关闭', () => {
    const engine = teacherEngine();
    engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(isEscapeWindowOpen(engine.teacher)).toBe(false);
    for (let i = 0; i < 58; i++) engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(isEscapeWindowOpen(engine.teacher)).toBe(false);
    engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.teacher.boardWriteTime).toBeGreaterThanOrEqual(1);
    expect(isEscapeWindowOpen(engine.teacher)).toBe(true);
    engine.step(IDLE_INPUT);
    expect(isEscapeWindowOpen(engine.teacher)).toBe(false);
  });

  it('误抓僵直会立即清除板书窗口', () => {
    const engine = teacherEngine();
    engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.teacher.isWritingBoard).toBe(true);
    engine.teacher.misjudgeStunTimer = MISJUDGE.stunSec;
    engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.teacher.isWritingBoard).toBe(false);
    expect(engine.boardWriteProgress).toBe(0);
  });

  it('超过 35s 没写板书 ⇒ 扣 25 体力并报警（只罚一次）', () => {
    const engine = teacherEngine();
    engine.teacher.position = { x: 5.0, y: 0, z: 11.0 };
    for (let i = 0; i < Math.ceil(BOARD_DUTY.maxSec * 60) + 5; i++) engine.step(IDLE_INPUT);
    const evs = engine.drainEvents().filter((e) => e.type === 'board_duty_overdue');
    expect(evs.length).toBe(1);
    expect(engine.teacher.stamina).toBe(STAMINA.max - BOARD_DUTY.penalty);

    for (let i = 0; i < 120; i++) engine.step(IDLE_INPUT);
    expect(engine.drainEvents().filter((e) => e.type === 'board_duty_overdue').length).toBe(0);
  });

  it('写板书恢复体力', () => {
    const engine = teacherEngine();
    engine.teacher.stamina = 10;
    for (let i = 0; i < 60; i++) engine.step({ ...IDLE_INPUT, writeBoard: true });
    expect(engine.teacher.stamina).toBeGreaterThan(10 + STAMINA.boardRegenPerSec * 0.9);
  });
});

describe('老师模式：粉笔与黑板擦', () => {
  it('扔粉笔扣 18 体力并进入冷却', () => {
    const engine = teacherEngine();
    engine.step({ ...IDLE_INPUT, throwChalk: true });
    expect(engine.projectiles.active.length).toBe(1);
    expect(engine.teacher.stamina).toBe(STAMINA.max - STAMINA.chalkCost);
    expect(engine.teacher.chalkCooldown).toBeGreaterThan(0);
    // 冷却中再按无效
    engine.step({ ...IDLE_INPUT, throwChalk: true });
    expect(engine.projectiles.active.length).toBe(1);
  });

  it('粉笔命中击晕学生 2.5s', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    s.posture = 'walking';
    s.position = { x: 5.0, y: 0, z: 11.0 };
    engine.teacher.position = { x: 5.0, y: 0, z: 8.0 };
    throwChalkAt(engine, s);
    stepUntilLanded(engine);
    expect(s.posture).toBe('stunned');
    expect(s.stunTimer).toBeGreaterThan(0);
  });

  it('黑板擦扣 35 体力、3s 冷却，且是范围伤害', () => {
    const engine = teacherEngine();
    engine.step({ ...IDLE_INPUT, throwEraser: true });
    expect(engine.teacher.stamina).toBe(STAMINA.max - ERASER.staminaCost);
    expect(engine.teacher.eraserCooldown).toBeCloseTo(ERASER.cooldownSec, 5);

    // 两名学生站在同一点附近，落在他们中间
    const a = engine.pranksters[0];
    const b = engine.pranksters[1];
    a.posture = 'walking';
    b.posture = 'walking';
    a.position = { x: 5.0, y: 0, z: 11.0 };
    b.position = { x: 5.8, y: 0, z: 11.0 };
    const origin: Vec3 = { x: 5.4, y: 1.4, z: 8.0 };
    const v = solveBallistic(origin, { x: 5.4, y: 0.3, z: 11.0 }, ERASER.speed, ERASER.gravity);
    if (!v) throw new Error('解不出抛物线');
    engine.projectiles.spawn('eraser', engine.teacher.id, origin, v);
    stepUntilLanded(engine);
    expect(a.posture).toBe('stunned');
    expect(b.posture).toBe('stunned');
  });
});

describe('老师模式：逮捕与误抓', () => {
  it('贴身按 E 逮捕被击晕的捣蛋学生，并进入押送', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    s.posture = 'stunned';
    s.stunTimer = 2.5;
    isolate(engine, s);
    engine.step({ ...IDLE_INPUT, arrest: true });
    expect(s.posture).toBe('escort');
    expect(s.caughtCount).toBe(1);
    expect(engine.teacher.targetId).toBe(s.id);
  });

  it('误抓普通 NPC：扣 45 体力 + 1.5s 僵直 + 报警', () => {
    const engine = teacherEngine();
    const npc = engine.students.find((x) => x.role === 'npc')!;
    standNextTo(engine, npc);
    engine.step({ ...IDLE_INPUT, arrest: true });
    expect(engine.teacher.stamina).toBe(STAMINA.max - MISJUDGE.staminaCost);
    expect(engine.teacher.misjudgeStunTimer).toBe(MISJUDGE.stunSec);
    const evs = engine.drainEvents();
    expect(evs.some((e) => e.type === 'misjudge' && e.studentId === npc.id)).toBe(true);
    expect(npc.posture).toBe('seated');
  });

  it('没被击晕的捣蛋学生同样算误抓（堵掉「按 E 试探身份」的免费探查）', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    isolate(engine, s);
    engine.step({ ...IDLE_INPUT, arrest: true });
    expect(s.posture).not.toBe('escort');
    expect(engine.teacher.misjudgeStunTimer).toBe(MISJUDGE.stunSec);
  });

  it('身边没有人时按 E 不触发任何惩罚', () => {
    const engine = teacherEngine();
    engine.teacher.position = { x: 5.0, y: 0, z: 11.5 };
    engine.step({ ...IDLE_INPUT, arrest: true });
    expect(engine.teacher.stamina).toBe(STAMINA.max);
    expect(engine.teacher.misjudgeStunTimer).toBe(0);
  });

  it('押送到罚站位后进入罚站', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    s.posture = 'stunned';
    s.stunTimer = 2.5;
    isolate(engine, s);
    engine.step({ ...IDLE_INPUT, arrest: true });
    expect(s.posture).toBe('escort');

    const zone = engine.detentionZoneOf(s);
    engine.teacher.position = { x: zone.x, y: 0, z: zone.z };
    engine.step(IDLE_INPUT);
    expect(s.posture).toBe('detention');
    expect(engine.teacher.targetId).toBeNull();
  });

  it('第 3 次被抓直接请家长退场', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    for (let i = 0; i < DETENTION.maxRescues; i++) {
      s.posture = 'stunned';
      s.stunTimer = 2.5;
      isolate(engine, s);
      engine.step({ ...IDLE_INPUT, arrest: true });
      const zone = engine.detentionZoneOf(s);
      engine.teacher.position = { x: zone.x, y: 0, z: zone.z };
      engine.step(IDLE_INPUT);
      expect(s.posture).toBe('detention');
      s.posture = 'walking';
    }
    s.posture = 'stunned';
    s.stunTimer = 2.5;
    isolate(engine, s);
    engine.step({ ...IDLE_INPUT, arrest: true });
    expect(s.posture).toBe('expelled');
  });
});

describe('监控探头（方案 §3.3.4）', () => {
  it('探头朝向指向 lookAt', () => {
    const engine = teacherEngine();
    const cam = engine.cctvSystem.cameras[0];
    const yaw = CctvSystem.yawOf(cam);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const dx = cam.lookAt.x - cam.position.x;
    const dz = cam.lookAt.z - cam.position.z;
    const d = Math.hypot(dx, dz);
    expect((dx * fx + dz * fz) / d).toBeGreaterThan(0.999);
  });

  it('看得见端坐作案（手抬起）的学生 ⇒ 怀疑度上涨', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    expect(s.seatIndex).toBe(13);
    s.handRaised = true;
    expect(s.suspicionLevel).toBe(0);
    for (let i = 0; i < 20; i++) engine.cctvSystem.tick(0.2);
    expect(s.suspicionLevel).toBeGreaterThan(0);
    expect(engine.cctvSystem.flaggedSeconds.get(s.id) ?? 0).toBeGreaterThan(0);
  });

  it('隔墙看不见：走廊里的学生不会被标记', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[0];
    s.posture = 'walking';
    s.position = { x: -1.25, y: 0, z: 6.0 };
    for (let i = 0; i < 20; i++) engine.cctvSystem.tick(0.2);
    expect(s.suspicionLevel).toBe(0);
  });

  it('手没抬起（正常上课）不会被标记', () => {
    const engine = teacherEngine();
    const s = engine.pranksters[3];
    s.handRaised = false;
    for (let i = 0; i < 20; i++) engine.cctvSystem.tick(0.2);
    expect(s.suspicionLevel).toBe(0);
  });
});
