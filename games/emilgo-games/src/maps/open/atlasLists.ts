// The open worlds' texture atlases, laid out (v6 max, 3.4: shared by build.ts, which composes them in the
// browser, and tools/assets/atlases.ts, which bakes them to KTX2 ahead of time; both must agree).
//
//   walls   4 × 3 tiles in TEX_KINDS order (art.ts): plaster, concrete, brick, wood, mud, zinc, glass, thatch, and
//           v9's apartment and factory facades (baked from Poly Haven's modular kits: dev/facades.html)
//   ground  4 × 2 tiles in GROUND_KINDS order (build.ts); v9.2: the eighth is the meadows' lush grass

import type { TexName } from "../../assets/library";

/** The wall atlas's eight tiles as library textures (TEX_KINDS order), day and night. */
export const WALL_LIB: Record<"day" | "night", (TexName | null)[]> = {
  // plaster, concrete, brick, wood, mud (now render), zinc (now steel sheet), glass (a tower's facade), thatch (now roof tiles)
  day: ["plaster", "concrete", "brick", "planks", "paintedConcrete", "corrugated", "glassTower", "roofTiles", "aptFacade", "facFacade"],
  night: ["plaster", "concrete", "brick", "planks", "paintedConcrete", "rustSheet", "nightOffice", "roofTiles", "aptFacade", "facFacade"],
};

/** The ground atlas's textures (GROUND_KINDS order: asphalt, laterite, paving, grass, earth, sand, snow; then lush grass). */
export const GROUND_LIB: Record<"day" | "night", TexName[]> = {
  // v11: the laterite, the grass and the bare earth from new Poly Haven scans (red laterite with stones, a real
  // sparse grass, dry ground with stones), where they were grey gravel, leafy ground cover and park dirt.
  day: ["asphalt", "laterite", "paving", "grassSparse", "dryEarth", "sand", "snow", "grassLush"],
  night: ["roadDamaged", "laterite", "paving", "grassSparse", "dryEarth", "sand", "snow", "grass"],
};

/** The ground atlas's empty eighth tile, and the flat normal. */
export const GROUND_FILL = "#7a766e";
export const NORMAL_FILL = "rgb(128,128,255)";
