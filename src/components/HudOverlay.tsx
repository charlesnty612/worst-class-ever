import { useShallow } from 'zustand/react/shallow';
import { useHud } from '../store/hud';
import { MISCHIEF_MUSIC } from '../data/music';
import type { StudentPosture } from '../types/game';

export const POSTURE_LABEL: Record<StudentPosture, string> = {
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

function TopLeftHud() {
  const hud = useHud(
    useShallow((s) => ({
      timeRemaining: s.timeRemaining,
      score: s.score,
      targetScore: s.targetScore,
      role: s.role,
      musicActive: s.musicActive,
      lectureProgress: s.lectureProgress,
      activeName: s.activeName,
      posture: s.posture,
      caughtCount: s.caughtCount,
      fps: s.fps,
      x: s.x,
      z: s.z,
    })),
  );

  return (
    <div className={panel + ' top-3 left-3'}>
      <div>{'剩余 ' + hud.timeRemaining.toFixed(0) + 's'}</div>
      <div>{'捣蛋分 ' + hud.score + ' / ' + hud.targetScore}</div>
      {hud.musicActive && (
        <div className='text-pink-300'>{'捣蛋音乐播放中：每秒 +' + MISCHIEF_MUSIC.scorePerSec + ' 分'}</div>
      )}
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
  );
}

function TopRightHud() {
  const hud = useHud(
    useShallow((s) => ({
      role: s.role,
      flagged: s.flagged,
      teammates: s.teammates,
    })),
  );

  if (hud.role === 'teacher') {
    return (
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
    );
  }

  return (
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
  );
}

function TopCenterHud() {
  const hud = useHud(
    useShallow((s) => ({
      role: s.role,
      boardOverdue: s.boardOverdue,
      boardDutyRemaining: s.boardDutyRemaining,
      boardWriteProgress: s.boardWriteProgress,
      teacherWriting: s.teacherWriting,
      teacherStamina: s.teacherStamina,
      suspicion: s.suspicion,
    })),
  );

  return (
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
            {hud.teacherWriting ? '板书中：体力恢复，学生可能趁机开溜' : '每 35 秒写完一段板书 · 面向黑板按住 R'}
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
  );
}

function BottomHud() {
  const hud = useHud(
    useShallow((s) => ({
      role: s.role,
      chalkCooldown: s.chalkCooldown,
      eraserCooldown: s.eraserCooldown,
      teacherItems: s.teacherItems,
      radarTimer: s.radarTimer,
      taskName: s.taskName,
      taskProgress: s.taskProgress,
      specialTask: s.specialTask,
      skinAbility: s.skinAbility,
      items: s.items,
      posture: s.posture,
      detentionTimer: s.detentionTimer,
      escapeProgress: s.escapeProgress,
      escapeWindow: s.escapeWindow,
      rescueProgress: s.rescueProgress,
    })),
  );

  if (hud.role === 'teacher') {
    return (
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
    );
  }

  return (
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
            <span className='ml-1 opacity-70'>{Number.isFinite(it.left) ? '×' + it.left : '∞'}</span>
          </div>
        ))}
      </div>

      {hud.skinAbility && (
        <div className='mt-2 rounded border border-pink-300/40 bg-pink-500/10 px-2 py-1 text-[12px]'>
          <span className='text-pink-200'>豆姐哄人</span>
          <span className='ml-2 opacity-85'>
            {hud.skinAbility.cooldown > 0
              ? hud.skinAbility.cooldown.toFixed(0) + 's 后可用'
              : hud.skinAbility.hasTarget
                ? '按 X 给罚站队友 +5s（自身发声 70）'
                : '暂无罚站队友'}
          </span>
        </div>
      )}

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
  );
}

function TeacherOverlays({ compact = false }: { compact?: boolean }) {
  const hud = useHud(
    useShallow((s) => ({
      role: s.role,
      blindTimer: s.blindTimer,
      misjudgeStun: s.misjudgeStun,
    })),
  );

  return (
    <>
      {hud.role === 'teacher' && (
        <>
          <div className='pointer-events-none fixed top-1/2 left-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-center text-xl leading-5 text-white/85'>
            +
          </div>
          {/* 边框位置必须与 SceneRenderer.blitCctv 的 CCTV_COMPACT（176 宽 / 距顶 60 / 距右 12）一致 */}
          <div
            className={
              'pointer-events-none fixed border border-red-400/60 bg-transparent font-mono text-[11px] text-red-300 ' +
              (compact ? 'top-[60px] right-3 h-[99px] w-[176px]' : 'right-3 bottom-3 h-36 w-64')
            }
          >
            <div className='flex justify-between bg-black/45 px-1.5 py-0.5'>
              <span>REC ● CCTV</span>
              {!compact && <span>双探头 3.5s 轮巡 · 8 Hz</span>}
            </div>
            <div className='absolute right-1 bottom-1 opacity-70'>{compact ? '176 × 99' : '256 × 144'}</div>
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
    </>
  );
}

/**
 * 触屏紧凑版 HUD（D54）：四块面板合并成左上角一栏，把屏幕下方整片让给摇杆与按键。
 * 道具数量 / 冷却在触屏按钮上显示，这里不重复。
 */
function CompactHud() {
  const hud = useHud(
    useShallow((s) => ({
      role: s.role,
      timeRemaining: s.timeRemaining,
      score: s.score,
      targetScore: s.targetScore,
      taskName: s.taskName,
      taskProgress: s.taskProgress,
      suspicion: s.suspicion,
      teacherStamina: s.teacherStamina,
      posture: s.posture,
      detentionTimer: s.detentionTimer,
      escapeProgress: s.escapeProgress,
      escapeWindow: s.escapeWindow,
      teacherWriting: s.teacherWriting,
      caughtCount: s.caughtCount,
      activeName: s.activeName,
      specialTask: s.specialTask,
      skinAbility: s.skinAbility,
      teammates: s.teammates,
      boardDutyRemaining: s.boardDutyRemaining,
      boardWriteProgress: s.boardWriteProgress,
      boardOverdue: s.boardOverdue,
      chalkCooldown: s.chalkCooldown,
      eraserCooldown: s.eraserCooldown,
      flagged: s.flagged,
    })),
  );

  const teacher = hud.role === 'teacher';

  return (
    <div className='pointer-events-none fixed top-3 left-3 max-w-[58vw] rounded-md bg-black/55 px-2.5 py-1.5 font-mono text-[12px] leading-snug text-white'>
      <div>{'剩余 ' + hud.timeRemaining.toFixed(0) + 's · 捣蛋分 ' + hud.score + ' / ' + hud.targetScore}</div>

      {teacher ? (
        <>
          <div className={hud.boardOverdue ? 'text-red-300' : hud.boardDutyRemaining <= 8 ? 'text-amber-300' : ''}>
            {hud.boardOverdue ? '板书超时：回讲台按住 R' : '板书期限 ' + hud.boardDutyRemaining.toFixed(0) + 's'}
          </div>
          <div className='mt-1 h-2 w-full overflow-hidden rounded-full bg-white/20'>
            <div className='h-full bg-emerald-400' style={{ width: hud.boardWriteProgress * 100 + '%' }} />
          </div>
          <div>{'体力 ' + hud.teacherStamina.toFixed(0) + ' / 100'}</div>
          <div className='flex gap-3'>
            <span className={hud.chalkCooldown <= 0 ? 'text-emerald-300' : 'text-white/50'}>
              {'粉笔 ' + (hud.chalkCooldown <= 0 ? '就绪' : hud.chalkCooldown.toFixed(1) + 's')}
            </span>
            <span className={hud.eraserCooldown <= 0 ? 'text-emerald-300' : 'text-white/50'}>
              {'板擦 ' + (hud.eraserCooldown <= 0 ? '就绪' : hud.eraserCooldown.toFixed(1) + 's')}
            </span>
          </div>
          <div className='opacity-85'>
            {hud.flagged.length === 0
              ? 'CCTV 暂无异常'
              : '可疑 ' + hud.flagged.map((f) => f.seatNo + '号 ' + f.suspicion.toFixed(0) + '%').join(' · ')}
          </div>
        </>
      ) : (
        <>
          <div>{'当前 ' + hud.activeName + ' · ' + POSTURE_LABEL[hud.posture] + ' · 被抓 ' + hud.caughtCount}</div>
          <div>{'暴露度 ' + hud.suspicion.toFixed(0) + '% · 老师体力 ' + hud.teacherStamina.toFixed(0)}</div>
          <div className='relative mt-1 h-2 w-full overflow-hidden rounded-full bg-white/20'>
            <div
              className={'h-full ' + exposureColor(hud.suspicion)}
              style={{ width: Math.min(100, hud.suspicion) + '%' }}
            />
            <div className='absolute top-0 left-[60%] h-full w-0.5 bg-white/70' />
          </div>
          {hud.teacherWriting && <div className='text-emerald-300'>老师写板书中（安全窗口）</div>}
          <div>{hud.taskName + ' ' + hud.taskProgress.toFixed(0) + '%'}</div>
          {hud.specialTask && (
            <div className='text-amber-200'>
              {hud.specialTask.name + (hud.specialTask.progress > 0 ? ' ' + (hud.specialTask.progress * 100).toFixed(0) + '%' : '')}
            </div>
          )}
          {hud.posture === 'detention' && (
            <div className='text-amber-400'>
              {'罚站 ' + hud.detentionTimer.toFixed(0) + 's · ' + (hud.escapeWindow ? '按住 E 开溜' : '等老师写板书')}
            </div>
          )}
          <div className='opacity-85'>
            {hud.skinAbility && (
            <div className='text-pink-300'>
              {'豆姐哄人 ' + (hud.skinAbility.cooldown > 0 ? hud.skinAbility.cooldown.toFixed(0) + 's' : hud.skinAbility.hasTarget ? '可点「哄人」+5s' : '无罚站队友')}
            </div>
          )}
          <div className='opacity-85'>
            {hud.teammates.map((t) => t.name + (t.isActive ? '(你)' : '') + ' ' + POSTURE_LABEL[t.posture]).join(' · ')}
          </div>
          </div>
        </>
      )}
    </div>
  );
}

export function HudOverlay({ compact = false }: { compact?: boolean }) {
  return (
    <>
      {compact ? (
        <CompactHud />
      ) : (
        <>
          <TopLeftHud />
          <TopRightHud />
          <TopCenterHud />
          <BottomHud />
        </>
      )}
      <TeacherOverlays compact={compact} />
    </>
  );
}
