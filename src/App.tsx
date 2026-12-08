import { useEffect, useRef, useState } from 'react';
import { buildColliders, buildDesks, SEAT_FACING_YAW } from './data/maps';
import { BOARD_DUTY, TEACHERS, TEACHER_MODE } from './data/teachers';
import { ITEMS, ITEM_SLOTS, TEACHER_ITEMS, TEACHER_ITEM_SLOTS, itemName } from './data/items';
import { SPECIAL_TASKS, TASKS } from './data/tasks';
import { AudioManager } from './audio/AudioManager';
import { DEFAULT_CONFIG, GameEngine, isFreePosture } from './core/GameEngine';
import { isEscapeWindowOpen } from './core/DetentionSystem';
import { CctvSystem } from './core/CctvSystem';
import { InputController } from './renderer/InputController';
import { SceneRenderer } from './renderer/SceneRenderer';
import { INITIAL_HUD, useHud, type HudState } from './store/hud';
import type { DifficultyLevel, EngineEvent, StudentPosture } from './types/game';

type PlayMode = 'idle' | 'locked' | 'fallback';
type PlayerRole = 'teacher' | 'prankster';

interface MatchStats {
  scoreByTask: Record<string, number>;
  tasksDone: Record<string, number>;
  arrests: number;
  escapes: number;
  rescues: number;
  expelled: number;
  itemsUsed: number;
  chalkThrown: number;
  chalkHits: number;
  misjudges: number;
  smokes: number;
  blinds: number;
  doorsOpened: number;
  rollCalls: number;
  radars: number;
  sleepDarts: number;
}

interface EndedState {
  winner: 'teacher' | 'prankster';
  reason: string;
  score: number;
  targetScore: number;
  durationSec: number;
  difficulty: DifficultyLevel;
  stats: MatchStats;
  roster: Array<{ name: string; posture: StudentPosture; caughtCount: number }>;
}

const POSTURE_LABEL: Record<StudentPosture, string> = {
  seated: '端坐',
  walking: '站立',
  crawling: '匍匐',
  stunned: '被击晕',
  escort: '被押送',
  detention: '罚站',
  expelled: '已退场',
};

function exposureColor(suspicion: number): string {
  if (suspicion >= 100) return 'bg-red-500';
  if (suspicion >= 60) return 'bg-amber-500';
  return 'bg-emerald-500';
}

const DIFFICULTY_ORDER: readonly DifficultyLevel[] = ['intern', 'homeroom', 'dean'];

/** 成绩单用：任务 id → 中文名（普通任务与特殊任务共用一张表）。 */
function taskLabel(id: string): string {
  return TASKS[id]?.name ?? SPECIAL_TASKS[id as keyof typeof SPECIAL_TASKS]?.name ?? id;
}

const panel =
  'pointer-events-none fixed rounded-md bg-black/60 px-3 py-2 text-white font-mono text-[13px] leading-relaxed';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const endedRef = useRef(false);
  const audioRef = useRef<AudioManager | null>(null);
  const [matchKey, setMatchKey] = useState(0);
  const [role, setRole] = useState<PlayerRole>('prankster');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('homeroom');
  const [mode, setMode] = useState<PlayMode>('idle');
  const [canResume, setCanResume] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [ended, setEnded] = useState<EndedState | null>(null);
  const hud = useHud();

  // 每开一局换一台新引擎；渲染循环只认 engineRef，不用重建渲染器
  useEffect(() => {
    const engine = new GameEngine({ playerRole: role, difficulty });
    engineRef.current = engine;
    endedRef.current = false;
    inputRef.current?.resetView(role === 'teacher' ? Math.PI : SEAT_FACING_YAW);
    useHud.setState({
      ...INITIAL_HUD,
      role,
      difficulty,
      targetScore: engine.match.targetPrankScore,
    });
  }, [matchKey, role, difficulty]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new SceneRenderer(canvas, buildColliders(), buildDesks());
    const input = new InputController(canvas);
    inputRef.current = input;
    const audio = new AudioManager();
    audioRef.current = audio;

    // 仅开发构建暴露调试句柄：浏览器里用真实 DOM 事件驱动引擎做链路验证。
    const isDev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
    if (isDev) {
      (window as unknown as { __zuichade?: unknown }).__zuichade = { engineRef, input, audioRef };
    }
    input.onPause = () => {
      input.deactivateFallback();
      setMode('idle');
    };

    let resumeTimer = 0;
    input.onLockChange = (isLocked, userInitiated) => {
      if (isLocked) {
        setMode('locked');
        return;
      }
      setMode((prev) => (prev === 'locked' ? 'idle' : prev));
      if (userInitiated) {
        // Chromium：ESC 退出后 1.25s 内重新锁定必失败
        setCanResume(false);
        window.clearTimeout(resumeTimer);
        resumeTimer = window.setTimeout(() => setCanResume(true), 1300);
      }
    };

    const resize = (): void => renderer.setSize(window.innerWidth, window.innerHeight);
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    let last = performance.now();
    let fpsAcc = 0;
    let fpsFrames = 0;
    let fpsValue = 0;
    let hudTimer = 0;
    let toastTimer = 0;
    let wasWriting = false;

    const showToast = (text: string): void => {
      setToast(text);
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => setToast(null), 1400);
    };

    const labelOf = (engine: GameEngine, id: string): string => {
      const s = engine.findStudent(id);
      if (!s) return '同学';
      return engine.match.playerRole === 'teacher' ? '座位 ' + (s.seatIndex + 1) : s.name;
    };

    /** 事件 → 提示文字。返回 null 的事件不打扰玩家。 */
    const eventToast = (engine: GameEngine, ev: EngineEvent): string | null => {
      const teacherMode = engine.match.playerRole === 'teacher';
      const me = teacherMode ? '' : engine.activeStudent.id;
      switch (ev.type) {
        case 'student_hit':
          return ev.studentId === me ? '被粉笔击中！' : labelOf(engine, ev.studentId) + ' 被粉笔击中';
        case 'arrest':
          return ev.studentId === me ? '被抓住了！' : labelOf(engine, ev.studentId) + ' 被抓了';
        case 'detention_start':
          return ev.studentId === me
            ? '罚站 30 秒：老师写板书时按住 E 开溜，或按 Tab 切队友来救你'
            : labelOf(engine, ev.studentId) + ' 被押到讲台边罚站';
        case 'escape':
          return ev.studentId === me ? '开溜成功（-80 分）' : labelOf(engine, ev.studentId) + ' 开溜成功';
        case 'rescue':
          return labelOf(engine, ev.studentId) + ' 被救回来了';
        case 'expelled':
          return labelOf(engine, ev.studentId) + ' 被请家长，退场';
        case 'switch_student':
          return '灵魂切到 ' + labelOf(engine, ev.studentId);
        case 'switch_denied':
          return '没有可切换的自由队友';
        case 'item_used':
          return teacherMode ? null : '扔出 ' + itemName(ev.item);
        case 'item_empty':
          return teacherMode ? null : itemName(ev.item) + ' 用完了';
        case 'smoke':
          return '烟雾弹起效：视线被挡住';
        case 'teacher_blind':
          return teacherMode ? '你被闪光弹致盲！' : '老师被闪瞎了！';
        case 'misjudge':
          return '冤枉好学生！-45 体力';
        case 'board_duty_done':
          return '一段板书完成，板书期限已重置';
        case 'board_duty_overdue':
          return '教导主任巡查警告：-25 体力';
        case 'task_done':
          if (teacherMode) return '有学生作案得手 +' + ev.score;
          return (ev.studentId === me ? '得手 +' : labelOf(engine, ev.studentId) + ' 得手 +') + ev.score;
        case 'chalk_thrown':
          return teacherMode ? null : '粉笔飞来！';
        case 'door_open':
          return '办公室的门开了';
        case 'chalk_dud':
          return teacherMode ? '粉笔是坏的——被人调包了！' : '老师这一发粉笔哑火了';
        case 'note_written':
          return teacherMode ? null : '纸条写好了，再按 G 传出去';
        case 'note_passed':
          return teacherMode ? null : '纸条传到 ' + labelOf(engine, ev.targetId) + ' 手里';
        case 'note_failed':
          return teacherMode ? null : '没有能传的队友，纸条作废';
        case 'chalk_swapped':
          return teacherMode ? null : '粉笔盒调包成功：老师下一次粉笔哑火';
        case 'lunch_eaten':
          return teacherMode ? null : '偷吃老师午饭成功';
        case 'roll_call': {
          const seats = ev.studentIds
            .map((id) => engine.findStudent(id))
            .filter((x): x is NonNullable<typeof x> => x !== null)
            .map((x) => '座位 ' + (x.seatIndex + 1));
          if (teacherMode) {
            return '点名：' + seats.join('、') + ' 起立' + (ev.exposedIds.length > 0 ? '——有人呛咳暴露！' : '');
          }
          return ev.exposedIds.includes(me) ? '你被点名，正在作案呛咳暴露！' : '老师点名了：' + seats.join('、');
        }
        case 'radar_on':
          return teacherMode ? '声源雷达开启 3 秒' : '老师打开了声源雷达——别出声';
        case 'teacher_sleep':
          return '老师被麻醉针定住 4 秒';
        default:
          return null;
      }
    };

    /**
     * 事件 → 3D 音效位置（D45）。纯表现层：只读事件，不改任何仿真状态。
     *
     * 老师模式**不播放学生作案声**（咬碎 / 纸条 / 午饭 / 调包）：3D 声像会把
     * 捣蛋学生的方位直接喂给玩家老师，这是 CCTV + 座位号之外的新信息，
     * 而老师模式的 3000 分标定是在没有这条信息的前提下跑出来的。
     */
    const playEventSound = (engine: GameEngine, ev: EngineEvent): void => {
      const a = audioRef.current;
      if (!a) return;
      const teacherMode = engine.match.playerRole === 'teacher';
      const teacherPos = engine.teacher.position;
      const studentPos = (id: string) => engine.findStudent(id)?.position ?? teacherPos;
      switch (ev.type) {
        case 'bite':
          if (!teacherMode) a.play('crunch', studentPos(ev.studentId), 0.8);
          break;
        case 'chalk_thrown':
          a.play('chalk', teacherPos);
          break;
        case 'eraser_thrown':
          a.play('eraser', teacherPos);
          break;
        case 'student_hit':
          a.play('chalk_tick', studentPos(ev.studentId));
          break;
        case 'arrest':
          a.play('arrest', studentPos(ev.studentId));
          break;
        case 'misjudge':
          a.play('misjudge', teacherPos);
          break;
        case 'escape':
          a.play('escape', studentPos(ev.studentId));
          break;
        case 'smoke':
          a.play('smoke', ev.position);
          break;
        case 'teacher_blind':
          a.play('flash', teacherPos);
          break;
        case 'item_used': {
          const at = studentPos(ev.studentId);
          if (ev.item === 'paper_plane') a.play('plane', at);
          else if (ev.item === 'smoke_grenade') a.play('smoke', at, 0.6);
          else if (ev.item === 'flashbang') a.play('flash', at, 0.6);
          else if (ev.item === 'invisible_spray') a.play('spray', at);
          else if (ev.item === 'sleep_dart') a.play('dart', at);
          break;
        }
        case 'door_open': {
          const d = engine.doors.find((x) => x.id === ev.doorId);
          if (d) a.play('door', { x: (d.minX + d.maxX) / 2, y: 1.2, z: (d.minZ + d.maxZ) / 2 });
          break;
        }
        case 'roll_call':
          a.play('rollcall', teacherPos);
          break;
        case 'radar_on':
          a.play('radar', teacherPos);
          break;
        case 'teacher_sleep':
          a.play('dart', teacherPos);
          break;
        case 'note_passed':
          if (!teacherMode) a.play('note', studentPos(ev.studentId));
          break;
        case 'lunch_eaten':
          if (!teacherMode) a.play('crunch', studentPos(ev.studentId));
          break;
        case 'chalk_swapped':
          if (!teacherMode) a.play('chalk_tick', studentPos(ev.studentId));
          break;
        default:
          break;
      }
    };

    const loop = (now: number): void => {
      const dt = (now - last) / 1000;
      last = now;

      const engine = engineRef.current;
      if (engine) {
        if (input.active && engine.match.phase === 'playing') {
          engine.advance(dt, input.snapshot());
        }

        for (const ev of engine.drainEvents()) {
          if (ev.type === 'switch_student' && engine.match.playerRole === 'prankster') {
            // 切人 / 被救回后把视角对齐到新角色
            const s = engine.findStudent(ev.studentId);
            if (s) input.resetView(s.rotationY);
          }
          playEventSound(engine, ev);
          const text = eventToast(engine, ev);
          if (text) showToast(text);
        }
        if (engine.consumeStandUpDenied()) showToast('桌底无法站立');

        // 「粉笔停笔警示」：写字声骤停意味着老师转身了（走事件通道，不受 HUD 节流影响）
        if (engine.match.playerRole === 'prankster' && wasWriting && !engine.teacher.isWritingBoard) {
          showToast('粉笔声停了——老师转身了！');
        }
        wasWriting = engine.teacher.isWritingBoard;

        audioRef.current?.setListener(engine.cameraEye(), input.yaw);
        const s = engine.activeStudent;
        const teacherMode = engine.match.playerRole === 'teacher';
        const cctvFeeds = teacherMode
          ? engine.cctvSystem.cameras.filter((cam) => cam.active).map((cam) => {
              const dx = cam.lookAt.x - cam.position.x;
              const dy = cam.lookAt.y - cam.position.y;
              const dz = cam.lookAt.z - cam.position.z;
              return {
                position: cam.position,
                yaw: CctvSystem.yawOf(cam),
                pitch: Math.atan2(dy, Math.hypot(dx, dz)),
              };
            })
          : [];
        renderer.render({
          eye: engine.cameraEye(),
          yaw: input.yaw,
          pitch: input.pitch,
          teacher: {
            position: engine.teacher.position,
            rotationY: engine.teacher.rotationY,
            isWritingBoard: engine.teacher.isWritingBoard,
            visible: !teacherMode,
          },
          students: engine.students.map((st) => ({
            id: st.id,
            position: st.position,
            rotationY: st.rotationY,
            posture: st.posture,
            handRaised: st.handRaised,
            headLowered: st.headLowered,
            role: st.role,
            npcPose: st.npcPose,
            isActive: !teacherMode && st.id === s.id,
            invisible: st.invisibleTimer > 0,
          })),
          projectiles: engine.projectiles.active,
          smokes: engine.smokes,
          doors: engine.doors,
          radarPings: engine.radarPings,
          time: engine.time,
          disguisePranksters: teacherMode,
        }, cctvFeeds, now);

        if (engine.match.phase === 'ended' && !endedRef.current) {
          endedRef.current = true;
          input.deactivateFallback();
          input.exitLock();
          setMode('idle');
          setEnded({
            winner: engine.match.winner === 'prankster' ? 'prankster' : 'teacher',
            reason: engine.match.endReason,
            score: engine.match.prankScore,
            targetScore: engine.match.targetPrankScore,
            durationSec: engine.time,
            difficulty: engine.match.difficulty,
            stats: {
              ...engine.stats,
              scoreByTask: { ...engine.stats.scoreByTask },
              tasksDone: { ...engine.stats.tasksDone },
            },
            roster: engine.pranksters.map((p) => ({
              name: p.name,
              posture: p.posture,
              caughtCount: p.caughtCount,
            })),
          });
        }

        fpsAcc += dt;
        fpsFrames++;
        if (fpsAcc >= 0.5) {
          fpsValue = fpsFrames / fpsAcc;
          fpsAcc = 0;
          fpsFrames = 0;
        }

        hudTimer += dt;
        if (hudTimer >= 1 / 15) {
          hudTimer = 0;
          const next: HudState = {
            role: engine.match.playerRole,
            timeRemaining: engine.match.timeRemaining,
            score: engine.match.prankScore,
            targetScore: engine.match.targetPrankScore,
            taskName: teacherMode ? '—' : engine.taskName,
            taskProgress: teacherMode ? 0 : s.taskProgress,
            suspicion: teacherMode ? 0 : s.suspicionLevel,
            teacherStamina: engine.teacher.stamina,
            posture: teacherMode ? 'walking' : s.posture,
            detentionTimer: teacherMode ? 0 : s.detentionTimer,
            escapeProgress: teacherMode ? 0 : s.escapeProgress,
            rescueProgress: teacherMode ? 0 : s.rescueProgress,
            escapeWindow: !teacherMode && isEscapeWindowOpen(engine.teacher),
            teacherWriting: engine.teacher.isWritingBoard,
            caughtCount: teacherMode ? 0 : s.caughtCount,
            activeName: teacherMode ? '你（老师）' : s.name,
            items: teacherMode ? [] : ITEM_SLOTS.map((id) => ({
              id,
              name: ITEMS[id].name,
              left: s.inventory[id] ?? 0,
            })),
            teacherItems: teacherMode
              ? TEACHER_ITEM_SLOTS.map((id) => ({
                  id,
                  name: TEACHER_ITEMS[id].name,
                  cooldown: id === 'roll_call' ? engine.teacher.rollCallCooldown : engine.teacher.radarCooldown,
                }))
              : [],
            radarTimer: teacherMode ? engine.teacher.radarTimer : 0,
            specialTask: teacherMode ? null : engine.specialTask,
            difficulty: engine.match.difficulty,
            teammates: teacherMode ? [] : engine.pranksters.map((p) => ({
              id: p.id,
              name: p.name,
              posture: p.posture,
              isActive: p.id === s.id,
              canSwitch: p.id !== s.id && isFreePosture(p.posture),
              caughtCount: p.caughtCount,
            })),
            boardDutyRemaining: Math.max(0, BOARD_DUTY.maxSec - engine.teacher.boardDutyTimer),
            boardWriteProgress: engine.boardWriteProgress,
            boardOverdue: engine.isBoardDutyOverdue,
            lectureProgress: engine.teacher.lectureProgress,
            chalkCooldown: engine.teacher.chalkCooldown,
            eraserCooldown: engine.teacher.eraserCooldown,
            misjudgeStun: engine.teacher.misjudgeStunTimer,
            blindTimer: engine.teacher.blindTimer,
            flagged: teacherMode
              ? engine.pranksters
                  .filter((p) => p.suspicionLevel >= 20)
                  .sort((a, b) => b.suspicionLevel - a.suspicionLevel)
                  .slice(0, 6)
                  .map((p) => ({ seatNo: p.seatIndex + 1, suspicion: p.suspicionLevel }))
              : [],
            fps: fpsValue,
            x: teacherMode ? engine.teacher.position.x : s.position.x,
            z: teacherMode ? engine.teacher.position.z : s.position.z,
          };
          useHud.setState(next);
        }
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(resumeTimer);
      window.clearTimeout(toastTimer);
      window.removeEventListener('resize', resize);
      input.dispose();
      renderer.dispose();
      audio.dispose();
      audioRef.current = null;
      inputRef.current = null;
    };
  }, []);

  /** 浏览器要求音频必须由用户手势启动：进入教室时 resume。 */
  const resumeAudio = (): void => {
    audioRef.current?.resume();
  };

  const enterFallback = (): void => {
    resumeAudio();
    inputRef.current?.activateFallback();
    setMode('fallback');
  };

  /** 换难度会重建引擎（等于重开一局）。 */
  const selectDifficulty = (next: DifficultyLevel): void => {
    if (next === difficulty) return;
    setEnded(null);
    setDifficulty(next);
    setMode('idle');
    inputRef.current?.deactivateFallback();
  };

  const selectRole = (next: PlayerRole): void => {
    if (next === role && !ended) return;
    setEnded(null);
    setRole(next);
    useHud.setState({
      ...INITIAL_HUD,
      role: next,
      targetScore: next === 'teacher' ? TEACHER_MODE.targetScore : DEFAULT_CONFIG.targetScore,
    });
    setMode('idle');
    inputRef.current?.deactivateFallback();
    inputRef.current?.resetView(next === 'teacher' ? Math.PI : SEAT_FACING_YAW);
    setMatchKey((k) => k + 1);
  };

  const restart = (): void => {
    setEnded(null);
    setMode('idle');
    setMatchKey((k) => k + 1);
  };

  return (
    <>
      <canvas ref={canvasRef} className='block h-screen w-screen' />

      {/* 左上：对局信息 */}
      <div className={panel + ' top-3 left-3'}>
        <div>{'剩余 ' + hud.timeRemaining.toFixed(0) + 's'}</div>
        <div>{'捣蛋分 ' + hud.score + ' / ' + hud.targetScore}</div>
        <div>{hud.role === 'teacher' ? '阵营：严厉老师' : '阵营：捣蛋学生'}</div>
        {hud.role === 'teacher' ? (
          <div>{'板书总进度 ' + hud.lectureProgress.toFixed(0) + '%'}</div>
        ) : (
          <>
            <div>{'当前 ' + hud.activeName + ' · ' + POSTURE_LABEL[hud.posture]}</div>
            <div>{'被抓 ' + hud.caughtCount + ' 次（第 3 次退场）'}</div>
          </>
        )}
        <div>{'FPS ' + hud.fps.toFixed(0)}</div>
        <div className='opacity-60'>{'x=' + hud.x.toFixed(2) + ' z=' + hud.z.toFixed(2)}</div>
      </div>

      {/* 右上：学生看队友，老师只看监控座位号 */}
      {hud.role === 'teacher' ? (
        <div className={panel + ' top-3 right-3 min-w-[190px]'}>
          <div className='mb-1 opacity-70'>CCTV 可疑座位</div>
          {hud.flagged.length === 0 && <div className='text-white/45'>暂无异常</div>}
          {hud.flagged.map((f) => (
            <div key={f.seatNo} className='flex items-center justify-between gap-4'>
              <span>{'座位 ' + f.seatNo}</span>
              <span className={f.suspicion >= 80 ? 'text-red-300' : 'text-amber-200'}>
                {f.suspicion.toFixed(0) + '%'}
              </span>
            </div>
          ))}
          <div className='mt-1 text-[11px] opacity-60'>只显示座位号，不泄露捣蛋学生姓名</div>
        </div>
      ) : (
        <div className={panel + ' top-3 right-3 min-w-[180px]'}>
          <div className='mb-1 opacity-70'>捣蛋小队（Tab 切人）</div>
          {hud.teammates.map((t) => (
            <div
              key={t.id}
              className={
                'flex items-center justify-between gap-3 ' +
                (t.isActive ? 'text-sky-300 font-semibold' : t.canSwitch ? 'text-white' : 'text-white/40')
              }
            >
              <span>{t.name + (t.isActive ? '（你）' : '')}</span>
              <span>{POSTURE_LABEL[t.posture]}</span>
            </div>
          ))}
          <div className='mt-1 text-[11px] opacity-60'>灰掉的是罚站 / 押送 / 退场，不能切</div>
        </div>
      )}

      {/* 中上：学生暴露度 / 老师板书硬约束 */}
      <div className={panel + ' top-3 left-1/2 min-w-[280px] -translate-x-1/2 text-center'}>
        {hud.role === 'teacher' ? (
          <>
            <div className={hud.boardOverdue ? 'text-red-300' : hud.boardDutyRemaining <= 8 ? 'text-amber-300' : ''}>
              {hud.boardOverdue ? '板书已超时：回讲台按住 R' : '板书期限 ' + hud.boardDutyRemaining.toFixed(0) + 's'}
            </div>
            <div className='mt-1 h-2.5 w-full overflow-hidden rounded-full bg-white/20'>
              <div className='h-full bg-emerald-400' style={{ width: hud.boardWriteProgress * 100 + '%' }} />
            </div>
            <div className='mt-1 text-[12px] opacity-85'>
              {hud.teacherWriting ? '板书中：体力恢复，学生可能趁机开溜' : '每 35 秒写完一段 4 秒板书 · 面向黑板按住 R'}
            </div>
            <div className='mt-1 text-[12px]'>{'老师体力 ' + hud.teacherStamina.toFixed(0) + ' / 100'}</div>
          </>
        ) : (
          <>
            <div>{'暴露度 ' + hud.suspicion.toFixed(0) + '%'}</div>
            <div className='relative mt-1 h-2.5 w-full overflow-hidden rounded-full bg-white/20'>
              <div
                className={'h-full ' + exposureColor(hud.suspicion)}
                style={{ width: Math.min(100, hud.suspicion) + '%' }}
              />
              <div className='absolute top-0 left-[60%] h-full w-0.5 bg-white/70' />
            </div>
            <div className='text-[11px] opacity-75'>60% 老师走近 · 100% 追捕</div>
            <div className='mt-0.5 text-[12px] opacity-85'>{'老师体力 ' + hud.teacherStamina.toFixed(0)}</div>
            {hud.teacherWriting && (
              <div className='text-[12px] text-emerald-300'>黑板传来写字声（安全窗口）</div>
            )}
          </>
        )}
      </div>

      {/* 底部：学生任务道具 / 老师武器与操作 */}
      {hud.role === 'teacher' ? (
        <div className={panel + ' bottom-4 left-1/2 min-w-[430px] -translate-x-1/2 text-center'}>
          <div className='flex justify-center gap-4 text-[13px]'>
            <span className={hud.chalkCooldown <= 0 ? 'text-emerald-300' : 'text-white/50'}>
              {'左键粉笔 ' + (hud.chalkCooldown <= 0 ? '就绪' : hud.chalkCooldown.toFixed(1) + 's') + ' · 18 体力'}
            </span>
            <span className={hud.eraserCooldown <= 0 ? 'text-emerald-300' : 'text-white/50'}>
              {'右键黑板擦 ' + (hud.eraserCooldown <= 0 ? '就绪' : hud.eraserCooldown.toFixed(1) + 's') + ' · 35 体力'}
            </span>
          </div>
          <div className='mt-2 flex justify-center gap-2'>
            {hud.teacherItems.map((it, i) => (
              <div
                key={it.id}
                className={'rounded border px-2 py-1 text-[12px] ' + (it.cooldown <= 0 ? 'border-amber-300/60' : 'border-white/15 opacity-50')}
              >
                <span className='mr-1 font-semibold'>{i + 1}</span>
                <span>{it.name}</span>
                <span className='ml-1 opacity-70'>{it.cooldown <= 0 ? '就绪' : it.cooldown.toFixed(0) + 's'}</span>
              </div>
            ))}
          </div>
          {hud.radarTimer > 0 && (
            <div className='mt-1 text-[12px] text-red-300'>{'声源雷达高亮中 ' + hud.radarTimer.toFixed(1) + 's'}</div>
          )}
          <div className='mt-2 text-[12px] opacity-85'>
            WASD 移动 · Shift 冲刺 · E 逮捕被击晕者 · 面向黑板按住 R 写板书 · 1 点名册 · 2 声源雷达 · ESC 暂停
          </div>
          <div className='mt-1 text-[11px] text-amber-200/80'>未击晕就按 E 一律误抓：扣 45 体力并僵直 1.5 秒</div>
        </div>
      ) : (
      <div className={panel + ' bottom-4 left-1/2 min-w-[320px] -translate-x-1/2 text-center'}>
        <div>{hud.taskName + ' ' + hud.taskProgress.toFixed(0) + '%'}</div>
        <div className='mt-1 h-2.5 w-full overflow-hidden rounded-full bg-white/20'>
          <div className='h-full bg-sky-500' style={{ width: hud.taskProgress + '%' }} />
        </div>

        {hud.specialTask && (
          <div className='mt-2 rounded border border-amber-300/40 bg-amber-500/10 px-2 py-1'>
            <div className='text-[12px] text-amber-200'>{hud.specialTask.name}</div>
            <div className='text-[12px] opacity-85'>{hud.specialTask.hint}</div>
            {hud.specialTask.progress > 0 && (
              <div className='mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/20'>
                <div
                  className='h-full bg-amber-400'
                  style={{ width: Math.min(100, hud.specialTask.progress * 100) + '%' }}
                />
              </div>
            )}
          </div>
        )}

        <div className='mt-2 flex justify-center gap-2'>
          {hud.items.map((it, i) => (
            <div
              key={it.id}
              className={'rounded border px-2 py-1 text-[12px] ' + (it.left > 0 ? 'border-white/40' : 'border-white/15 opacity-40')}
            >
              <span className='mr-1 font-semibold'>{i + 1}</span>
              <span>{it.name}</span>
              <span className='ml-1 opacity-70'>{'×' + it.left}</span>
            </div>
          ))}
        </div>

        {hud.posture === 'seated' && (
          <div className='mt-1 text-[12px] opacity-80'>按住 E 偷吃 · 右键假装记笔记 · F 起身</div>
        )}
        {hud.posture === 'crawling' && (
          <div className='mt-1 text-[12px] opacity-80'>按住 E 桌底玩手机 · Q 微探头 · C 起身</div>
        )}
        {hud.posture === 'walking' && (
          <div className='mt-1 text-[12px] opacity-80'>F 落座 · C 匍匐 · 走到罚站队友旁按住 E 拍肩救人</div>
        )}
        {hud.posture === 'detention' && (
          <div className='mt-2'>
            <div className='text-amber-400'>{'罚站倒计时 ' + hud.detentionTimer.toFixed(1) + 's'}</div>
            <div className='mt-1 h-2.5 w-full overflow-hidden rounded-full bg-white/20'>
              <div className='h-full bg-emerald-400' style={{ width: hud.escapeProgress * 100 + '%' }} />
            </div>
            <div className='mt-1 text-[12px] opacity-85'>
              {hud.escapeWindow ? '老师写板书中——按住 E 开溜' : '等老师写板书再按住 E 开溜 · 空格假装反省'}
            </div>
            {hud.rescueProgress > 0 && (
              <div className='mt-1 text-[12px] text-sky-300'>{'队友正在救你 ' + (hud.rescueProgress * 100).toFixed(0) + '%'}</div>
            )}
          </div>
        )}
      </div>
      )}

      {hud.role === 'teacher' && (
        <>
          <div className='pointer-events-none fixed top-1/2 left-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-center text-xl leading-5 text-white/85'>+</div>
          <div className='pointer-events-none fixed right-3 bottom-3 h-36 w-64 border border-red-400/60 bg-transparent font-mono text-[11px] text-red-300'>
            <div className='flex justify-between bg-black/45 px-1.5 py-0.5'>
              <span>REC ● CCTV</span>
              <span>双探头轮巡 · 8 Hz</span>
            </div>
            <div className='absolute right-1 bottom-1 opacity-70'>256 × 144</div>
          </div>
        </>
      )}

      {hud.role === 'teacher' && hud.blindTimer > 0 && (
        <div
          className='pointer-events-none fixed inset-0 bg-white'
          style={{ opacity: Math.min(0.95, hud.blindTimer / 3) }}
        />
      )}

      {hud.misjudgeStun > 0 && (
        <div className='pointer-events-none fixed top-[38%] left-1/2 -translate-x-1/2 text-3xl font-bold text-red-500 drop-shadow-lg'>
          冤枉好学生！-45 体力
        </div>
      )}

      {toast && (
        <div className='pointer-events-none fixed bottom-32 left-1/2 -translate-x-1/2 rounded bg-red-700/90 px-4 py-2 text-[14px] text-white'>
          {toast}
        </div>
      )}

      {ended && (
        <div className='fixed inset-0 flex items-center justify-center bg-black/70 text-[14px] text-white'>
          <div className='max-h-[88vh] w-[560px] max-w-[92vw] overflow-y-auto rounded-lg bg-neutral-900/95 p-5 shadow-xl'>
            <div className='text-2xl font-semibold'>
              {ended.winner === 'prankster' ? '捣蛋学生获胜' : '老师获胜'}
            </div>
            <div className='mt-1 opacity-85'>{ended.reason}</div>
            <div className='mt-1 font-mono text-[13px]'>
              {'难度 ' +
                TEACHERS[ended.difficulty].name +
                ' · 捣蛋分 ' +
                ended.score +
                ' / ' +
                ended.targetScore +
                ' · 用时 ' +
                ended.durationSec.toFixed(0) +
                's'}
            </div>

            <div className='mt-4 text-[13px] font-semibold opacity-80'>作案明细</div>
            <table className='mt-1 w-full font-mono text-[13px]'>
              <thead>
                <tr className='text-left opacity-60'>
                  <th className='py-0.5 font-normal'>任务</th>
                  <th className='py-0.5 text-right font-normal'>次数</th>
                  <th className='py-0.5 text-right font-normal'>得分</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(ended.stats.tasksDone).length === 0 && (
                  <tr>
                    <td colSpan={3} className='py-1 opacity-50'>
                      这一局没有人得手
                    </td>
                  </tr>
                )}
                {Object.keys(ended.stats.tasksDone).map((id) => (
                  <tr key={id}>
                    <td className='py-0.5'>{taskLabel(id)}</td>
                    <td className='py-0.5 text-right'>{ended.stats.tasksDone[id]}</td>
                    <td className='py-0.5 text-right'>{ended.stats.scoreByTask[id] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className='mt-4 text-[13px] font-semibold opacity-80'>过程统计</div>
            <div className='mt-1 grid grid-cols-2 gap-x-8 gap-y-0.5 font-mono text-[13px]'>
              <div className='flex justify-between'>
                <span>抓捕</span>
                <span>{ended.stats.arrests}</span>
              </div>
              <div className='flex justify-between'>
                <span>开溜</span>
                <span>{ended.stats.escapes}</span>
              </div>
              <div className='flex justify-between'>
                <span>解救</span>
                <span>{ended.stats.rescues}</span>
              </div>
              <div className='flex justify-between'>
                <span>退场</span>
                <span>{ended.stats.expelled}</span>
              </div>
              <div className='flex justify-between'>
                <span>道具使用</span>
                <span>{ended.stats.itemsUsed}</span>
              </div>
              <div className='flex justify-between'>
                <span>烟雾 / 致盲</span>
                <span>{ended.stats.smokes + ' / ' + ended.stats.blinds}</span>
              </div>
              <div className='flex justify-between'>
                <span>麻醉针</span>
                <span>{ended.stats.sleepDarts}</span>
              </div>
              <div className='flex justify-between'>
                <span>开门</span>
                <span>{ended.stats.doorsOpened}</span>
              </div>
              <div className='flex justify-between'>
                <span>粉笔出手 / 命中</span>
                <span>{ended.stats.chalkThrown + ' / ' + ended.stats.chalkHits}</span>
              </div>
              <div className='flex justify-between'>
                <span>误抓</span>
                <span>{ended.stats.misjudges}</span>
              </div>
              <div className='flex justify-between'>
                <span>点名册</span>
                <span>{ended.stats.rollCalls}</span>
              </div>
              <div className='flex justify-between'>
                <span>声源雷达</span>
                <span>{ended.stats.radars}</span>
              </div>
            </div>

            <div className='mt-4 text-[13px] font-semibold opacity-80'>捣蛋小队</div>
            <div className='mt-1 rounded bg-white/10 px-3 py-2 font-mono text-[13px]'>
              {ended.roster.map((r) => (
                <div key={r.name}>
                  {r.name + '：' + POSTURE_LABEL[r.posture] + ' · 被抓 ' + r.caughtCount + ' 次'}
                </div>
              ))}
            </div>

            <button
              type='button'
              onClick={restart}
              className='mt-4 cursor-pointer rounded-md border-none bg-sky-600 px-6 py-2.5 text-base text-white'
            >
              再来一局
            </button>
          </div>
        </div>
      )}

      {!ended && mode === 'idle' && (
        <div className='fixed inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-[15px] text-white'>
          <div className='text-xl font-semibold'>我带过的最差一届 · v1.0</div>
          <div className='max-w-xl text-center text-[13px] opacity-85'>
            {role === 'teacher'
              ? '目标：阻止 4 名 AI 捣蛋学生在下课前拿到 ' + hud.targetScore + ' 分。观察人群、监控可疑座位、避免误抓，并按时写板书恢复体力。'
              : '目标：下课前团队攒够 ' + hud.targetScore + ' 捣蛋分。你是 4 名捣蛋学生之一，另外 3 名是 AI 队友——光靠他们不够，你必须自己出力。'}
          </div>
          <div className='flex gap-2'>
            {DIFFICULTY_ORDER.map((d) => (
              <button
                key={d}
                type='button'
                onClick={() => selectDifficulty(d)}
                className={'cursor-pointer rounded-md border px-3 py-1.5 text-[13px] ' + (difficulty === d ? 'border-emerald-300 bg-emerald-700 text-white' : 'border-neutral-500 bg-transparent text-neutral-200')}
              >
                {TEACHERS[d].name}
              </button>
            ))}
          </div>
          <div className='flex gap-2'>
            <button
              type='button'
              onClick={() => selectRole('prankster')}
              className={'cursor-pointer rounded-md border px-4 py-2 text-[14px] ' + (role === 'prankster' ? 'border-sky-300 bg-sky-600 text-white' : 'border-neutral-500 bg-transparent text-neutral-200')}
            >
              扮演捣蛋学生
            </button>
            <button
              type='button'
              onClick={() => selectRole('teacher')}
              className={'cursor-pointer rounded-md border px-4 py-2 text-[14px] ' + (role === 'teacher' ? 'border-amber-300 bg-amber-700 text-white' : 'border-neutral-500 bg-transparent text-neutral-200')}
            >
              扮演严厉老师
            </button>
          </div>
          {hud.timeRemaining < 239.9 && (
            <div className='text-[12px] text-amber-300'>切换阵营或难度会放弃当前对局并重新开课</div>
          )}
          <button
            type='button'
            disabled={!canResume}
            onClick={() => {
              resumeAudio();
              inputRef.current?.requestLock();
            }}
            className={'rounded-md border-none px-6 py-2.5 text-base text-white ' + (canResume ? 'cursor-pointer bg-sky-600' : 'cursor-not-allowed bg-neutral-600')}
          >
            {canResume ? (role === 'teacher' ? '点击进入教室（老师）' : '点击进入教室（学生）') : '请稍候…'}
          </button>
          <button
            type='button'
            onClick={enterFallback}
            className='cursor-pointer rounded-md border border-neutral-500 bg-transparent px-4 py-2 text-[13px] text-neutral-200'
          >
            不锁定鼠标进入（按住左键拖动转视角）
          </button>
          <div className='max-w-2xl text-center text-[13px] opacity-85'>
            {role === 'teacher'
              ? 'WASD 移动 · Shift 冲刺 · 左键粉笔 · 右键黑板擦 · E 逮捕被击晕者 · 面向黑板按住 R 板书 · 1 点名册 · 2 声源雷达 · ESC 暂停'
              : 'WASD 移动 · F 落座/起身 · C 匍匐/起身 · Q 微探头 · E 偷吃/开溜/拍肩救人 · 右键记笔记 · Tab 切人 · G 写/传纸条 · 1~5 道具 · ESC 暂停'}
          </div>
        </div>
      )}

      {!ended && mode === 'fallback' && (
        <div className='pointer-events-none fixed bottom-28 left-3 rounded bg-black/60 px-3 py-1.5 text-[12px] text-white'>
          降级模式：按住左键拖动转视角 · ESC 暂停
        </div>
      )}
    </>
  );
}
