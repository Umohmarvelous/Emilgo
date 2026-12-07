// v11 (the owner: "What is this green grass assets remove it or replace it with something more realistic. I do not
// want a sharp edge"): the Africa world's grass as real blades. The three downloaded patches were 37k–151k-triangle
// scans cut to 400 for Medium: their blades merged into big flat green shards, and a 7–22 m patch laid flat on a
// slope floated on its low side. A clump here is 0.6 m across: thin tapered blades, curved over, dark at the root
// and light at the tip; each clump stands on the ground right where it is (africaGrass.ts), so nothing hangs.
//
//   lush   many short blades, green           (forest, wet highland, the lush patches)
//   mix    green and straw blades together     (savanna)
//   dry    fewer, taller, thinner, straw       (Sahel, karoo, desert edges)

import { BufferAttribute, BufferGeometry } from "three";

export type BladeKind = "lush" | "mix" | "dry";

interface Shape {
  blades: number;
  h: [number, number];
  w: [number, number];
  lean: [number, number];
  /** Share of blades that come out straw (their own colour, kept apart from the clump's tint). */
  straw: number;
}

const SHAPE: Record<BladeKind, Shape> = {
  lush: { blades: 16, h: [0.28, 0.62], w: [0.034, 0.05], lean: [0.12, 0.42], straw: 0.08 },
  mix: { blades: 14, h: [0.26, 0.72], w: [0.026, 0.044], lean: [0.1, 0.4], straw: 0.4 },
  dry: { blades: 13, h: [0.32, 0.8], w: [0.018, 0.032], lean: [0.08, 0.32], straw: 0.85 },
};

/** The tallest a clump of this kind gets (m, before the clump's own scale): the wind bends by height in it. */
export const BLADE_TOP = 1;

const SEGS = 4;

/** One clump of blades, standing on y = 0 round the origin (radius ~0.3 m), with a root-to-tip shade in its colour. */
export function bladeClump(kind: BladeKind, seed = 1): BufferGeometry {
  const S = SHAPE[kind];
  let s = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const per = SEGS * 2 + 1;
  const nV = S.blades * per;
  const pos = new Float32Array(nV * 3);
  const nor = new Float32Array(nV * 3);
  const col = new Float32Array(nV * 3);
  const idx: number[] = [];
  for (let b = 0; b < S.blades; b++) {
    const r = 0.3 * Math.sqrt(rnd());
    const t0 = rnd() * Math.PI * 2;
    const bx = Math.cos(t0) * r;
    const bz = Math.sin(t0) * r;
    // Leaning outwards, more or less (a clump opens up), with a twist of its own.
    const a = t0 + (rnd() - 0.5) * 1.6;
    const fx = Math.cos(a);
    const fz = Math.sin(a);
    // The blade's flat side faces across its lean, turned a little.
    const tw = (rnd() - 0.5) * 0.8;
    const wx = -Math.sin(a + tw);
    const wz = Math.cos(a + tw);
    const h = S.h[0] + (S.h[1] - S.h[0]) * rnd();
    const w = S.w[0] + (S.w[1] - S.w[0]) * rnd();
    const lean = S.lean[0] + (S.lean[1] - S.lean[0]) * rnd();
    const straw = rnd() < S.straw;
    const lit = 0.86 + rnd() * 0.24;
    const v0 = b * per;
    for (let k = 0; k <= SEGS; k++) {
      const t = k / SEGS;
      const off = lean * h * t * t;
      // Bowing over: a leaning blade's tip comes down a little.
      const y = h * t * (1 - 0.35 * lean * t * t);
      const cx = bx + fx * off;
      const cz = bz + fz * off;
      const half = k === SEGS ? 0 : (w / 2) * Math.pow(1 - t, 0.7);
      // Tangent up the blade, normal across it (both faces are drawn).
      const tx = fx * 2 * lean * h * t;
      const ty = h;
      const tz = fz * 2 * lean * h * t;
      // (width × tangent, the width being level: (wx, 0, wz))
      const nx = wz * ty;
      const ny = wx * tz - wz * tx;
      const nz = -wx * ty;
      const nl = Math.hypot(nx, ny, nz) || 1;
      // Root dark (shaded by the clump), tip light; a straw blade warmer and paler.
      const g = (0.3 + 0.7 * Math.pow(t, 0.85)) * lit;
      const cr = straw ? g * 1.55 : g * (1 + 0.12 * t);
      const cg = straw ? g * 1.3 : g;
      const cb = straw ? g * 0.75 : g * (1 - 0.18 * t);
      const put = (i: number, x: number, yy: number, z: number) => {
        pos.set([x, yy, z], i * 3);
        nor.set([nx / nl, ny / nl, nz / nl], i * 3);
        col.set([cr, cg, cb], i * 3);
      };
      if (k < SEGS) {
        put(v0 + k * 2, cx - wx * half, y, cz - wz * half);
        put(v0 + k * 2 + 1, cx + wx * half, y, cz + wz * half);
      } else {
        put(v0 + SEGS * 2, cx, y, cz);
      }
    }
    for (let k = 0; k < SEGS - 1; k++) {
      const l0 = v0 + k * 2;
      idx.push(l0, l0 + 1, l0 + 2, l0 + 1, l0 + 3, l0 + 2);
    }
    const l = v0 + (SEGS - 1) * 2;
    idx.push(l, l + 1, v0 + SEGS * 2);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("normal", new BufferAttribute(nor, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
