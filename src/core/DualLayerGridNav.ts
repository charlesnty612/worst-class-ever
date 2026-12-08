import { BODY, CELL, GRID, floorHeightAt, isInsidePlayArea } from '../data/maps';
import { bodyFitsAt } from './Physics3D';
import type { ColliderBox, Vec3 } from '../types/game';

export type NavLayer = 'standing' | 'crawling';

const LAYER_SPEC = {
  standing: { radius: BODY.standing.radius, height: BODY.standing.height },
  crawling: { radius: BODY.crawling.radius, height: BODY.crawling.height },
} as const;

const SQRT2 = Math.SQRT2;

/**
 * 双高度层 2D 网格 A*。
 * 每格独立存储站立可走 / 匍匐可走（课桌底只有匍匐层可走）。
 */
export class DualLayerGridNav {
  readonly cols: number;
  readonly rows: number;
  readonly walkableStanding: Uint8Array;
  readonly walkableCrawling: Uint8Array;

  private readonly colliders: readonly ColliderBox[];
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly state: Uint8Array; // 0 未访问 / 1 open / 2 closed
  private readonly stamp: Uint32Array;
  private searchId = 0;
  private heap: number[] = [];

  constructor(colliders: readonly ColliderBox[]) {
    this.colliders = colliders;
    this.cols = Math.round((GRID.maxX - GRID.minX) / CELL);
    this.rows = Math.round((GRID.maxZ - GRID.minZ) / CELL);
    const n = this.cols * this.rows;
    this.walkableStanding = new Uint8Array(n);
    this.walkableCrawling = new Uint8Array(n);
    this.gScore = new Float32Array(n);
    this.fScore = new Float32Array(n);
    this.cameFrom = new Int32Array(n);
    this.state = new Uint8Array(n);
    this.stamp = new Uint32Array(n);

    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const x = this.cellCenterX(i);
        const z = this.cellCenterZ(j);
        const idx = j * this.cols + i;
        const y = floorHeightAt(x, z);
        if (!isInsidePlayArea(x, z)) {
          this.walkableStanding[idx] = 0;
          this.walkableCrawling[idx] = 0;
          continue;
        }
        this.walkableStanding[idx] = bodyFitsAt(
          x,
          z,
          LAYER_SPEC.standing.radius,
          y,
          y + LAYER_SPEC.standing.height,
          colliders,
        )
          ? 1
          : 0;
        this.walkableCrawling[idx] = bodyFitsAt(
          x,
          z,
          LAYER_SPEC.crawling.radius,
          y,
          y + LAYER_SPEC.crawling.height,
          colliders,
        )
          ? 1
          : 0;
      }
    }
  }

  cellCenterX(i: number): number {
    return GRID.minX + (i + 0.5) * CELL;
  }

  cellCenterZ(j: number): number {
    return GRID.minZ + (j + 0.5) * CELL;
  }

  toCell(x: number, z: number): { i: number; j: number } {
    const i = Math.min(this.cols - 1, Math.max(0, Math.floor((x - GRID.minX) / CELL)));
    const j = Math.min(this.rows - 1, Math.max(0, Math.floor((z - GRID.minZ) / CELL)));
    return { i, j };
  }

  isWalkableCell(i: number, j: number, layer: NavLayer): boolean {
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return false;
    return (layer === 'standing' ? this.walkableStanding : this.walkableCrawling)[j * this.cols + i] === 1;
  }

  isPointWalkable(x: number, z: number, layer: NavLayer): boolean {
    if (!isInsidePlayArea(x, z)) return false;
    const spec = LAYER_SPEC[layer];
    const y = floorHeightAt(x, z);
    return bodyFitsAt(x, z, spec.radius, y, y + spec.height, this.colliders);
  }

  /** 找到离 (x,z) 最近的可走格；找不到返回 null。 */
  nearestWalkableCell(x: number, z: number, layer: NavLayer, maxRing = 12): { i: number; j: number } | null {
    const { i: ci, j: cj } = this.toCell(x, z);
    if (this.isWalkableCell(ci, cj, layer)) return { i: ci, j: cj };
    let best: { i: number; j: number } | null = null;
    let bestDist = Infinity;
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dj = -ring; dj <= ring; dj++) {
        for (let di = -ring; di <= ring; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
          const i = ci + di;
          const j = cj + dj;
          if (!this.isWalkableCell(i, j, layer)) continue;
          const dx = this.cellCenterX(i) - x;
          const dz = this.cellCenterZ(j) - z;
          const d = dx * dx + dz * dz;
          if (d < bestDist) {
            bestDist = d;
            best = { i, j };
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** 两点之间直线全程可走（按真实圆形身体采样，不是格子近似）。 */
  lineWalkable(a: Vec3, b: Vec3, layer: NavLayer): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / (CELL / 2)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (!this.isPointWalkable(a.x + dx * t, a.z + dz * t, layer)) return false;
    }
    return true;
  }

  private heapPush(idx: number): void {
    const heap = this.heap;
    heap.push(idx);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.fScore[heap[parent]] <= this.fScore[heap[i]]) break;
      const tmp = heap[parent];
      heap[parent] = heap[i];
      heap[i] = tmp;
      i = parent;
    }
  }

  private heapPop(): number {
    const heap = this.heap;
    const top = heap[0];
    const last = heap.pop() as number;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const n = heap.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        let smallest = i;
        if (l < n && this.fScore[heap[l]] < this.fScore[heap[smallest]]) smallest = l;
        if (r < n && this.fScore[heap[r]] < this.fScore[heap[smallest]]) smallest = r;
        if (smallest === i) break;
        const tmp = heap[smallest];
        heap[smallest] = heap[i];
        heap[i] = tmp;
        i = smallest;
      }
    }
    return top;
  }

  private beginSearch(): void {
    this.searchId++;
    this.heap.length = 0;
  }

  private touch(idx: number): void {
    if (this.stamp[idx] !== this.searchId) {
      this.stamp[idx] = this.searchId;
      this.state[idx] = 0;
      this.gScore[idx] = Infinity;
      this.cameFrom[idx] = -1;
    }
  }

  /**
   * A* 寻路。返回从 from 到 to 的路径点（含起止），不可达返回 null。
   * 路径经过拉直（string pulling），拉直后仍保证全程可走。
   */
  findPath(from: Vec3, to: Vec3, layer: NavLayer): Vec3[] | null {
    const start = this.nearestWalkableCell(from.x, from.z, layer);
    const goal = this.nearestWalkableCell(to.x, to.z, layer);
    if (!start || !goal) return null;

    const cols = this.cols;
    const startIdx = start.j * cols + start.i;
    const goalIdx = goal.j * cols + goal.i;

    this.beginSearch();
    this.touch(startIdx);
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = this.heuristic(start.i, start.j, goal.i, goal.j);
    this.state[startIdx] = 1;
    this.heapPush(startIdx);

    let found = false;
    while (this.heap.length > 0) {
      const current = this.heapPop();
      if (this.state[current] === 2) continue;
      if (current === goalIdx) {
        found = true;
        break;
      }
      this.state[current] = 2;
      const ci = current % cols;
      const cj = (current - ci) / cols;

      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue;
          const ni = ci + di;
          const nj = cj + dj;
          if (!this.isWalkableCell(ni, nj, layer)) continue;
          // 禁止斜穿墙角
          if (di !== 0 && dj !== 0) {
            if (!this.isWalkableCell(ci + di, cj, layer) || !this.isWalkableCell(ci, cj + dj, layer)) continue;
          }
          const nIdx = nj * cols + ni;
          this.touch(nIdx);
          if (this.state[nIdx] === 2) continue;
          const stepCost = di !== 0 && dj !== 0 ? SQRT2 : 1;
          const tentative = this.gScore[current] + stepCost;
          if (tentative < this.gScore[nIdx]) {
            this.gScore[nIdx] = tentative;
            this.fScore[nIdx] = tentative + this.heuristic(ni, nj, goal.i, goal.j);
            this.cameFrom[nIdx] = current;
            this.state[nIdx] = 1;
            this.heapPush(nIdx);
          }
        }
      }
    }

    if (!found) return null;

    const cells: Array<{ i: number; j: number }> = [];
    let cur = goalIdx;
    while (cur !== -1) {
      const i = cur % cols;
      cells.push({ i, j: (cur - i) / cols });
      cur = this.cameFrom[cur];
    }
    cells.reverse();

    const raw: Vec3[] = cells.map((c) => {
      const x = this.cellCenterX(c.i);
      const z = this.cellCenterZ(c.j);
      return { x, y: floorHeightAt(x, z), z };
    });

    return this.smooth(raw, layer);
  }

  private heuristic(i: number, j: number, gi: number, gj: number): number {
    const dx = Math.abs(i - gi);
    const dz = Math.abs(j - gj);
    return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
  }

  private smooth(path: Vec3[], layer: NavLayer): Vec3[] {
    if (path.length <= 2) return path;
    const out: Vec3[] = [path[0]];
    let anchor = 0;
    for (let i = 2; i < path.length; i++) {
      if (!this.lineWalkable(path[anchor], path[i], layer)) {
        out.push(path[i - 1]);
        anchor = i - 1;
      }
    }
    out.push(path[path.length - 1]);
    return out;
  }
}
