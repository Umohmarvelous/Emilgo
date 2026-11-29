// Dev only (operator bake): the operator's sculpted form as signed distance fields.
//
// There is no body under the clothes. The suit's outer surface IS this field: a few dozen
// smooth-blended primitives sculpt an athletic woman in the game's rest pose (facing +Z, +X her
// left, arms hanging), already 3-5 mm "inflated" for the leather. Every mesh part is a sweep of
// rings along a bone whose rays are projected onto its own field (form.ts), so the topology and
// UVs stay clean while the shape blends like a sculpt.

import { PROPORTIONS, restPositions, type V3 } from "../../../src/world/human/skeleton";

export type Vec = [number, number, number];
export type Field = (x: number, y: number, z: number) => number;

export const P = PROPORTIONS.f;
export const REST = restPositions(P);
export const v = (p: V3): Vec => [p.x, p.y, p.z];

// ── Primitives ───────────────────────────────────────────────────────────────

/** Ellipsoid (approximate, good near the surface). */
export function ell(x: number, y: number, z: number, c: Vec, r: Vec): number {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}

/** A capsule whose radius runs from ra at a to rb at b (iq's round cone). */
export function cone(x: number, y: number, z: number, a: Vec, b: Vec, ra: number, rb: number): number {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const l2 = bx * bx + by * by + bz * bz;
  const rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  const yy = px * bx + py * by + pz * bz;
  const zz = yy - l2;
  const qx = px * l2 - bx * yy, qy = py * l2 - by * yy, qz = pz * l2 - bz * yy;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = yy * yy * l2, z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
}

/** Smooth union. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
/** Smooth subtraction of b from a. */
export function ssub(a: number, b: number, k: number): number {
  return -smin(-a, b, k);
}

export const lerp3 = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Leather thickness over the sculpted form (metres). */
const SUIT = 0.004;

// ── The torso (pelvis to the top of the neck) ────────────────────────────────

let LEGS: Field[] = [];
export const torso: Field = (x, y, z) => {
  const ax = Math.abs(x);
  let d = ell(x, y, z, [0, 1.245, -0.008], [0.118, 0.145, 0.092]); // ribcage
  d = smin(d, ell(x, y, z, [0, 1.09, 0.004], [0.106, 0.12, 0.078]), 0.05); // abdomen, the waist
  d = smin(d, ell(x, y, z, [0, 0.935, -0.01], [0.148, 0.11, 0.098]), 0.06); // pelvis
  d = smin(d, ell(ax, y, z, [0.058, 0.875, -0.042], [0.074, 0.088, 0.064]), 0.04); // glutes
  d = smin(d, ell(ax, y, z, [0.05, 1.232, 0.058], [0.06, 0.056, 0.048]), 0.035); // bust
  d = smin(d, ell(x, y, z, [0, 1.315, -0.004], [0.142, 0.07, 0.084]), 0.04); // upper chest, pecs
  d = smin(d, cone(ax, y, z, [0.135, 1.365, -0.018], [0.02, 1.41, -0.026], 0.04, 0.05), 0.05); // trapezius
  d = smin(d, ell(ax, y, z, [0.17, 1.34, -0.006], [0.052, 0.062, 0.056]), 0.035); // deltoid cap
  d = smin(d, ell(ax, y, z, [0.07, 1.2, -0.075], [0.06, 0.11, 0.035]), 0.04); // lats, back
  d = smin(d, cone(x, y, z, [0, 1.39, -0.012], [0, 1.53, 0.004], 0.056, 0.048), 0.04); // neck
  d = smin(d, ell(ax, y, z, [0.09, 0.95, 0.0], [0.07, 0.09, 0.085]), 0.04); // hip flare into the thighs
  // the tops of the thighs, so the pelvis wraps over them (cut flat under the crotch)
  d = smin(d, Math.max(Math.min(LEGS[0](x, y, z), LEGS[1](x, y, z)) + SUIT, 0.835 - y), 0.03);
  return d - SUIT;
};

// ── Limbs ────────────────────────────────────────────────────────────────────

export function armField(s: 1 | -1): Field {
  const L = s === 1 ? "L" : "R";
  const S = v(REST[`upperArm${L}`]), E = v(REST[`foreArm${L}`]), W = v(REST[`hand${L}`]);
  const bic = lerp3(S, E, 0.45), fore = lerp3(E, W, 0.28);
  return (x, y, z) => {
    let d = cone(x, y, z, S, E, 0.047, 0.036);
    d = smin(d, ell(x, y, z, add(bic, [0, 0, 0.012]), [0.036, 0.075, 0.04]), 0.03); // biceps
    d = smin(d, ell(x, y, z, add(bic, [s * 0.004, 0.02, -0.016]), [0.037, 0.08, 0.034]), 0.03); // triceps
    d = smin(d, ell(x, y, z, add(S, [s * 0.008, -0.03, 0]), [0.052, 0.07, 0.054]), 0.03); // deltoid
    d = smin(d, cone(x, y, z, E, W, 0.037, 0.025), 0.02);
    d = smin(d, ell(x, y, z, add(fore, [s * 0.004, 0, 0.004]), [0.04, 0.065, 0.034]), 0.03); // forearm
    return d - SUIT;
  };
}

export function legField(s: 1 | -1): Field {
  const L = s === 1 ? "L" : "R";
  const H = v(REST[`thigh${L}`]), K = v(REST[`shin${L}`]), A = v(REST[`foot${L}`]);
  const quad = lerp3(H, K, 0.4), calf = lerp3(K, A, 0.28);
  return (x, y, z) => {
    let d = cone(x, y, z, add(H, [s * 0.01, 0.04, -0.005]), K, 0.088, 0.05);
    d = smin(d, ell(x, y, z, add(quad, [s * 0.008, 0, 0.022]), [0.068, 0.15, 0.064]), 0.04); // quads
    d = smin(d, ell(x, y, z, add(quad, [-s * 0.03, 0.06, -0.004]), [0.05, 0.12, 0.058]), 0.04); // adductors
    d = smin(d, ell(x, y, z, add(K, [0, 0.005, 0.018]), [0.045, 0.04, 0.04]), 0.02); // knee
    d = smin(d, cone(x, y, z, K, add(A, [0, 0.02, 0]), 0.047, 0.03), 0.02);
    d = smin(d, ell(x, y, z, add(calf, [0, 0.01, -0.024]), [0.046, 0.095, 0.045]), 0.035); // calf
    return d - SUIT;
  };
}

LEGS = [legField(1), legField(-1)];

/** The boot shaft over the lower leg: the leg's field 5 mm out, its calf eased straighter. */
export function shaftField(s: 1 | -1): Field {
  const leg = legField(s);
  const L = s === 1 ? "L" : "R";
  const K = v(REST[`shin${L}`]), A = v(REST[`foot${L}`]);
  return (x, y, z) => smin(leg(x, y, z) - 0.005, cone(x, y, z, add(K, [0, -0.04, 0]), [A[0], 0.07, A[2] - 0.006], 0.044, 0.036), 0.04);
}

/** The boot's foot: a slim last, heel to a gently pointed toe, flat on the ground. Distances in a
 *  space squashed vertically so the foot is lower than it is wide. */
export function footField(s: 1 | -1): Field {
  const L = s === 1 ? "L" : "R";
  const A = v(REST[`foot${L}`]);
  const sy = 1.45;
  const heel: Vec = [A[0], 0.04 * sy, A[2] - 0.04];
  const ball: Vec = [A[0] + s * 0.007, 0.03 * sy, A[2] + 0.125];
  const toe: Vec = [A[0] + s * 0.004, 0.022 * sy, A[2] + 0.185];
  return (x, y, z) => {
    const yy = y * sy;
    let d = cone(x, yy, z, heel, ball, 0.04, 0.042) / sy;
    d = smin(d, cone(x, yy, z, ball, toe, 0.042, 0.017) / sy, 0.02);
    d = smin(d, ell(x, y, z, [A[0], 0.085, A[2] + 0.01], [0.037, 0.06, 0.05]), 0.03); // instep into the ankle
    d = Math.max(d, -y); // flat on the ground
    return d - 0.003;
  };
}

// ── The head: shaved, the face's upper half sculpted (the veil covers the rest) ──

export const HEAD_C: Vec = [0, P.headY, 0];
export const EYE_R = 0.0115;

export const head: Field = (x, y, z) => {
  const ax = Math.abs(x), hy = P.headY;
  let d = ell(x, y, z, [0, hy + 0.024, -0.014], [0.074, 0.09, 0.097]); // cranium
  d = smin(d, ell(x, y, z, [0, hy - 0.02, 0.03], [0.058, 0.08, 0.066]), 0.03); // face mass
  d = smin(d, ell(ax, y, z, [0.042, hy - 0.056, 0.012], [0.022, 0.03, 0.04]), 0.03); // jaw angles
  d = smin(d, ell(x, y, z, [0, hy - 0.082, 0.05], [0.022, 0.022, 0.024]), 0.03); // chin
  d = smin(d, ell(ax, y, z, [0.044, hy - 0.006, 0.056], [0.02, 0.014, 0.02]), 0.025); // cheekbones
  d = smin(d, ell(x, y, z, [0, hy + 0.032, 0.07], [0.052, 0.017, 0.022]), 0.025); // brow
  // almond eye openings: the lids are the skin left round the eyeball
  // the lids wrap the eyeball (a skin shell over it), then the almond opening shows it
  const eye: Vec = [0.031, hy + 0.012, 0.0705];
  const lid = Math.hypot(ax - eye[0], y - eye[1], z - eye[2]) - (EYE_R + 0.0024);
  d = smin(d, lid, 0.008);
  const ex = ax - 0.031, ey = y - (hy + 0.0125) - ex * 0.12;
  d = ssub(d, ell(ex, ey, z, [0.001, -0.0007, 0.083], [0.0158, 0.0054, 0.011]), 0.0025);
  // the upper-lid crease and a soft hollow under the brow
  d = ssub(d, ell(ex, ey, z, [0, 0.0105, 0.082], [0.015, 0.0018, 0.006]), 0.003);
  d = ssub(d, ell(ax, y, z, [0.03, hy + 0.024, 0.078], [0.018, 0.005, 0.006]), 0.006);
  // nose: a narrow bridge, the tip, the wings
  d = smin(d, cone(x, y, z, [0, hy + 0.02, 0.083], [0, hy - 0.024, 0.101], 0.0058, 0.0098), 0.012);
  d = smin(d, ell(ax, y, z, [0.0105, hy - 0.03, 0.091], [0.0098, 0.0075, 0.0085]), 0.007);
  // lips (under the veil, there for when it is lifted)
  d = smin(d, ell(x, y, z, [0, hy - 0.05, 0.082], [0.021, 0.0065, 0.01]), 0.007);
  d = smin(d, ell(x, y, z, [0, hy - 0.061, 0.08], [0.019, 0.0075, 0.01]), 0.007);
  // neck into the rings
  d = smin(d, cone(x, y, z, [0, hy - 0.05, -0.018], [0, P.neckBaseY - 0.02, -0.012], 0.047, 0.052), 0.03);
  // the ears
  d = smin(d, ear(ax, y, z), 0.005);
  return d;
};

/** An ear (the left; mirror x): a thin shell flaring back from the skull, a rolled helix rim round
 *  its edge, the bowl of the concha carved in, a soft lobe. */
function ear(x: number, y: number, z: number): number {
  const hy = P.headY;
  const c: Vec = [0.071, hy - 0.006, -0.014];
  // the ear's frame: turned ~22° out at the back, tilted ~12° back at the top
  const a = 0.38, t = 0.21;
  let px = x - c[0], py = y - c[1], pz = z - c[2];
  [px, pz] = [px * Math.cos(a) - pz * Math.sin(a), px * Math.sin(a) + pz * Math.cos(a)];
  [py, pz] = [py * Math.cos(t) - pz * Math.sin(t), py * Math.sin(t) + pz * Math.cos(t)];
  // in-plane: py up, pz back; px out of the plane
  const A = 0.029, B = 0.0175;
  const q = Math.hypot(py / A, (pz + 0.002) / B);
  const plate = Math.max(Math.abs(px - 0.002) - 0.0035, (q - 1) * Math.min(A, B));
  const ringD = (q - 0.93) * Math.min(A, B);
  const helix = Math.hypot(ringD, px - 0.0045) - 0.0032 * (0.75 + 0.25 * smooth01((py + A) / (2 * A)));
  let d = smin(plate, helix, 0.003);
  d = smin(d, ell(px, py, pz, [0.002, -A * 0.92, 0.003], [0.0055, 0.009, 0.0075]), 0.004); // lobe
  d = ssub(d, ell(px, py, pz, [0.008, -0.004, -0.001], [0.0065, 0.012, 0.0085]), 0.003); // concha
  d = smin(d, ell(px, py, pz, [-0.004, -0.004, -0.006], [0.006, 0.012, 0.006]), 0.004); // root into the skull
  return d;
}
const smooth01 = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

export const EYES: Vec[] = [
  [0.031, P.headY + 0.012, 0.0705],
  [-0.031, P.headY + 0.012, 0.0705],
];

/** The field's gradient (its outward normal). */
export function grad(f: Field, x: number, y: number, z: number, e = 0.0006): Vec {
  const nx = f(x + e, y, z) - f(x - e, y, z);
  const ny = f(x, y + e, z) - f(x, y - e, z);
  const nz = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
