/**
 * 场景美术配色（2026-12-11 美术重构）：教室 / 走廊 / 办公室共用一套色板，保证风格统一。
 * 全部以 sRGB 十六进制书写，交给 `tinted()` 时由 three 转成线性顶点色。
 */
export const PAL = {
  // 墙、地、顶
  wallCream: 0xf2ecdf,
  wainscot: 0x9cc2b2,
  wainscotDeep: 0x84ab9a,
  officePanel: 0x9a7350,
  officePanelDeep: 0x7d5b3d,
  rail: 0x8a6a4a,
  baseboard: 0x5f4f42,
  sill: 0xe6e1d5,
  ceiling: 0xf2efe8,

  // 金属 / 塑料 / 漆面
  frameWhite: 0xf5f3ee,
  alu: 0xc9d1d8,
  steel: 0x7b858e,
  steelDark: 0x3d444b,
  radiator: 0xe9e5db,
  rubber: 0x2b2e33,

  // 木
  woodLight: 0xd6ae7a,
  woodMid: 0xb98a58,
  woodDark: 0x8a5a3a,
  woodDeep: 0x6b4426,

  // 强调色
  red: 0xc23a2e,
  redDeep: 0x8f2a22,
  gold: 0xe8c35a,
  blue: 0x3f76b5,
  sky: 0xbcd9ec,
  green: 0x4f9a5a,
  leaf: 0x62b04c,
  leafDeep: 0x3f7f3a,
  pot: 0xc9744a,
  soil: 0x4a3a2c,

  // 布 / 纸
  curtain: 0xb9d6e6,
  paper: 0xf8f5ec,
  paperShade: 0xe4dfd2,
  notebook: 0x3f76b5,
} as const;

/**
 * 教室家具的明度分层（2026-12-12 第二轮美术）：地板最浅、课桌居中、椅子最深。
 * 上一轮地板 / 课桌 / 椅子全是同一种橙棕木色，二十多张桌椅铺开后是一片棕色，没有层次。
 * 这三个值是分层的事实源（tests/art_refactor2.test.ts 按相对亮度断言顺序）。
 */
export const FURNITURE = {
  floor: '#ccb086',
  deskTop: '#c8a06c',
  chair: '#6b4a32',
} as const;

/**
 * 太阳方向（纯视觉，2026-12-12 第二轮）：光线每下降 1m 向 -x 走 dx 米、向 +z 走 dz 米。
 * dz 必须是 0：一旦有 z 分量，±z 两个朝向的立面就成了「掠射受光」（n·L 约 0.03），
 * 阴影贴图在这种面上必然出横条纹（办公桌正面、教室后墙、课桌前挡板都中招）。
 * 渲染器（DirectionalLight 的位置 / 目标）、光斑、光柱、浮尘都读这一份。
 */
export const SUN_DIR = { dx: 10 / 12, dz: 0 } as const;
