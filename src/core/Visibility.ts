import { HEIGHTS } from '../data/maps';
import { STUDENT } from '../data/teachers';
import { isPointVisible } from './Physics3D';
import type { ColliderBox, SmokeZone, StudentEntity, Vec3, VisibilitySample, VisibilityTarget } from '../types/game';

/**
 * 从学生**身体姿势**构造可见性采样点。
 * 只读 posture / position / handRaised / isPeeking —— 这些都是可被观察的几何事实。
 * **不读** activeTaskId / isPlayer / suspicionLevel：感知层拿不到「是否在作案」这个状态。
 */
export function buildVisibilityTarget(s: StudentEntity): VisibilityTarget {
  const p = s.position;
  const at = (y: number): Vec3 => ({ x: p.x, y: p.y + y, z: p.z });

  switch (s.posture) {
    case 'seated':
      return {
        posture: 'seated',
        samples: [
          { part: 'head', point: at(HEIGHTS.seatedHead) },
          { part: 'hand', point: at(s.handRaised ? STUDENT.handRaisedY : STUDENT.handIdleY) },
        ],
      };
    case 'crawling':
      return {
        posture: 'crawling',
        samples: [
          {
            part: 'head',
            // 桌底偷玩手机时低头：头顶从 0.50m 降到 0.45m，是可观察的几何事实
            point: at(
              s.isPeeking
                ? HEIGHTS.crawlingTop + HEIGHTS.peekOffset
                : s.headLowered
                  ? STUDENT.headLoweredY
                  : HEIGHTS.crawlingTop,
            ),
          },
          { part: 'body', point: at(HEIGHTS.crawlingEye) },
        ],
      };
    case 'stunned':
    case 'walking':
    case 'escort':
    case 'detention':
      return {
        posture: s.posture,
        samples: [
          { part: 'head', point: at(HEIGHTS.standingEye) },
          { part: 'body', point: at(1.0) },
        ],
      };
    case 'expelled':
      return { posture: 'expelled', samples: [] };
  }
}

/** 采样点中有多少个对 eye 可见（不考虑视锥，视锥由调用方判断）。 */
export function countVisibleSamples(
  eye: Vec3,
  samples: readonly VisibilitySample[],
  maxDist: number,
  colliders: readonly ColliderBox[],
  smokes: readonly SmokeZone[] = [],
): number {
  let n = 0;
  for (const s of samples) {
    if (isPointVisible(eye, s.point, maxDist, colliders, smokes)) n++;
  }
  return n;
}

/** 可疑度增速的距离衰减（v2.1 C13）：13m 视距在教室里形同虚设，必须显式衰减。 */
export function distanceFactor(dist: number): number {
  if (dist < 5) return 1.0;
  if (dist < 9) return 0.6;
  if (dist < 13) return 0.3;
  return 0;
}
