/**
 * 触屏摇杆 → 归一化方向（D54）。纯函数，无 DOM 依赖，便于单测。
 *
 * 注意：GameEngine 对移动向量做归一化（`mx /= len`），所以摇杆**不提供模拟速度**，
 * 只决定「往哪走 / 是否走」——与键鼠的 -1/0/1 等价。死区只用来滤掉手指静止时的抖动。
 */
export interface StickVector {
  /** 右为正，对应 InputSnapshot.strafe */
  x: number;
  /** 前为正，对应 InputSnapshot.forward（屏幕 y 向下为正，故取反） */
  y: number;
}

/** 死区占摇杆半径的比例：手指不离开底座中心也能稳住方向 */
export const STICK_DEADZONE = 0.18;

export function stickVector(dx: number, dy: number, radius: number): StickVector {
  if (!(radius > 0)) return { x: 0, y: 0 };
  const len = Math.hypot(dx, dy);
  if (len <= 1e-6) return { x: 0, y: 0 };
  const dist = Math.min(len, radius) / radius;
  if (dist <= STICK_DEADZONE) return { x: 0, y: 0 };
  // 死区外线性重映射到 (0, 1]，保证刚离开死区时不是突跳
  const mag = (dist - STICK_DEADZONE) / (1 - STICK_DEADZONE);
  return { x: (dx / len) * mag, y: (-dy / len) * mag };
}
