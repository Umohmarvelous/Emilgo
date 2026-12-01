// ÀṢẸ, the Last Agojie: the mythic operator (the owner, 1 Dec 2026, evening: "the mythic abilities, color cores,
// evolution: five levels designs and structure … wire it in the game"; the design doc is the ÀṢẸ artifact).
//
// She is the warrior body ("f"), bought in the Store (catalog.ts op_ashe; the Black Spider "m" is everyone's
// default). Her evolution and her cores are LOOKS only, earned by playing (your player level, game/progress.ts),
// as v9's mythic stages were; the abilities that come with her in the design are every operator's alike
// (game/modules/abilities.ts), so nobody buys an edge.
//
//   1 Initiate               her bronze plain, her spear dark
//   2 Blood of the Leopard   the engravings on her bronze and her chest band wake in the core's light
//   3 Ancestral Flame        her spear's blade burns; in the lobby, embers rise and a glyph circle burns at her feet
//   4 Voice of the Ancestors light runs through the pelt's rosettes; the Leopard Step leaves gold afterimages
//   5 Àṣẹ Ascended           all of it white-hot at the heart; the Crown of Spears (a halo of blades) in the lobby
//                            and the MVP, where the ancestors rise behind her
//
// Cores: the colour of every light on her, each an orisha's. Indices are saved and sent (the wire's `co`): only add
// at the end. (v9's were azure, crimson, violet, gold: crimson and violet keep their places.)

/** The Store product that gives her (catalog.ts PRODUCTS). */
export const ASHE_PRODUCT = "op_ashe";

export const MYTHIC_CORES = [
  { id: "ogun", name: "Ògún Gold", orisha: "Ògún: iron and war", hex: "#ffae2c", level: 1 },
  { id: "sango", name: "Ṣàngó Crimson", orisha: "Ṣàngó: thunder and fire", hex: "#ff2a1c", level: 3 },
  { id: "oya", name: "Ọya Violet", orisha: "Ọya: wind and storms", hex: "#a84cff", level: 10 },
  { id: "yemoja", name: "Yemọja Indigo", orisha: "Yemọja: the ocean, adire cloth", hex: "#2f6bff", level: 15 },
] as const;

/** Her evolution's levels and the player level each opens at. */
export const MYTHIC_STAGES = [
  { stage: 1, name: "Initiate", level: 1, blurb: "Her bronze plain, her spear dark." },
  { stage: 2, name: "Blood of the Leopard", level: 3, blurb: "The engravings on her bronze and her chest band wake in the core's light." },
  { stage: 3, name: "Ancestral Flame", level: 6, blurb: "Her spear's blade burns. Embers rise round her and a glyph circle burns at her feet." },
  { stage: 4, name: "Voice of the Ancestors", level: 10, blurb: "Light runs through the pelt. Her Leopard Step leaves gold afterimages." },
  { stage: 5, name: "Àṣẹ Ascended", level: 15, blurb: "White-hot at the heart, crowned with a halo of blades. The ancestors rise behind her at the MVP." },
] as const;

export const MYTHIC_TOP = MYTHIC_STAGES.length;

/** The highest evolution a player level has opened. */
export function mythicUnlocked(level: number): number {
  let st = 1;
  for (const s of MYTHIC_STAGES) if (level >= s.level) st = s.stage;
  return st;
}

/** Is a core open at this player level? */
export function coreOpen(core: number, level: number): boolean {
  const c = MYTHIC_CORES[core];
  return !!c && level >= c.level;
}

/**
 * Your look as you've earned it: the evolution you picked (absent: the highest open) no higher than your level has
 * opened, and a core only once your level has opened it.
 */
export function earnedMythic<L extends { myth?: number; core?: number }>(look: L, level: number): L {
  const top = mythicUnlocked(level);
  const core = look.core && coreOpen(look.core, level) ? look.core : 0;
  return { ...look, myth: Math.min(look.myth ?? top, top), core };
}
