// v9 (row 17, the owner: "heightmap terrain (hills, valleys, peaks), buildings on slopes", with seven pictures:
// rolling grass hills, grey rock where it's steep, snow up high, a river in its valley, conifers on the slopes): the
// big world's ground as a heightfield. Pure and shared: built from the layout and its seed, the same on the server
// and every phone (integer hashing and polynomials only: no Math.sin or Math.exp, which engines may round apart).
//
//   - The city stays flat (its gutters, river and streets are cut into level ground), and so do the built places
//     (the harbour, the refinery, the airfield, the swamp, Neon Row, the Arena, Glass District).
//   - The savanna between rolls in hills and valleys; Ironwood Forest climbs in steeper wooded hills; Windmere's
//     turbines stand on a long ridge; Frostline rises in sharp snowy peaks; the Dune Sea swells in low dunes.
//   - Every road out of the city is graded: level across, following the hills along.
//   - Water lies at its own level: the ground falls to it, banks rising round it.
//   - Every building stands on a pad: the ground levelled under it and blended back into the slope round it.
//   - The world's edge climbs into a steep bank (the mountains beyond it are scenery: world/mountains.ts).

import type { Solid } from "../../game/core/space";
import { footprint, type Placement, type PrefabId } from "./prefabs";

/** Metres between the heightfield's samples. */
export const TERRAIN_STEP = 4;

/** Things that grow or lie on the ground as it is (no pad levelled for them). */
const NATURAL: ReadonlySet<PrefabId> = new Set<PrefabId>(["tree", "palm", "bush", "baobab", "pine", "snowpine", "rock", "deadtree", "mangrove"]);

/** A heightfield over the world, sampled every TERRAIN_STEP m. */
export class Terrain {
  readonly n: number;
  readonly step = TERRAIN_STEP;
  /** The highest sample in each block of BLOCK × BLOCK samples (a ray above it skips the block). */
  private readonly blockMax: Float32Array;
  private readonly bn: number;
  /** The highest point anywhere. */
  readonly top: number;

  constructor(
    readonly half: number,
    readonly h: Float32Array,
  ) {
    this.n = Math.round((half * 2) / TERRAIN_STEP) + 1;
    this.bn = Math.ceil((this.n - 1) / BLOCK);
    this.blockMax = new Float32Array(this.bn * this.bn);
    let top = 0;
    // Each block's samples, its edges included (a sample on an edge counts for both blocks it borders).
    for (let br = 0; br < this.bn; br++) {
      for (let bq = 0; bq < this.bn; bq++) {
        let m = 0;
        const r1 = Math.min(this.n - 1, (br + 1) * BLOCK);
        const q1 = Math.min(this.n - 1, (bq + 1) * BLOCK);
        for (let r = br * BLOCK; r <= r1; r++) for (let q = bq * BLOCK; q <= q1; q++) m = Math.max(m, h[r * this.n + q]);
        this.blockMax[br * this.bn + bq] = m;
        top = Math.max(top, m);
      }
    }
    this.top = top;
  }

  /** The ground's height at x, z (bilinear between the samples). */
  at(x: number, z: number): number {
    const n = this.n;
    const fx = Math.max(0, Math.min(n - 1.000001, (x + this.half) / TERRAIN_STEP));
    const fz = Math.max(0, Math.min(n - 1.000001, (z + this.half) / TERRAIN_STEP));
    const q = Math.floor(fx);
    const r = Math.floor(fz);
    const u = fx - q;
    const v = fz - r;
    const i = r * n + q;
    const h = this.h;
    return h[i] * (1 - u) * (1 - v) + h[i + 1] * u * (1 - v) + h[i + n] * (1 - u) * v + h[i + n + 1] * u * v;
  }

  /** The ground's (unnormalised) slope at x, z: dh/dx, dh/dz. */
  slope(x: number, z: number, out: { x: number; z: number }): { x: number; z: number } {
    const e = TERRAIN_STEP * 0.5;
    out.x = (this.at(x + e, z) - this.at(x - e, z)) / (2 * e);
    out.z = (this.at(x, z + e) - this.at(x, z - e)) / (2 * e);
    return out;
  }

  /** Is the whole of the block round x, z flat at 0 (nothing to test a ray against)? */
  private blockTop(x: number, z: number): number {
    const bq = Math.min(this.bn - 1, Math.max(0, Math.floor((x + this.half) / (TERRAIN_STEP * BLOCK))));
    const br = Math.min(this.bn - 1, Math.max(0, Math.floor((z + this.half) / (TERRAIN_STEP * BLOCK))));
    return this.blockMax[br * this.bn + bq];
  }

  /**
   * Where a ray from o along d (a unit vector) first goes into the ground, within max (max when it doesn't): marched
   * in half-sample steps (blocks it passes over high are skipped), then narrowed down to a centimetre.
   */
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
    if (this.top <= 0.001 && oy > 0.001 && dy >= 0) return max;
    const stepT = TERRAIN_STEP * 0.5;
    let t0 = 0;
    let above = oy - this.at(ox, oz);
    if (above < 0) return 0;
    const blockLen = TERRAIN_STEP * BLOCK;
    while (t0 < max) {
      const x = ox + dx * t0;
      const y = oy + dy * t0;
      const z = oz + dz * t0;
      // Over a block that never reaches this high (and the ray not coming down into it soon): jump along.
      const bt = this.blockTop(x, z);
      if (y > bt + 0.05 && (dy >= 0 || y + dy * blockLen * 0.5 > bt)) {
        t0 += Math.max(stepT, blockLen * 0.5);
        continue;
      }
      const t1 = Math.min(max, t0 + stepT);
      const a1 = oy + dy * t1 - this.at(ox + dx * t1, oz + dz * t1);
      if (a1 < 0) {
        // Into the ground between t0 and t1: halve the gap down.
        let lo = t0;
        let hi = t1;
        for (let k = 0; k < 10 && hi - lo > 0.01; k++) {
          const m = (lo + hi) / 2;
          if (oy + dy * m - this.at(ox + dx * m, oz + dz * m) < 0) hi = m;
          else lo = m;
        }
        return hi;
      }
      above = a1;
      t0 = t1;
    }
    void above;
    return max;
  }
}

const BLOCK = 8;

// ── Noise: gradient noise on an integer lattice, hashed (deterministic everywhere) ──

export function hash(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const GX = [1, -1, 0, 0, 0.7071, -0.7071, 0.7071, -0.7071];
const GZ = [0, 0, 1, -1, 0.7071, 0.7071, -0.7071, -0.7071];

/** Gradient noise, about −1 … 1. */
export function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const g = (qx: number, qz: number, px: number, pz: number) => {
    const k = hash(qx, qz, seed) & 7;
    return GX[k] * px + GZ[k] * pz;
  };
  const a = g(ix, iz, fx, fz);
  const b = g(ix + 1, iz, fx - 1, fz);
  const c = g(ix, iz + 1, fx, fz - 1);
  const d = g(ix + 1, iz + 1, fx - 1, fz - 1);
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 1.41;
}

/** Fractal noise: octaves, each twice as fine and half as strong. */
export function fbm(x: number, z: number, seed: number, oct: number): number {
  let s = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < oct; o++) {
    s += noise(x * f, z * f, seed + o * 101) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}

/** Ridged noise, 0 … 1: sharp crests (peaks, ridges). */
export function ridged(x: number, z: number, seed: number, oct: number): number {
  let s = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < oct; o++) {
    const v = 1 - Math.abs(noise(x * f, z * f, seed + o * 131));
    s += v * v * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return s / norm;
}

export const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A place on the big world and the shape of its ground. */
export interface TerrainPlace {
  x: number;
  z: number;
  r: number;
  /** flat: level at 0; hills/forest/ridge/peaks/dunes: their own ground. */
  style: "flat" | "forest" | "ridge" | "peaks" | "dunes";
}

export interface TerrainInput {
  half: number;
  seed: number;
  /** The flat city: |x| and |z| within this. */
  city: number;
  places: readonly TerrainPlace[];
  /** Graded roads (out of the city): centre line and width. */
  roads: readonly { x0: number; z0: number; x1: number; z1: number; w: number }[];
  /** The water's solids (pits with water): the ground falls to 0 round them. */
  waters: readonly Solid[];
  /** Ponds (centre, radius): level round them. */
  ponds: readonly { x: number; z: number; r: number }[];
  /** Everything placed: each building gets a pad (and its height, `y`); things that grow sit on the ground. */
  placements: Placement[];
}

/** The ground's shape before roads, water and pads: the savanna's hills and each place's own. */
function natural(inp: TerrainInput, x: number, z: number): number {
  const s = inp.seed;
  const d = Math.max(Math.abs(x), Math.abs(z));
  // The savanna: broad hills and valleys, the low ground flat (it doesn't go under the water's level).
  const roll = fbm(x / 230, z / 230, s, 4);
  let h = Math.max(0, 5 + roll * 13);
  // Flat in the city, the hills rising past its edge.
  h *= smooth(inp.city + 8, inp.city + 110, d);
  for (const p of inp.places) {
    const dist = Math.hypot(x - p.x, z - p.z);
    const w = 1 - smooth(p.r * 0.82, p.r + 70, dist);
    if (w <= 0) continue;
    let own = 0;
    if (p.style === "forest") own = Math.max(0, 6 + fbm(x / 150, z / 150, s + 7, 4) * 20 + ridged(x / 260, z / 260, s + 9, 2) * 8);
    else if (p.style === "ridge") {
      // A long crest through the place, north-west to south-east, the turbines along it.
      const along = ((x - p.x) * 0.7071 - (z - p.z) * 0.7071) / (p.r * 1.1);
      const across = ((x - p.x) * 0.7071 + (z - p.z) * 0.7071) / (p.r * 0.42);
      const crest = Math.max(0, 1 - across * across);
      own = 4 + 24 * crest * crest * Math.max(0, 1 - along * along * 0.6) + fbm(x / 90, z / 90, s + 11, 3) * 4;
    } else if (p.style === "peaks") own = Math.max(0, 4 + ridged(x / 120, z / 120, s + 13, 4) * 38 - 8 + fbm(x / 60, z / 60, s + 15, 2) * 3);
    else if (p.style === "dunes") own = 1.5 + ridged((x + z * 0.3) / 70, z / 160, s + 17, 3) * 5;
    h = h * (1 - w) + own * w;
  }
  // The world's edge: a steep bank up to it.
  const e = Math.max(0, d - (inp.half - 46)) / 46;
  h += e * e * 26;
  return h;
}

/** Closest point on a segment to (x, z): the fraction along it. */
function along(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  return l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
}

/**
 * Build the big world's ground: the natural shape, the roads graded into it, the water's banks, then a pad under
 * every building. Sets each placement's `y` (its pad, or the ground under it), and returns the heightfield.
 */
export function buildTerrain(inp: TerrainInput): Terrain {
  const n = Math.round((inp.half * 2) / TERRAIN_STEP) + 1;
  const h = new Float32Array(n * n);
  const X = (q: number) => q * TERRAIN_STEP - inp.half;
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) h[r * n + q] = natural(inp, X(q), X(r));
  const nat = h.slice();
  const natAt = (x: number, z: number) => sample(nat, n, inp.half, x, z);
  /** Blend the samples in a box toward `target(x, z)` by `weight(x, z)` (0 … 1). */
  const blend = (x0: number, z0: number, x1: number, z1: number, weight: (x: number, z: number) => number, target: (x: number, z: number) => number) => {
    const q0 = Math.max(0, Math.floor((x0 + inp.half) / TERRAIN_STEP));
    const q1 = Math.min(n - 1, Math.ceil((x1 + inp.half) / TERRAIN_STEP));
    const r0 = Math.max(0, Math.floor((z0 + inp.half) / TERRAIN_STEP));
    const r1 = Math.min(n - 1, Math.ceil((z1 + inp.half) / TERRAIN_STEP));
    for (let r = r0; r <= r1; r++) {
      for (let q = q0; q <= q1; q++) {
        const x = X(q);
        const z = X(r);
        const w = weight(x, z);
        if (w <= 0) continue;
        const i = r * n + q;
        h[i] = h[i] * (1 - w) + target(x, z) * w;
      }
    }
  };

  // Roads: level across (the height of the centre line beside it), following the hills along; a shoulder either side.
  for (const rd of inp.roads) {
    const m = rd.w / 2 + 9;
    blend(
      Math.min(rd.x0, rd.x1) - m,
      Math.min(rd.z0, rd.z1) - m,
      Math.max(rd.x0, rd.x1) + m,
      Math.max(rd.z0, rd.z1) + m,
      (x, z) => {
        const t = along(rd.x0, rd.z0, rd.x1, rd.z1, x, z);
        const d = Math.hypot(x - (rd.x0 + (rd.x1 - rd.x0) * t), z - (rd.z0 + (rd.z1 - rd.z0) * t));
        return 1 - smooth(rd.w / 2 + 1, m, d);
      },
      (x, z) => {
        const t = along(rd.x0, rd.z0, rd.x1, rd.z1, x, z);
        return natAt(rd.x0 + (rd.x1 - rd.x0) * t, rd.z0 + (rd.z1 - rd.z0) * t);
      },
    );
  }
  // Water: the ground falls to its level, banks rising over 26 m round it.
  for (const s of inp.waters) {
    const ext = Math.hypot(s.hx, s.hz) + 30;
    const c = Math.cos(s.rot);
    const sn = Math.sin(s.rot);
    blend(s.x - ext, s.z - ext, s.x + ext, s.z + ext, (x, z) => {
      const lx = (x - s.x) * c - (z - s.z) * sn;
      const lz = (x - s.x) * sn + (z - s.z) * c;
      const d = Math.hypot(Math.max(0, Math.abs(lx) - s.hx), Math.max(0, Math.abs(lz) - s.hz));
      return 1 - smooth(3, 29, d);
    }, () => 0);
  }
  for (const p of inp.ponds) {
    const ext = p.r * 1.4 + 30;
    blend(p.x - ext, p.z - ext, p.x + ext, p.z + ext, (x, z) => 1 - smooth(p.r * 1.4, p.r * 1.4 + 28, Math.hypot(x - p.x, z - p.z)), () => 0);
  }

  // Pads: each building's ground levelled at the height under its middle (as the land was), a margin round it,
  // then blended back into the slope. Where pads' margins meet, each sample goes to the nearest building's.
  const after = h.slice();
  const padW = new Float32Array(n * n);
  const padH = new Float32Array(n * n);
  const padNear = new Float32Array(n * n).fill(Infinity);
  for (const p of inp.placements) {
    if (NATURAL.has(p.prefab)) continue;
    const [w, d] = footprint(p.prefab, p.v);
    const pad = sample(after, n, inp.half, p.x, p.z);
    const c = Math.cos(p.rot);
    const sn = Math.sin(p.rot);
    const hw = w / 2;
    const hd = d / 2;
    const ext = Math.hypot(hw, hd) + TERRAIN_STEP + 12;
    const q0 = Math.max(0, Math.floor((p.x - ext + inp.half) / TERRAIN_STEP));
    const q1 = Math.min(n - 1, Math.ceil((p.x + ext + inp.half) / TERRAIN_STEP));
    const r0 = Math.max(0, Math.floor((p.z - ext + inp.half) / TERRAIN_STEP));
    const r1 = Math.min(n - 1, Math.ceil((p.z + ext + inp.half) / TERRAIN_STEP));
    for (let r = r0; r <= r1; r++) {
      for (let q = q0; q <= q1; q++) {
        const x = X(q) - p.x;
        const z = X(r) - p.z;
        const lx = x * c - z * sn;
        const lz = x * sn + z * c;
        // How far outside the building's own footprint; full weight a sample's width round it, then easing out.
        const out = Math.hypot(Math.max(0, Math.abs(lx) - hw), Math.max(0, Math.abs(lz) - hd));
        const wt = 1 - smooth(TERRAIN_STEP, TERRAIN_STEP + 12, out);
        if (wt <= 0) continue;
        const i = r * n + q;
        if (out < padNear[i]) {
          padNear[i] = out;
          padW[i] = wt;
          padH[i] = pad;
        }
      }
    }
  }
  for (let i = 0; i < n * n; i++) if (padW[i] > 0) h[i] = h[i] * (1 - padW[i]) + padH[i] * padW[i];
  const t = new Terrain(inp.half, h);
  // Where each thing stands: a building on its pad; a tree or a rock on the ground, a hand into it.
  for (const p of inp.placements) p.y = NATURAL.has(p.prefab) ? Math.max(0, t.at(p.x, p.z) - 0.15) : t.at(p.x, p.z);
  return t;
}

function sample(h: Float32Array, n: number, half: number, x: number, z: number): number {
  const fx = Math.max(0, Math.min(n - 1.000001, (x + half) / TERRAIN_STEP));
  const fz = Math.max(0, Math.min(n - 1.000001, (z + half) / TERRAIN_STEP));
  const q = Math.floor(fx);
  const r = Math.floor(fz);
  const u = fx - q;
  const v = fz - r;
  const i = r * n + q;
  return h[i] * (1 - u) * (1 - v) + h[i + 1] * u * (1 - v) + h[i + n] * (1 - u) * v + h[i + n + 1] * u * v;
}
