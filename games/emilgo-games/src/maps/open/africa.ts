// v10 (rows 10–12, the owner: "re-design the entire terrain world with … notable African real-life map"): the big
// world becomes Africa. 1.6 km square, the continent's real outline (Natural Earth, africaMask.ts) with the sea
// round it; 1 m in the game is about 5.4 km of Africa, heights lifted ~35× so you feel them.
//
// Everything here is placed by latitude and longitude: the Atlas, the Ahaggar and Tibesti, the ergs where the real
// sand seas are, the Ethiopian Highlands and the Rift, Kilimanjaro with snow, the Congo's low forest, the Kalahari,
// the Drakensberg's wall, Table Mountain; the Nile, the Niger, the Congo, the Zambezi and the Orange; Lake Victoria,
// Chad, Tanganyika and Malawi; and the villages at the real cities, the biggest at Lagos.
//
// Pure and shared (server and phones): integer-hashed noise and polynomials only, as terrain.ts requires.
//
// v11 (P9, the owner: "design our own map instead of using the african map … only the edge not the content … and
// also the names of the real countries changed"): the coast is the world's own (tools/africa/coast.mjs: Africa's
// outline blurred away, reshaped by hand, every place kept on land; the rivers run on to the new sea), and every
// place has an invented name. The places still stand where the real ones are (by latitude and longitude, below).

import { AFRICA_N, AFRICA_ROWS, RIVER_MOUTHS } from "./africaMask";
import { fbm, ridged, smooth } from "./terrain";

export const AFRICA_HALF = 800;
const STEP = 4;

// The picture book's projection (tools/africa/africa.path): equirectangular, 70° × 73.5°, 40 px margin.
const LON0 = -18;
const LON1 = 52;
const LAT1 = 38;
const SC = (1600 - 80) / Math.max(LON1 - LON0, 73.5);
const OFF = (1600 - 80 - (LON1 - LON0) * SC) / 2;

/** A place's latitude/longitude to the world (x east, z south; metres). */
export function geo(lat: number, lon: number): [number, number] {
  return [40 + (lon - LON0) * SC + OFF - AFRICA_HALF, 40 + (LAT1 - lat) * SC - AFRICA_HALF];
}

// ── Land and sea ──

let landGrid: Uint8Array | null = null;
let coastGrid: Float32Array | null = null;

function grids(): { land: Uint8Array; coast: Float32Array } {
  if (landGrid && coastGrid) return { land: landGrid, coast: coastGrid };
  const n = AFRICA_N;
  const land = new Uint8Array(n * n);
  AFRICA_ROWS.forEach((row, r) => {
    if (!row) return;
    const v = row.split(",").map(Number);
    for (let k = 0; k + 1 < v.length; k += 2) for (let q = v[k]; q < v[k] + v[k + 1]; q++) land[r * n + q] = 1;
  });
  // Distance to the coast (m), signed: + inland, − out to sea (two passes of a chamfer transform: integers, exact).
  const INF = 1e9;
  const dIn = new Float32Array(n * n);
  const dOut = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    dIn[i] = land[i] ? INF : 0;
    dOut[i] = land[i] ? 0 : INF;
  }
  for (const d of [dIn, dOut]) {
    for (let r = 0; r < n; r++)
      for (let q = 0; q < n; q++) {
        const i = r * n + q;
        if (q > 0) d[i] = Math.min(d[i], d[i - 1] + 4);
        if (r > 0) d[i] = Math.min(d[i], d[i - n] + 4);
        if (q > 0 && r > 0) d[i] = Math.min(d[i], d[i - n - 1] + 5.657);
        if (q < n - 1 && r > 0) d[i] = Math.min(d[i], d[i - n + 1] + 5.657);
      }
    for (let r = n - 1; r >= 0; r--)
      for (let q = n - 1; q >= 0; q--) {
        const i = r * n + q;
        if (q < n - 1) d[i] = Math.min(d[i], d[i + 1] + 4);
        if (r < n - 1) d[i] = Math.min(d[i], d[i + n] + 4);
        if (q < n - 1 && r < n - 1) d[i] = Math.min(d[i], d[i + n + 1] + 5.657);
        if (q > 0 && r < n - 1) d[i] = Math.min(d[i], d[i + n - 1] + 5.657);
      }
  }
  const coast = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) coast[i] = land[i] ? dIn[i] : -dOut[i];
  landGrid = land;
  coastGrid = coast;
  return { land, coast };
}

function gridAt(g: Float32Array, x: number, z: number): number {
  const n = AFRICA_N;
  const fx = Math.max(0, Math.min(n - 1.000001, (x + AFRICA_HALF) / STEP));
  const fz = Math.max(0, Math.min(n - 1.000001, (z + AFRICA_HALF) / STEP));
  const q = Math.floor(fx);
  const r = Math.floor(fz);
  const u = fx - q;
  const v = fz - r;
  const i = r * n + q;
  return g[i] * (1 - u) * (1 - v) + g[i + 1] * u * (1 - v) + g[i + n] * (1 - u) * v + g[i + n + 1] * u * v;
}

/** How far inland (m; negative: out to sea). */
export function coastDistance(x: number, z: number): number {
  return gridAt(grids().coast, x, z);
}

// ── What's where ──

export type Biome = "sea" | "beach" | "erg" | "desert" | "sahel" | "savanna" | "forest" | "highland" | "karoo" | "snow";

type Geo = [number, number];
const G = (p: Geo) => geo(p[0], p[1]);

/** The sand seas (centre, radius m in the game, stretched east–west by `sx`). */
const ERGS: { at: Geo; r: number; sx: number; name: string }[] = [
  { at: [30, 0], r: 42, sx: 1.6, name: "West Sand Sea" },
  { at: [30, 7.5], r: 46, sx: 1.3, name: "East Sand Sea" },
  { at: [25.5, -2.5], r: 48, sx: 1.4, name: "Bone Sands" },
  { at: [26.5, 12], r: 30, sx: 1.4, name: "Mirage Sands" },
  { at: [18.5, 11], r: 52, sx: 1.2, name: "The Empty" },
  { at: [26, 25.5], r: 58, sx: 0.8, name: "Endless Sands" },
  { at: [-24.5, 15.2], r: 34, sx: 0.5, name: "Skeleton Dunes" },
  { at: [17.5, 26], r: 36, sx: 1.2, name: "Glass Desert" },
];

/** A raised region: centre, radius (m), height (m), how rough. */
export interface Rise {
  at: Geo;
  r: number;
  h: number;
  rough: number;
  name?: string;
  /** Stretched along this bearing (degrees from north) by `long`. */
  bear?: number;
  long?: number;
}
export const RISES: Rise[] = [
  { at: [32.3, -4.5], r: 38, h: 46, rough: 0.6, name: "Redcliff Range", bear: 60, long: 3.2 },
  { at: [23.3, 5.6], r: 62, h: 52, rough: 0.7, name: "Blackstone Highlands" },
  { at: [21, 17.8], r: 54, h: 58, rough: 0.7, name: "Ashfire Range" },
  { at: [18, 8.6], r: 34, h: 26, rough: 0.6, name: "Windhills" },
  { at: [25.6, 9.2], r: 40, h: 22, rough: 0.5, name: "Arch Plateau", bear: 120, long: 1.8 },
  { at: [9.5, 38.8], r: 92, h: 62, rough: 0.6, name: "Highbloom Plateau" },
  { at: [-1.5, 35.5], r: 120, h: 30, rough: 0.35, name: "Great Plateau" },
  { at: [-27, 27.5], r: 130, h: 30, rough: 0.3, name: "Goldveld" },
  { at: [-29.5, 29.2], r: 34, h: 58, rough: 0.6, name: "Giants' Range", bear: 30, long: 2.6 },
  { at: [5.8, 10.5], r: 34, h: 26, rough: 0.5, name: "Green Ridge" },
  { at: [-19.5, 47], r: 30, h: 36, rough: 0.5, name: "Lemur Uplands", bear: 15, long: 3 },
  { at: [-12, 18.5], r: 70, h: 22, rough: 0.35, name: "Ironsand Plateau" },
  { at: [12.5, -11], r: 40, h: 14, rough: 0.4, name: "Springs Plateau" },
  { at: [13, 24], r: 34, h: 20, rough: 0.5, name: "Dustcrown" },
];
// v11 (the owner: "remove your makeup mountains and use the mountain assets we downloaded"): the drawn cones (Mount
// Kenya, Rwenzori, Mount Cameroon, Ras Dashen: 80–92 m on 16–26 m, needles) are gone; they're downloaded scans now
// (LANDMARKS), and the ranges carry scans of their own (max.ts).
/** Low basins (the Congo's forest floor, Chad's, the Kalahari's). */
const BASINS: { at: Geo; r: number; d: number; name: string }[] = [
  { at: [-1, 21.5], r: 110, d: 9, name: "Deepforest Basin" },
  { at: [14, 16], r: 70, d: 6, name: "Reed Basin" },
  { at: [-22.5, 22.5], r: 90, d: 4, name: "Thirstlands" },
  { at: [17, 0], r: 60, d: 4, name: "Great Bend" },
];
/** The Great Rift: its floor dropped, its shoulders raised (from the Afar down to Malawi). */
const RIFT: Geo[] = [[12, 41.5], [8, 38.6], [3, 36.4], [-1.5, 36.2], [-4.5, 35.8], [-8.5, 33.6], [-12, 34.2], [-15, 35]];
const RIFT_W: Geo[] = [[2.5, 31.2], [-1, 29.6], [-5, 29.6], [-8.5, 31]];

export const RIVERS: { name: string; pts: Geo[]; w: number }[] = [
  { name: "Longwater", w: 6, pts: [[31.3, 30.4], [30, 31.2], [26.5, 31.7], [24.1, 32.9], [22, 31.4], [19.5, 30.5], [18.2, 31.8], [15.6, 32.5], [12, 32.6], [9.5, 30.7], [6, 31.6], [3.5, 31.8], [2.2, 31.4]] },
  { name: "Bluewater", w: 4, pts: [[15.6, 32.5], [13.5, 33.6], [11.2, 34.9], [11.6, 37.4]] },
  { name: "Bendriver", w: 6, pts: [[9.8, -10.3], [12, -8.2], [13.9, -5.6], [15.5, -4.2], [16.8, -3], [16.3, -0.3], [15.6, 0.6], [13.5, 2.1], [11.9, 3.5], [10, 4.6], [8.6, 5.8], [7.8, 6.7], [6, 6.6], [5, 6.2]] },
  { name: "Hippo River", w: 4, pts: [[7.8, 6.7], [8.3, 8.3], [9.3, 12.4]] },
  { name: "Deepriver", w: 7, pts: [[-6.05, 12.4], [-5.6, 13.6], [-4.3, 15.3], [-3.2, 16.3], [-1, 17.4], [1, 18.3], [2, 21.5], [1, 23.5], [0.5, 25.2], [-2, 26.2], [-5, 27], [-8, 26.4], [-11, 26.3]] },
  { name: "Thunderriver", w: 6, pts: [[-18.6, 36.4], [-17.5, 35.3], [-16.2, 32.4], [-15.6, 30.4], [-16.5, 28.8], [-17.9, 25.85], [-17.5, 24], [-15.5, 23.1], [-13, 22.5]] },
  { name: "Sandriver", w: 4, pts: [[-28.6, 16.5], [-28.7, 19.2], [-29.4, 22], [-29.6, 24.8], [-29.4, 26.8], [-29.3, 28.4]] },
  { name: "Westriver", w: 4, pts: [[16, -16.5], [16.5, -14.5], [14.8, -12.4], [13, -11]] },
  { name: "Damriver", w: 4, pts: [[5.8, 0.7], [7.5, 0], [9.5, -0.5], [11, -1]] },
];
export const LAKES: { name: string; at: Geo; rx: number; rz: number; rot: number }[] = [
  { name: "Mirror Lake", at: [-1, 33], rx: 24, rz: 22, rot: 0 },
  { name: "Reed Lake", at: [13.2, 14.4], rx: 9, rz: 8, rot: 0 },
  { name: "Long Lake", at: [-6.3, 29.6], rx: 5, rz: 33, rot: -0.25 },
  { name: "Star Lake", at: [-11.9, 34.6], rx: 5, rz: 28, rot: 0.12 },
  { name: "Dam Lake", at: [7.4, -0.1], rx: 6, rz: 11, rot: 0.3 },
  { name: "Source Lake", at: [12, 37.3], rx: 5, rz: 5, rot: 0 },
  { name: "Jade Lake", at: [3.5, 36.1], rx: 3.5, rz: 15, rot: 0.15 },
  { name: "Gorge Lake", at: [-17, 28], rx: 9, rz: 3, rot: -0.5 },
];

/** The landmarks the owner picked, each with its model (africaModels.ts) and what it is. */
/** (`top`: the summit's height in the game, m; the model's raised or lowered to it, its width kept.) */
/** (`rise`: how far it may be stretched up, times its width's scale; default max.ts's MOUNTAIN_RISE.) */
export const LANDMARKS: { id: string; name: string; at: Geo; model: string; scale?: number; top?: number; rise?: number; kind: "mountain" | "arch" | "cliff" | "rock" }[] = [
  // v11: no scan is stretched up more than MOUNTAIN_RISE times its width's scale (max.ts): Kibo was 5.5 times, Zuma
  // 4.4, Hombori 3.5 (the owner: "a very sharp end and a weird slope"); they're wider instead.
  { id: "kibo", name: "Whitecrown Peak", at: [-3.07, 37.35], model: "kibo", scale: 0.8, top: 90, rise: 1.8, kind: "mountain" },
  { id: "tahat", name: "Blackstone Massif", at: [23.2, 5.7], model: "massif", scale: 0.6, top: 70, kind: "mountain" },
  { id: "tibesti", name: "Ashfire Peak", at: [20.9, 18], model: "peak", scale: 0.8, top: 70, kind: "mountain" },
  { id: "zuma", name: "Thunder Rock", at: [9.13, 7.23], model: "inselberg", scale: 1.3, top: 60, kind: "mountain" },
  { id: "tassili", name: "Sky Arch", at: [25.4, 8.8], model: "arch", kind: "arch" },
  { id: "drakensberg", name: "Giants' Wall", at: [-28.75, 28.9], model: "cliff", scale: 1.6, kind: "cliff" },
  { id: "table", name: "Flattop", at: [-33.96, 18.42], model: "cliff", scale: 1.2, kind: "cliff" },
  { id: "hombori", name: "Five Fingers", at: [15.3, -1.7], model: "inselberg", scale: 0.9, top: 32, kind: "mountain" },
  { id: "spitzkoppe", name: "Spire Rocks", at: [-21.8, 15.2], model: "boulders", scale: 1.4, kind: "rock" },
  { id: "matobo", name: "Balancing Stones", at: [-20.5, 28.5], model: "boulders", scale: 1.2, kind: "rock" },
  { id: "aksum", name: "Eagle Cliffs", at: [13.2, 38], model: "cliff", scale: 1.3, kind: "cliff" },
  { id: "kenya", name: "Greyhorn", at: [-0.15, 37.3], model: "peak", scale: 0.55, top: 66, kind: "mountain" },
  { id: "rwenzori", name: "Mistpeaks", at: [0.4, 29.9], model: "massif", scale: 0.35, top: 66, kind: "mountain" },
  { id: "cameroon", name: "Firemount", at: [4.2, 9.2], model: "kibo", scale: 0.55, top: 55, kind: "mountain" },
  { id: "rasdashen", name: "Highwatch", at: [13.2, 38.4], model: "massif", scale: 0.35, top: 68, kind: "mountain" },
];

/** The villages, where the real cities are, by names of their own (size: houses; mud: the Sahel's earth houses, else huts and mud mixed). */
export const VILLAGES: { name: string; at: Geo; n: number; mud: number }[] = [
  { name: "Lantern Bay", at: [6.45, 3.4], n: 16, mud: 0.4 },
  { name: "Crownstone", at: [9.07, 7.4], n: 9, mud: 0.5 },
  { name: "Indigo Gate", at: [12, 8.5], n: 9, mud: 0.9 },
  { name: "Sevenhills", at: [7.4, 3.9], n: 6, mud: 0.5 },
  { name: "Goldshore", at: [5.6, -0.2], n: 7, mud: 0.4 },
  { name: "Sunset Cape", at: [14.7, -17.4], n: 6, mud: 0.7 },
  { name: "Crocodile Ford", at: [12.6, -8], n: 6, mud: 0.9 },
  { name: "Saltroad", at: [16.77, -3], n: 6, mud: 1 },
  { name: "Mudspire", at: [13.9, -4.55], n: 4, mud: 1 },
  { name: "Hippo Reach", at: [13.5, 2.1], n: 5, mud: 0.9 },
  { name: "Dunegate", at: [17, 8], n: 4, mud: 1 },
  { name: "Mask Market", at: [12.4, -1.5], n: 5, mud: 0.8 },
  { name: "Palmdelta", at: [30, 31.2], n: 9, mud: 0.9 },
  { name: "Twinflow", at: [15.5, 32.5], n: 6, mud: 0.9 },
  { name: "Redwall", at: [31.6, -8], n: 6, mud: 1 },
  { name: "Saltwind", at: [36.8, 10.2], n: 5, mud: 0.8 },
  { name: "Highbloom", at: [9, 38.7], n: 7, mud: 0.4 },
  { name: "Coldspring", at: [-1.3, 36.8], n: 7, mud: 0.3 },
  { name: "Impala Hill", at: [0.35, 32.6], n: 6, mud: 0.3 },
  { name: "Coral Harbour", at: [-4, 39.6], n: 5, mud: 0.4 },
  { name: "Calm Harbour", at: [-6.8, 39.25], n: 5, mud: 0.4 },
  { name: "Rapidsend", at: [-4.3, 15.3], n: 8, mud: 0.3 },
  { name: "Mangrove Point", at: [4.05, 9.7], n: 5, mud: 0.3 },
  { name: "Ironsand", at: [-8.8, 13.25], n: 5, mud: 0.4 },
  { name: "Copper Crossing", at: [-15.4, 28.3], n: 5, mud: 0.3 },
  { name: "Granite Hollow", at: [-17.8, 31], n: 5, mud: 0.3 },
  { name: "Deepgold", at: [-26.2, 28], n: 8, mud: 0.3 },
  { name: "Stormcape", at: [-33.9, 18.6], n: 6, mud: 0.3 },
  { name: "Dryveld", at: [-22.6, 17.1], n: 4, mud: 0.6 },
  { name: "Lemur Rise", at: [-18.9, 47.5], n: 5, mud: 0.4 },
];

// ── The shape of the land ──

/** sin and cos by polynomial (deterministic on every engine, as terrain.ts requires; |x| ≤ 2π). */
export function dsin(x: number): number {
  const TAU = 6.283185307179586;
  x = x - TAU * Math.floor((x + Math.PI) / TAU);
  const x2 = x * x;
  return x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - (x2 / 42) * (1 - (x2 / 72) * (1 - (x2 / 110) * (1 - x2 / 156))))));
}
export const dcos = (x: number): number => dsin(x + Math.PI / 2);

const SEED = 4242;

/** Distance (m) from (x, z) to a polyline in world coordinates. */
export function lineDist(pts: readonly [number, number][], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const l2 = vx * vx + vz * vz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
    const dx = x - (ax + vx * t);
    const dz = z - (az + vz * t);
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

const W_RIFT = RIFT.map(G);
const W_KIBO = G([-3.07, 37.35]);
const W_RIFTW = RIFT_W.map(G);
/** v11 (P9): each river on to the new coast from its old mouth (africaMask.ts, written with the coast). */
export const W_RIVERS = RIVERS.map((r) => {
  const pts: [number, number][] = r.pts.map(G);
  const out = RIVER_MOUTHS[r.name];
  if (out) {
    const ext = out.pts.map(([x, z]) => [x, z] as [number, number]);
    if (out.at === "end") pts.push(...ext);
    else pts.unshift(...ext.reverse());
  }
  return { name: r.name, w: r.w, pts };
});

/** An elliptical falloff: 1 at the centre, 0 at r (stretched along `bear`). */
function blob(x: number, z: number, at: [number, number], r: number, bear = 0, long = 1): number {
  const dx = x - at[0];
  const dz = z - at[1];
  // Bearing from north (−z), clockwise: integer-free trig is fine here (a constant per place, the same everywhere).
  const b = (bear * Math.PI) / 180;
  const ux = dsin(b);
  const uz = -dcos(b);
  const a = (dx * ux + dz * uz) / long;
  const c = -dx * uz + dz * ux;
  const d = Math.sqrt(a * a + c * c) / r;
  return d >= 1 ? 0 : (1 - d * d) * (1 - d * d);
}

const W_RISES = RISES.map((p) => ({ ...p, w: G(p.at) }));
const W_BASINS = BASINS.map((p) => ({ ...p, w: G(p.at) }));
const W_ERGS = ERGS.map((p) => ({ ...p, w: G(p.at) }));
export const W_LAKES = LAKES.map((l) => ({ ...l, w: G(l.at) }));

/** Inside a lake: 1 at its middle, 0 at its shore (and below). */
export function lakeAt(x: number, z: number): number {
  let best = 0;
  for (const l of W_LAKES) {
    const dx = x - l.w[0];
    const dz = z - l.w[1];
    const c = dcos(l.rot);
    const s = dsin(l.rot);
    const a = (dx * c - dz * s) / l.rx;
    const b = (dx * s + dz * c) / l.rz;
    const d = a * a + b * b;
    if (d < 1) best = Math.max(best, 1 - d);
  }
  return best;
}

/** How much of an erg (0 … 1). */
export function ergAt(x: number, z: number): number {
  let e = 0;
  for (const g of W_ERGS) {
    const dx = (x - g.w[0]) / g.sx;
    const dz = z - g.w[1];
    const d = Math.sqrt(dx * dx + dz * dz) / g.r;
    // A ragged edge: the sand sea's margin wanders.
    const edge = 1 + fbm(x / 40, z / 40, SEED + 5, 2) * 0.35;
    e = Math.max(e, 1 - smooth(0.55 * edge, 1.05 * edge, d));
  }
  return e;
}

/** Latitude (degrees) at a world z. */
export function latAt(z: number): number {
  return LAT1 - (z + AFRICA_HALF - 40) / SC;
}
export function lonAt(x: number): number {
  return LON0 + (x + AFRICA_HALF - 40 - OFF) / SC;
}

/** How wet the land is (0 desert … 1 rainforest): from latitude, the coast, the highlands. */
export function wetAt(x: number, z: number): number {
  // Latitude and longitude, wandered by a few degrees so no belt's edge runs straight.
  const lat = latAt(z) + fbm(x / 90, z / 90, SEED + 11, 3) * 3.2;
  const lon = lonAt(x) + fbm(x / 90, z / 90, SEED + 12, 3) * 3.2;
  // The rain belt: the equator wet, the tropics' deserts dry, the Mediterranean and the Cape a little wet again.
  // (The southern belt reaches further: Zambia and Mozambique are wooded savanna, the Kalahari is past it.)
  const a = lat > 1.5 ? lat - 1.5 : (1.5 - lat) * 0.8;
  let w = 1 - smooth(4, 19, a);
  w = Math.max(w, 0.35 * smooth(30, 34, lat) + 0.35 * (1 - smooth(-34, -31, lat)));
  const band = (v: number, a0: number, a1: number, b0: number, b1: number) => smooth(a0, a1, v) * (1 - smooth(b0, b1, v));
  // East Africa is savanna, not forest (the rainforest stops at the Rift).
  w = Math.min(w, 1 - 0.38 * smooth(29, 33, lon) * band(lat, -14, -10, 6, 10));
  // The Horn and the south-west are dry.
  w *= 1 - 0.65 * smooth(39, 43, lon) * band(lat, -4, 0, 12, 15);
  w *= 1 - 0.55 * (1 - smooth(17, 22, lon)) * (1 - smooth(-19, -14, lat));
  // The south-east coast catches the Indian Ocean's rain.
  w += 0.14 * smooth(31, 35, lon) * band(lat, -31, -27, -12, -8);
  w += 0.08 * fbm(x / 60, z / 60, SEED + 9, 2);
  return Math.max(0, Math.min(1, w));
}

/** The ground's height (m) before roads, water and pads: the continent's real relief, lifted. */
export function africaHeight(x: number, z: number): number {
  const coast = coastDistance(x, z);
  if (coast < 0) {
    // The sea floor: shelving out from the beach.
    return Math.max(-9, -1.2 + coast * 0.12);
  }
  let h = 4 + fbm(x / 160, z / 160, SEED, 4) * 3 + fbm(x / 45, z / 45, SEED + 1, 3) * 1.2;
  for (const r of W_RISES) {
    const b = blob(x, z, r.w, r.r, r.bear ?? 0, r.long ?? 1);
    if (b <= 0) continue;
    // v11: rolling, not jagged (the ridged noise made blades and spikes): half the roughness, broader; the ranges'
    // crags are the downloaded scans standing on them (max.ts).
    const rr = r.rough * 0.45;
    h += b * r.h * (1 - rr + rr * (0.45 + ridged(x / 90, z / 90, SEED + 3, 3) * 1.0));
  }
  for (const b of W_BASINS) h -= blob(x, z, b.w, b.r) * b.d;
  // The Rift: a trough 10 m wide with raised shoulders.
  // (A broad valley, not a slot: gentle floors and shoulders; it gives way round Kilimanjaro's foot.)
  for (const line of [W_RIFT, W_RIFTW]) {
    const d = lineDist(line, x, z);
    if (d < 44) h += (-9 * (1 - smooth(4, 18, d)) + 5 * smooth(12, 22, d) * (1 - smooth(26, 44, d))) * smooth(70, 130, Math.hypot(x - W_KIBO[0], z - W_KIBO[1]));
  }
  // Dunes in the ergs: long ridges, the wind from the north-east.
  const e = ergAt(x, z);
  if (e > 0) h += e * (2 + ridged((x * 0.8 + z * 0.6) / 22, (z * 0.8 - x * 0.6) / 60, SEED + 7, 3) * 9);
  // Down to the beach at the coast.
  h *= smooth(0, 26, coast);
  h = Math.max(0.6, h) * smooth(-2, 6, coast) + 0.6 * (1 - smooth(-2, 6, coast));
  // Rivers cut their beds; lakes lie in hollows.
  for (const r of W_RIVERS) {
    const d = lineDist(r.pts, x, z);
    if (d < r.w * 3) h = h * smooth(r.w * 0.5, r.w * 3, d) + -1.6 * (1 - smooth(r.w * 0.5, r.w * 3, d));
  }
  const lake = lakeAt(x, z);
  if (lake > 0) h = Math.min(h, -2.5 * lake);
  return h;
}

/** What grows and lies at (x, z). */
export function biomeAt(x: number, z: number, h = africaHeight(x, z)): Biome {
  const coast = coastDistance(x, z);
  if (coast < 0 || h < -0.3) return "sea";
  if (coast < 6) return "beach";
  if (h > 150) return "snow";
  if (ergAt(x, z) > 0.4) return "erg";
  const lat = latAt(z);
  const w = wetAt(x, z);
  if (h > 45) return "highland";
  if (lat + fbm(x / 90, z / 90, SEED + 11, 3) * 3.2 < -25 && w < 0.4) return "karoo";
  if (w < 0.18) return "desert";
  if (w < 0.4) return "sahel";
  if (w < 0.72) return "savanna";
  return "forest";
}
