import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { buildColliders, buildDesks } from './data/maps';
import { GameEngine } from './core/GameEngine';
import { isEscapeWindowOpen } from './core/DetentionSystem';
import { InputController } from './renderer/InputController';
import { SceneRenderer } from './renderer/SceneRenderer';
import type { EngineEvent, StudentPosture } from './types/game';

type PlayMode = 'idle' | 'locked' | 'fallback';

interface HudState {
  timeRemaining: number;
  score: number;
  targetScore: number;
  taskProgress: number;
  suspicion: number;
  teacherStamina: number;
  posture: StudentPosture;
  detentionTimer: number;
  escapeProgress: number;
  escapeWindow: boolean;
  teacherWriting: boolean;
  caughtCount: number;
  fps: number;
  x: number;
  y: number;
  z: number;
}

interface EndedState {
  winner: 'teacher' | 'prankster';
  reason: string;
  score: number;
  targetScore: number;
  durationSec: number;
  caughtCount: number;
}

const INITIAL_HUD: HudState = {
  timeRemaining: 240,
  score: 0,
  targetScore: 2400,
  taskProgress: 0,
  suspicion: 0,
  teacherStamina: 100,
  posture: 'seated',
  detentionTimer: 0,
  escapeProgress: 0,
  escapeWindow: false,
  teacherWriting: false,
  caughtCount: 0,
  fps: 0,
  x: 0,
  y: 0,
  z: 0,
};

const POSTURE_LABEL: Record<StudentPosture, string> = {
  seated: '端坐',
  walking: '站立',
  crawling: '匍匐',
  stunned: '被击晕',
  escort: '被押送',
  detention: '罚站',
  expelled: '已退场',
};

/** 事件 → 提示文字。返回 null 的事件不打扰玩家。 */
function eventToast(ev: EngineEvent): string | null {
  switch (ev.type) {
    case 'student_hit':
      return '被粉笔击中！';
    case 'arrest':
      return '被抓住了！';
    case 'detention_start':
      return '罚站 30 秒：老师写板书时按住 E 开溜';
    case 'escape':
      return '开溜成功（-80 分）';
    case 'expelled':
      return '被请家长，退场';
    case 'task_done':
      return '偷吃成功 +' + ev.score;
    case 'chalk_thrown':
      return '粉笔飞来！';
    default:
      return null;
  }
}

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: 12,
  left: 12,
  padding: '10px 14px',
  background: 'rgba(0,0,0,0.6)',
  color: '#fff',
  font: '13px/1.6 ui-monospace, Menlo, Consolas, monospace',
  borderRadius: 6,
  pointerEvents: 'none',
};

const centerPanelStyle: CSSProperties = {
  position: 'fixed',
  top: 12,
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '8px 14px',
  background: 'rgba(0,0,0,0.6)',
  color: '#fff',
  font: '13px/1.5 system-ui, sans-serif',
  borderRadius: 6,
  pointerEvents: 'none',
  textAlign: 'center',
  minWidth: 260,
};

const bottomPanelStyle: CSSProperties = {
  position: 'fixed',
  bottom: 18,
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '8px 14px',
  background: 'rgba(0,0,0,0.6)',
  color: '#fff',
  font: '13px/1.5 system-ui, sans-serif',
  borderRadius: 6,
  pointerEvents: 'none',
  textAlign: 'center',
  minWidth: 260,
};

const barBg: CSSProperties = {
  position: 'relative',
  width: '100%',
  height: 10,
  background: 'rgba(255,255,255,0.18)',
  borderRadius: 5,
  overflow: 'hidden',
  marginTop: 4,
};

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  background: 'rgba(0,0,0,0.55)',
  color: '#fff',
  font: '15px/1.6 system-ui, sans-serif',
};

const primaryButtonStyle = (enabled: boolean): CSSProperties => ({
  padding: '10px 22px',
  fontSize: 16,
  borderRadius: 6,
  border: 'none',
  cursor: enabled ? 'pointer' : 'not-allowed',
  background: enabled ? '#4c8bf5' : '#555',
  color: '#fff',
});

const secondaryButtonStyle: CSSProperties = {
  padding: '8px 16px',
  fontSize: 13,
  borderRadius: 6,
  border: '1px solid #888',
  cursor: 'pointer',
  background: 'transparent',
  color: '#ddd',
};

const toastStyle: CSSProperties = {
  position: 'fixed',
  bottom: 120,
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '8px 16px',
  background: 'rgba(180,40,40,0.9)',
  color: '#fff',
  borderRadius: 6,
  font: '14px/1.4 system-ui, sans-serif',
  pointerEvents: 'none',
};

function exposureColor(suspicion: number): string {
  if (suspicion >= 100) return '#e5484d';
  if (suspicion >= 60) return '#f5a524';
  return '#46a758';
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const endedRef = useRef(false);
  const [matchKey, setMatchKey] = useState(0);
  const [mode, setMode] = useState<PlayMode>('idle');
  const [canResume, setCanResume] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [ended, setEnded] = useState<EndedState | null>(null);

  // 每开一局换一台新引擎；渲染循环只认 engineRef，不用重建渲染器
  useEffect(() => {
    engineRef.current = new GameEngine();
    endedRef.current = false;
    setHud(INITIAL_HUD);
  }, [matchKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new SceneRenderer(canvas, buildColliders(), buildDesks());
    const input = new InputController(canvas);
    inputRef.current = input;

    // 仅开发构建暴露调试句柄：浏览器里用真实 DOM 事件驱动引擎做链路验证。
    // 生产构建会被摇树掉（isDev 为 false 时整块不执行）。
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

    const loop = (now: number): void => {
      const dt = (now - last) / 1000;
      last = now;

      const engine = engineRef.current;
      if (engine) {
        if (input.active && engine.match.phase === 'playing') {
          engine.advance(dt, input.snapshot());
        }

        for (const ev of engine.drainEvents()) {
          const text = eventToast(ev);
          if (text) showToast(text);
        }
        if (engine.consumeStandUpDenied()) showToast('桌底无法站立');

        // 「粉笔停笔警示」：写字声骤停意味着老师转身了（走事件通道，不受 HUD 节流影响）
        if (wasWriting && !engine.teacher.isWritingBoard) {
          showToast('粉笔声停了——老师转身了！');
        }
        wasWriting = engine.teacher.isWritingBoard;

        const s = engine.student;
        renderer.render({
          eye: { x: s.position.x, y: s.position.y + engine.eyeHeight(), z: s.position.z },
          yaw: input.yaw,
          pitch: input.pitch,
          teacher: {
            position: engine.teacher.position,
            rotationY: engine.teacher.rotationY,
            isWritingBoard: engine.teacher.isWritingBoard,
          },
          projectiles: engine.projectiles.active,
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
            caughtCount: engine.student.caughtCount,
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
          setHud({
            timeRemaining: engine.match.timeRemaining,
            score: engine.match.prankScore,
            targetScore: engine.match.targetPrankScore,
            taskProgress: s.taskProgress,
            suspicion: s.suspicionLevel,
            teacherStamina: engine.teacher.stamina,
            posture: s.posture,
            detentionTimer: s.detentionTimer,
            escapeProgress: s.escapeProgress,
            escapeWindow: isEscapeWindowOpen(engine.teacher),
            teacherWriting: engine.teacher.isWritingBoard,
            caughtCount: s.caughtCount,
            fps: fpsValue,
            x: s.position.x,
            y: s.position.y,
            z: s.position.z,
          });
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
      <canvas ref={canvasRef} style={{ display: 'block', width: '100vw', height: '100vh' }} />

      <div style={panelStyle}>
        <div>{'剩余 ' + hud.timeRemaining.toFixed(0) + 's'}</div>
        <div>{'捣蛋分 ' + hud.score + ' / ' + hud.targetScore}</div>
        <div>{'姿态 ' + POSTURE_LABEL[hud.posture]}</div>
        <div>{'被抓 ' + hud.caughtCount + ' 次（第 3 次退场）'}</div>
        <div>{'FPS ' + hud.fps.toFixed(0)}</div>
        <div style={{ opacity: 0.6 }}>
          {'x=' + hud.x.toFixed(2) + ' z=' + hud.z.toFixed(2)}
        </div>
      </div>

      <div style={centerPanelStyle}>
        <div>{'暴露度 ' + hud.suspicion.toFixed(0) + '%'}</div>
        <div style={barBg}>
          <div
            style={{
              width: Math.min(100, hud.suspicion) + '%',
              height: '100%',
              background: exposureColor(hud.suspicion),
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '60%',
              top: 0,
              width: 2,
              height: '100%',
              background: 'rgba(255,255,255,0.7)',
            }}
          />
        </div>
        <div style={{ fontSize: 11, opacity: 0.75 }}>
          {'60% 老师走近 · 100% 追捕'}
        </div>
        <div style={{ fontSize: 12, marginTop: 2, opacity: 0.85 }}>
          {'老师体力 ' + hud.teacherStamina.toFixed(0)}
        </div>
        {hud.teacherWriting && (
          <div style={{ fontSize: 12, color: '#7ee081' }}>黑板传来写字声（安全窗口）</div>
        )}
      </div>

      <div style={bottomPanelStyle}>
        <div>{'偷吃干脆面 ' + hud.taskProgress.toFixed(0) + '%'}</div>
        <div style={barBg}>
          <div style={{ width: hud.taskProgress + '%', height: '100%', background: '#4c8bf5' }} />
        </div>
        {hud.posture === 'seated' && (
          <div style={{ fontSize: 12, opacity: 0.8 }}>按住 E 偷吃 · 右键假装记笔记</div>
        )}
        {hud.posture === 'detention' && (
          <>
            <div style={{ marginTop: 6, color: '#f5a524' }}>
              {'罚站倒计时 ' + hud.detentionTimer.toFixed(1) + 's'}
            </div>
            <div style={barBg}>
              <div
                style={{ width: hud.escapeProgress * 100 + '%', height: '100%', background: '#7ee081' }}
              />
            </div>
            <div style={{ fontSize: 12, opacity: 0.85 }}>
              {hud.escapeWindow ? '老师写板书中——按住 E 开溜' : '等老师写板书再按住 E 开溜'}
            </div>
          </>
        )}
        {(hud.posture === 'walking' || hud.posture === 'crawling') && (
          <div style={{ fontSize: 12, opacity: 0.8 }}>F 落座 · C 匍匐/起身 · Q 微探头</div>
        )}
      </div>

      {toast && <div style={toastStyle}>{toast}</div>}

      {ended && (
        <div style={overlayStyle}>
          <div style={{ fontSize: 24, fontWeight: 600 }}>
            {ended.winner === 'prankster' ? '捣蛋学生获胜' : '老师获胜'}
          </div>
          <div>{ended.reason}</div>
          <div>
            {'捣蛋分 ' + ended.score + ' / ' + ended.targetScore +
              ' · 用时 ' + ended.durationSec.toFixed(0) + 's' +
              ' · 被抓 ' + ended.caughtCount + ' 次'}
          </div>
          <button type="button" onClick={restart} style={primaryButtonStyle(true)}>
            再来一局
          </button>
        </div>
      )}

      {!ended && mode === 'idle' && (
        <div style={overlayStyle}>
          <div style={{ fontSize: 22, fontWeight: 600 }}>我带过的最差一届 · Slice 1</div>
          <div style={{ fontSize: 13, opacity: 0.85 }}>
            {'目标：下课前攒够 ' + hud.targetScore + ' 捣蛋分。端坐时按住 E 偷吃，别让老师看见你的手。'}
          </div>
          <button
            type="button"
            disabled={!canResume}
            onClick={() => inputRef.current?.requestLock()}
            style={primaryButtonStyle(canResume)}
          >
            {canResume ? '点击进入教室' : '请稍候…'}
          </button>
          <button type="button" onClick={enterFallback} style={secondaryButtonStyle}>
            不锁定鼠标进入（按住左键拖动转视角）
          </button>
          <div style={{ opacity: 0.85, fontSize: 13 }}>
            WASD 移动 · F 落座/起身 · C 匍匐/起身 · Q 微探头 · E 偷吃/开溜 · 右键记笔记 · ESC 暂停
          </div>
        </div>
      )}

      {!ended && mode === 'fallback' && (
        <div
          style={{
            position: 'fixed',
            bottom: 96,
            left: 12,
            padding: '6px 12px',
            background: 'rgba(0,0,0,0.6)',
            color: '#fff',
            font: '12px/1.5 system-ui, sans-serif',
            borderRadius: 6,
            pointerEvents: 'none',
          }}
        >
          降级模式：按住左键拖动转视角 · ESC 暂停
        </div>
      )}
    </>
  );
}
