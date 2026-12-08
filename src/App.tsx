import { useEffect, useRef, useState } from 'react';
import { buildColliders, buildDesks } from './data/maps';
import { ITEMS, ITEM_SLOTS } from './data/items';
import { GameEngine, isFreePosture } from './core/GameEngine';
import { isEscapeWindowOpen } from './core/DetentionSystem';
import { InputController } from './renderer/InputController';
import { SceneRenderer } from './renderer/SceneRenderer';
import { INITIAL_HUD, useHud, type HudState } from './store/hud';
import type { EngineEvent, StudentPosture } from './types/game';

type PlayMode = 'idle' | 'locked' | 'fallback';

interface EndedState {
  winner: 'teacher' | 'prankster';
  reason: string;
  score: number;
  targetScore: number;
  durationSec: number;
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

const panel =
  'pointer-events-none fixed rounded-md bg-black/60 px-3 py-2 text-white font-mono text-[13px] leading-relaxed';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const endedRef = useRef(false);
  const [matchKey, setMatchKey] = useState(0);
  const [mode, setMode] = useState<PlayMode>('idle');
  const [canResume, setCanResume] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [ended, setEnded] = useState<EndedState | null>(null);
  const hud = useHud();

  // 每开一局换一台新引擎；渲染循环只认 engineRef，不用重建渲染器
  useEffect(() => {
    engineRef.current = new GameEngine();
    endedRef.current = false;
    useHud.setState(INITIAL_HUD);
  }, [matchKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new SceneRenderer(canvas, buildColliders(), buildDesks());
    const input = new InputController(canvas);
    inputRef.current = input;

    // 仅开发构建暴露调试句柄：浏览器里用真实 DOM 事件驱动引擎做链路验证。
    const isDev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
    if (isDev) {
      (window as unknown as { __zuichade?: unknown }).__zuichade = { engineRef, input };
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

    const nameOf = (engine: GameEngine, id: string): string =>
      engine.findStudent(id)?.name ?? '同学';

    /** 事件 → 提示文字。返回 null 的事件不打扰玩家。 */
    const eventToast = (engine: GameEngine, ev: EngineEvent): string | null => {
      const me = engine.activeStudent.id;
      switch (ev.type) {
        case 'student_hit':
          return ev.studentId === me ? '被粉笔击中！' : nameOf(engine, ev.studentId) + ' 被粉笔击中';
        case 'arrest':
          return ev.studentId === me ? '被抓住了！' : nameOf(engine, ev.studentId) + ' 被抓了';
        case 'detention_start':
          return ev.studentId === me
            ? '罚站 30 秒：老师写板书时按住 E 开溜，或按 Tab 切队友来救你'
            : nameOf(engine, ev.studentId) + ' 被押到讲台边罚站';
        case 'escape':
          return ev.studentId === me ? '开溜成功（-80 分）' : nameOf(engine, ev.studentId) + ' 开溜成功';
        case 'rescue':
          return nameOf(engine, ev.studentId) + ' 被救回来了';
        case 'expelled':
          return nameOf(engine, ev.studentId) + ' 被请家长，退场';
        case 'switch_student':
          return '灵魂切到 ' + nameOf(engine, ev.studentId);
        case 'switch_denied':
          return '没有可切换的自由队友';
        case 'item_used':
          return '扔出 ' + ITEMS[ev.item].name;
        case 'item_empty':
          return ITEMS[ev.item].name + ' 用完了';
        case 'smoke':
          return '烟雾弹起效：视线被挡住';
        case 'teacher_blind':
          return '老师被闪瞎了！';
        case 'task_done':
          return (ev.studentId === me ? '得手 +' : nameOf(engine, ev.studentId) + ' 得手 +') + ev.score;
        case 'chalk_thrown':
          return '粉笔飞来！';
        default:
          return null;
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
          if (ev.type === 'switch_student') {
            // 切人 / 被救回后把视角对齐到新角色
            const s = engine.findStudent(ev.studentId);
            if (s) input.resetView(s.rotationY);
          }
          const text = eventToast(engine, ev);
          if (text) showToast(text);
        }
        if (engine.consumeStandUpDenied()) showToast('桌底无法站立');

        // 「粉笔停笔警示」：写字声骤停意味着老师转身了（走事件通道，不受 HUD 节流影响）
        if (wasWriting && !engine.teacher.isWritingBoard) {
          showToast('粉笔声停了——老师转身了！');
        }
        wasWriting = engine.teacher.isWritingBoard;

        const s = engine.activeStudent;
        renderer.render({
          eye: { x: s.position.x, y: s.position.y + engine.eyeHeight(), z: s.position.z },
          yaw: input.yaw,
          pitch: input.pitch,
          teacher: {
            position: engine.teacher.position,
            rotationY: engine.teacher.rotationY,
            isWritingBoard: engine.teacher.isWritingBoard,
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
            isActive: st.id === s.id,
          })),
          projectiles: engine.projectiles.active,
          smokes: engine.smokes,
        });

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
            timeRemaining: engine.match.timeRemaining,
            score: engine.match.prankScore,
            targetScore: engine.match.targetPrankScore,
            taskName: engine.taskName,
            taskProgress: s.taskProgress,
            suspicion: s.suspicionLevel,
            teacherStamina: engine.teacher.stamina,
            posture: s.posture,
            detentionTimer: s.detentionTimer,
            escapeProgress: s.escapeProgress,
            rescueProgress: s.rescueProgress,
            escapeWindow: isEscapeWindowOpen(engine.teacher),
            teacherWriting: engine.teacher.isWritingBoard,
            caughtCount: s.caughtCount,
            activeName: s.name,
            items: ITEM_SLOTS.map((id) => ({
              id,
              name: ITEMS[id].name,
              left: s.inventory[id] ?? 0,
            })),
            teammates: engine.pranksters.map((p) => ({
              id: p.id,
              name: p.name,
              posture: p.posture,
              isActive: p.id === s.id,
              canSwitch: p.id !== s.id && isFreePosture(p.posture),
              caughtCount: p.caughtCount,
            })),
            fps: fpsValue,
            x: s.position.x,
            z: s.position.z,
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
      inputRef.current = null;
    };
  }, []);

  const enterFallback = (): void => {
    inputRef.current?.activateFallback();
    setMode('fallback');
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
        <div>{'当前 ' + hud.activeName + ' · ' + POSTURE_LABEL[hud.posture]}</div>
        <div>{'被抓 ' + hud.caughtCount + ' 次（第 3 次退场）'}</div>
        <div>{'FPS ' + hud.fps.toFixed(0)}</div>
        <div className='opacity-60'>{'x=' + hud.x.toFixed(2) + ' z=' + hud.z.toFixed(2)}</div>
      </div>

      {/* 右上：队友（Tab 切人） */}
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

      {/* 中上：暴露度 */}
      <div className={panel + ' top-3 left-1/2 min-w-[260px] -translate-x-1/2 text-center'}>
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
      </div>

      {/* 底部：任务 + 道具 */}
      <div className={panel + ' bottom-4 left-1/2 min-w-[320px] -translate-x-1/2 text-center'}>
        <div>{hud.taskName + ' ' + hud.taskProgress.toFixed(0) + '%'}</div>
        <div className='mt-1 h-2.5 w-full overflow-hidden rounded-full bg-white/20'>
          <div className='h-full bg-sky-500' style={{ width: hud.taskProgress + '%' }} />
        </div>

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

      {toast && (
        <div className='pointer-events-none fixed bottom-32 left-1/2 -translate-x-1/2 rounded bg-red-700/90 px-4 py-2 text-[14px] text-white'>
          {toast}
        </div>
      )}

      {ended && (
        <div className='fixed inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-[15px] text-white'>
          <div className='text-2xl font-semibold'>
            {ended.winner === 'prankster' ? '捣蛋学生获胜' : '老师获胜'}
          </div>
          <div>{ended.reason}</div>
          <div>
            {'捣蛋分 ' + ended.score + ' / ' + ended.targetScore + ' · 用时 ' + ended.durationSec.toFixed(0) + 's'}
          </div>
          <div className='rounded bg-white/10 px-4 py-2 font-mono text-[13px]'>
            {ended.roster.map((r) => (
              <div key={r.name}>
                {r.name + '：' + POSTURE_LABEL[r.posture] + ' · 被抓 ' + r.caughtCount + ' 次'}
              </div>
            ))}
          </div>
          <button
            type='button'
            onClick={restart}
            className='cursor-pointer rounded-md border-none bg-sky-600 px-6 py-2.5 text-base text-white'
          >
            再来一局
          </button>
        </div>
      )}

      {!ended && mode === 'idle' && (
        <div className='fixed inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-[15px] text-white'>
          <div className='text-xl font-semibold'>我带过的最差一届 · Slice 2</div>
          <div className='max-w-xl text-center text-[13px] opacity-85'>
            {'目标：下课前团队攒够 ' + hud.targetScore + ' 捣蛋分。你是 4 名捣蛋学生之一，' +
              '另外 3 名是 AI 队友——光靠他们不够，你必须自己出力。'}
          </div>
          <button
            type='button'
            disabled={!canResume}
            onClick={() => inputRef.current?.requestLock()}
            className={'rounded-md border-none px-6 py-2.5 text-base text-white ' + (canResume ? 'cursor-pointer bg-sky-600' : 'cursor-not-allowed bg-neutral-600')}
          >
            {canResume ? '点击进入教室' : '请稍候…'}
          </button>
          <button
            type='button'
            onClick={enterFallback}
            className='cursor-pointer rounded-md border border-neutral-500 bg-transparent px-4 py-2 text-[13px] text-neutral-200'
          >
            不锁定鼠标进入（按住左键拖动转视角）
          </button>
          <div className='text-[13px] opacity-85'>
            WASD 移动 · F 落座/起身 · C 匍匐/起身 · Q 微探头 · E 偷吃/开溜/拍肩救人 · 右键记笔记 ·
            Tab 切人 · 1/2/3 道具 · ESC 暂停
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
