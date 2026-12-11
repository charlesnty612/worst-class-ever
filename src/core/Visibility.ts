import { HEIGHTS } from '../data/maps';
import { STUDENT, SUSPICION } from '../data/teachers';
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

/** 观察者（老师 / 监控）的水平视锥是否罩住 point。视锥只看 XZ 投影，不看俯仰。 */
export function inCone(eye: Vec3, yaw: number, fovDeg: number, point: Vec3): boolean {
  const dx = point.x - eye.x;
  const dz = point.z - eye.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return true;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  return (dx * fx + dz * fz) / d >= Math.cos((fovDeg * Math.PI) / 360);
}

/**
 * 可疑度增速（每秒）。**AI 老师与 CCTV 共用这一份**，避免两套感知规则漂移。
 *
 * 感知公平性：只读位置 / 姿态 / `handRaised` / `isPeeking` / `isPretendingNote` 这些
 * 可被观察的几何事实；**不读** `activeTaskId` / `isPlayer` / `suspicionLevel`。
 */
export function suspicionRate(
  s: StudentEntity,
  eye: Vec3,
  yaw: number,
  fovDeg: number,
  visionRange: number,
  colliders: readonly ColliderBox[],
  smokes: readonly SmokeZone[],
  /**
   * 匍匐怀疑倍率（S1 奶娃桌底工 ×0.75）。这是调用方按已选皮肤解析出的**数值参数**，
   * 不是身份字段：函数内部不读 isPlayer / activeTaskId / suspicionLevel（白名单不变），
   * 缺省 1 = classic 经典路径。【合规记录 2026-12-11】设计文档 4.2 原写「仅该皮肤且
   * isPlayer 时」——那会逼感知层读 isPlayer，与白名单测试冲突，故改为引擎侧解析后传入。
   */
  crawlingMult = 1,
): number {
  // 隐身喷雾：老师与监控都看不见（声波照常，所以听觉仍是威胁）
  if (s.invisibleTimer > 0) return 0;

  const target = buildVisibilityTarget(s);
  const dist = Math.hypot(s.position.x - eye.x, s.position.z - eye.z);
  const df = distanceFactor(dist);

  if (target.posture === 'seated') {
    // 端坐时看见头不算异常；手放桌面（0.85m）从侧面/背后看得见也是正常上课姿势。
    // 只有**手抬到嘴边**（>0.95m）且被看见才算异常。
    // 性能：手没抬起来时结果必然为 0（无论射线如何），所以 24 名 NPC 与所有未作案的
    // 端坐学生直接跳过射线——只跳射线，调用方的怀疑度衰减与目标统计照常走。
    const hand = s.handRaised ? target.samples.find((x) => x.part === 'hand') : undefined;
    const handRaised = hand !== undefined && hand.point.y - s.position.y > STUDENT.handRaisedY - 0.05;
    if (hand && handRaised && df > 0 && inCone(eye, yaw, fovDeg, hand.point)) {
      if (isPointVisible(eye, hand.point, visionRange, colliders, smokes)) {
        return SUSPICION.seatedHandPerSec * df * (s.isPretendingNote ? 0.5 : 1);
      }
    }
    return 0;
  }

  if (target.samples.length === 0 || df <= 0) return 0;
  let seen = 0;
  for (const smp of target.samples) {
    if (!inCone(eye, yaw, fovDeg, smp.point)) continue;
    if (isPointVisible(eye, smp.point, visionRange, colliders, smokes)) seen++;
  }
  const frac = seen / target.samples.length;
  const base = target.posture === 'walking' ? SUSPICION.walkingPerSec : SUSPICION.crawlingPerSec;
  const mult = target.posture === 'crawling' ? crawlingMult : 1;
  return base * frac * df * mult;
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
