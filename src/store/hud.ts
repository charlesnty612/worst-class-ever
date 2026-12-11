import { create } from 'zustand';
import type { DifficultyLevel, ItemId, StudentPosture, TeacherItemId } from '../types/game';

export interface TeammateHud {
  id: string;
  name: string;
  posture: StudentPosture;
  isActive: boolean;
  /** Tab 能不能切过去（自由状态且不是自己） */
  canSwitch: boolean;
  caughtCount: number;
}

export interface ItemHud {
  id: ItemId;
  name: string;
  left: number;
}

export interface TeacherItemHud {
  id: TeacherItemId;
  name: string;
  /** 剩余冷却秒数；0 = 可用 */
  cooldown: number;
}

/** 特殊任务（纸条 / 粉笔盒调包 / 偷午饭）的当前提示。 */
export interface SpecialTaskHud {
  name: string;
  progress: number;
  hint: string;
}

export interface FlaggedSeatHud {
  /** 展示用座位号（1 起）。老师只能看到座位号，不能看到捣蛋学生姓名。 */
  seatNo: number;
  suspicion: number;
}

export interface HudState {
  role: 'teacher' | 'prankster';
  timeRemaining: number;
  score: number;
  targetScore: number;
  taskName: string;
  taskProgress: number;
  suspicion: number;
  teacherStamina: number;
  posture: StudentPosture;
  detentionTimer: number;
  escapeProgress: number;
  rescueProgress: number;
  escapeWindow: boolean;
  teacherWriting: boolean;
  caughtCount: number;
  activeName: string;
  items: ItemHud[];
  /** 捣蛋音乐是否在播放（学生模式开局 100 秒后） */
  musicActive: boolean;
  /** 老师道具槽（1 / 2 键） */
  teacherItems: TeacherItemHud[];
  /** 雷达高亮剩余秒数 */
  radarTimer: number;
  specialTask: SpecialTaskHud | null;
  /** S2 豆姐哄人状态（仅豆包承载者非空；老师模式恒 null，不泄露学生冷却） */
  skinAbility: { cooldown: number; hasTarget: boolean } | null;
  difficulty: DifficultyLevel;
  teammates: TeammateHud[];
  /** 距板书硬约束超时的剩余秒数 */
  boardDutyRemaining: number;
  boardWriteProgress: number;
  boardOverdue: boolean;
  lectureProgress: number;
  chalkCooldown: number;
  eraserCooldown: number;
  misjudgeStun: number;
  blindTimer: number;
  flagged: FlaggedSeatHud[];
  fps: number;
  x: number;
  z: number;
}

export const INITIAL_HUD: HudState = {
  role: 'prankster',
  timeRemaining: 240,
  score: 0,
  targetScore: 6500,
  taskName: '—',
  taskProgress: 0,
  suspicion: 0,
  teacherStamina: 100,
  posture: 'seated',
  detentionTimer: 0,
  escapeProgress: 0,
  rescueProgress: 0,
  escapeWindow: false,
  teacherWriting: false,
  caughtCount: 0,
  activeName: '你',
  items: [],
  teacherItems: [],
  musicActive: false,
  radarTimer: 0,
  specialTask: null,
  skinAbility: null,
  difficulty: 'homeroom',
  teammates: [],
  boardDutyRemaining: 35,
  boardWriteProgress: 0,
  boardOverdue: false,
  lectureProgress: 0,
  chalkCooldown: 0,
  eraserCooldown: 0,
  misjudgeStun: 0,
  blindTimer: 0,
  flagged: [],
  fps: 0,
  x: 0,
  z: 0,
};

/** HUD 走 zustand：仿真循环 15Hz 写 store，React 只重绘变化的组件。 */
export const useHud = create<HudState>(() => INITIAL_HUD);
