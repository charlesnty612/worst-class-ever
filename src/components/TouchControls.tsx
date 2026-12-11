import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHud } from '../store/hud';
import { stickVector } from '../renderer/touch';
import type { InputController } from '../renderer/InputController';
import type { ItemId } from '../types/game';

/** 触屏道具按钮的短名：48px 宽放不下 6 个字的全名（仅表现层，不动道具数据） */
const ITEM_SHORT: Partial<Record<ItemId, string>> = {
  paper_plane: '纸飞机',
  smoke_grenade: '烟雾弹',
  flashbang: '闪光弹',
  invisible_spray: '喷雾',
  sleep_dart: '麻醉针',
  pliers: '钳子',
};

/**
 * 触屏控件（D54）：左下摇杆 + 全屏拖动区转视角 + 右下按键簇。
 * 只写 InputController 的同一份状态，不碰引擎语义；键位与桌面版一一对应。
 */
interface TouchControlsProps {
  input: InputController;
  onPause: () => void;
}

/** 摇杆头最大位移（px），等于底座半径减摇杆头半径 */
const STICK_RADIUS = 44;

interface TouchButtonProps {
  label: string;
  hint?: string;
  onDown?: () => void;
  onUp?: () => void;
  disabled?: boolean;
  className?: string;
  /** 小字模式：道具按钮用，避免长名折行 */
  small?: boolean;
}

function TouchButton({ label, hint, onDown, onUp, disabled, className, small }: TouchButtonProps) {
  return (
    <button
      type='button'
      disabled={disabled}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 合成事件没有可捕获的指针，忽略 */
        }
        onDown?.();
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        onUp?.();
      }}
      onPointerCancel={() => onUp?.()}
      onContextMenu={(e) => e.preventDefault()}
      className={
        'touch-none flex select-none flex-col items-center justify-center rounded-xl border border-white/35 bg-black/50 text-white active:bg-white/25 disabled:opacity-35 ' +
        (className ?? 'h-[46px] w-[76px]')
      }
    >
      <span className={(small ? 'text-[11px]' : 'text-[15px]') + ' leading-none font-semibold'}>{label}</span>
      {hint && <span className='mt-1 text-[10px] leading-none opacity-80'>{hint}</span>}
    </button>
  );
}

function Stick({ input }: { input: InputController }) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const st = useRef({ id: -1, cx: 0, cy: 0 });

  useEffect(() => {
    return () => {
      input.setTouchMove(0, 0);
    };
  }, [input]);

  const setKnob = (x: number, y: number): void => {
    const k = knobRef.current;
    if (k) k.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
  };

  const end = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.pointerId !== st.current.id) return;
    st.current.id = -1;
    setKnob(0, 0);
    input.setTouchMove(0, 0);
  };

  return (
    <div
      ref={baseRef}
      className='touch-none fixed bottom-5 left-5 h-36 w-36 rounded-full border-2 border-white/30 bg-black/30'
      onPointerDown={(e) => {
        if (st.current.id !== -1) return;
        const el = baseRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        st.current = { id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 合成事件没有可捕获的指针，忽略 */
        }
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== st.current.id) return;
        const dx = e.clientX - st.current.cx;
        const dy = e.clientY - st.current.cy;
        const len = Math.hypot(dx, dy);
        const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
        setKnob(dx * k, dy * k);
        const v = stickVector(dx, dy, STICK_RADIUS);
        input.setTouchMove(v.x, v.y);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div
        ref={knobRef}
        className='pointer-events-none absolute top-1/2 left-1/2 -mt-7 -ml-7 h-14 w-14 rounded-full border border-white/60 bg-white/35'
      />
    </div>
  );
}

/** 全屏拖动区：拖动转视角；没拖动过的轻点算一次投掷（与降级模式左键一致）。 */
function LookArea({ input }: { input: InputController }) {
  const st = useRef({ id: -1, x: 0, y: 0 });
  return (
    <div
      className='touch-none fixed inset-0'
      onPointerDown={(e) => {
        if (st.current.id !== -1) return;
        st.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 合成事件没有可捕获的指针，忽略 */
        }
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== st.current.id) return;
        const dx = e.clientX - st.current.x;
        const dy = e.clientY - st.current.y;
        st.current.x = e.clientX;
        st.current.y = e.clientY;
        input.applyTouchDrag(dx, dy);
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== st.current.id) return;
        st.current.id = -1;
        input.endTouchDrag(true);
      }}
      onPointerCancel={(e) => {
        if (e.pointerId !== st.current.id) return;
        st.current.id = -1;
        input.endTouchDrag(false);
      }}
    />
  );
}

export function TouchControls({ input, onPause }: TouchControlsProps) {
  const hud = useHud(
    useShallow((s) => ({
      role: s.role,
      items: s.items,
      teacherItems: s.teacherItems,
      posture: s.posture,
      skinAbility: s.skinAbility,
    })),
  );
  const teacher = hud.role === 'teacher';

  return (
    <>
      <LookArea input={input} />
      <Stick input={input} />

      <button
        type='button'
        onClick={onPause}
        onContextMenu={(e) => e.preventDefault()}
        className='touch-none fixed top-3 right-3 flex h-11 w-11 select-none items-center justify-center rounded-full border border-white/35 bg-black/50 text-[13px] text-white active:bg-white/25'
      >
        暂停
      </button>

      {teacher ? (
        <div className='fixed right-3 bottom-5 grid grid-cols-2 gap-2'>
          <TouchButton label='粉笔' hint='投掷' onDown={() => input.pressTouch('chalk')} />
          <TouchButton label='板擦' hint='投掷' onDown={() => input.pressTouch('eraser')} />
          <TouchButton
            label='E'
            hint='逮捕'
            onDown={() => input.setTouchHold('KeyE', true)}
            onUp={() => input.setTouchHold('KeyE', false)}
          />
          <TouchButton
            label='R'
            hint='按住板书'
            onDown={() => input.setTouchHold('KeyR', true)}
            onUp={() => input.setTouchHold('KeyR', false)}
          />
          <TouchButton
            label='冲刺'
            hint='按住'
            onDown={() => input.setTouchHold('ShiftLeft', true)}
            onUp={() => input.setTouchHold('ShiftLeft', false)}
          />
          {hud.teacherItems.slice(0, 2).map((it, i) => (
            <TouchButton
              key={it.id}
              label={String(i + 1)}
              hint={it.cooldown <= 0 ? it.name : it.cooldown.toFixed(0) + 's'}
              disabled={it.cooldown > 0}
              onDown={() => input.pressTouch({ itemSlot: i })}
            />
          ))}
        </div>
      ) : (
        <>
          {/* 道具条与按键簇同列右对齐：竖屏 3+2 两行、横屏一行（.item-bar 见 index.css），
              都不与左侧摇杆重叠 */}
          <div className='fixed right-3 bottom-5 flex flex-col items-end gap-2'>
            <div className='item-bar'>
              {hud.items.map((it, i) => (
                <TouchButton
                  key={it.id}
                  label={ITEM_SHORT[it.id] ?? it.name}
                  hint={Number.isFinite(it.left) ? '×' + it.left : '∞'}
                  disabled={it.left <= 0}
                  className='h-12 w-12'
                  small
                  onDown={() => input.pressTouch({ itemSlot: i })}
                />
              ))}
            </div>
            <div className='grid grid-cols-2 gap-2'>
            <TouchButton
              label='E'
              hint={hud.posture === 'detention' ? '按住开溜' : '按住偷吃/救人'}
              onDown={() => input.setTouchHold('KeyE', true)}
              onUp={() => input.setTouchHold('KeyE', false)}
            />
            <TouchButton
              label='F'
              hint={hud.posture === 'seated' ? '起身' : '落座'}
              onDown={() => input.pressTouch('KeyF')}
            />
            <TouchButton
              label='C'
              hint={hud.posture === 'crawling' ? '起身' : '匍匐'}
              onDown={() => input.pressTouch('KeyC')}
            />
            <TouchButton
              label='Q'
              hint='按住探头'
              onDown={() => input.setTouchHold('KeyQ', true)}
              onUp={() => input.setTouchHold('KeyQ', false)}
            />
            <TouchButton
              label='笔记'
              hint='按住'
              onDown={() => input.setTouchNote(true)}
              onUp={() => input.setTouchNote(false)}
            />
            <TouchButton label='G' hint='写/传纸条' onDown={() => input.pressTouch('KeyG')} />
            {hud.skinAbility && (
              <TouchButton
                label='哄人'
                hint={hud.skinAbility.cooldown > 0 ? hud.skinAbility.cooldown.toFixed(0) + 's' : hud.skinAbility.hasTarget ? '+5s' : '无罚站'}
                disabled={hud.skinAbility.cooldown > 0 || !hud.skinAbility.hasTarget}
                onDown={() => input.pressTouch('KeyX')}
              />
            )}
            <TouchButton label='切人' hint='Tab' onDown={() => input.pressTouch('Tab')} />
            <TouchButton
              label='空格'
              hint='按住反省'
              onDown={() => input.setTouchHold('Space', true)}
              onUp={() => input.setTouchHold('Space', false)}
            />
            </div>
          </div>
        </>
      )}
    </>
  );
}
