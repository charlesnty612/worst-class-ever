/** 可复现的伪随机数（mulberry32）。仿真必须确定性，否则无法标定数值。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** [min, max) 均匀取样 */
export function randRange(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}
