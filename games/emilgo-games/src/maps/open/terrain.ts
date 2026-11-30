// The big world's ground as a heightfield (v9, row 17; v10: Africa's relief, maps/open/max.ts builds it): sampled
// every TERRAIN_STEP m, a ray marched across it, and the noise the relief is made from. Pure and shared: the same on
// the server and every phone (integer hashing and polynomials only: no Math.sin or Math.exp, which engines may
// round apart).

/** Metres between the heightfield's samples. */
export const TERRAIN_STEP = 4;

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
