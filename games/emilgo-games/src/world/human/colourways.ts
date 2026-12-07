// The operators' colourways and skin tones (7 Dec 2026, the owner: "create up to 20-25 skins tone, colours, clothes
// … players can apply them on all operators"), one table for every operator's shader:
//   - a colourway (shop/kit.ts slot "skin") dyes the clothes: the African Warrior's cloth takes `cloth` and its trims
//     `trim` (warriorNative.ts); ÀṢẸ's shuka, pelt, trousers, band and bronze take theirs (jbwPaint.ts). The first
//     seven are the originals (ÀṢẸ keeps her hand-set colours for those);
//   - a skin tone (slot "tone") is the colour of the skin itself, its light and shade left to the scene's lights
//     (the realistic skin): "natural" is each operator's own.
// Colours are as seen (sRGB hex). Ids are kept for ever (saves and the wire carry them); new ones go last.
import { Color } from "three";

export interface Colourway {
  id: string;
  /** the main cloth, its trims and stitching, the metal (bronze, beads' caps), a pelt, the darks (trousers, ink) */
  cloth: number;
  trim: number;
  metal: number;
  pelt: number;
  dark: number;
}

export const COLOURWAYS: readonly Colourway[] = [
  // the originals (WAYS in jbwPaint.ts: ÀṢẸ's own hand-set colours for these seven)
  { id: "jaguar", cloth: -1, trim: -1, metal: 0xc2955a, pelt: 0xb08440, dark: 0x262220 },
  { id: "night", cloth: 0x3a1660, trim: 0xb58cff, metal: 0x8c7050, pelt: 0x2a262a, dark: 0x201e20 },
  { id: "jade", cloth: 0x0f5a4a, trim: 0x9fe8c8, metal: 0xe0c27a, pelt: 0xb08440, dark: 0x1c3a2c },
  { id: "ash", cloth: 0x3a3b40, trim: 0xd6d6da, metal: 0xd0d0d4, pelt: 0xd6d4ce, dark: 0x6e6e6e },
  { id: "royal", cloth: 0x23207a, trim: 0xe0b23c, metal: 0xf8dc8a, pelt: 0xe0bc5a, dark: 0x262018 },
  { id: "obsidian", cloth: 0x121214, trim: 0xe8b54a, metal: 0xffe08e, pelt: 0x3a3630, dark: 0x1c1a1c },
  { id: "bloodmoon", cloth: 0xa80a14, trim: 0xff4a22, metal: 0x948c88, pelt: 0x9a1a10, dark: 0x261616 },
  // 7 Dec 2026: fifteen more
  { id: "kente", cloth: 0x0e6b3c, trim: 0xf2c418, metal: 0xe8c05a, pelt: 0x8a6a2a, dark: 0x141410 },
  { id: "adire", cloth: 0x1d2a6b, trim: 0xe9b84a, metal: 0xc9a24a, pelt: 0x2a2f55, dark: 0x0d1022 },
  { id: "ivory", cloth: 0xe6dcc6, trim: 0xc9902a, metal: 0xd8b45a, pelt: 0xd9cfb8, dark: 0x3a3128 },
  { id: "sahara", cloth: 0xc98a4a, trim: 0x6b3a1e, metal: 0xb07a3a, pelt: 0xc9a06a, dark: 0x2b1d12 },
  { id: "savanna", cloth: 0x6b7a2e, trim: 0xd9a441, metal: 0x9a7a3a, pelt: 0x8a7440, dark: 0x1e2010 },
  { id: "coral", cloth: 0xe0533a, trim: 0x2bb3a8, metal: 0xd9b45a, pelt: 0xc2704a, dark: 0x1c1414 },
  { id: "maasai", cloth: 0xc8102e, trim: 0x1f4fbf, metal: 0xc0c4cc, pelt: 0x8a2a1a, dark: 0x120a0a },
  { id: "zulu", cloth: 0x161616, trim: 0xf2f2f2, metal: 0xc0c4cc, pelt: 0xe8e4dc, dark: 0x0a0a0a },
  { id: "nile", cloth: 0x16838e, trim: 0xe3c565, metal: 0xe0b04a, pelt: 0x2f6f73, dark: 0x0e1a1c },
  { id: "himba", cloth: 0xb5541c, trim: 0xe8d2a6, metal: 0x9e6a34, pelt: 0xa85a2a, dark: 0x24140c },
  { id: "sunset", cloth: 0xff7a1a, trim: 0x8a1fb0, metal: 0xd9a03a, pelt: 0xc46a2a, dark: 0x1a0e18 },
  { id: "harmat", cloth: 0x9fb4c4, trim: 0xf0ece0, metal: 0xd0d4da, pelt: 0xb8c0c8, dark: 0x2a3038 },
  { id: "neon", cloth: 0x141420, trim: 0x22e6c8, metal: 0x8ae0ff, pelt: 0x1c1c2a, dark: 0x08080c },
  { id: "rosegold", cloth: 0x6a1838, trim: 0xf0b8a0, metal: 0xe6a88a, pelt: 0x7a3040, dark: 0x16080c },
  { id: "bush", cloth: 0x2f3a22, trim: 0x8a7a4a, metal: 0x5a5a4a, pelt: 0x4a5232, dark: 0x14160c },
];
export const WAY_INDEX: Record<string, number> = Object.fromEntries(COLOURWAYS.map((w, i) => [w.id, i]));

export interface SkinTone {
  id: string;
  /** -1: the operator's own (the warrior's realistic default, ÀṢẸ's as painted) */
  hex: number;
}
/** Real skin, darkest to lightest. */
export const SKIN_TONES: readonly SkinTone[] = [
  { id: "natural", hex: -1 },
  { id: "ebony", hex: 0x3b2219 },
  { id: "umber", hex: 0x4a2c1f },
  { id: "mahog", hex: 0x5c3424 },
  { id: "chestn", hex: 0x6e412b },
  { id: "cocoa", hex: 0x7d4b32 },
  { id: "bronze", hex: 0x8d5a3b },
  { id: "caramel", hex: 0xa06a45 },
  { id: "honey", hex: 0xb67e55 },
  { id: "golden", hex: 0xc8946a },
  { id: "sand", hex: 0xdcae86 },
];
export const TONE_INDEX: Record<string, number> = Object.fromEntries(SKIN_TONES.map((t, i) => [t.id, i]));
/** The warrior's own realistic skin (his texture's painted mauve read as a rich dark brown). */
export const WARRIOR_NATURAL = 0x5a3322;

/** A colour as the shaders want it (linear). */
export function lin(hex: number, out = new Color()): Color {
  return out.setHex(hex);
}
