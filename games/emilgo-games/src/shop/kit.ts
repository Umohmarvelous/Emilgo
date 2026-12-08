// The operator's kit (1 Dec 2026; the owner: hair a player buys, light realistic items, rewards locked
// to rank levels and then kept for ever, "copy the style of CODM"). Replaces the figurines.
//
// Five slots, worn on the warrior (src/world/human: kit.ts models, jbwPaint.ts colourways):
//   hair     her own ochre locs (the warrior as sent), or a hair bought with CP (the African Warrior: a shaved head,
//            or his Feather Crown, bought with CP, 8 Dec 2026)
//   face     a mask (rank rewards)
//   back     the weapon across her back: her spear, or one a rank gives
//   skin     her kit's colourway: the jaguar default, or one bought or earned
//   flair    the frame on her name card and profile (rank rewards)
//   tone     (7 Dec 2026) the skin's own colour, real skin tones, free for everyone (colourways.ts SKIN_TONES)
//
// 7 Dec 2026 (the owner: "create up to 20-25 skins tone, colours, clothes … players can apply them on all
// operators"): ten skin tones and fifteen more colourways (colourways.ts), on the African Warrior and ÀṢẸ alike.
//
// Each item is FREE (the defaults), bought with CP (CP is only earned by playing, as the figurines were),
// a RANK reward: unlocked for good the moment a player's rank reaches it, and presented then
// (ui/reward.ts), or (1 Dec 2026, evening: the old hoodie products retired) BOUGHT in the Store with real
// money (`product`: catalog.ts PRODUCTS). The server keeps rank and bought items honest from its own count
// of XP and the purchases it checked (catalog.ts allowedLook). Whoever bought a retired hoodie keeps a
// colourway for it (`was`).
//
// Ids are kept for ever (saves and the wire carry them); new items go last.
//
// The models are CC BY 4.0, by: "Hair, Afro Style (Rose)" continuumreed · "Cornrow Braids Hairstyle"
// OCBacon · "Nubian Wig" shimtimultimedia · "Sikh Turban" harsh4756 · "African Mask" vslite ·
// "Tutankhamun Gold Mask" amirfiala1 · "Shotel - African Curved Sword" McMessenger_ · "Stylized Axe"
// jellystuff · "Spear" Badboy17Aiden · "Hand-painted Shield" Companion_Cube (all on Sketchfab;
// tools/assets/in/CREDITS.md). (The woven dread of the 1 Dec edits, "Hair braid piece" pervertex and "Old Ring"
// keyt283d, left with them: her own locs are back.)

import { divisionIndex } from "../content/validate";
import { rankOf, TIERS } from "../rank/ladder";

export type KitSlot = "hair" | "face" | "back" | "skin" | "flair" | "tone" | "char";
// (8 Dec 2026: "char", last so older saves and wires still read: who wears the kit in the African Warrior's place)
export const KIT_SLOTS: readonly KitSlot[] = ["hair", "face", "back", "skin", "flair", "tone", "char"];
/** CODM's rarities, by colour: what the reward screen and the store tiles wear. */
export type Rarity = "common" | "rare" | "epic" | "legendary" | "mythic";
export const RARITY_COLOUR: Record<Rarity, string> = { common: "#9aa3ad", rare: "#3d9bff", epic: "#b25cff", legendary: "#ffb22e", mythic: "#ff3d3d" };

export interface KitItem {
  id: string;
  slot: KitSlot;
  name: string;
  blurb: string;
  rarity: Rarity;
  /** How it's had: free, bought with CP, or reached at a rank ("pro-1": rank/ladder.ts divisions). */
  cp?: number;
  rank?: string;
  /** Bought in the Store with real money: the product (catalog.ts PRODUCTS) that gives it. */
  product?: string;
  /** Retired products whose buyers have it too (the old hoodies, 1 Dec 2026). */
  was?: string[];
  /** It covers the head: no hair shows under it. */
  coversHair?: boolean;
  /** Its swatch on the tile (a colourway's cloth and trim, a skin tone), as CSS colours. */
  swatch?: [string, string?];
}

export const KIT: readonly KitItem[] = [
  // the defaults
  { id: "locs", slot: "hair", name: "Ochre Locs", blurb: "Her own long locs, rolled in red ochre, gathered at the crown.", rarity: "common" },
  { id: "bare", slot: "face", name: "Bare Face", blurb: "Nothing between you and them.", rarity: "common" },
  { id: "spear", slot: "back", name: "Iron Spear", blurb: "ÀṢẸ's own spear, across her back (the Warrior goes bare-backed).", rarity: "common" },
  { id: "jaguar", slot: "skin", name: "Jaguar", blurb: "Jaguar pelt, a Maasai red shuka, black war trousers.", rarity: "common", swatch: ["#a8221a", "#e0902a"] },
  { id: "plain", slot: "flair", name: "Recruit", blurb: "A plain frame. Every frame after it is earned.", rarity: "common" },
  // hair, for CP
  { id: "afro", slot: "hair", name: "Crown Afro", blurb: "A full, round afro.", rarity: "rare", cp: 1800 },
  { id: "cornrows", slot: "hair", name: "Cornrow Braids", blurb: "Cornrows into long braids, bound in gold.", rarity: "rare", cp: 1800 },
  { id: "nubian", slot: "hair", name: "Nubian Bob", blurb: "The thick, layered bob of Nubia's archers.", rarity: "rare", cp: 1500 },
  { id: "headwrap", slot: "hair", name: "War Wrap", blurb: "A madder-red cloth wound high round the head.", rarity: "rare", cp: 1200 },
  // skins (colourways)
  { id: "ash", slot: "skin", name: "Ash Ghost", blurb: "White clay and a snow-leopard pelt: seen once, at dawn.", rarity: "epic", cp: 2500, swatch: ["#3a3b40", "#d6d6da"] },
  { id: "night", slot: "skin", name: "Night Raid", blurb: "Black panther pelt, oxblood cloth, dark bronze. On the Warrior: violet.", rarity: "rare", rank: "pro-2", was: ["outfit_midnight"], swatch: ["#3a1660", "#b58cff"] },
  { id: "jade", slot: "skin", name: "Mayan Jade", blurb: "Jade and turquoise, a jaguar knight's colours.", rarity: "epic", rank: "master-1", was: ["outfit_ankara"], swatch: ["#0f5a4a", "#9fe8c8"] },
  { id: "royal", slot: "skin", name: "Royal Gold", blurb: "Gold cloth, a gold leopard, polished gold.", rarity: "legendary", rank: "grandmaster-2", was: ["outfit_gold"], swatch: ["#23207a", "#e0b23c"] },
  // rank rewards: masks, weapons, frames
  { id: "frame_bronze", slot: "flair", name: "Bronze Spear", blurb: "A bronze frame, crossed spears.", rarity: "rare", rank: "rookie-3" },
  { id: "iron_spear", slot: "back", name: "Long Spear", blurb: "A long iron-headed spear on an ash shaft.", rarity: "rare", rank: "pro-1" },
  { id: "tribal_mask", slot: "face", name: "Elder's Mask", blurb: "A carved, beaded mask: the face of the ancestors.", rarity: "epic", rank: "pro-3" },
  { id: "frame_silver", slot: "flair", name: "Silver Shield", blurb: "A silver frame round a shield's boss.", rarity: "rare", rank: "legendary-1" },
  { id: "war_axe", slot: "back", name: "War Axe", blurb: "A broad axe, its haft bound in red.", rarity: "epic", rank: "legendary-2" },
  { id: "war_shield", slot: "back", name: "War Shield", blurb: "A painted hide shield across her back.", rarity: "epic", rank: "legendary-3" },
  { id: "frame_gold", slot: "flair", name: "Gold Crown", blurb: "A gold frame under a war crown.", rarity: "legendary", rank: "master-2" },
  { id: "shotel", slot: "back", name: "Shotel", blurb: "Ethiopia's sickle sword: it reaches round a shield.", rarity: "legendary", rank: "master-3" },
  { id: "pharaoh_mask", slot: "face", name: "Pharaoh's Mask", blurb: "The gold of the boy king, worn into battle.", rarity: "legendary", rank: "grandmaster-3", coversHair: true },
  { id: "frame_mythic", slot: "flair", name: "Mythic Flame", blurb: "A frame that burns.", rarity: "mythic", rank: "mythic-1" },
  // 1 Dec 2026, evening: colourways bought in the Store (catalog.ts), on either operator
  { id: "obsidian", slot: "skin", name: "Obsidian Gold", blurb: "Black and gold, the colours of a king's guard. On the Warrior: gold.", rarity: "legendary", product: "way_obsidian", swatch: ["#121214", "#e8b54a"] },
  { id: "bloodmoon", slot: "skin", name: "Blood Moon", blurb: "Crimson pelt and black cloth under a red moon. On the Warrior: a hotter red.", rarity: "legendary", product: "way_bloodmoon", swatch: ["#a80a14", "#ff4a22"] },
  // 7 Dec 2026: skin tones (free: everyone's own skin) and fifteen colourways, on every operator
  { id: "natural", slot: "tone", name: "Natural", blurb: "The operator's own skin.", rarity: "common", swatch: ["#5a3322"] },
  { id: "ebony", slot: "tone", name: "Ebony", blurb: "The deepest brown-black.", rarity: "common", swatch: ["#3b2219"] },
  { id: "umber", slot: "tone", name: "Umber", blurb: "Deep, cool brown.", rarity: "common", swatch: ["#4a2c1f"] },
  { id: "mahog", slot: "tone", name: "Mahogany", blurb: "Rich red-brown.", rarity: "common", swatch: ["#5c3424"] },
  { id: "chestn", slot: "tone", name: "Chestnut", blurb: "Warm dark brown.", rarity: "common", swatch: ["#6e412b"] },
  { id: "cocoa", slot: "tone", name: "Cocoa", blurb: "Medium-deep brown.", rarity: "common", swatch: ["#7d4b32"] },
  { id: "bronze", slot: "tone", name: "Bronze", blurb: "Sun-warmed brown.", rarity: "common", swatch: ["#8d5a3b"] },
  { id: "caramel", slot: "tone", name: "Caramel", blurb: "Golden brown.", rarity: "common", swatch: ["#a06a45"] },
  { id: "honey", slot: "tone", name: "Honey", blurb: "Light golden brown.", rarity: "common", swatch: ["#b67e55"] },
  { id: "golden", slot: "tone", name: "Golden", blurb: "Light, warm and golden.", rarity: "common", swatch: ["#c8946a"] },
  { id: "sand", slot: "tone", name: "Sand", blurb: "Light, warm beige.", rarity: "common", swatch: ["#dcae86"] },
  { id: "kente", slot: "skin", name: "Kente Emerald", blurb: "Kente's green and gold, woven for a king.", rarity: "epic", cp: 2000, swatch: ["#0e6b3c", "#f2c418"] },
  { id: "adire", slot: "skin", name: "Adire Indigo", blurb: "Yoruba indigo resist-dye, gold at the edges.", rarity: "epic", cp: 2000, swatch: ["#1d2a6b", "#e9b84a"] },
  { id: "ivory", slot: "skin", name: "Ivory & Gold", blurb: "White cloth and gold: a chief's festival best.", rarity: "epic", cp: 2200, swatch: ["#e6dcc6", "#c9902a"] },
  { id: "sahara", slot: "skin", name: "Sahara Dune", blurb: "Sand and saddle-brown, for the long crossing.", rarity: "rare", cp: 1500, swatch: ["#c98a4a", "#6b3a1e"] },
  { id: "savanna", slot: "skin", name: "Savanna Olive", blurb: "Olive and grass-gold: hard to see in the bush.", rarity: "rare", cp: 1500, swatch: ["#6b7a2e", "#d9a441"] },
  { id: "coral", slot: "skin", name: "Coral Coast", blurb: "Coral and turquoise from the Swahili shore.", rarity: "rare", cp: 1800, swatch: ["#e0533a", "#2bb3a8"] },
  { id: "maasai", slot: "skin", name: "Maasai Scarlet", blurb: "Scarlet shuka, cobalt beads.", rarity: "rare", cp: 1800, swatch: ["#c8102e", "#1f4fbf"] },
  { id: "nile", slot: "skin", name: "Nile Teal", blurb: "River teal and temple gold.", rarity: "rare", cp: 1800, swatch: ["#16838e", "#e3c565"] },
  { id: "himba", slot: "skin", name: "Himba Ochre", blurb: "Red ochre and cream, the Himba's colours.", rarity: "rare", cp: 1500, swatch: ["#b5541c", "#e8d2a6"] },
  { id: "harmat", slot: "skin", name: "Harmattan Haze", blurb: "Dust-blue and bone: the dry wind's colours.", rarity: "epic", cp: 2000, swatch: ["#9fb4c4", "#f0ece0"] },
  { id: "sunset", slot: "skin", name: "Lagos Sunset", blurb: "Orange and purple over the lagoon.", rarity: "rare", rank: "rookie-2", swatch: ["#ff7a1a", "#8a1fb0"] },
  { id: "bush", slot: "skin", name: "Bush Commando", blurb: "Forest drab and khaki, for the long patrol.", rarity: "rare", rank: "pro-2", swatch: ["#2f3a22", "#8a7a4a"] },
  { id: "zulu", slot: "skin", name: "Zulu Shield", blurb: "Black and white, like an impi's cowhide shield.", rarity: "epic", rank: "legendary-1", swatch: ["#161616", "#f2f2f2"] },
  { id: "rosegold", slot: "skin", name: "Rose Gold Queen", blurb: "Wine-dark cloth, rose-gold trims.", rarity: "legendary", rank: "master-1", swatch: ["#6a1838", "#f0b8a0"] },
  { id: "neon", slot: "skin", name: "Afrofuture Neon", blurb: "Black cloth, neon-cyan trims: the future, from here.", rarity: "legendary", rank: "grandmaster-1", swatch: ["#141420", "#22e6c8"] },
  // 8 Dec 2026 (the owner: the Warrior goes bald, his headdress is bought): his own, as he was sent
  { id: "feathers", slot: "hair", name: "Feather Crown", blurb: "The African Warrior's beaded headband and crown of feathers.", rarity: "legendary", cp: 3000 },
  // 8 Dec 2026: characters (light, on their own rigs and moves: op.ts CHARS), bought with CP, worn in the Warrior's place
  { id: "warrior", slot: "char", name: "African Warrior", blurb: "Everyone's operator: his own rig and moves.", rarity: "common" },
  { id: "soldier", slot: "char", name: "Future Soldier", blurb: "Armoured, helmeted, ready. \"Futuristic soldier (lowpoly)\" by SlagPerch 3D (CC BY 4.0).", rarity: "epic", cp: 4000 },
  { id: "viking", slot: "char", name: "Viking", blurb: "Iron helm, mail and fur from the north. \"Viking (lowpoly)\" by SlagPerch 3D (CC BY 4.0).", rarity: "epic", cp: 4000 },
];

export const KIT_BY_ID: Record<string, KitItem> = Object.fromEntries(KIT.map((k) => [k.id, k]));
export const KIT_DEFAULT: Record<KitSlot, string> = { hair: "locs", face: "bare", back: "spear", skin: "jaguar", flair: "plain", tone: "natural", char: "warrior" };
/** The plain kit on the wire (every slot its default). */
export const WIRE_DEFAULT = ".".repeat(KIT_SLOTS.length - 1);
const NONE: ReadonlySet<string> = new Set();

export type Worn = Record<KitSlot, string>;

/** "hair.face.back.skin.flair.tone.char" (the wire's `fg`); defaults come out empty, so the plain kit is "......". */
export function wornToWire(w: Worn): string {
  return KIT_SLOTS.map((s) => (w[s] === KIT_DEFAULT[s] ? "" : w[s])).join(".");
}

/** A worn kit from the wire or a save: unknown or misplaced ids fall back to the slot's default. */
export function wornFrom(s: unknown): Worn {
  const parts = typeof s === "string" ? s.split(".") : [];
  const out = { ...KIT_DEFAULT };
  KIT_SLOTS.forEach((slot, i) => {
    const it = KIT_BY_ID[parts[i] ?? ""];
    if (it && it.slot === slot) out[slot] = it.id;
  });
  return out;
}

/** The ladder index an item's rank needs (−1: no rank). */
export function rankNeed(it: KitItem): number {
  return it.rank ? divisionIndex(it.rank) : -1;
}

/** Was it given by a product the player owns (bought now, or a retired one bought before)? */
function byProduct(it: KitItem, owned: ReadonlySet<string>): boolean {
  return (!!it.product && owned.has(it.product)) || (it.was?.some((p) => owned.has(p)) ?? false);
}

/** Is an item had by someone with these CP purchases, this much XP and these Store purchases? */
export function hasItem(it: KitItem, bought: ReadonlySet<string>, xp: number, owned: ReadonlySet<string> = NONE): boolean {
  if (byProduct(it, owned)) return true;
  if (it.product) return false;
  if (it.rank) return rankOf(xp).k >= rankNeed(it);
  if (it.cp) return bought.has(it.id);
  return true;
}

/** Only what a player has; anything else back to the default. (CP items are kept on the phone, as CP is.) */
export function wornOwned(w: Worn, bought: ReadonlySet<string>, xp: number, owned: ReadonlySet<string> = NONE): Worn {
  const out = { ...w };
  for (const s of KIT_SLOTS) { const it = KIT_BY_ID[out[s]]; if (!it || it.slot !== s || !hasItem(it, bought, xp, owned)) out[s] = KIT_DEFAULT[s]; }
  return out;
}

/**
 * The server's check: a rank item only from its rank, on the server's count of XP; a Store item only with its
 * purchase (the ticket's, checked with Lagos Life); CP items by id only.
 */
export function wornAllowed(fg: unknown, xp: number, owned: ReadonlySet<string> = NONE): string {
  const w = wornFrom(fg);
  for (const s of KIT_SLOTS) {
    const it = KIT_BY_ID[w[s]];
    if (byProduct(it, owned)) continue;
    if (it.product || (it.rank && rankOf(xp).k < rankNeed(it))) w[s] = KIT_DEFAULT[s];
  }
  return wornToWire(w);
}

/** The rank rewards a climb from one XP to another unlocks, lowest first (for the reward screen). */
export function rewardsBetween(xpFrom: number, xpTo: number): KitItem[] {
  const a = rankOf(xpFrom).k, b = rankOf(xpTo).k;
  if (b <= a) return [];
  return KIT.filter((it) => it.rank && rankNeed(it) > a && rankNeed(it) <= b).sort((x, y) => rankNeed(x) - rankNeed(y));
}

/** "Legendary III": a rank id's name. */
export function rankName(id: string): string {
  const k = divisionIndex(id);
  if (k < 0) return id;
  return `${TIERS[Math.floor(k / 3)].name} ${["I", "II", "III"][k % 3]}`;
}

/** Bought CP items: a saved list, cleaned (known CP items, once each). */
export function cleanBought(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === "string" && !!KIT_BY_ID[x]?.cp))];
}
