import { useEffect, useMemo, useRef, useState } from 'react';
import { buildColliders, buildDesks, SEAT_FACING_YAW } from './data/maps';
import { BOARD_DUTY, TEACHERS } from './data/teachers';
import { ITEMS, ITEM_EFFECT, ITEM_SLOTS, TEACHER_ITEMS, TEACHER_ITEM_SLOTS, itemName } from './data/items';
import { SPECIAL_TASKS, TASKS } from './data/tasks';
import { foodIndexFor, foodOf } from './data/foods';
import { randomMatchSeed, studentDisplayLabel } from './data/studentNames';
import {
  STUDENT_SKINS,
  TEACHER_SKINS,
  skinDisplayName,
  type SkinId,
} from './data/characters';
import { readStoredSkin, SKIN_STORAGE_KEYS, writeStoredSkin } from './data/characters';
import { AudioManager } from './audio/AudioManager';
import { GameEngine, isFreePosture } from './core/GameEngine';
import { isEscapeWindowOpen } from './core/DetentionSystem';
import { CctvSystem } from './core/CctvSystem';
import { InputController } from './renderer/InputController';
import { SceneRenderer } from './renderer/SceneRenderer';
import { getSkinPreviews } from './renderer/skinPreview';
import { HudOverlay, POSTURE_LABEL } from './components/HudOverlay';
import { TouchControls } from './components/TouchControls';
import { INITIAL_HUD, useHud, type HudState } from './store/hud';
import type { DifficultyLevel, EngineEvent, StudentPosture } from './types/game';

type PlayMode = 'idle' | 'locked' | 'fallback' | 'touch';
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
  musicBonus: number;
  clamps: number;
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
  /** 本局角色（仅玩家自己的皮肤显示名；classic 未选角时为空串不渲染） */
  skinName: string;
}

const DIFFICULTY_ORDER: readonly DifficultyLevel[] = ['intern', 'homeroom', 'dean'];

/** 成绩单用：任务 id → 中文名（普通任务与特殊任务共用一张表）。 */
function taskLabel(id: string): string {
  return TASKS[id]?.name ?? SPECIAL_TASKS[id as keyof typeof SPECIAL_TASKS]?.name ?? id;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const endedRef = useRef(false);
  const audioRef = useRef<AudioManager | null>(null);
  /**
   * 每人偷吃得手了几次（纯表现）：决定下一次吃哪种零食。
   * 不进引擎——引擎的偷吃任务数值（时长 / 分数 / 声波）一个都不动。
   */
  const eatCountRef = useRef(new Map<string, number>());
  /** 画布 effect 里创建的 renderer 句柄：选角时即时切老师 figure（不必等下一帧）。 */
  const rendererRef = useRef<SceneRenderer | null>(null);
  const [studentSkin, setStudentSkin] = useState<SkinId>(() => readStoredSkin(SKIN_STORAGE_KEYS.student));
  /** 菜单 3D 快照（批 3）：双阵营各生成一次后缓存；一张失败只让该卡回退文字，不阻塞菜单。 */
  const skinPreviews = useMemo(() => getSkinPreviews(), []);
  const [teacherSkin, setTeacherSkin] = useState<SkinId>(() => readStoredSkin(SKIN_STORAGE_KEYS.teacher));
  const [matchKey, setMatchKey] = useState(0);
  const [role, setRole] = useState<PlayerRole>('prankster');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('homeroom');
  const [mode, setMode] = useState<PlayMode>('idle');
  const [canResume, setCanResume] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [ended, setEnded] = useState<EndedState | null>(null);
  const targetScore = useHud((s) => s.targetScore);
  const hasMatchStarted = useHud((s) => s.timeRemaining < 239.9);
  /** 触屏设备（手机 / 平板）：没有 PointerLock，走触屏控件（D54）。 */
  const isTouch = useMemo(
    () =>
      typeof window !== 'undefined' &&
      (navigator.maxTouchPoints > 0 || 'ontouchstart' in window) &&
      window.matchMedia?.('(pointer: coarse)').matches === true,
    [],
  );

  // 每开一局换一台新引擎；渲染循环只认 engineRef，不用重建渲染器
  useEffect(() => {
    // nameSeed 每局新取：新局名字重新抽组合；玩法种子仍走默认，标定随机流不受影响。
    const engine = new GameEngine({
      playerRole: role,
      difficulty,
      nameSeed: randomMatchSeed(),
      studentSkin,
      teacherSkin,
    });
    engineRef.current = engine;
    endedRef.current = false;
    eatCountRef.current = new Map();
    inputRef.current?.resetView(role === 'teacher' ? Math.PI : SEAT_FACING_YAW);
    useHud.setState({
      ...INITIAL_HUD,
      role,
      difficulty,
      targetScore: engine.match.targetPrankScore,
    });
  }, [matchKey, role, difficulty, studentSkin, teacherSkin]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new SceneRenderer(canvas, buildColliders(), buildDesks());
    rendererRef.current = renderer;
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
      input.setTouchMode(false);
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
    // 移动渲染策略（D54）：触屏压 DPR 上限并关泛光，桌面端保持 2 / 开泛光；改完必须重算尺寸
    renderer.setQuality(isTouch ? 1.5 : 2, !isTouch);
    renderer.setCctvCompact(isTouch);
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
    let musicWasOn = false;
    let lastEngine: GameEngine | null = null;

    const showToast = (text: string): void => {
      setToast(text);
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => setToast(null), 1400);
    };

    // 显示名统一走 studentDisplayLabel：学生模式用实体名，老师模式只给座位号（不泄露身份）。
    // HUD、事件提示、结算名单必须共用这一规则，不许各显示面自己拼名字。
    const labelOf = (engine: GameEngine, id: string): string => {
      const s = engine.findStudent(id);
      if (!s) return '同学';
      return studentDisplayLabel(s, engine.match.playerRole);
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
          // 钳子不是投掷道具：夹没夹到人由 student_clamped / pliers_miss 提示
          if (ev.item === 'pliers') return null;
          return teacherMode ? null : '扔出 ' + itemName(ev.item);
        case 'item_empty':
          if (ev.item === 'pliers') return teacherMode ? null : '钳子还在老师办公室：去文件柜那儿拿';
          return teacherMode ? null : itemName(ev.item) + ' 用完了';
        case 'phone_ping':
          return null;
        case 'pliers_taken':
          return teacherMode ? null : '拿到钳子：次数无限，按 6 夹人';
        case 'student_clamped':
          return teacherMode
            ? '有同学被夹住了'
            : '夹住 ' + labelOf(engine, ev.targetId) + '：定身 ' + ITEM_EFFECT.pliersStunSec + ' 秒';
        case 'pliers_miss':
          return teacherMode ? null : '夹空了：附近没有同学';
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
        case 'skin_comfort':
          // 老师模式不提示：只给 seatNo，避免把「谁哄了谁」喂成身份信息（正经提示走学生显示）
          return teacherMode ? '有人哄了罚站的队友（+5 秒）' : '你哄了 ' + labelOf(engine, ev.targetId) + '：罚站 +5 秒，自己发出声响——老师可能循声找来';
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
        case 'phone_ping':
          // 桌底玩手机：发消息的提示音（老师模式不播学生作案声，避免泄露方位）
          if (!teacherMode) a.play('message', studentPos(ev.studentId), 0.7);
          break;
        case 'pliers_taken':
          if (!teacherMode) a.play('pickup', studentPos(ev.studentId));
          break;
        case 'student_clamped':
          a.play('clamp', studentPos(ev.targetId));
          break;
        default:
          break;
      }
    };

    const loop = (now: number): void => {
      const dt = (now - last) / 1000;
      last = now;

      const engine = engineRef.current;
      if (engine !== lastEngine) {
        lastEngine = engine;
        wasWriting = false;
      }
      if (engine) {
        if (input.active && engine.match.phase === 'playing') {
          engine.advance(dt, input.snapshot());
        }

        for (const ev of engine.drainEvents()) {
          if (ev.type === 'task_done' && ev.taskId === 'snack') {
            // 偷吃得手一次：下一次换一种零食（第一次永远是干脆面）
            eatCountRef.current.set(ev.studentId, (eatCountRef.current.get(ev.studentId) ?? 0) + 1);
          }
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

        // 捣蛋音乐：学生模式开局 100 秒后起播；暂停 / 结算 / 老师模式一律停播
        const musicWanted =
          input.active && engine.match.phase === 'playing' && engine.mischiefMusicActive;
        if (musicWanted && !musicWasOn) showToast('捣蛋音乐响起：每秒 +25 分');
        musicWasOn = musicWanted;
        if (musicWanted) audioRef.current?.startMusic();
        else audioRef.current?.stopMusic();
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
        // 批 3 老师外观同步：引擎是单一事实源（学生模式恒 classic，老师模式为玩家 teacherSkin）；setTeacherSkin 内部已做同值短路。
        renderer.setTeacherSkin(teacherMode ? (engine.teacherSkin ?? 'classic') : 'classic');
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
            // 批 2 物种标记：仅 stu_p0 本人带（引擎皮肤即外观皮肤，同源）；渲染层再按 disguise/isActive 关一次
            species: !teacherMode && st.id === 'stu_p0' ? engine.studentSkin : undefined,
            food: foodIndexFor(eatCountRef.current.get(st.id) ?? 0),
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
          input.setTouchMode(false);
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
            // 结算名单与局内显示同一规则：学生模式用名字，老师模式仍只看座位号。
            skinName: skinDisplayName(engine.match.playerRole, engine.match.playerRole === 'teacher' ? engine.teacherSkin : engine.studentSkin) ?? '',
            roster: engine.pranksters.map((p) => ({
              name: studentDisplayLabel(p, engine.match.playerRole),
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
            taskName: teacherMode
              ? '—'
              : engine.taskId === 'snack'
                ? '偷吃' + foodOf(eatCountRef.current.get(s.id) ?? 0).name
                : engine.taskName,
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
            musicActive: engine.mischiefMusicActive,
            teacherItems: teacherMode
              ? TEACHER_ITEM_SLOTS.map((id) => ({
                  id,
                  name: TEACHER_ITEMS[id].name,
                  cooldown: id === 'roll_call' ? engine.teacher.rollCallCooldown : engine.teacher.radarCooldown,
                }))
              : [],
            radarTimer: teacherMode ? engine.teacher.radarTimer : 0,
            specialTask: teacherMode ? null : engine.specialTask,
            skinAbility: teacherMode || !engine.skinAbility.available ? null : { cooldown: engine.skinAbility.cooldown, hasTarget: engine.skinAbility.hasTarget },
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
      rendererRef.current = null;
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

  /** 触屏进入：不需要 PointerLock，控件直接驱动同一份输入状态（D54）。 */
  const enterTouch = (): void => {
    resumeAudio();
    inputRef.current?.setTouchMode(true);
    setMode('touch');
  };

  /** 换难度会重建引擎（等于重开一局）。 */
  const selectDifficulty = (next: DifficultyLevel): void => {
    if (next === difficulty) return;
    setEnded(null);
    setDifficulty(next);
    setMode('idle');
    inputRef.current?.deactivateFallback();
    inputRef.current?.setTouchMode(false);
  };

  const selectRole = (next: PlayerRole): void => {
    if (next === role && !ended) return;
    setEnded(null);
    setRole(next);
    setMode('idle');
    inputRef.current?.deactivateFallback();
    inputRef.current?.setTouchMode(false);
    setMatchKey((k) => k + 1);
  };

  /** 改角 = 重建引擎新局（与切阵营/难度同路径）；选择立即写入 localStorage，双阵营分别记忆。 */
  const selectSkin = (next: SkinId): void => {
    if (role === 'teacher') {
      if (next === teacherSkin && !ended) return;
      setTeacherSkin(next);
      writeStoredSkin(SKIN_STORAGE_KEYS.teacher, next);
      rendererRef.current?.setTeacherSkin(next);
    } else {
      if (next === studentSkin && !ended) return;
      setStudentSkin(next);
      writeStoredSkin(SKIN_STORAGE_KEYS.student, next);
    }
    setEnded(null);
    setMode('idle');
    inputRef.current?.deactivateFallback();
    inputRef.current?.setTouchMode(false);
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

      <HudOverlay compact={mode === 'touch'} />

      {!ended && mode === 'touch' && inputRef.current && (
        <TouchControls
          input={inputRef.current}
          onPause={() => inputRef.current?.onPause?.()}
        />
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

            {ended.skinName && <div className='mt-1 text-[13px] opacity-85'>{'本局角色：' + ended.skinName}</div>}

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
                {ended.stats.musicBonus > 0 && (
                  <tr>
                    <td className='py-0.5'>捣蛋音乐加成</td>
                    <td className='py-0.5 text-right'>—</td>
                    <td className='py-0.5 text-right'>{ended.stats.musicBonus}</td>
                  </tr>
                )}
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
        <div className='fixed inset-0 flex flex-col items-center overflow-y-auto bg-black/60 px-4 py-6 text-[15px] text-white'>
          {/* my-auto：内容放得下就居中，放不下（横屏手机）能从顶部滚起，不会被裁掉 */}
          <div className='my-auto flex flex-col items-center gap-3'>
            <div className='text-xl font-semibold'>我带过的最差一届 · v1.0.1</div>
            <div className='max-w-xl text-center text-[13px] opacity-85'>
              {role === 'teacher'
                ? '目标：阻止 4 名 AI 捣蛋学生在下课前拿到 ' + targetScore + ' 分。观察人群、监控可疑座位、避免误抓，并按时写板书恢复体力。'
                : '目标：下课前团队攒够 ' + targetScore + ' 捣蛋分。你是 4 名捣蛋学生之一，另外 3 名是 AI 队友——光靠他们不够，你必须自己出力。'}
            </div>
            <div className='flex flex-wrap justify-center gap-2'>
              {DIFFICULTY_ORDER.map((d) => (
                <button
                  key={d}
                  type='button'
                  onClick={() => selectDifficulty(d)}
                  className={'cursor-pointer rounded-md border px-3 text-[13px] ' + (isTouch ? 'py-3' : 'py-1.5') + ' ' + (difficulty === d ? 'border-emerald-300 bg-emerald-700 text-white' : 'border-neutral-500 bg-transparent text-neutral-200')}
                >
                  {TEACHERS[d].name}
                </button>
              ))}
            </div>
            <div className='flex flex-wrap justify-center gap-2'>
              <button
                type='button'
                onClick={() => selectRole('prankster')}
                className={'cursor-pointer rounded-md border px-4 text-[14px] ' + (isTouch ? 'py-3' : 'py-2') + ' ' + (role === 'prankster' ? 'border-sky-300 bg-sky-600 text-white' : 'border-neutral-500 bg-transparent text-neutral-200')}
              >
                扮演捣蛋学生
              </button>
              <button
                type='button'
                onClick={() => selectRole('teacher')}
                className={'cursor-pointer rounded-md border px-4 text-[14px] ' + (isTouch ? 'py-3' : 'py-2') + ' ' + (role === 'teacher' ? 'border-amber-300 bg-amber-700 text-white' : 'border-neutral-500 bg-transparent text-neutral-200')}
              >
                扮演严厉老师
              </button>
            </div>
            {/* 批 1 选角卡（文字卡降级；3D 快照预览批 3）。窄屏纵向堆叠可滚动、桌面三列；触控区 ≥48px */}
            <div className='w-full max-w-2xl'>
              <div className='mb-2 text-center text-[13px] font-semibold opacity-85'>
                {role === 'teacher' ? '选择老师角色' : '选择学生角色'}
              </div>
              <div className='grid grid-cols-1 gap-2 sm:grid-cols-3'>
                {(role === 'teacher' ? TEACHER_SKINS : STUDENT_SKINS).map((def) => {
                  const selected = role === 'teacher' ? def.id === teacherSkin : def.id === studentSkin;
                  return (
                    <button
                      key={def.id}
                      type='button'
                      aria-pressed={selected}
                      onClick={() => selectSkin(def.id)}
                      className={
                        'cursor-pointer rounded-md border px-3 py-3 text-left text-white transition-colors ' +
                        (isTouch ? 'min-h-[48px] ' : '') +
                        (selected
                          ? role === 'teacher'
                            ? 'border-amber-300 bg-amber-700/70'
                            : 'border-sky-300 bg-sky-700/70'
                          : 'border-neutral-500 bg-black/40 hover:border-neutral-300')
                      }
                    >
                      {(() => {
                        const src = role === 'teacher' ? skinPreviews.teacher[def.id] : skinPreviews.student[def.id];
                        return src ? (
                          <img
                            src={src}
                            alt={def.displayName + ' 预览'}
                            className='mb-2 h-28 w-full rounded-md object-contain'
                            draggable={false}
                          />
                        ) : null;
                      })()}
                      <div className='text-[15px] font-semibold'>
                        {def.displayName}
                        {selected && <span className='ml-2 text-[12px] text-emerald-300'>● 当前</span>}
                      </div>
                      <div className='mt-1 text-[12px] opacity-85'>{def.intro}</div>
                      <div className='mt-2 text-[12px]'>
                        <span className='font-semibold text-amber-200'>{'特有 · ' + def.ability.name}</span>
                      </div>
                      <div className='mt-0.5 text-[12px] opacity-85'>{def.ability.hint}</div>
                    </button>
                  );
                })}
              </div>
              <div className='mt-2 text-center text-[12px] opacity-70'>通用本事全员相同，特有能力看本事卡。</div>
              <div className='mt-1 text-center text-[12px] text-sky-200/90'>
                {role === 'teacher'
                  ? teacherSkin === 'baby'
                    ? '本局特有：冲刺更快、更省体力。'
                    : teacherSkin === 'doubao'
                      ? '本局特有：加码点名 3 人（冷却 25s，额外 -15 体力）。'
                      : '本局特有：板书记得快、回体力多，走路却更慢。'
                  : studentSkin === 'baby'
                    ? '本局特有：桌底更快、玩手机更快，站立却更慢。'
                    : studentSkin === 'doubao'
                      ? '本局特有：按 X 给罚站队友 +5 秒（冷却 50s，自身发声）。'
                      : '本局特有：任务做得更快，但声音更大。'}
              </div>
            </div>
            {hasMatchStarted && (
              <div className='text-[12px] text-amber-300'>切换阵营、难度或角色会放弃当前对局并重新开课</div>
            )}
            {isTouch ? (
              <button
                type='button'
                onClick={enterTouch}
                className='cursor-pointer rounded-md border-none bg-sky-600 px-6 py-3 text-base text-white'
              >
                {role === 'teacher' ? '进入教室（老师 · 触屏）' : '进入教室（学生 · 触屏）'}
              </button>
            ) : (
              <>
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
              </>
            )}
            <div className='max-w-2xl text-center text-[13px] opacity-85'>
              {isTouch
                ? role === 'teacher'
                  ? '左下摇杆移动 · 右侧拖动转视角（轻点＝扔粉笔）· 右下：粉笔 / 板擦 / E 逮捕 / 按住 R 板书（须面向黑板）/ 冲刺 / 1 点名册 / 2 雷达 · 右上暂停' + (teacherSkin === 'doubao' ? ' · 豆包老师加码点名 3 人（25s）' : teacherSkin === 'fish' ? ' · 大肥鱼老师：板书更快、走路更慢' : ' · 奶娃老师：冲刺更快、更省体力')
                  : '左下摇杆移动 · 右侧拖动转视角 · 右下：按住 E 偷吃/开溜/救人 · F 落座/起身 · C 匍匐 · 按住 Q 探头 · 按住笔记 · G 纸条 · 切人 · 按住空格反省 · 摇杆上方 5 个道具 · 右上暂停' + (studentSkin === 'baby' ? ' · 奶娃桌底更快' : studentSkin === 'fish' ? ' · 大肥鱼任务更快但更响' : ' · 豆包点「哄人」给罚站队友 +5s')
                : role === 'teacher'
                  ? 'WASD 移动 · Shift 冲刺 · 左键粉笔 · 右键黑板擦 · E 逮捕被击晕者 · 面向黑板按住 R 板书 · 1 点名册 · 2 声源雷达 · ESC 暂停' + (teacherSkin === 'doubao' ? ' · 豆包老师加码点名 3 人（25s）' : teacherSkin === 'fish' ? ' · 大肥鱼板书 3.2s 一段' : ' · 奶娃老师冲刺更省体力')
                  : 'WASD 移动 · F 落座/起身 · C 匍匐/起身 · Q 微探头 · E 偷吃/开溜/拍肩救人 · 右键记笔记 · Tab 切人 · G 写/传纸条 · 1~5 道具 · ESC 暂停' + (studentSkin === 'baby' ? ' · 奶娃桌底更快' : studentSkin === 'fish' ? ' · 大肥鱼任务更快但更响' : ' · 豆包按 X 哄罚站队友 +5s')}
            </div>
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
