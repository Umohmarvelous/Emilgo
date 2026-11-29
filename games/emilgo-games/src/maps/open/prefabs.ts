// The open worlds' building blocks (SPEC-V3 §6): each prefab's size, its
// variant's numbers, and its solid parts. Pure and shared: the server builds
// the same walls, roofs and stairs from the same layout. How a prefab LOOKS is
// the client's business (maps/open/art.ts), from the same numbers.
//
// Local axes: the prefab's front faces +z, its width runs along x, the origin
// is the middle of its footprint on the ground. A placement turns it by `rot`
// (three's rotateY) and moves it to (x, z).

import { PROPS, type PropDef } from "./propTable";
import type { Surface } from "../registry";
import type { Solid } from "../../game/core/space";

/** A billboard's two sizes (variant 0: a city board, 1: the smaller board of an older street); maps/open/billboards.ts. */
export const BOARD_SIZE = [
  { w: 8, h: 4, y: 5 },
  { w: 6, h: 3, y: 4 },
] as const;
/**
 * v6 max (3.6): a portrait LED tower (variant bit 4): a tall face on a plinth, lit at night. Variant bit 2: a
 * two-sided board (the pole under the panel's middle, a face on each side).
 */
export const PORTRAIT_SIZE = { w: 3.2, h: 6, y: 1.5 } as const;
/** A board's face size by its placement variant. */
export const boardSize = (v: number): { w: number; h: number; y: number } => ((v & 4) !== 0 ? PORTRAIT_SIZE : BOARD_SIZE[v & 1]);

/** A billboard panel's depth (m): the face sits on its front. */
export const BOARD_DEPTH = 0.5;

/** A variant's numbers, from its seed: the same seed, the same building, everywhere. */
export function vrand(v: number): () => number {
  let a = (v ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Placement {
  prefab: PrefabId;
  x: number;
  z: number;
  rot: number;
  /** Variant seed. */
  v: number;
  /** v9 (row 17): the height it stands at (its pad on the hills; absent: 0, level ground). */
  y?: number;
}

/** A solid in the prefab's own axes. */
export interface Part {
  x: number;
  z: number;
  hx: number;
  hz: number;
  rot?: number;
  y0: number;
  y1: number;
  y2?: number;
  kind?: "box" | "ramp" | "pit";
  surface?: Surface;
}

const box = (x: number, z: number, w: number, d: number, y0: number, y1: number, surface: Surface = "concrete"): Part => ({ x, z, hx: w / 2, hz: d / 2, y0, y1, surface });

/**
 * v6 (the owner: "remove all old cars"; "I do not want players to be able to run into anything"): props the worlds
 * may place (built, and no cars), and which stop you: the table's solid ones, and anything else up past a step
 * (0.45 m) that isn't a plant, since a body passing through it looks wrong. Low things you step over.
 */
const NO_PLACE: ReadonlySet<string> = new Set(["covered_car"]);
const SOFT: ReadonlySet<string> = new Set(["fern_02", "shrub_03", "shrub_sorrel_01", "weed_plant_02", "dead_quiver_branch_01", "dry_branches_medium_01"]);
export function propPlaced(q: PropDef): boolean {
  return q.built && !NO_PLACE.has(q.id);
}
export function propSolid(q: PropDef): boolean {
  return q.solid || (q.h >= 0.45 && !SOFT.has(q.id));
}

/** A prop placement's table row (its variant's low byte). */
export function propOf(v: number): PropDef {
  return PROPS[(v & 255) % PROPS.length];
}

// ── Each prefab's numbers ─────────────────────────────────────────────────────

export interface HouseP { w: number; d: number; h: number; roof: "zinc" | "tiles"; wall: number; fence: boolean; model: number; skin: number; k: number; plotW: number; plotD: number }

/**
 * v9 (the owner: "use the realistic buildings like the b1 ... uniform buildings but not identical, each block will
 * be different"): the Family House Collection's six houses (tools/assets/houses.mjs, CC0): width, depth and height
 * in metres, and how high their walls stand under the roof (the solid: a pitched roof isn't stood on). A house
 * placement is one of them, in one of three wall finishes, a little bigger or smaller; the server's walls come
 * from these numbers, so they must match the tool's.
 */
export const HOUSE_MODELS: readonly (readonly [w: number, d: number, h: number, walls: number])[] = [
  [12.32, 8.19, 5.6, 0.48],
  [8.84, 8.48, 6.38, 0.48],
  [8.88, 6.45, 5.16, 0.5],
  [7.04, 7.66, 5.35, 0.55],
  [6.4, 7.25, 5.03, 0.96],
  [6.05, 6.7, 4.74, 0.96],
];
export interface StoreyP { w: number; d: number; floors: number; fh: number; stairs: boolean; tank: boolean; wall: number; shop: boolean }
export interface ShopsP { w: number; d: number; h: number; units: number; wall: number }
export interface OfficeP { w: number; d: number; floors: number; glass: boolean; wall: number }
export interface CompoundP { w: number; d: number; wall: number }
export interface HutP { r: number }
export interface MudP { w: number; d: number }

/** The id of every prefab. */
export type PrefabId =
  | "house" | "storey" | "shops" | "office" | "compound" | "courtyard"
  | "church" | "mosque" | "school" | "petrol" | "watertower" | "mast" | "viewing" | "buspark" | "market" | "suya"
  | "uncompleted" | "kiosk" | "generator" | "pole" | "wreck" | "danfo" | "busstop" | "footbridge" | "overbridge"
  | "tree" | "palm" | "bush" | "baobab" | "hut" | "mudhouse" | "farm" | "palmwine" | "chief" | "borehole"
  | "mechanic" | "barber" | "carpenter" | "carriage" | "okada" | "genalley" | "plaza" | "wall" | "billboard"
  // v4 Phase 7: the big world's places (maps/open/max.ts).
  | "pine" | "rock" | "cabin" | "rangertower" | "turbine" | "containers" | "crane" | "warehouse" | "tank" | "flarestack"
  | "pipes" | "hangar" | "ctower" | "planewreck" | "dune" | "mangrove" | "stilt" | "club" | "stand" | "glasstower"
  // v5: Frostline's spruce, snow on every tier.
  | "snowpine"
  // v6 max (3.3): the swamp's drowned trees; the Dune Sea's canyon walls.
  | "deadtree" | "ridge" | "ruin"
  // v4 rework R9: a CC0 model from the props' table (v & 255 is its index in PROPS).
  | "prop"
  // v9: a factory hall in its chain-link yard (a gate to the front).
  | "factory";

/** v9 (B8): a factory's yard: its size, the chain-link's height, the gate's width, where the hall stands in it. */
export const FACTORY_YARD = { w: 40, d: 36, h: 2.4, gate: 9, hallZ: -4 } as const;

export function houseP(v: number): HouseP {
  const r = vrand(v);
  // The plot, as it always was (the layout packs the streets by it: the starts and the boards stay where they are).
  const plotW = 9 + r() * 3;
  const plotD = 8 + r() * 2;
  const roof = r() < 0.6 ? "zinc" : "tiles";
  const wall = Math.floor(r() * 8);
  const fence = r() < 0.55;
  // v9: on it, one of the six houses in one of three finishes, as big as the plot allows (a touch smaller now and then).
  const model = Math.floor(r() * HOUSE_MODELS.length);
  const skin = Math.floor(r() * 3);
  const [mw, md, mh, walls] = HOUSE_MODELS[model];
  const k = Math.min(plotW / mw, plotD / md) * (0.92 + r() * 0.08);
  return { w: mw * k, d: md * k, h: Math.max(2.8, mh * walls * k), roof, wall, fence, model, skin, k, plotW, plotD };
}
export function storeyP(v: number): StoreyP {
  const r = vrand(v);
  const floors = r() < 0.7 ? 2 : 3;
  return { w: 11 + r() * 3, d: 10 + r() * 2, floors, fh: 3.2, stairs: floors === 2, tank: r() < 0.8, wall: Math.floor(r() * 8), shop: r() < 0.45 };
}
export function shopsP(v: number): ShopsP {
  const r = vrand(v);
  const units = 3 + Math.floor(r() * 4);
  return { w: units * 4.2, d: 6, h: 3.6, units, wall: Math.floor(r() * 8) };
}
export function officeP(v: number): OfficeP {
  const r = vrand(v);
  // v4 rework: a modern city's office blocks, 5 to 12 floors, most of them glass.
  return { w: 15 + r() * 4, d: 11 + r() * 3, floors: 5 + Math.floor(r() * 8), glass: r() < 0.65, wall: Math.floor(r() * 8) };
}
export function compoundP(v: number): CompoundP {
  const r = vrand(v);
  return { w: 22 + r() * 4, d: 16 + r() * 2, wall: Math.floor(r() * 8) };
}
export function hutP(v: number): HutP {
  return { r: 2 + vrand(v)() * 0.6 };
}
export function mudP(v: number): MudP {
  const r = vrand(v);
  return { w: 6.5 + r() * 2, d: 5 + r() * 1.5 };
}

/** Footprint (w × d) of a prefab variant: the layout keeps footprints apart. */
export function footprint(id: PrefabId, v: number): [number, number] {
  switch (id) {
    case "house": { const p = houseP(v); return [p.plotW + (p.fence ? 2 : 0), p.plotD + (p.fence ? 3 : 0)]; }
    case "storey": { const p = storeyP(v); return [p.w + (p.stairs ? 1.6 : 0), p.d]; }
    case "shops": { const p = shopsP(v); return [p.w, p.d + 2]; }
    case "office": { const p = officeP(v); return [p.w, p.d]; }
    case "compound": { const p = compoundP(v); return [p.w, p.d]; }
    case "courtyard": return [COURTYARD.w, COURTYARD.d];
    case "church": return [16, 28];
    case "mosque": return [20, 20];
    case "school": return [44, 30];
    case "petrol": return [26, 20];
    case "watertower": return [8, 8];
    case "mast": return [9, 9];
    case "viewing": return [16, 12];
    case "buspark": return [40, 52];
    case "market": return [44, 60];
    case "suya": return [9, 7];
    case "uncompleted": return [14, 11];
    case "kiosk": return [2.6, 2.6];
    case "generator": return [1.2, 0.9];
    case "pole": return [0.4, 0.4];
    case "billboard": return (v & 4) !== 0 ? [PORTRAIT_SIZE.w + 0.6, BOARD_DEPTH + 0.5] : [1.4, 1.4];
    case "wreck": return [2, 4.4];
    case "danfo": return [2.1, 4.8];
    case "busstop": return [6, 2.4];
    case "footbridge": return [3.4, 26];
    case "overbridge": return [3, 32];
    case "tree": return [2, 2];
    case "palm": return [1.2, 1.2];
    case "bush": return [1.6, 1.6];
    case "baobab": return [6, 6];
    case "hut": { const p = hutP(v); return [p.r * 2 + 0.4, p.r * 2 + 0.4]; }
    case "mudhouse": { const p = mudP(v); return [p.w, p.d + 1.4]; }
    case "farm": return [22, 16];
    case "palmwine": return [8, 6];
    case "chief": return [30, 26];
    case "borehole": return [5, 5];
    case "mechanic": return [16, 12];
    case "barber": return [4, 3.5];
    case "carpenter": return [8, 6];
    case "carriage": return [3.2, 16];
    case "okada": return [8, 4];
    case "genalley": return [5, 24];
    case "plaza": return [12, 12];
    case "wall": return [10, 0.3];
    case "pine":
    case "snowpine":
      return [2.4, 2.4];
    case "rock": { const s = 1.2 + (v % 7) * 0.4; return [s * 2, s * 1.6]; }
    case "prop": { const q = propOf(v); return [q.w, q.d]; }
    case "cabin": return [7, 6];
    case "rangertower": return [5, 5];
    case "turbine": return [6, 6];
    case "containers": return [6.4, 12.6];
    case "crane": return [14, 10];
    case "warehouse": return [30, 22];
    case "factory": return [FACTORY_YARD.w, FACTORY_YARD.d];
    case "tank": { const r = 7 + (v % 4) * 1.5; return [r * 2 + 1, r * 2 + 1]; }
    case "flarestack": return [4, 4];
    case "pipes": return [3, 24];
    case "hangar": return [36, 30];
    case "ctower": return [7, 7];
    case "planewreck": return [24, 22];
    case "dune": { const w = 18 + (v % 5) * 4; return [w, 10]; }
    case "mangrove": return [4, 4];
    case "deadtree": return [1.6, 1.6];
    case "ridge": return [44 + (v % 4) * 8, 30];
    case "ruin": { const p = ruinP(v); return [p.w + 1, p.d + 1]; }
    case "stilt": return [7, 7];
    case "club": return [22, 16];
    case "stand": return [60, 12];
    case "glasstower": { const w = 18 + (v % 3) * 4; return [w, w]; }
  }
}

/** A house's front path through its fence. */
export const GATE = 2.4;

/** v7 (2.6): a pine's lowest boughs clear this (m), so a body walks under them to the trunk (art.ts, impostors.ts). */
export const PINE_CLEAR = 1.9;

/** The solid parts of a prefab variant, in its own axes. */
/**
 * The Face-me-I-face-you courtyard (Compound Wars, SPEC-V3 §9 #7; Phase 6):
 * a walled yard with four rooms down each side, each with a doorway onto the
 * yard (the doors themselves are the rooms module's), a flat roof over each
 * row, the gate at the front (+z). Rooms run back to front on the left (−x),
 * then on the right.
 */
export const COURTYARD = { w: 30, d: 24, deep: 5, long: 5, door: 1.2, wall: 3.2, roof: 3.0, t: 0.2 } as const;

export interface CourtRoom {
  /** 0–7: left row back to front, then the right row. */
  index: number;
  /** The room's inside: centre, half sizes along its own axes, the placement's turn. */
  x: number;
  z: number;
  hx: number;
  hz: number;
  rot: number;
  /** The doorway: its centre, which way is out (to the yard), its width. */
  door: { x: number; z: number; nx: number; nz: number; w: number };
}

function courtyardParts(): Part[] {
  const C = COURTYARD;
  const out: Part[] = [];
  const W = C.w;
  const D = C.d;
  const t = C.t;
  // The outer wall (the rooms' backs), the gate at the front.
  out.push(box(0, -D / 2 + t / 2, W, t, 0, C.wall));
  out.push(box(-W / 2 + t / 2, 0, t, D, 0, C.wall));
  out.push(box(W / 2 - t / 2, 0, t, D, 0, C.wall));
  const gate = 4;
  const side = (W - gate) / 2;
  out.push(box(-W / 2 + side / 2, D / 2 - t / 2, side, t, 0, C.wall));
  out.push(box(W / 2 - side / 2, D / 2 - t / 2, side, t, 0, C.wall));
  const z0 = -(C.long * 4) / 2;
  for (const sx of [-1, 1]) {
    const inner = sx * (W / 2 - t - C.deep);
    // The partitions between rooms (and the row's ends).
    for (let i = 0; i <= 4; i++) out.push(box(sx * (W / 2 - t - C.deep / 2), z0 + i * C.long, C.deep, t, 0, C.wall));
    // The wall onto the yard, with a doorway in each room.
    for (let i = 0; i < 4; i++) {
      const zc = z0 + (i + 0.5) * C.long;
      const seg = (C.long - C.door) / 2;
      out.push(box(inner, zc - C.door / 2 - seg / 2, t, seg, 0, C.wall));
      out.push(box(inner, zc + C.door / 2 + seg / 2, t, seg, 0, C.wall));
      // Over the doorway: the lintel.
      out.push(box(inner, zc, t, C.door, 2.2, C.wall));
    }
    // The row's flat roof.
    out.push(box(sx * (W / 2 - t - C.deep / 2), 0, C.deep + t, C.long * 4 + t, C.roof, C.roof + 0.2));
  }
  return out;
}

/** The courtyard's rooms in the world, for a placement of it. */
export function courtyardRooms(p: Placement): CourtRoom[] {
  const C = COURTYARD;
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const world = (x: number, z: number): [number, number] => [p.x + x * c + z * s, p.z - x * s + z * c];
  const out: CourtRoom[] = [];
  const z0 = -(C.long * 4) / 2;
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const zc = z0 + (i + 0.5) * C.long;
      const [x, z] = world(sx * (C.w / 2 - C.t - C.deep / 2), zc);
      const [dx, dz] = world(sx * (C.w / 2 - C.t - C.deep), zc);
      // Out of the room is towards the yard's middle (−sx along the local x).
      const nx = -sx * c;
      const nz = sx * s;
      out.push({ index: out.length, x, z, hx: C.deep / 2 - C.t, hz: C.long / 2 - C.t, rot: p.rot, door: { x: dx, z: dz, nx, nz, w: C.door } });
    }
  }
  return out;
}

export function parts(id: PrefabId, v: number): Part[] {
  const out: Part[] = [];
  switch (id) {
    case "courtyard":
      return courtyardParts();
    case "house": {
      const p = houseP(v);
      out.push(box(0, p.fence ? -1.5 : 0, p.w, p.d, 0, p.h));
      if (p.fence) fenceRing(out, p.plotW + 2, p.plotD + 3, 1.8, GATE);
      break;
    }
    case "storey": {
      const p = storeyP(v);
      const h = p.floors * p.fh + 0.3;
      const bx = p.stairs ? -0.8 : 0;
      out.push(box(bx, 0, p.w, p.d, 0, h));
      if (p.stairs) {
        // Outside stairs up the right-hand wall, rising towards the back, onto the roof.
        const sx = bx + p.w / 2 + 0.75;
        out.push({ x: sx, z: 0.2, hx: 0.75, hz: p.d / 2 - 0.2, y0: 0, y1: 0, y2: h, kind: "ramp", rot: Math.PI, surface: "concrete" });
        // A parapet round the roof, open where the stairs arrive.
        out.push(box(bx, p.d / 2 - 0.1, p.w, 0.2, h, h + 0.9));
        out.push(box(bx - p.w / 2 + 0.1, 0, 0.2, p.d, h, h + 0.9));
        out.push(box(bx + p.w / 2 - 0.1, 0.9, 0.2, p.d - 1.8, h, h + 0.9));
        out.push(box(bx, -p.d / 2 + 0.1, p.w, 0.2, h, h + 0.9));
      }
      if (p.tank) out.push(box(bx - p.w / 4, -p.d / 4, 1.4, 1.4, h, h + 2.4, "metal"));
      break;
    }
    case "shops": {
      const p = shopsP(v);
      out.push(box(0, -1, p.w, p.d, 0, p.h));
      break;
    }
    case "office": {
      const p = officeP(v);
      out.push(box(0, 0, p.w, p.d, 0, p.floors * 3.3 + 0.5));
      break;
    }
    case "compound": {
      const p = compoundP(v);
      // Two rows of rooms facing a yard; a wall round all of it, the gate at the front.
      out.push(box(0, -p.d / 2 + 2.6, p.w - 0.6, 4.6, 0, 3.2));
      out.push(box(0, p.d / 2 - 2.6, p.w - 0.6, 4.6, 0, 3.2));
      fenceRing(out, p.w, p.d, 2.3, 3.2);
      break;
    }
    case "church":
      out.push(box(0, -2, 14, 24, 0, 7.5));
      out.push(box(0, 11.5, 5, 5, 0, 16));
      break;
    case "mosque":
      out.push(box(0, 0, 16, 16, 0, 6));
      out.push(box(7.5, 7.5, 2.6, 2.6, 0, 22));
      break;
    case "school":
      out.push(box(0, -9, 36, 8, 0, 3.8));
      out.push(box(-16, 11, 0.3, 0.3, 0, 9));
      fenceRing(out, 44, 30, 1.6, 4);
      break;
    case "petrol":
      for (const [x, z] of [[-6, -1], [6, -1], [-6, 5], [6, 5]]) out.push(box(x, z, 0.6, 0.6, 0, 5.2));
      out.push(box(0, 2, 18, 10, 5.0, 5.6, "metal"));
      for (const x of [-3, 3]) for (const z of [0.5, 3.5]) out.push(box(x, z, 0.8, 0.6, 0, 1.6, "metal"));
      out.push(box(0, -7, 9, 5, 0, 3.4));
      break;
    case "watertower":
      for (const [x, z] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]]) out.push(box(x, z, 0.4, 0.4, 0, 14));
      out.push(box(0, 0, 6.4, 6.4, 14, 18.5, "metal"));
      break;
    case "mast":
      out.push(box(0, 0, 3, 3, 0, 34, "metal"));
      out.push(box(2.8, 2.8, 2.6, 2.2, 0, 2.6, "metal"));
      fenceRing(out, 9, 9, 2.2, 1.6);
      break;
    case "viewing":
      out.push(box(0, -1, 14, 10, 0, 4.2));
      out.push(box(6.2, 5.2, 1.4, 0.9, 0, 1.0, "metal"));
      break;
    case "buspark":
      // The shade over the loading bays: posts only (you walk under its roof).
      for (let i = 0; i < 6; i++) for (const z of [-4, 4]) out.push(box(-15 + i * 6, z - 14, 0.3, 0.3, 0, 4.2));
      out.push(box(0, -14, 34, 10, 4.0, 4.4, "metal"));
      for (const x of [-12, 0, 12]) out.push(box(x, 21, 2.4, 2.4, 0, 2.7));
      // The vans (drawn by art.ts's van(), a little wider than v6's boxes with their mirrors).
      for (let i = 0; i < 5; i++) out.push(box(-14 + i * 7, 6, 2.8, 5.0, 0, 2.4, "metal"));
      for (let i = 0; i < 4; i++) out.push(box(-10.5 + i * 7, 13.5, 2.8, 5.0, 0, 2.4, "metal"));
      break;
    case "market": {
      // Rows of stalls with aisles between; a covered shed in the middle.
      for (let row = 0; row < 6; row++) {
        const z = -25 + row * 10;
        if (row === 2 || row === 3) continue;
        for (let i = 0; i < 9; i++) out.push(box(-18 + i * 4.5, z, 3.2, 2.6, 0, 1.0, "wood"));
      }
      for (const [x, z] of [[-10, -4.5], [10, -4.5], [-10, 4.5], [10, 4.5]]) out.push(box(x, z, 0.3, 0.3, 0, 4.6));
      out.push(box(0, 0, 24, 11, 4.4, 4.9, "metal"));
      for (let i = 0; i < 5; i++) out.push(box(-12 + i * 6, 0, 3.4, 2.0, 0, 0.9, "wood"));
      break;
    }
    case "suya":
      out.push(box(-2.2, -1.2, 2.4, 1.6, 0, 1.0, "metal"));
      out.push(box(2.4, -1.6, 2.6, 2.4, 0, 2.6));
      for (const x of [-3, 0, 3]) out.push(box(x, 2.2, 2.0, 0.4, 0, 0.45, "wood"));
      break;
    case "uncompleted": {
      // Bare columns, a first-floor slab you reach up a plank ramp, block piles.
      for (const x of [-6, -2, 2, 6]) for (const z of [-4.5, 0, 4.5]) out.push(box(x, z, 0.3, 0.3, 0, 3.0));
      out.push(box(0, 0, 12.6, 9.4, 3.0, 3.25));
      out.push({ x: 7.2, z: 0.6, hx: 0.55, hz: 4.4, y0: 0, y1: 0, y2: 3.25, kind: "ramp", rot: Math.PI, surface: "wood" });
      out.push(box(-4, -6.4, 2.2, 1.2, 0, 1.0));
      break;
    }
    case "kiosk":
      out.push(box(0, 0, 2.4, 2.4, 0, 2.6, "metal"));
      break;
    case "generator":
      out.push(box(0, 0, 1.1, 0.75, 0, 0.85, "metal"));
      break;
    case "pole":
      out.push(box(0, 0, 0.3, 0.3, 0, 9, "wood"));
      break;
    case "billboard": {
      // The steel pole behind the panel's middle, and the panel up top (the face is on its +z side).
      const q = boardSize(v);
      if ((v & 4) !== 0) {
        // v6 max: the portrait tower: one solid from the plinth to its top. v7 (2.6): the plinth is wider than the case.
        out.push(box(0, 0, q.w + 0.4, BOARD_DEPTH + 0.2, 0, q.y + q.h + 0.2, "metal"));
        out.push(box(0, 0, q.w + 0.6, BOARD_DEPTH + 0.5, 0, q.y - 0.1, "metal"));
        break;
      }
      // v6 max: a two-sided board's pole stands under the panel's middle (a face each side).
      out.push(box(0, (v & 2) !== 0 ? 0 : -0.45, 0.56, 0.56, 0, (v & 2) !== 0 ? q.y : q.y + q.h / 2, "metal"));
      out.push(box(0, 0, q.w + 0.3, BOARD_DEPTH, q.y - 0.15, q.y + q.h + 0.15, "metal"));
      break;
    }
    case "wreck":
      out.push(box(0, 0, 1.8, 4.2, 0, 1.35, "metal"));
      break;
    case "danfo":
      out.push(box(0, 0, 1.95, 4.65, 0, 2.35, "metal"));
      break;
    case "busstop":
      out.push(box(-2.6, 0.8, 0.15, 0.15, 0, 2.6, "metal"));
      out.push(box(2.6, 0.8, 0.15, 0.15, 0, 2.6, "metal"));
      out.push(box(0, 0.2, 5.8, 2.2, 2.6, 2.8, "metal"));
      out.push(box(0, 0.6, 4.2, 0.5, 0, 0.45, "metal"));
      break;
    case "footbridge":
      // A plank deck across the river, a little above the bank.
      out.push(box(0, 0, 3, 26, -0.2, 0.3, "wood"));
      out.push(box(-1.45, 0, 0.1, 26, 0.3, 1.2, "wood"));
      out.push(box(1.45, 0, 0.1, 26, 0.3, 1.2, "wood"));
      break;
    case "overbridge": {
      // A pedestrian bridge over the expressway: stairs up each end, a deck 6 m up.
      const H = 6;
      out.push(box(0, 0, 2.6, 16, H - 0.3, H, "metal"));
      out.push({ x: 0, z: -12, hx: 1.3, hz: 4, y0: 0, y1: 0, y2: H, kind: "ramp", surface: "metal" });
      out.push({ x: 0, z: 12, hx: 1.3, hz: 4, y0: 0, y1: H, y2: 0, kind: "ramp", surface: "metal" });
      out.push(box(-1.35, 0, 0.1, 16, H, H + 1.1, "metal"));
      out.push(box(1.35, 0, 0.1, 16, H, H + 1.1, "metal"));
      for (const z of [-7.6, 7.6]) for (const x of [-1, 1]) out.push(box(x, z, 0.35, 0.35, 0, H - 0.3, "metal"));
      break;
    }
    case "tree":
      out.push(box(0, 0, 0.6, 0.6, 0, 6, "wood"));
      break;
    case "palm":
      // v7 (2.6): the plane tree's trunk as drawn (v6: 0.5).
      out.push(box(0, 0, 0.7, 0.7, 0, 8, "wood"));
      break;
    case "bush":
      break;
    case "baobab":
      out.push(box(0, 0, 4.2, 4.2, 0, 9, "wood"));
      break;
    case "hut": {
      // v7 (2.6): the silo is round (radius r) and 4.4 m to its eaves: a dodecagon round it (v6: a square inside).
      const p = hutP(v);
      round(out, p.r, 0, 4.4, "metal");
      break;
    }
    case "mudhouse": {
      const p = mudP(v);
      out.push(box(0, -0.7, p.w, p.d, 0, 3.2));
      break;
    }
    case "farm":
      // Yam ridges: low enough to walk over (a step), bumpy underfoot.
      for (let i = 0; i < 8; i++) out.push(box(0, -7 + i * 2, 20, 0.7, 0, 0.32, "sand"));
      break;
    case "palmwine":
      for (const [x, z] of [[-3.6, -2.6], [3.6, -2.6], [-3.6, 2.6], [3.6, 2.6]]) out.push(box(x, z, 0.25, 0.25, 0, 2.8, "wood"));
      out.push(box(0, 0, 8, 6, 2.7, 3.0, "metal"));
      out.push(box(0, 1, 5, 0.5, 0, 0.45, "wood"));
      break;
    case "chief":
      out.push(box(0, -4, 16, 10, 0, 4.2));
      out.push(box(-10, 6, 4, 4, 0, 3.6));
      out.push(box(10, 6, 4, 4, 0, 3.6));
      fenceRing(out, 30, 26, 2.4, 4);
      break;
    case "borehole":
      out.push(box(0, 0, 4, 4, 0, 0.25));
      out.push(box(1.2, -1.2, 0.5, 0.5, 0.25, 1.3, "metal"));
      for (const [x, z] of [[-1.4, 1], [-0.2, 1], [-1.4, 2.2], [-0.2, 2.2]]) out.push(box(x, z - 1.4, 0.15, 0.15, 0.25, 3, "metal"));
      out.push(box(-0.8, 0.2, 1.6, 1.6, 3, 4.6, "metal"));
      break;
    case "mechanic":
      for (const [x, z] of [[-7, -5], [7, -5], [-7, 1], [7, 1]]) out.push(box(x, z, 0.3, 0.3, 0, 3.6, "metal"));
      out.push(box(0, -2, 15, 7.5, 3.5, 3.8, "metal"));
      out.push(box(-3.5, 3.5, 1.8, 4.2, 0, 1.35, "metal"));
      out.push(box(3.5, 4.5, 1.8, 4.2, 0, 1.35, "metal"));
      out.push(box(6.5, -3.5, 1.6, 1.6, 0, 1.0, "metal"));
      break;
    case "barber":
      out.push(box(0, -0.6, 3.2, 2.4, 0, 2.6, "wood"));
      break;
    case "carpenter":
      for (const [x, z] of [[-3.6, -2.6], [3.6, -2.6], [-3.6, 2.6], [3.6, 2.6]]) out.push(box(x, z, 0.25, 0.25, 0, 3.0, "wood"));
      out.push(box(0, 0, 8, 6, 2.9, 3.2, "metal"));
      out.push(box(-1, 0.5, 4, 1.2, 0, 0.9, "wood"));
      break;
    case "carriage":
      out.push(box(0, 0, 3, 15, 0.6, 4.2, "metal"));
      for (const z of [-5, 5]) out.push(box(0, z, 2.4, 1.4, 0, 0.6, "metal"));
      break;
    case "okada":
      for (let i = 0; i < 4; i++) out.push(box(-3 + i * 2, 0, 0.6, 1.9, 0, 1.1, "metal"));
      break;
    case "genalley":
      // A narrow lane between back walls, generators humming along it.
      out.push(box(-2.3, 0, 0.3, 24, 0, 3.4));
      out.push(box(2.3, 0, 0.3, 24, 0, 3.4));
      for (let i = 0; i < 4; i++) out.push(box(i % 2 ? 1.4 : -1.4, -9 + i * 6, 1.0, 0.7, 0, 0.85, "metal"));
      break;
    case "plaza":
      out.push(box(0, 0, 3, 3, 0, 0.55));
      for (const [x, z] of [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]]) out.push(box(x, z, 2.4, 0.5, 0, 0.45, "wood"));
      break;
    case "wall":
      out.push(box(0, 0, 10, 0.3, 0, 2.2));
      break;
    // ── v4 Phase 7: the big world's places ──
    case "pine":
    case "snowpine":
      // v7 (2.6): the trunk, flared at the foot; the boughs start above head height (art.ts, impostors.ts).
      out.push(box(0, 0, 0.7, 0.7, 0, 8, "wood"));
      break;
    case "prop": {
      const q = propOf(v);
      if (propSolid(q)) out.push(box(0, 0, q.w, q.d, 0, q.h, "metal"));
      break;
    }
    case "rock": {
      const s = 1.2 + (v % 7) * 0.4;
      out.push(box(0, 0, s * 1.7, s * 1.3, 0, s * 0.9, "concrete"));
      break;
    }
    case "cabin":
      out.push(box(0, 0, 6.4, 5.4, 0, 3.4, "wood"));
      break;
    case "rangertower":
      for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) out.push(box(x, z, 0.3, 0.3, 0, 9, "wood"));
      out.push(box(0, 0, 4.8, 4.8, 9, 9.25, "wood"));
      break;
    case "turbine":
      out.push(box(0, 0, 2.6, 2.6, 0, 46, "metal"));
      break;
    case "containers": {
      // Two or three high, a row of two: you can climb the low ones with a jump, not the stack.
      const hi = 2 + (v % 2);
      out.push(box(-1.6, 0, 2.5, 12.2, 0, 2.6 * hi, "metal"));
      out.push(box(1.6, 0, 2.5, 12.2, 0, 2.6 * (hi - 1), "metal"));
      break;
    }
    case "crane":
      for (const [x, z] of [[-6, -4], [6, -4], [-6, 4], [6, 4]]) out.push(box(x, z, 1, 1, 0, 30, "metal"));
      break;
    case "warehouse":
      out.push(box(0, 0, 30, 22, 0, 9, "metal"));
      break;
    case "factory":
      // v9: the hall toward the back of its yard; the yard's chain-link all round, a gate in the front.
      out.push(box(0, FACTORY_YARD.hallZ, 30, 22, 0, 9, "metal"));
      fenceRing(out, FACTORY_YARD.w, FACTORY_YARD.d, FACTORY_YARD.h, FACTORY_YARD.gate);
      break;
    case "tank": {
      // v7 (2.6): round (16 sides, radius r): three boxes turned 0°, 30°, 60° (a dodecagon round it; v6: a square inside).
      const r = 7 + (v % 4) * 1.5;
      round(out, r, 0, 12 + (v % 3) * 2, "metal");
      break;
    }
    case "flarestack":
      out.push(box(0, 0, 1.6, 1.6, 0, 34, "metal"));
      break;
    case "pipes":
      // v6 max (3.3, the v4 picture): a rack of pipes, a wall of them 2.3 m high.
      out.push(box(0, 0, 2.4, 24, 0, 2.3, "metal"));
      break;
    case "hangar":
      // v6 max (3.3, the v4 picture): a Quonset hut: one corrugated arch (radius 16) open at the front.
      // v7 (2.6): the side walls where the arch meets the ground (x ±16; v6: ±15.3).
      out.push(box(-15.9, 0, 0.7, 30, 0, 8, "metal"));
      out.push(box(15.9, 0, 0.7, 30, 0, 8, "metal"));
      out.push(box(0, -14.7, 32, 0.6, 0, 12, "metal"));
      out.push(box(0, 0, 32, 30, 15.6, 16, "metal"));
      break;
    case "ctower":
      out.push(box(0, 0, 4, 4, 0, 18, "concrete"));
      out.push(box(0, 0, 7, 7, 18, 21, "concrete"));
      break;
    case "planewreck": {
      // v7 (2.6): the fuselage as wide as drawn; the wing tilts (0.08 rad: its tip 1 m up on one side, near the
      // ground on the other), so four boxes follow it; the scorched debris beside it.
      out.push(box(0, 0, 5, 22, 0, 4.2, "metal"));
      for (let j = 0; j < 4; j++) {
        const xa = -11 + j * 5.5;
        const xb = xa + 5.5;
        out.push(box((xa + xb) / 2, -1, 5.5, 4.2, Math.max(0, 1.6 + Math.sin(0.08) * xa), 2.2 + Math.sin(0.08) * xb, "metal"));
      }
      out.push(box(5, 2, 3.8, 4.4, 0, 0.8, "metal"));
      break;
    }
    case "dune": {
      // A long sand ridge you run up and over: two slopes.
      const w = 18 + (v % 5) * 4;
      out.push({ x: 0, z: -2.5, hx: w / 2, hz: 2.5, y0: 0, y1: 0, y2: 2.2, surface: "sand", kind: "ramp" });
      out.push({ x: 0, z: 2.5, hx: w / 2, hz: 2.5, y0: 0, y1: 2.2, y2: 0, surface: "sand", kind: "ramp" });
      break;
    }
    case "mangrove":
      out.push(box(0, 0, 0.8, 0.8, 0, 6, "wood"));
      // v7 (2.6): the arching roots (to 1.1 m out, 1.3 m up): two crossed boxes round them.
      out.push(box(0, 0, 2.0, 2.0, 0, 1.3, "wood"));
      out.push({ ...box(0, 0, 2.0, 2.0, 0, 1.3, "wood"), rot: Math.PI / 4 });
      break;
    case "deadtree":
      out.push(box(0, 0, 0.6, 0.6, 0, 7, "wood"));
      break;
    case "ruin": {
      // Four brick walls, no roof, a doorway in the front (+z).
      const p = ruinP(v);
      const t = 0.4;
      out.push(box(0, -p.d / 2 + t / 2, p.w, t, 0, p.h, "concrete"));
      out.push(box(-p.w / 2 + t / 2, 0, t, p.d, 0, p.h * 0.85, "concrete"));
      out.push(box(p.w / 2 - t / 2, 0, t, p.d, 0, p.h * 0.7, "concrete"));
      const side = (p.w - 1.6) / 2;
      out.push(box(-p.w / 2 + side / 2, p.d / 2 - t / 2, side, t, 0, p.h * 0.9, "concrete"));
      out.push(box(p.w / 2 - side / 2, p.d / 2 - t / 2, side, t, 0, p.h * 0.6, "concrete"));
      break;
    }
    case "ridge": {
      // A dune 7 m high: up one face, a crest, down the other (26°: you run up it).
      const w = 44 + (v % 4) * 8;
      out.push({ x: 0, z: -8, hx: w / 2, hz: 7, y0: 0, y1: 0, y2: 7, surface: "sand", kind: "ramp" });
      out.push(box(0, 0, w, 2, 0, 7, "sand"));
      out.push({ x: 0, z: 8, hx: w / 2, hz: 7, y0: 0, y1: 7, y2: 0, surface: "sand", kind: "ramp" });
      break;
    }
    case "stilt":
      for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) out.push(box(x, z, 0.3, 0.3, 0, 1.6, "wood"));
      out.push(box(0, 0, 6.6, 6.6, 1.6, 1.8, "wood"));
      out.push(box(0, -1, 5.4, 4, 1.8, 4.6, "wood"));
      out.push({ x: 0, z: 2.6, hx: 0.8, hz: 1.4, y0: 0, y1: 0, y2: 1.8, surface: "wood", kind: "ramp", rot: Math.PI });
      break;
    case "club":
      out.push(box(0, 0, 22, 16, 0, 7, "concrete"));
      break;
    case "stand":
      // Raked seating: a ramp up the back, walls at the ends.
      out.push({ x: 0, z: 0, hx: 30, hz: 6, y0: 0, y1: 0.2, y2: 7, surface: "concrete", kind: "ramp" });
      out.push(box(-30.2, 0, 0.4, 12, 0, 7.5, "concrete"));
      out.push(box(30.2, 0, 0.4, 12, 0, 7.5, "concrete"));
      break;
    case "glasstower": {
      const w = 18 + (v % 3) * 4;
      out.push(box(0, 0, w, w, 0, 40 + (v % 4) * 12, "concrete"));
      break;
    }
  }
  return out;
}

/** A wall round a w × d yard, with a gap of `gate` in the middle of the front (+z). */
function fenceRing(out: Part[], w: number, d: number, h: number, gate: number): void {
  const t = 0.25;
  out.push(box(0, -d / 2 + t / 2, w, t, 0, h));
  out.push(box(-w / 2 + t / 2, 0, t, d, 0, h));
  out.push(box(w / 2 - t / 2, 0, t, d, 0, h));
  const side = (w - gate) / 2;
  out.push(box(-w / 2 + side / 2, d / 2 - t / 2, side, t, 0, h));
  out.push(box(w / 2 - side / 2, d / 2 - t / 2, side, t, 0, h));
}

/** A placement's parts in the world, as Space solids. */
/** v6 max (3.3): a ruin's size: a mud-brick house of the Dune Sea's canyon, its roof long gone. */
export function ruinP(v: number): { w: number; d: number; h: number } {
  return { w: 8 + (v % 3) * 2, d: 6 + ((v >>> 3) % 3) * 1.5, h: 3.4 + ((v >>> 6) % 3) * 0.6 };
}

export function solidsOf(p: Placement, out: Solid[], sandy?: (x: number, z: number) => boolean): void {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  // v7 (2.6): a rock is drawn by its scan (where the layout knows the ground): its solid is the scan's, turned as it is.
  const list = p.prefab === "rock" && sandy ? rockParts(p.v, sandy(p.x, p.z)) : [...parts(p.prefab, p.v), ...bodyParts(p.prefab, p.v)];
  for (const q of list) {
    out.push({
      x: p.x + q.x * c + q.z * s,
      z: p.z - q.x * s + q.z * c,
      hx: q.hx,
      hz: q.hz,
      rot: p.rot + (q.rot ?? 0),
      y0: q.y0 + (p.y ?? 0),
      y1: q.y1 + (p.y ?? 0),
      y2: q.y2 === undefined ? undefined : q.y2 + (p.y ?? 0),
      kind: q.kind ?? "box",
      surface: q.surface ?? "concrete",
    });
  }
}

/** Boxes turned 0°, 30° and 60°: a dodecagon round a circle of radius r (its corners 3.5% out). */
function round(out: Part[], r: number, y0: number, y1: number, surface: Surface): void {
  for (let k = 0; k < 3; k++) out.push({ ...box(0, 0, r * 2, r * 2, y0, y1, surface), rot: (k * Math.PI) / 6 });
}

/**
 * v7 (2.6): the scanned rocks' footprints (the model library's, as build.ts draws them: each part centred, its
 * longest side scaled to 2.1 × the rock's size): the mossy set on grass (one per part, by the variant), the granite
 * on sand and snow. Measured from the library (x, height, z, metres as made).
 */
const ROCK_SCANS = {
  grass: [[2.237, 1.461, 3.363], [2.642, 1.256, 3.254], [2.105, 1.095, 2.078], [2.128, 1.763, 1.962], [1.814, 1.201, 2.997], [2.126, 1.255, 2.753]],
  sand: [[2.524, 0.88, 1.233]],
} as const;

/** A scanned rock's solid: its footprint (a little inside: a rock is round), turned as build.ts turns it, to its top. */
function rockParts(v: number, sand: boolean): Part[] {
  const s = 1.2 + (v % 7) * 0.4;
  const set = sand ? ROCK_SCANS.sand : ROCK_SCANS.grass;
  const [px, py, pz] = set[v % set.length];
  const k = (s * 2.1) / Math.max(px, pz);
  const top = py * k * (0.8 + ((v >> 3) % 5) * 0.1) - 0.1 * s;
  return [{ ...box(0, 0, px * k * 0.88, pz * k * 0.88, 0, Math.max(0.3, top * 0.92), "concrete"), rot: ((v >> 6) % 628) / 100 }];
}

/**
 * v7 (2.6, the owner: "I do not want character to be able to walk into an object ... nothing except the items"):
 * solids for what art.ts draws at body height that `parts` (which art.ts also draws from) leaves out: posts, poles,
 * goods on tables, a ladder, a sign, the house's open gate. Never drawn from: only stopped by.
 */
function bodyParts(id: PrefabId, v: number): Part[] {
  const out: Part[] = [];
  const post = (x: number, z: number, h: number, w = 0.16) => out.push(box(x, z, w, w, 0, h, "metal"));
  switch (id) {
    case "house": {
      const p = houseP(v);
      if (!p.fence) break;
      // The iron gate stands open, its two leaves swung in against the fence's ends (art.ts).
      const front = (p.plotD + 3) / 2 - 0.1;
      for (const sx of [-1, 1]) out.push(box(sx * (GATE / 2 - 0.06), front - 0.6, 0.1, 1.1, 0, 1.6, "metal"));
      break;
    }
    case "market": {
      for (let row = 0; row < 6; row++) {
        const z = -25 + row * 10;
        if (row === 2 || row === 3) continue;
        for (let i = 0; i < 9; i++) {
          const x = -18 + i * 4.5;
          // The gazebo's four poles; the crates of produce on the trestle.
          for (const dx of [-1.6, 1.6]) for (const dz of [-1.4, 1.4]) post(x + dx, z + dz, 2.4, 0.12);
          out.push(box(x, z, 2.8, 0.7, 1.0, 1.32, "wood"));
        }
      }
      // The umbrellas over the aisles; the fruit on the covered shed's tables.
      for (let i = 0; i < 8; i++) post(-16 + (i % 4) * 10.5, i < 4 ? -20 : 20, 2.6, 0.14);
      for (let i = 0; i < 5; i++) out.push(box(-12 + i * 6, 0, 3.0, 0.5, 0.9, 1.3, "wood"));
      break;
    }
    case "suya":
      // The skewers over the grill; the canopy's poles.
      out.push(box(-2.2, -1.2, 2.4, 1.6, 1.0, 1.15, "metal"));
      for (const [x, z] of [[-4, 3.2], [4, 3.2], [-4, 0.6], [4, 0.6]]) post(x, z, 2.5, 0.14);
      break;
    case "school":
      // The football goalposts.
      for (const x of [-12, 12]) for (const z of [2, 7]) post(x, z, 2.2, 0.14);
      break;
    case "viewing":
      // The tables outside.
      for (const x of [-4, 4]) out.push(box(x, 5.2, 1.2, 0.8, 0, 0.8, "metal"));
      break;
    case "petrol":
      // The price board's pole.
      post(11, 8, 6, 0.34);
      break;
    case "palmwine":
      // The pots on the bench.
      out.push(box(0, 1, 4.2, 0.45, 0.45, 0.95, "wood"));
      break;
    case "watertower":
      // The ladder up a leg.
      out.push(box(2.4, 2.75, 0.55, 0.12, 0, 14, "metal"));
      break;
    case "busstop":
      // The timetable board.
      out.push(box(2, 1.05, 1.4, 0.12, 0.5, 2.3, "metal"));
      break;
    case "chief":
      // The stone gate posts.
      for (const x of [-2.2, 2.2]) out.push(box(x, 13, 0.8, 0.8, 0, 3.4, "concrete"));
      break;
    case "okada":
      // The jerrycans on the drums.
      for (let i = 0; i < 4; i++) out.push(box(-3 + i * 2 + 0.12, 0, 0.36, 0.24, 1.1, 1.3, "metal"));
      break;
    case "compound": {
      // The planters (and their bushes) down the yard.
      const p = compoundP(v);
      for (let i = 0; i < 3; i++) out.push(box(-p.w / 3 + i * (p.w / 3), 0, 1.2, 1.2, 0, 1.0, "concrete"));
      break;
    }
    case "plaza":
      // The tree on the planter.
      out.push(box(0, 0, 0.4, 0.4, 0.55, 3, "wood"));
      break;
    case "stand":
      // The floodlights' masts.
      for (const x of [-29, 0, 29]) post(x, -6.5, 18, 0.5);
      break;
    case "uncompleted":
      // The half-built block wall.
      out.push(box(-2, -4.5, 8, 0.25, 0, 1.45, "concrete"));
      break;
  }
  return out;
}
