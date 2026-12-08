import { useEffect, useRef, useState } from 'react';
import { buildDesks } from './data/maps';
import { GameEngine } from './core/GameEngine';
import { InputController } from './renderer/InputController';
import { SceneRenderer } from './renderer/SceneRenderer';

interface HudState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  posture: 'walking' | 'crawling';
  eye: number;
  standOk: boolean;
  crawlOk: boolean;
  fps: number;
}

type PlayMode = 'idle' | 'locked' | 'fallback';

const INITIAL_HUD: HudState = {
  x: 0,
  y: 0,
  z: 0,
  yaw: Math.PI,
  pitch: 0,
  posture: 'walking',
  eye: 1.55,
  standOk: true,
  crawlOk: true,
  fps: 0,
};

const panelStyle: React.CSSProperties = {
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

const overlayStyle: React.CSSProperties = {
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

const primaryButtonStyle = (enabled: boolean): React.CSSProperties => ({
  padding: '10px 22px',
  fontSize: 16,
  borderRadius: 6,
  border: 'none',
  cursor: enabled ? 'pointer' : 'not-allowed',
  background: enabled ? '#4c8bf5' : '#555',
  color: '#fff',
});

const secondaryButtonStyle: React.CSSProperties = {
  padding: '8px 16px',
  fontSize: 13,
  borderRadius: 6,
  border: '1px solid #888',
  cursor: 'pointer',
  background: 'transparent',
  color: '#ddd',
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const [mode, setMode] = useState<PlayMode>('idle');
  const [canResume, setCanResume] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState>(INITIAL_HUD);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new GameEngine();
    const renderer = new SceneRenderer(canvas, engine.colliders, buildDesks());
    const input = new InputController(canvas);
    inputRef.current = input;
    input.onToggleCrawl = () => engine.queueCrawlToggle();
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

    const loop = (now: number): void => {
      const dt = (now - last) / 1000;
      last = now;

      if (input.active) {
        engine.advance(dt, input.snapshot());
        if (engine.drainEvents().standUpDenied) {
          setToast('桌底无法站立');
          window.clearTimeout(toastTimer);
          toastTimer = window.setTimeout(() => setToast(null), 1200);
        }
      }

      const p = engine.player;
      renderer.render(p, engine.eyeHeight());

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
          x: p.position.x,
          y: p.position.y,
          z: p.position.z,
          yaw: p.yaw,
          pitch: p.pitch,
          posture: p.posture,
          eye: engine.eyeHeight(),
          standOk: engine.nav.isPointWalkable(p.position.x, p.position.z, 'standing'),
          crawlOk: engine.nav.isPointWalkable(p.position.x, p.position.z, 'crawling'),
          fps: fpsValue,
        });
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

  return (
    <>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100vw', height: '100vh' }} />
      <div style={panelStyle}>
        <div>{'位置 x=' + hud.x.toFixed(2) + ' y=' + hud.y.toFixed(2) + ' z=' + hud.z.toFixed(2)}</div>
        <div>{'姿态 ' + (hud.posture === 'crawling' ? '匍匐' : '站立') + ' · 眼高 ' + hud.eye.toFixed(2) + 'm'}</div>
        <div>{'网格 站立' + (hud.standOk ? '✓' : '✗') + ' 匍匐' + (hud.crawlOk ? '✓' : '✗')}</div>
        <div>{'视角 yaw=' + hud.yaw.toFixed(2) + ' pitch=' + hud.pitch.toFixed(2)}</div>
        <div>{'FPS ' + hud.fps.toFixed(0)}</div>
      </div>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 96,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 16px',
            background: 'rgba(180,40,40,0.9)',
            color: '#fff',
            borderRadius: 6,
            font: '14px/1.4 system-ui, sans-serif',
          }}
        >
          {toast}
        </div>
      )}
      {mode === 'idle' && (
        <div style={overlayStyle}>
          <div style={{ fontSize: 22, fontWeight: 600 }}>我带过的最差一届 · Slice 0 白盒</div>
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
            WASD 移动 · C 匍匐/起身 · Q 微探头 · ESC 暂停
          </div>
        </div>
      )}
      {mode === 'fallback' && (
        <div
          style={{
            position: 'fixed',
            bottom: 12,
            left: '50%',
            transform: 'translateX(-50%)',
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
