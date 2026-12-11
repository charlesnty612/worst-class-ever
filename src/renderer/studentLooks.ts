/**
 * 学生外观：全部由 id 哈希决定（**与 role 无关**），因此老师模式下捣蛋学生与 NPC 完全一致。
 *
 * 「抽象玩偶」风格：头大身小、五官图形化、体型 / 身高 / 头型 / 发型 / 服装 / 配件全部随机。
 * 颜色一律避开蓝色系（色相 200°~260°），把蓝色留给学生模式「蓝 = 捣蛋队友」的信号；
 * 中性灰一律用 R=G=B，避免低饱和色的色相漂进蓝色窗口。
 */

import { BABY_COLORS, DOUBAO_COLORS, FISH_COLORS } from './speciesColors';

export type Sleeve = 'long' | 'short' | 'vest';
export type Bottom = 'pants' | 'shorts' | 'skirt';
export type Neck = 'none' | 'tie' | 'bow' | 'scarf';

export const SKIN_TONES = [0xf2c9a5, 0xe8b98f, 0xd9a37c, 0xf5d3b3, 0xc68e6a, 0xa9744f];
// 头发不用纯黑：ACES + 半球光下近黑色会塌成一个没有体积的洞。染发色也放进来（抽象风格允许）。
export const HAIR_TONES = [
  0x2a2422, 0x3b2c22, 0x4f3828, 0x241f1e, 0x6b4a32, 0xc9a66b,
  0xb5552d, 0x8c3b3b, 0x8f8f8f, 0xd98aa8, 0x5f8f5a, 0x6b5b7b, 0xd9d9d6,
];
/** 上衣色：白色出现两次（校服衬衫最常见），其余是玩偶化的彩色上衣。 */
export const TOP_TONES = [
  0xf2f2ee, 0xf2f2ee, 0xf0e6d2, 0xf2d98a, 0xf0b89a, 0xe8836f, 0xa8d5b5, 0x9aa86b,
  0xc7a8d9, 0xe9a3c0, 0xd9a441, 0xb5523f, 0x9a9a9a, 0x4a4a4a, 0x4f7a5a, 0xc2b280,
];
export const PANTS_TONES = [0x343434, 0x5a4636, 0x55604a, 0x2a2a2a, 0xa8996b, 0x6b2f35, 0x1e1e1e];
export const NECK_TONES = [0xb03a2e, 0x2e6b4f, 0x8a5a2b, 0xd9a441, 0x6b5b7b];
export const BEANIE_TONES = [0xc0392b, 0xe3b23c, 0x4f8a5b, 0x8c3b3b, 0x6b5b7b, 0xe8e8e4, 0xd98aa8];
export const HEADPHONE_TONES = [0x2a2a2a, 0xc0392b, 0xe8e8e4, 0xe3b23c];
export const GLASSES_TONES = [0x1b1b1b, 0x5a4636, 0xb03a2e, 0x4f8a5b];

/** 学生模式下标识捣蛋队友的蓝色校服；老师模式下全体按 look 画（身份保密）。 */
export const PRANKSTER_TOP = 0x4a86d8;
export const BANDAGE_TONE = 0xf3e3cf;

/** 0..11 是发型，12 是毛线帽（不画头发）。 */
export const HAIR_STYLES = 13;
export const BEANIE_STYLE = 12;
export const FACE_STYLES = 6;
export const GLASSES_STYLES = 2;

/**
 * 躯干体型：top / bottom 是上沿与下沿的宽度系数，depth 是前后厚度系数，belly 是肚子前凸（米，
 * 在单位躯干上）。**同一套体型再乘以每个人的 girth**，所以轮廓差异来自「体型 × 胖瘦 × 身高 × 头大小」。
 */
export const BODY_SHAPES = [
  { name: 'bean', top: 0.78, bottom: 1.14, depthTop: 0.86, depthBottom: 1.16, belly: 0.1 },
  { name: 'box', top: 1.14, bottom: 0.82, depthTop: 1.0, depthBottom: 0.86, belly: 0 },
  { name: 'tube', top: 0.98, bottom: 0.98, depthTop: 0.98, depthBottom: 0.98, belly: 0 },
  { name: 'bell', top: 0.66, bottom: 1.32, depthTop: 0.8, depthBottom: 1.26, belly: 0 },
] as const;

/** 头型（椭球三轴系数，1 = 基准半径）：圆 / 扁宽 / 瘦高 / 长脸。 */
export const HEAD_SHAPES = [
  { rx: 1.0, ry: 1.0, rz: 1.0 },
  { rx: 1.14, ry: 0.9, rz: 1.02 },
  { rx: 0.9, ry: 1.1, rz: 0.96 },
  { rx: 0.98, ry: 0.98, rz: 1.1 },
] as const;

/** FNV-1a：外观变体只由 id 决定。 */
/**
 * 学生皮肤变体（2026-12-11 按参考图重做）：只有「学生模式下当前控制的 stu_p0 本人」才带皮肤几何；
 * AI 队友 / NPC / 老师模式全体学生一律 classic。路由判定在 characters.ts，变体定义在这里。
 *
 * 三款皮肤穿**自己的衣服**（奶娃纯黄身体 / 豆包米色大衣 + 红围巾 / 大肥鱼深蓝女仆裙 + 白围裙），
 * 不再被蓝校服覆盖；队友信号改成**蓝袖章**（`armband`），经典队友仍是蓝上衣。
 * NPC 与经典外观的调色板依旧避开蓝色系（色相 200°~260°），所以「身上有蓝 = 捣蛋队友」仍成立。
 */
export type StudentSpecies = 'classic' | 'baby' | 'doubao' | 'fish';

export interface SpeciesLook {
  skin: number;
  hair: number;
  /** 经典脸变体号占位（皮肤脸走专用网格，恒 0） */
  face: number;
  /** 上衣 / 袖子颜色（皮肤自己的衣服） */
  top: number;
  sleeve: Sleeve;
  bottom: Bottom;
  /** 髋 / 裤色 */
  pants: number;
  thigh: number;
  shin: number;
  /** 手色（奶娃是橄榄灰爪） */
  hand: number;
  shoeStyle: number;
  neck: Neck;
  neckColor: number;
  glasses: number;
  // ── 体型（缺省会沿用 stu_p0 的 id 哈希体型，这里逐款钉死） ──
  body: number;
  girth: number;
  legScale: number;
  armScale: number;
  limb: number;
  headScale: number;
  headShape: number;
  height: number;
  /** 躯干前后厚度倍数（玩偶默认偏薄，奶娃要圆身） */
  depthMul: number;
  shoulderMul: number;
  hipMul: number;
  /** 肩球放大倍数（大肥鱼泡泡袖） */
  shoulderPuff: number;
  /** 裙长（米；仅 bottom === 'skirt' 用） */
  skirtH: number;
  /** 腿粗倍数（奶娃要粗腿；其余款为 1） */
  legThick: number;
  /** 头往躯干里沉多少米（奶娃梨形身要头身连成一体；躯干顶会相应抬高，头顶高度不变） */
  headSink: number;
  /** 站立时前臂的前弯角（弧度；奶娃短臂前弯，其余款 0.15） */
  armBend: number;
  /** 学生模式队友信号：蓝袖章 */
  armband: boolean;
}

export const SPECIES_LOOKS: Record<Exclude<StudentSpecies, 'classic'>, SpeciesLook> = {
  // 奶娃：纯黄梨形身体（不穿衣服）+ 米色肚皮 + 橄榄灰手脚
  baby: {
    skin: BABY_COLORS.skin, hair: BABY_COLORS.skin, face: 0, top: BABY_COLORS.skin, sleeve: 'long',
    bottom: 'pants', pants: BABY_COLORS.skin, thigh: BABY_COLORS.skin, shin: BABY_COLORS.skin, hand: BABY_COLORS.limb,
    shoeStyle: 0, neck: 'none', neckColor: BABY_COLORS.skin, glasses: 0,
    body: 3, girth: 1.6, legScale: 0.72, armScale: 0.62, limb: 1.4, headScale: 1.03, headShape: 0, height: 1.6,
    depthMul: 1.8, shoulderMul: 0.95, hipMul: 0.9, shoulderPuff: 1, skirtH: 0.27, armband: true,
    legThick: 1.25, headSink: 0.05, armBend: 0.5,
  },
  // 豆包：黑色波波头 + 米色大衣 + 深红长围巾
  doubao: {
    skin: DOUBAO_COLORS.skin, hair: DOUBAO_COLORS.hair, face: 0, top: DOUBAO_COLORS.coat, sleeve: 'long',
    bottom: 'pants', pants: DOUBAO_COLORS.pants, thigh: DOUBAO_COLORS.pants, shin: DOUBAO_COLORS.pants, hand: DOUBAO_COLORS.skin,
    shoeStyle: 0, neck: 'none', neckColor: DOUBAO_COLORS.scarf, glasses: 0,
    body: 2, girth: 0.95, legScale: 1.0, armScale: 1.0, limb: 0.95, headScale: 1.0, headShape: 0, height: 1.6,
    depthMul: 1.15, shoulderMul: 1, hipMul: 1, shoulderPuff: 1, skirtH: 0.27, armband: true,
    legThick: 1, headSink: 0, armBend: 0.15,
  },
  // 大肥鱼：蓝灰长发 + 深蓝女仆裙 + 白围裙 + 鲸尾 + 白丝袜
  fish: {
    skin: FISH_COLORS.skin, hair: FISH_COLORS.hair, face: 0, top: FISH_COLORS.navy, sleeve: 'long',
    bottom: 'skirt', pants: FISH_COLORS.navy, thigh: FISH_COLORS.white, shin: FISH_COLORS.white, hand: FISH_COLORS.skin,
    shoeStyle: 0, neck: 'none', neckColor: FISH_COLORS.navy, glasses: 0,
    body: 2, girth: 0.9, legScale: 1.0, armScale: 1.0, limb: 0.9, headScale: 1.05, headShape: 0, height: 1.6,
    depthMul: 1.15, shoulderMul: 1, hipMul: 1.05, shoulderPuff: 1.5, skirtH: 0.4, armband: true,
    legThick: 1, headSink: 0, armBend: 0.15,
  },
};

/** 蓝袖章颜色 = 经典队友的蓝校服色：皮肤款不穿蓝上衣，靠袖章保持「身上有蓝 = 捣蛋队友」。 */
export const TEAM_ARMBAND_COLOR = PRANKSTER_TOP;

export function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface StudentLook {
  // ── 体型 ──
  body: number;
  /** 站立时头顶高度（米）1.48~1.72 */
  height: number;
  legScale: number;
  armScale: number;
  /** 胖瘦：躯干 / 髋 / 肩的宽度系数 0.78~1.32 */
  girth: number;
  /** 四肢粗细系数 0.85~1.25 */
  limb: number;
  headShape: number;
  headScale: number;
  // ── 外观 ──
  skin: number;
  hair: number;
  hairStyle: number;
  beanie: number;
  face: number;
  top: number;
  sleeve: Sleeve;
  bottom: Bottom;
  pants: number;
  shoeStyle: number;
  neck: Neck;
  neckColor: number;
  /** 0 = 不戴，1 = 圆框，2 = 方框 */
  glasses: number;
  glassesColor: number;
  headphones: boolean;
  headphoneColor: number;
  bandage: boolean;
}

const cache = new Map<string, StudentLook>();

/** 由 id 推出的全部外观变体（测试用它证明外观与 role 无关）。 */
export function studentLook(id: string): StudentLook {
  const hit = cache.get(id);
  if (hit) return hit;
  // 8 个独立哈希流 = 32 个字节，每个外观维度各取各的字节，互不相关
  const h = ['', '#1', '#2', '#3', '#4', '#5', '#6', '#7'].map((salt) => hash(id + salt));
  const B = (i: number): number => (h[i >> 2] >>> ((i & 3) * 8)) & 0xff;
  const U = (i: number): number => B(i) / 255;

  const sleeveRoll = B(20) % 20;
  const bottomRoll = B(21) % 20;
  const neckRoll = B(22) % 20;
  const glassesRoll = B(23) % 25;

  const look: StudentLook = {
    body: B(0) % BODY_SHAPES.length,
    headShape: B(1) % HEAD_SHAPES.length,
    face: B(2) % FACE_STYLES,
    hairStyle: B(3) % HAIR_STYLES,
    skin: SKIN_TONES[B(4) % SKIN_TONES.length],
    hair: HAIR_TONES[B(5) % HAIR_TONES.length],
    beanie: BEANIE_TONES[B(6) % BEANIE_TONES.length],
    top: TOP_TONES[B(7) % TOP_TONES.length],
    pants: PANTS_TONES[B(8) % PANTS_TONES.length],
    shoeStyle: B(9) % 4,
    neckColor: NECK_TONES[B(10) % NECK_TONES.length],
    glassesColor: GLASSES_TONES[B(11) % GLASSES_TONES.length],
    headphoneColor: HEADPHONE_TONES[B(12) % HEADPHONE_TONES.length],
    // 身高取两个字节的平均：三角分布，集中在 1.6 附近，两端是明显的矮个 / 高个
    height: 1.48 + 0.24 * ((B(13) + B(14)) / 510),
    legScale: 0.82 + 0.3 * U(15),
    armScale: 0.85 + 0.25 * U(16),
    girth: 0.78 + 0.54 * U(17),
    limb: 0.85 + 0.4 * U(18),
    headScale: 0.86 + 0.3 * U(19),
    sleeve: sleeveRoll < 9 ? 'long' : sleeveRoll < 16 ? 'short' : 'vest',
    bottom: bottomRoll < 11 ? 'pants' : bottomRoll < 16 ? 'shorts' : 'skirt',
    neck: neckRoll < 9 ? 'none' : neckRoll < 13 ? 'tie' : neckRoll < 16 ? 'bow' : 'scarf',
    glasses: glassesRoll < 18 ? 0 : glassesRoll < 22 ? 1 : 2,
    headphones: B(24) % 12 === 0,
    bandage: B(25) % 14 === 0,
  };
  if (cache.size > 512) cache.clear();
  cache.set(id, look);
  return look;
}

// ───────────────────────── 尺寸（米） ─────────────────────────
// 局部坐标：+x 右、+y 上、**-z 朝前**（引擎约定 forward = (-sin yaw, -cos yaw)）。
// 头顶高度对齐玩法常量：站姿 ≈ standingHeight(1.6)、坐姿 ≈ seatedHead(1.2)、趴姿 ≈ crawlingTop(0.5)。
// 为了让身高 / 头大小真的不一样，这里把头顶高度放宽成一条带（见 studentDims），
// **只画外观，不参与任何判定**——AI 可见性与粉笔命中仍用引擎常量。

export const STUDENT_BASE = {
  ankleY: 0.075,
  thigh: 0.36,
  shin: 0.36,
  upperArm: 0.24,
  foreArm: 0.22,
  torsoW: 0.4,
  torsoD: 0.22,
  headR: 0.195,
  seatHipY: 0.5,
  /** 坐姿躯干中心相对座位点的前后偏移（课桌后缘在 +0.175） */
  seatTorsoZ: 0.1,
  /** 头底与躯干顶之间留的缝（玩偶没有脖子） */
  headGap: 0.006,
  /** 躯干最短高度：低于这个值就兜底（头顶会略高于目标） */
  minTorsoH: 0.2,
} as const;

export interface StudentDims {
  headRx: number;
  headRy: number;
  headRz: number;
  thigh: number;
  shin: number;
  upperArm: number;
  foreArm: number;
  torsoW: number;
  torsoD: number;
  shoulderX: number;
  hipX: number;
  limb: number;
  standTop: number;
  seatTop: number;
  crawlTop: number;
}

export function studentDims(look: StudentLook): StudentDims {
  const B = STUDENT_BASE;
  const shape = HEAD_SHAPES[look.headShape];
  const body = BODY_SHAPES[look.body];
  const torsoW = B.torsoW * look.girth;
  const torsoD = B.torsoD * (0.6 + 0.4 * look.girth);
  const dh = look.height - 1.6;
  return {
    headRx: B.headR * shape.rx * look.headScale,
    headRy: B.headR * shape.ry * look.headScale,
    headRz: B.headR * shape.rz * look.headScale,
    thigh: B.thigh * look.legScale,
    shin: B.shin * look.legScale,
    upperArm: B.upperArm * look.armScale,
    foreArm: B.foreArm * look.armScale,
    torsoW,
    torsoD,
    // 肩贴在躯干上沿的边上，髋在下沿的一半处：体型不同，肩宽 / 髋宽跟着不同
    shoulderX: (torsoW / 2) * body.top * 0.96,
    hipX: (torsoW / 2) * body.bottom * 0.46,
    limb: look.limb,
    // 矮个 / 高个在坐姿与趴姿也按比例矮一点 / 高一点（椅子和地面不动）
    standTop: look.height,
    seatTop: 1.2 + dh * 0.55,
    crawlTop: 0.5 + dh * 0.25,
  };
}
