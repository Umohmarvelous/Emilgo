// v9 (the owner: "redesign the gun visuals ... high-quality, realistic models (Legendary/Mythic tier looks, similar
// to COD)"): the six guns modelled from their real outlines, not boxes.
//
// Each part is a side profile (the true silhouette: a raked grip, a curved magazine, a stock with its cheek rest, a
// receiver with its ejection port) extruded to its width with chamfered edges that catch the light, or a turned
// part (barrels, muzzle brakes, scopes, magazine tubes). Every vertex carries what it is made of:
//
//   steel    barrels, bolts, pins, sights: dark, metallic
//   finish   receivers, slides, handguards: the rarity's finish (Cerakote black, OD green, blue, purple; gold for
//            Legendary; crimson for Mythic), metallic
//   polymer  stocks, grips, furniture: the rarity's finish too, matte
//   rubber   butt pads, grip panels: black, matte      wood     a shotgun's stock and forend
//   brass    an LMG's belt                             glass    optics
//   glow     thin energy lines: dark until Legendary, then lit in the finish's colour (Mythic: red)
//
// Same frame as before (hold.ts): +z the muzzle, +y up, from the butt (a pistol: from the back of its grip); the
// wrists' grip points and the muzzles are where they were. About 1,000–2,600 triangles a gun (Low: no chamfers).

import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, type Material, MeshLambertMaterial, MeshStandardMaterial, Path, Shape } from "three";

import type { GunKind } from "../config";
import type { Tier } from "../graphics/tiers";

type Mat = "steel" | "finish" | "poly" | "rubber" | "wood" | "brass" | "glass" | "glow" | "mag";

/** Base colour (sRGB hex), metalness, roughness, takes the rarity finish, glows. */
const MATS: Record<Mat, [number, number, number, 0 | 1, 0 | 1]> = {
  steel: [0x2a2c2f, 0.85, 0.36, 0, 0],
  finish: [0xb4b4b4, 0.6, 0.4, 1, 0],
  poly: [0xa8a8a8, 0.05, 0.62, 1, 0],
  rubber: [0x161616, 0, 0.88, 0, 0],
  wood: [0x6e4325, 0, 0.55, 0, 0],
  brass: [0xb58a3a, 0.9, 0.3, 0, 0],
  glass: [0x1b2a38, 0.6, 0.06, 0, 0],
  glow: [0x202020, 0.2, 0.5, 1, 1],
  mag: [0x232426, 0.55, 0.5, 0, 0],
};

/**
 * The rarity finishes, × a finished part's grey (linear): Cerakote black, OD green, blue, purple, gold, crimson.
 * Over 1 on any channel lights the glow lines (Legendary, Mythic).
 */
export const FINISH: readonly [number, number, number][] = [
  [0.085, 0.085, 0.09],
  [0.15, 0.18, 0.085],
  [0.09, 0.19, 0.42],
  [0.2, 0.075, 0.4],
  [1.15, 0.76, 0.22],
  [1.05, 0.03, 0.04],
];

type Z = [number, number];

interface Piece {
  geo: BufferGeometry;
  mat: Mat;
}

const _c = new Color();

/** A side profile (points: [z, y]) extruded `w` wide about x = `x`; `holes` cut through (a trigger guard, a handle). */
function prof(pts: Z[], w: number, mat: Mat, x = 0, holes: Z[][] = []): Piece {
  const s = new Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  for (const h of holes) {
    const p = new Path();
    p.moveTo(h[0][0], h[0][1]);
    for (let i = 1; i < h.length; i++) p.lineTo(h[i][0], h[i][1]);
    p.closePath();
    s.holes.push(p);
  }
  const bev = bevel ? Math.min(0.0025, w * 0.18) : 0;
  const depth = Math.max(0.0005, w - bev * 2);
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 1, curveSegments: 3 });
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2 + x, 0, 0);
  return { geo: g, mat };
}

/** A turned part along z: radius `r` (or r0 at the back → r1 at the front), from z0 to z1, its axis at (x, y). */
function tube(r: number | [number, number], z0: number, z1: number, y: number, mat: Mat, seg = 10, x = 0): Piece {
  const [r0, r1] = typeof r === "number" ? [r, r] : r;
  const g = new CylinderGeometry(r1, r0, z1 - z0, seg, 1);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, (z0 + z1) / 2);
  return { geo: g, mat };
}

/** A turned part standing up (a turret): radius r, from y0 to y1, at (x, z). */
function post(r: number, y0: number, y1: number, z: number, mat: Mat, seg = 8, x = 0): Piece {
  const g = new CylinderGeometry(r, r, y1 - y0, seg, 1);
  g.translate(x, (y0 + y1) / 2, z);
  return { geo: g, mat };
}

/** A turned part across the gun (along x): radius r, `len` long, centred at (x, y, z). */
function pin(r: number, len: number, x: number, y: number, z: number, mat: Mat, seg = 8): Piece {
  const g = new CylinderGeometry(r, r, len, seg, 1);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return { geo: g, mat };
}

/** A block: w × h × d centred at (x, y, z). */
function block(w: number, h: number, d: number, x: number, y: number, z: number, mat: Mat, rx = 0): Piece {
  const g = new BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return { geo: g, mat };
}

let bevel = true;

/** One geometry: position, normal, colour and what it is made of (aMat: metal, rough, finish, glow). */
function build(pieces: Piece[]): BufferGeometry {
  const parts = pieces.map((p) => (p.geo.index ? p.geo.toNonIndexed() : p.geo));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const mat = new Float32Array(n * 4);
  let o = 0;
  pieces.forEach((p, k) => {
    const g = parts[k];
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    const [hex, metal, rough, fin, glow] = MATS[p.mat];
    _c.set(hex);
    for (let i = 0; i < c; i++) {
      col[(o + i) * 3] = _c.r;
      col[(o + i) * 3 + 1] = _c.g;
      col[(o + i) * 3 + 2] = _c.b;
      mat[(o + i) * 4] = metal;
      mat[(o + i) * 4 + 1] = rough;
      mat[(o + i) * 4 + 2] = fin;
      mat[(o + i) * 4 + 3] = glow;
    }
    o += c;
    g.dispose();
    p.geo.dispose();
  });
  const out = new BufferGeometry();
  out.setAttribute("position", new Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  out.setAttribute("color", new Float32BufferAttribute(col, 3));
  out.setAttribute("aMat", new Float32BufferAttribute(mat, 4));
  out.computeBoundingSphere();
  return out;
}

/** An AR-style pistol grip, its wrist at about (z, −0.075). */
function grip(z: number, mat: Mat = "poly"): Piece[] {
  return [
    prof([[z - 0.004, 0.0], [z + 0.036, 0.0], [z + 0.03, -0.03], [z + 0.018, -0.105], [z - 0.022, -0.105], [z - 0.008, -0.03]], 0.028, mat),
    // The grip's panels.
    prof([[z - 0.002, -0.035], [z + 0.022, -0.035], [z + 0.014, -0.095], [z - 0.014, -0.095]], 0.031, "rubber"),
  ];
}

/** A trigger guard and trigger, the guard's front at z1, its top at y. */
function guard(z0: number, z1: number, y: number): Piece[] {
  const d = 0.034;
  return [
    prof([[z0, y], [z1, y], [z1, y - d], [z0 + 0.01, y - d]], 0.012, "poly", 0, [[[z0 + 0.008, y - 0.004], [z1 - 0.006, y - 0.004], [z1 - 0.006, y - d + 0.006], [z0 + 0.014, y - d + 0.006]]]),
    prof([[z0 + 0.026, y], [z0 + 0.034, y], [z0 + 0.03, y - 0.024], [z0 + 0.022, y - 0.022]], 0.006, "steel"),
  ];
}

/** A Picatinny rail along z at height y (top), w wide, with its slots. */
function rail(z0: number, z1: number, y: number, w: number): Piece[] {
  const out: Piece[] = [block(w, 0.008, z1 - z0, 0, y - 0.004, (z0 + z1) / 2, "finish")];
  for (let z = z0 + 0.012; z < z1 - 0.006; z += 0.024) out.push(block(w + 0.002, 0.0035, 0.006, 0, y - 0.0005, z, "steel"));
  return out;
}

function rifle(): Piece[] {
  return [
    // M4 stock on its buffer tube.
    prof([[0, -0.052], [0.03, -0.054], [0.17, 0.018], [0.17, 0.064], [0.03, 0.072], [0, 0.07]], 0.04, "poly"),
    prof([[0.05, -0.03], [0.12, 0.002], [0.12, 0.04], [0.05, 0.046]], 0.042, "rubber"),
    prof([[0, -0.052], [0.012, -0.052], [0.012, 0.07], [0, 0.07]], 0.044, "rubber"),
    tube(0.016, 0.12, 0.25, 0.046, "steel", 10),
    // Lower receiver with its magazine well, upper with the port and forward assist.
    prof([[0.23, -0.002], [0.33, -0.002], [0.36, -0.015], [0.44, -0.015], [0.45, 0.02], [0.45, 0.036], [0.23, 0.036]], 0.034, "finish"),
    prof([[0.23, 0.036], [0.48, 0.036], [0.48, 0.078], [0.25, 0.078], [0.23, 0.07]], 0.032, "finish"),
    block(0.002, 0.018, 0.05, 0.017, 0.056, 0.36, "steel"),
    tube(0.007, 0.33, 0.35, 0.064, "steel", 8, 0.02),
    ...rail(0.24, 0.48, 0.086, 0.022),
    // Charging handle.
    block(0.03, 0.008, 0.018, 0, 0.074, 0.236, "steel"),
    ...grip(0.27),
    ...guard(0.28, 0.35, -0.0),
    // The STANAG magazine, its curve.
    prof([[0.362, -0.01], [0.43, -0.01], [0.445, -0.07], [0.475, -0.165], [0.41, -0.178], [0.387, -0.085]], 0.024, "mag"),
    prof([[0.405, -0.172], [0.478, -0.16], [0.481, -0.172], [0.41, -0.185]], 0.028, "poly"),
    // Free-float handguard (M-LOK slots), the rail on top.
    tube(0.032, 0.48, 0.82, 0.055, "finish", 8),
    ...[0.53, 0.6, 0.67, 0.74].flatMap((z) => [block(0.066, 0.008, 0.035, 0, 0.055, z, "steel"), block(0.008, 0.066, 0.035, 0, 0.055, z, "steel")]),
    ...rail(0.48, 0.82, 0.093, 0.02),
    glowLine(0.5, 0.8, 0.055, 0.0335),
    glowLine(0.5, 0.8, 0.055, -0.0335),
    // Barrel, gas block, front sight, muzzle brake.
    tube(0.0095, 0.82, 0.95, 0.055, "steel", 10),
    block(0.022, 0.024, 0.02, 0, 0.055, 0.84, "steel"),
    prof([[0.855, 0.064], [0.878, 0.064], [0.872, 0.12], [0.864, 0.12]], 0.006, "steel"),
    tube(0.0135, 0.93, 0.99, 0.055, "steel", 8),
    block(0.03, 0.006, 0.006, 0, 0.06, 0.95, "rubber"),
    block(0.03, 0.006, 0.006, 0, 0.06, 0.97, "rubber"),
    // A red dot sight.
    block(0.024, 0.012, 0.05, 0, 0.096, 0.34, "steel"),
    tube(0.017, 0.32, 0.37, 0.118, "finish", 12),
    tube(0.0145, 0.3695, 0.371, 0.118, "glass", 12),
  ];
}

function glowLine(z0: number, z1: number, y: number, x: number): Piece {
  return block(0.004, 0.005, z1 - z0, x + Math.sign(x) * 0.001, y, (z0 + z1) / 2, "glow");
}

function smg(): Piece[] {
  return [
    // Retractable stock: two rods and a pad.
    tube(0.005, 0.02, 0.16, 0.058, "steel", 6, 0.012),
    tube(0.005, 0.02, 0.16, 0.058, "steel", 6, -0.012),
    prof([[0, -0.03], [0.022, -0.026], [0.022, 0.075], [0, 0.078]], 0.042, "rubber"),
    // The receiver, rounded on top, the cocking tube.
    prof([[0.14, 0.018], [0.4, 0.018], [0.4, 0.062], [0.392, 0.073], [0.15, 0.076], [0.14, 0.07]], 0.034, "finish"),
    tube(0.012, 0.36, 0.52, 0.074, "finish", 10),
    block(0.002, 0.014, 0.045, 0.0175, 0.05, 0.3, "steel"),
    block(0.026, 0.008, 0.016, 0.018, 0.08, 0.48, "steel"),
    // Rear drum sight, front sight hood.
    pin(0.011, 0.032, 0, 0.088, 0.17, "steel", 10),
    prof([[0.162, 0.076], [0.182, 0.076], [0.18, 0.095], [0.164, 0.095]], 0.024, "steel"),
    // Lower: trigger group and grip.
    prof([[0.16, 0.02], [0.3, 0.02], [0.3, 0.0], [0.24, -0.006], [0.232, -0.02], [0.218, -0.105], [0.18, -0.105], [0.192, -0.02], [0.16, 0.0]], 0.03, "poly"),
    ...guard(0.235, 0.29, -0.004),
    // The curved magazine.
    prof([[0.302, 0.02], [0.346, 0.02], [0.36, -0.07], [0.386, -0.16], [0.344, -0.169], [0.322, -0.075]], 0.022, "mag"),
    // A fat handguard, barrel, sight hood ring.
    prof([[0.4, 0.002], [0.55, 0.012], [0.55, 0.052], [0.4, 0.064]], 0.044, "poly"),
    ...[0.43, 0.47, 0.51].map((z) => block(0.046, 0.003, 0.012, 0, 0.012, z, "rubber")),
    glowLine(0.17, 0.38, 0.045, 0.0175),
    glowLine(0.17, 0.38, 0.045, -0.0175),
    tube(0.0085, 0.55, 0.6, 0.045, "steel", 10),
    tube([0.016, 0.014], 0.55, 0.565, 0.045, "steel", 10),
    prof([[0.548, 0.06], [0.562, 0.06], [0.56, 0.085], [0.55, 0.085]], 0.022, "steel", 0, [[[0.551, 0.064], [0.559, 0.064], [0.558, 0.08], [0.552, 0.08]]]),
  ];
}

function shotgun(): Piece[] {
  return [
    // Wooden stock and pistol grip.
    prof([[0, -0.085], [0.022, -0.088], [0.2, -0.012], [0.25, 0.0], [0.25, 0.062], [0.18, 0.058], [0.02, 0.068], [0, 0.066]], 0.04, "wood"),
    prof([[0, -0.085], [0.014, -0.086], [0.014, 0.067], [0, 0.066]], 0.044, "rubber"),
    prof([[0.215, 0.0], [0.27, 0.0], [0.264, -0.03], [0.254, -0.1], [0.216, -0.1], [0.224, -0.03]], 0.03, "wood"),
    // The receiver, its ejection port, the trigger.
    prof([[0.24, 0.0], [0.44, 0.0], [0.44, 0.07], [0.272, 0.07], [0.24, 0.058]], 0.042, "finish"),
    block(0.002, 0.024, 0.07, 0.0215, 0.04, 0.37, "steel"),
    ...guard(0.27, 0.34, 0.0),
    glowLine(0.29, 0.43, 0.022, 0.0215),
    glowLine(0.29, 0.43, 0.022, -0.0215),
    // Barrel with its vent rib and bead, the magazine tube, the clamp.
    tube(0.0115, 0.44, 0.93, 0.055, "steel", 12),
    block(0.008, 0.005, 0.47, 0, 0.069, 0.68, "steel"),
    block(0.004, 0.004, 0.004, 0, 0.074, 0.925, "brass"),
    tube(0.012, 0.44, 0.86, 0.022, "steel", 10),
    tube(0.0135, 0.86, 0.875, 0.022, "finish", 10),
    block(0.03, 0.05, 0.016, 0, 0.04, 0.84, "finish"),
    // The pump: grooved forend.
    tube(0.022, 0.52, 0.7, 0.026, "wood", 12),
    ...[0.55, 0.58, 0.61, 0.64, 0.67].map((z) => tube(0.0228, z - 0.003, z + 0.003, 0.026, "rubber", 12)),
  ];
}

function dmr(): Piece[] {
  return [
    // Precision stock with its cheek rest.
    prof([[0, -0.058], [0.03, -0.06], [0.1, -0.03], [0.2, 0.0], [0.2, 0.062], [0.13, 0.064], [0.115, 0.08], [0.03, 0.082], [0, 0.078]], 0.042, "poly", 0, [[[0.06, -0.028], [0.1, -0.012], [0.11, 0.035], [0.06, 0.035]]]),
    prof([[0, -0.058], [0.014, -0.058], [0.014, 0.08], [0, 0.078]], 0.046, "rubber"),
    prof([[0.2, -0.002], [0.33, -0.002], [0.35, -0.015], [0.43, -0.015], [0.44, 0.02], [0.44, 0.03], [0.2, 0.03]], 0.036, "finish"),
    prof([[0.2, 0.03], [0.49, 0.03], [0.49, 0.072], [0.22, 0.072], [0.2, 0.064]], 0.034, "finish"),
    block(0.002, 0.018, 0.05, 0.018, 0.05, 0.34, "steel"),
    ...rail(0.21, 0.49, 0.08, 0.022),
    ...grip(0.262),
    ...guard(0.27, 0.34, 0.0),
    // A straight 20-round magazine.
    prof([[0.352, -0.01], [0.425, -0.01], [0.43, -0.125], [0.357, -0.125]], 0.026, "mag"),
    prof([[0.352, -0.122], [0.433, -0.122], [0.433, -0.134], [0.352, -0.134]], 0.03, "poly"),
    // Long handguard, heavy barrel, brake.
    tube(0.033, 0.49, 0.86, 0.045, "finish", 8),
    ...[0.56, 0.66, 0.76].flatMap((z) => [block(0.068, 0.008, 0.05, 0, 0.045, z, "steel"), block(0.008, 0.068, 0.05, 0, 0.045, z, "steel")]),
    glowLine(0.51, 0.84, 0.045, 0.0345),
    glowLine(0.51, 0.84, 0.045, -0.0345),
    tube(0.011, 0.86, 1.08, 0.045, "steel", 10),
    tube(0.016, 1.08, 1.15, 0.045, "steel", 8),
    block(0.034, 0.006, 0.008, 0, 0.05, 1.1, "rubber"),
    block(0.034, 0.006, 0.008, 0, 0.05, 1.125, "rubber"),
    // The scope: tube, eyepiece, objective bell, turrets, rings, lenses.
    tube(0.015, 0.31, 0.5, 0.122, "finish", 14),
    tube([0.019, 0.016], 0.27, 0.32, 0.122, "finish", 14),
    tube([0.016, 0.024], 0.48, 0.56, 0.122, "finish", 14),
    tube(0.0215, 0.5605, 0.5615, 0.122, "glass", 14),
    tube(0.0165, 0.2695, 0.2705, 0.122, "glass", 14),
    post(0.011, 0.135, 0.152, 0.41, "steel", 10),
    pin(0.011, 0.018, 0.022, 0.122, 0.41, "steel", 10),
    block(0.026, 0.035, 0.014, 0, 0.1, 0.35, "steel"),
    block(0.026, 0.035, 0.014, 0, 0.1, 0.46, "steel"),
    // Folded bipod.
    tube(0.0045, 0.66, 0.84, 0.006, "steel", 6, 0.012),
    tube(0.0045, 0.66, 0.84, 0.006, "steel", 6, -0.012),
    block(0.04, 0.012, 0.02, 0, 0.012, 0.84, "steel"),
  ];
}

function lmg(): Piece[] {
  return [
    prof([[0, -0.055], [0.03, -0.058], [0.2, 0.004], [0.2, 0.08], [0.03, 0.086], [0, 0.082]], 0.044, "poly", 0, [[[0.05, -0.03], [0.15, 0.006], [0.15, 0.06], [0.05, 0.062]]]),
    prof([[0, -0.055], [0.014, -0.056], [0.014, 0.084], [0, 0.082]], 0.048, "rubber"),
    // The receiver with its feed cover.
    prof([[0.2, 0.0], [0.52, 0.0], [0.52, 0.082], [0.45, 0.1], [0.26, 0.1], [0.2, 0.086]], 0.054, "finish"),
    prof([[0.26, 0.1], [0.45, 0.1], [0.44, 0.112], [0.27, 0.112]], 0.05, "finish"),
    ...rail(0.29, 0.43, 0.12, 0.022),
    block(0.002, 0.03, 0.06, 0.0275, 0.05, 0.34, "steel"),
    ...grip(0.272),
    ...guard(0.29, 0.36, 0.0),
    glowLine(0.22, 0.5, 0.075, 0.0275),
    glowLine(0.22, 0.5, 0.075, -0.0275),
    // The ammunition box and the belt going up into the gun.
    prof([[0.355, -0.01], [0.495, -0.01], [0.49, -0.14], [0.36, -0.14]], 0.075, "mag", -0.012),
    block(0.077, 0.012, 0.12, -0.012, -0.135, 0.425, "poly"),
    ...[0, 1, 2, 3, 4].map((k) => tube(0.0055, 0.385, 0.435, -0.002 + k * 0.011, "brass", 6, -0.036 + k * 0.002)),
    // Ribbed handguard, the gas tube, the heavy barrel and its flash hider.
    prof([[0.52, 0.018], [0.78, 0.024], [0.78, 0.082], [0.52, 0.088]], 0.052, "poly"),
    ...[0.57, 0.62, 0.67, 0.72].map((z) => block(0.054, 0.05, 0.006, 0, 0.053, z, "rubber")),
    tube(0.008, 0.78, 0.86, 0.034, "steel", 8),
    tube(0.016, 0.78, 0.92, 0.058, "steel", 12),
    tube([0.02, 0.018], 0.92, 0.98, 0.058, "steel", 8),
    prof([[0.88, 0.07], [0.895, 0.07], [0.892, 0.1], [0.884, 0.1]], 0.008, "steel"),
    // Carry handle (a loop).
    prof([[0.5, 0.09], [0.63, 0.09], [0.63, 0.145], [0.5, 0.145]], 0.014, "steel", 0, [[[0.515, 0.1], [0.615, 0.1], [0.615, 0.132], [0.515, 0.132]]]),
    // Folded bipod.
    tube(0.005, 0.64, 0.9, 0.032, "steel", 6, 0.014),
    tube(0.005, 0.64, 0.9, 0.032, "steel", 6, -0.014),
  ];
}

function pistol(): Piece[] {
  return [
    // The slide: serrations at its back, the port, the sights.
    prof([[0.0, 0.088], [0.2, 0.088], [0.2, 0.126], [0.194, 0.132], [0.01, 0.132], [0.0, 0.127]], 0.026, "finish"),
    ...[0.018, 0.028, 0.038, 0.048].map((z) => block(0.0275, 0.03, 0.003, 0, 0.11, z, "steel")),
    block(0.018, 0.002, 0.04, 0.004, 0.1325, 0.11, "steel"),
    block(0.02, 0.009, 0.01, 0, 0.136, 0.016, "steel"),
    block(0.005, 0.007, 0.008, 0, 0.135, 0.188, "steel"),
    tube(0.0068, 0.19, 0.204, 0.11, "steel", 10),
    glowLine(0.06, 0.18, 0.098, 0.0135),
    glowLine(0.06, 0.18, 0.098, -0.0135),
    // The polymer frame with its rail, the grip (raked, its texture), the guard and trigger, the magazine's base.
    prof([[0.0, 0.07], [0.19, 0.07], [0.19, 0.088], [0.0, 0.088]], 0.024, "poly"),
    ...[0.135, 0.15, 0.165].map((z) => block(0.025, 0.004, 0.006, 0, 0.072, z, "poly")),
    prof([[0.0, 0.075], [0.056, 0.075], [0.05, 0.03], [0.036, -0.034], [-0.016, -0.034], [-0.013, 0.0], [-0.009, 0.06]], 0.03, "poly"),
    prof([[0.0, 0.056], [0.042, 0.056], [0.033, -0.026], [-0.01, -0.026], [-0.008, 0.02]], 0.0315, "rubber"),
    ...guard(0.05, 0.112, 0.073),
    prof([[-0.016, -0.034], [0.038, -0.034], [0.04, -0.043], [-0.018, -0.043]], 0.031, "poly"),
  ];
}

const BUILDERS: Record<GunKind, () => Piece[]> = { pistol, rifle, smg, shotgun, dmr, lmg };

/** A gun, modelled (Low: without chamfers). */
export function realGunGeometry(k: GunKind, tier: Tier): BufferGeometry {
  bevel = tier >= 1;
  const g = build(BUILDERS[k]());
  bevel = true;
  return g;
}

/** What each vertex is made of drives the shading; the instance colour is the rarity's finish (FINISH). */
export function realGunMaterial(tier: Tier): Material {
  const m = tier === 0 ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aMat;\nvarying vec4 vMat;\nvarying vec3 vTint;\nvarying vec3 vGun;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGun = position;")
      .replace(
        "#include <color_vertex>",
        `vColor = vec3(1.0);
#ifdef USE_COLOR
  vColor *= color;
#endif
vMat = aMat;
vTint = vec3(0.0);
#ifdef USE_INSTANCING_COLOR
  // A plated finish (a channel over 1: gold, crimson) is deeper than its flag colour.
  float plated = clamp((max(instanceColor.r, max(instanceColor.g, instanceColor.b)) - 1.0) * 6.0, 0.0, 1.0);
  vColor *= mix(vec3(1.0), instanceColor * (1.0 - 0.38 * plated), aMat.z);
  vTint = instanceColor;
#endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec4 vMat;
varying vec3 vTint;
varying vec3 vGun;
// Wear: fine grain and broad blotches over the gun's own space (millimetres to centimetres).
float gunHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float gunNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gunHash(i), gunHash(i + vec3(1, 0, 0)), f.x), mix(gunHash(i + vec3(0, 1, 0)), gunHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(gunHash(i + vec3(0, 0, 1)), gunHash(i + vec3(1, 0, 1)), f.x), mix(gunHash(i + vec3(0, 1, 1)), gunHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float gWear = gunNoise(vGun * 90.0) * 0.7 + gunNoise(vGun * 18.0) * 0.3;
diffuseColor.rgb *= 0.86 + 0.24 * gWear;`,
      )
      .replace("#include <metalnessmap_fragment>", "float gLit = clamp((max(vTint.r, max(vTint.g, vTint.b)) - 1.0) * 6.0, 0.0, 1.0);\n// Gold and crimson are plated: more metal than a Cerakote.\nfloat metalnessFactor = metalness * min(1.0, vMat.x + vMat.z * gLit * 0.35);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(roughness * vMat.y + (gWear - 0.5) * 0.22, 0.04, 1.0);")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
{
  // Legendary and Mythic: the lines lit in the finish's own colour.
  float lit = clamp((max(vTint.r, max(vTint.g, vTint.b)) - 1.0) * 6.0, 0.0, 1.0);
  totalEmissiveRadiance += vMat.w * lit * normalize(vTint + 1e-3) * 3.0;
}`,
      );
  };
  m.customProgramCacheKey = () => `real-gun-${tier === 0 ? "l" : "s"}`;
  return m;
}
