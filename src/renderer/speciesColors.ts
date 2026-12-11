/**
 * 三款皮肤的配色（与参考图对色）。单独成模块：studentLooks（外观表）与 speciesGeometry（几何）
 * 都读它，避免颜色在两处各写一份。
 */

/** 奶娃：黄色梨形身体 + 米色肚皮 + 橄榄灰手脚 + 青绿大眼（眼色避开蓝校服色相窗口 200°~260°）。 */
export const BABY_COLORS = {
  skin: 0xf5d76e,
  belly: 0xf7ead0,
  limb: 0x4b5240,
  eye: 0x2ec4a8,
  mouth: 0x4a3a2a,
} as const;

/** 豆包：黑色波波头 + 苍白肤色 + 深红围巾 + 米色大衣 + 黑色内搭。 */
export const DOUBAO_COLORS = {
  skin: 0xf8e4d6,
  hair: 0x2a2422,
  coat: 0xf2e8d5,
  lapel: 0xe4d6bc,
  inner: 0x1b1b1b,
  scarf: 0xc0392b,
  lip: 0xe58a94,
  blush: 0xf2a7a7,
  shadow: 0xeba0b0,
  pants: 0x2a2a2a,
} as const;

/** 大肥鱼：蓝灰长发 + 深蓝女仆裙 + 白围裙 + 鲸尾（蓝系即队友色，与「身上有蓝 = 队友」同向）。 */
export const FISH_COLORS = {
  skin: 0xf7e3d6,
  hair: 0x7f95b8,
  hairHi: 0xa8c0e0,
  navy: 0x1f2f5a,
  panel: 0x4a6aa8,
  white: 0xf6f6f2,
  gold: 0xd9a441,
  eye: 0x3f7fd6,
  blush: 0xf2a0a8,
  mouth: 0xb04848,
  mouthIn: 0x5e1f24,
  black: 0x1b1b1b,
  bow: 0x4f8fe0,
} as const;
