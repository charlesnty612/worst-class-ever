import { create } from 'zustand';
import type { ItemId, StudentPosture } from '../types/game';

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

export interface HudState {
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
  teammates: TeammateHud[];
  fps: number;
  x: number;
  z: number;
}

export const INITIAL_HUD: HudState = {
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
  teammates: [],
  fps: 0,
  x: 0,
  z: 0,
};

/** HUD 走 zustand：仿真循环 15Hz 写 store，React 只重绘变化的组件。 */
export const useHud = create<HudState>(() => INITIAL_HUD);
