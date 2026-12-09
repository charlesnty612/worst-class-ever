import type { ColliderBox, SmokeZone, Vec3 } from '../types/game';

const EPS = 1e-6;

/** 碰撞盒与身体 [yMin, yMax] 是否有 Y 区间重叠。 */
export function overlapsY(c: ColliderBox, yMin: number, yMax: number): boolean {
  return c.max.y > yMin + EPS && c.min.y < yMax - EPS;
}

/** 圆形身体（XZ 投影）在指定 Y 区间内是否与任何碰撞盒相交。 */
export function bodyFitsAt(
  x: number,
  z: number,
  radius: number,
  yMin: number,
  yMax: number,
  colliders: readonly ColliderBox[],
): boolean {
  for (const c of colliders) {
    if (!overlapsY(c, yMin, yMax)) continue;
    const nx = Math.max(c.min.x, Math.min(x, c.max.x));
    const nz = Math.max(c.min.z, Math.min(z, c.max.z));
    const dx = x - nx;
    const dz = z - nz;
    if (dx * dx + dz * dz < radius * radius - EPS) return false;
  }
  return true;
}

/** 把圆形身体推出所有相交碰撞盒（原地迭代，不做位移）。 */
function resolveInPlace(p: Vec3, radius: number, yMin: number, yMax: number, colliders: readonly ColliderBox[]): void {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const c of colliders) {
      if (!overlapsY(c, yMin, yMax)) continue;
      const nx = Math.max(c.min.x, Math.min(p.x, c.max.x));
      const nz = Math.max(c.min.z, Math.min(p.z, c.max.z));
      let dx = p.x - nx;
      let dz = p.z - nz;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radius * radius - EPS) continue;

      if (distSq > EPS) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist + EPS;
        dx /= dist;
        dz /= dist;
        p.x += dx * push;
        p.z += dz * push;
      } else {
        // 圆心落在盒内：沿最小穿透轴推出
        const left = p.x - c.min.x;
        const right = c.max.x - p.x;
        const back = p.z - c.min.z;
        const front = c.max.z - p.z;
        const m = Math.min(left, right, back, front);
        if (m === left) p.x = c.min.x - radius - EPS;
        else if (m === right) p.x = c.max.x + radius + EPS;
        else if (m === back) p.z = c.min.z - radius - EPS;
        else p.z = c.max.z + radius + EPS;
      }
      moved = true;
    }
    if (!moved) break;
  }
}

const MAX_SUBSTEP = 0.05;

/**
 * 圆形身体在 XZ 平面移动，Y 区间由 posture 决定。
 * 返回移动后的新位置（不修改入参）。
 */
export function moveBody(
  pos: Vec3,
  radius: number,
  bodyHeight: number,
  dx: number,
  dz: number,
  colliders: readonly ColliderBox[],
): Vec3 {
  const p: Vec3 = { x: pos.x, y: pos.y, z: pos.z };
  const yMin = pos.y;
  const yMax = pos.y + bodyHeight;
  const dist = Math.max(Math.abs(dx), Math.abs(dz));
  const steps = Math.max(1, Math.ceil(dist / MAX_SUBSTEP));
  const sx = dx / steps;
  const sz = dz / steps;
  for (let i = 0; i < steps; i++) {
    p.x += sx;
    p.z += sz;
    resolveInPlace(p, radius, yMin, yMax, colliders);
  }
  return p;
}

/** 起立保护：站立身体在该点是否放得下。 */
export function canStandUp(
  pos: Vec3,
  standingRadius: number,
  standingHeight: number,
  colliders: readonly ColliderBox[],
): boolean {
  return bodyFitsAt(pos.x, pos.z, standingRadius, pos.y, pos.y + standingHeight, colliders);
}

/** Slab 法 Ray-AABB（三轴展开，零临时数组分配），返回命中距离；未命中返回 Infinity。 */
function rayAabb(origin: Vec3, dir: Vec3, maxDist: number, c: ColliderBox): number {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dir.x) < EPS) {
    if (origin.x < c.min.x || origin.x > c.max.x) return Infinity;
  } else {
    let t1 = (c.min.x - origin.x) / dir.x;
    let t2 = (c.max.x - origin.x) / dir.x;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return Infinity;
  }

  if (Math.abs(dir.y) < EPS) {
    if (origin.y < c.min.y || origin.y > c.max.y) return Infinity;
  } else {
    let t1 = (c.min.y - origin.y) / dir.y;
    let t2 = (c.max.y - origin.y) / dir.y;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return Infinity;
  }

  if (Math.abs(dir.z) < EPS) {
    if (origin.z < c.min.z || origin.z > c.max.z) return Infinity;
  } else {
    let t1 = (c.min.z - origin.z) / dir.z;
    let t2 = (c.max.z - origin.z) / dir.z;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return Infinity;
  }

  return tMin;
}

function raySphere(origin: Vec3, dir: Vec3, maxDist: number, s: SmokeZone): number {
  const ox = origin.x - s.position.x;
  const oy = origin.y - s.position.y;
  const oz = origin.z - s.position.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - s.radius * s.radius;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  const t = -b - sq;
  if (t >= 0 && t <= maxDist) return t;
  const t2 = -b + sq;
  if (t2 >= 0 && t2 <= maxDist) return 0; // 起点在球内
  return Infinity;
}

/**
 * 视线射线：返回最近阻断距离（Infinity = 无遮挡）。
 * 只考虑 blocksVision 的碰撞盒与烟雾球。
 */
export function raycast(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  colliders: readonly ColliderBox[],
  smokes: readonly SmokeZone[] = [],
): number {
  let best = Infinity;
  for (const c of colliders) {
    if (!c.blocksVision) continue;
    const t = rayAabb(origin, dir, maxDist, c);
    if (t < best) best = t;
  }
  for (const s of smokes) {
    const t = raySphere(origin, dir, maxDist, s);
    if (t < best) best = t;
  }
  return best;
}

/** 从 eye 看向 point 是否无遮挡（且在 maxDist 内）。 */
export function isPointVisible(
  eye: Vec3,
  point: Vec3,
  maxDist: number,
  colliders: readonly ColliderBox[],
  smokes: readonly SmokeZone[] = [],
): boolean {
  const dx = point.x - eye.x;
  const dy = point.y - eye.y;
  const dz = point.z - eye.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist > maxDist) return false;
  if (dist < EPS) return true;
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
  const hit = raycast(eye, dir, dist, colliders, smokes);
  return hit >= dist - 1e-4;
}

/**
 * 可见比例 = 可见采样点数 / 采样点总数。
 * 这是感知层唯一使用的可见性度量；采样点高度由姿态尺标决定。
 */
export function visibleFraction(
  eye: Vec3,
  feet: Vec3,
  sampleHeights: readonly number[],
  maxDist: number,
  colliders: readonly ColliderBox[],
  smokes: readonly SmokeZone[] = [],
): number {
  if (sampleHeights.length === 0) return 0;
  let visible = 0;
  for (const h of sampleHeights) {
    const point = { x: feet.x, y: feet.y + h, z: feet.z };
    if (isPointVisible(eye, point, maxDist, colliders, smokes)) visible++;
  }
  return visible / sampleHeights.length;
}
