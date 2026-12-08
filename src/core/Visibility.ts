import { HEIGHTS } from '../data/maps';
import type { StudentPosture } from '../types/game';

/**
 * 各姿态的可见性采样点高度（相对脚底）。
 * 这是感知层唯一允许从姿态推导的信息——它是公开几何，不是状态作弊。
 */
export const SAMPLE_HEIGHTS = {
  seated: [HEIGHTS.seatedHead, HEIGHTS.seatedHand],
  standing: [HEIGHTS.standingEye, 1.0],
  crawling: [HEIGHTS.crawlingTop, HEIGHTS.crawlingEye],
  /** 匍匐微探头：头顶抬到 0.80m，高于桌底净空 0.62m，会被射线打到 */
  crawlingPeek: [HEIGHTS.crawlingTop + HEIGHTS.peekOffset, HEIGHTS.crawlingEye],
} as const;

export function sampleHeightsFor(posture: StudentPosture, isPeeking: boolean): readonly number[] {
  if (posture === 'crawling') return isPeeking ? SAMPLE_HEIGHTS.crawlingPeek : SAMPLE_HEIGHTS.crawling;
  if (posture === 'seated' || posture === 'detention') return SAMPLE_HEIGHTS.seated;
  return SAMPLE_HEIGHTS.standing;
}

/** 可疑度增速的距离衰减（v2.1 C13）：13m 视距在教室里形同虚设，必须显式衰减。 */
export function distanceFactor(dist: number): number {
  if (dist < 5) return 1.0;
  if (dist < 9) return 0.6;
  if (dist < 13) return 0.3;
  return 0;
}
