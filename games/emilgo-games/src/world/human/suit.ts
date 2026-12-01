// The operator's black tactical suit (v4 rework R2; the owner: "remove the
// body armor … only the black suit, not camouflage", gloves, real boots).
// One material per body, coloured by the region the bake gave each vertex
// (op.ts REGION):
//
//   suit     black ripstop: a fine weave, a little wear on the knees and seat
//   seam     the joints' gussets, a shade darker
//   pad      sewn-in knee and elbow pads (raised in the mesh), cordura
//   belt     a black webbing belt, a gunmetal buckle at the front
//   pocket   thigh cargo pockets (raised), a flap line across the top
//   band     an armband on the left arm in the player's colour (who's who)
//   glove    black leather gloves, hard knuckles, a cuff over the wrist
//   boot     black leather boots (raised round the ankle), laces up the front,
//            rubber soles
//   head     a black knit balaclava with one slit: only the eyes and the
//            bridge of the nose show (the brief); real eyeballs in it
//
// Medium and up: a bump from a tiled weave texture (tri-planar on the rest
// pose, so it never swims) and roughness per region. Low: Lambert, colours only.
//
// v6 2.13 (the owner: "any colour picked by the user will properly baked and
// applied ... without having colours mixed weirdly"): the body is low-poly, so
// the regions' own edges cut through big triangles: ragged black drips under
// the mask, black blotches spilling round the knees and thighs, smudged cuffs
// and armband. The edges are now drawn from the skeleton's joints instead (a
// level hem, rings at the cuffs, level boot tops, oval pads over the knees and
// elbows, a squared, stitched thigh pocket, a crisp armband), and the pads and
// pockets take a darker tone of the picked colour, not a fixed black.

import { CanvasTexture, Color, MeshLambertMaterial, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2, Vector3, Vector4, type Material } from "three";

import type { Tier } from "./mesh";
import { BONES, type BoneName, type V3 } from "./skeleton";
import { HOODIE_COLORS, HOODIE_DESIGNS, type Look } from "./wardrobe";

/** v5: one skin tone for everyone, fair (the owner); only the eyes and nose show it. */
const FAIR = "#e8c4a8";
const BLACK = HOODIE_COLORS.findIndex((c) => c.id === "black");

let weaveTex: CanvasTexture | null = null;

/** A tiling weave: r fine ripstop grid, g a coarse knit, b blotchy wear. */
function weave(): CanvasTexture {
  if (weaveTex) return weaveTex;
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const img = g.createImageData(S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const blot = new Float32Array(S * S);
  for (let k = 0; k < 60; k++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 6 + rnd() * 16;
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const d = Math.hypot(i, j) / r;
        if (d > 1) continue;
        const px = (((Math.floor(x + i) % S) + S) % S) + (((Math.floor(y + j) % S) + S) % S) * S;
        blot[px] += (1 - d) * (1 - d) * 0.5;
      }
  }
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const k = (y * S + x) * 4;
      // Ripstop: a fine weave with a heavier thread every 8.
      const fine = 0.5 + 0.25 * Math.sin((x / S) * Math.PI * 64) * Math.sin((y / S) * Math.PI * 64);
      const rip = x % 16 === 0 || y % 16 === 0 ? 0.85 : 0;
      img.data[k] = Math.round(Math.min(1, fine + rip * 0.3 + (rnd() - 0.5) * 0.12) * 255);
      // Knit: rows of little vees.
      const knit = 0.5 + 0.5 * Math.sin((y / S) * Math.PI * 40 + Math.abs(((x % 8) - 4) / 4) * 2.2);
      img.data[k + 1] = Math.round(knit * 255);
      img.data[k + 2] = Math.round(Math.min(1, blot[y * S + x]) * 255);
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  weaveTex = new CanvasTexture(c);
  weaveTex.wrapS = weaveTex.wrapT = RepeatWrapping;
  weaveTex.colorSpace = SRGBColorSpace;
  return weaveTex;
}

const lin = (hex: string) => new Color(hex);

/** The design's second colour: near black on a colour, a mid grey on black; gold on the two top ones. */
function suitAlt(look: Look): Color {
  if (look.design === "royal" || look.design === "titan") return new Color(0.75, 0.52, 0.14);
  if (look.hoodie === BLACK) return new Color(0.2, 0.21, 0.22);
  return lin(HOODIE_COLORS[look.hoodie]?.hex ?? "#1d1d20").multiplyScalar(0.18);
}

/** v6 2.13: how much of a vertex rides the arms, and the legs (its skin weights): the cuffs and elbow pads only on an arm, the knee pads and pockets only on a leg. */
const limbGlsl = (() => {
  const of = (re: RegExp) =>
    BONES.map((n, i) => (re.test(n) ? `b == ${i}` : ""))
      .filter(Boolean)
      .join(" || ");
  const arm = of(/^(upperArm|foreArm|hand|thumb|index|middle|ring|pinky)/);
  const leg = of(/^(thigh|shin)[LR]$/);
  return `vLimb = vec2(1.0);
    #ifdef USE_SKINNING
    vLimb = vec2(0.0);
    for (int k = 0; k < 4; k++) { int b = int(skinIndex[k] + 0.5); float wk = skinWeight[k]; if (${arm}) vLimb.x += wk; if (${leg}) vLimb.y += wk; }
    #endif`;
})();

/** The suit's material for one body (its skin shows only in the slit; its armband in its colour). */
export function suitMaterial(look: Look, tier: Tier, rest: Record<BoneName, V3>): Material {
  const eyeL = rest.eyeL;
  const eyeR = rest.eyeR;
  // v6 2.13: where the suit's parts meet, from the joints (the left side; the shader mirrors x). The offsets are
  // where the bake put each part on the body (measured: the mask from 1.423 m, the cuff 5 cm up from the wrist…).
  const hand = rest.handL;
  const fore = rest.foreArmL;
  const knee = rest.shinL;
  const u = {
    weaveMap: { value: weave() },
    skinCol: { value: lin(FAIR) },
    bandCol: { value: lin(look.hoodie === BLACK ? "#5a5f66" : HOODIE_COLORS[look.hoodie]?.hex ?? "#c8a040") },
    // v5: the suit's colour and design (black and plain until you change them in Customize).
    suitA: { value: look.hoodie === BLACK ? new Color(0.034, 0.036, 0.041) : lin(HOODIE_COLORS[look.hoodie]?.hex ?? "#1d1d20") },
    suitB: { value: suitAlt(look) },
    design: { value: Math.max(0, HOODIE_DESIGNS.findIndex((d) => d.id === look.design)) },
    eyeC: { value: new Vector3((eyeL.x + eyeR.x) / 2, (eyeL.y + eyeR.y) / 2, Math.max(eyeL.z, eyeR.z)) },
    eyeHalf: { value: new Vector2(Math.abs(eyeL.x - eyeR.x) * 0.5 + 0.024, 0.0145) },
    // v5 (3.2): growth, 0 … 3: the eyes burn red, then red veins open in a darker suit.
    fierce: { value: 0 },
    // v9: the mythic operator's veins through the suit (stage 2 and up), in the core's colour.
    veinOn: { value: 0 },
    veinC: { value: new Color(0.2, 0.7, 1) },
    // v6 max: the solo Squad Disguise's camouflage (0 … 1), and the effects' clock (set only while one runs).
    camo: { value: 0 },
    fxTime: { value: 0 },
    // v6 max (3.2): a booster's power: the glow's colour (rgb) and strength (a): the eyes, the energy lines.
    power: { value: new Vector4(1, 0.16, 0.04, 0) },
    powerKind: { value: 0 },
    // v5 (3.5): the face open round the eyes and the nose (1), or the closed mask, the eyes alone (0).
    faceOpen: { value: look.mask === "closed" ? 0 : 1 },
    hemY: { value: rest.neck.y + 0.038 },
    wristP: { value: new Vector3(Math.abs(hand.x), hand.y, hand.z) },
    armD: { value: new Vector3(Math.abs(fore.x) - Math.abs(hand.x), fore.y - hand.y, fore.z - hand.z).normalize() },
    bootY: { value: rest.footL.y + 0.137 },
    // The pads' centres, on the surface: before the knee, behind the elbow (the mesh's own pads sit there).
    kneeP: { value: new Vector3(Math.abs(knee.x), knee.y + 0.021, knee.z + 0.074) },
    elbowP: { value: new Vector3(Math.abs(fore.x), fore.y - 0.006, fore.z - 0.052) },
    pocketY: { value: new Vector2(knee.y + 0.115, knee.y + 0.218) },
    bandY: { value: new Vector2(rest.upperArmL.y - 0.121, rest.upperArmL.y - 0.082) },
  };
  const lit = tier === 0;
  const mat = lit ? new MeshLambertMaterial({ color: 0xffffff }) : new MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float region;\nattribute vec4 pal;\nattribute float accent;\nflat varying int vReg;\nvarying float vRS;\nvarying float vRS2;\nvarying vec3 vBind;\nvarying vec3 vBindN;\nvarying vec4 vPal;\nvarying float vAcc;\nvarying vec2 vLimb;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position; vBindN = normal; vReg = int(region + 0.5); vRS = region; vRS2 = region * region; vPal = pal; vAcc = accent;\n" + limbGlsl);
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        flat varying int vReg; varying float vRS, vRS2; varying vec3 vBind; varying vec3 vBindN; varying vec4 vPal; varying float vAcc; varying vec2 vLimb;
        uniform sampler2D weaveMap; uniform vec3 skinCol, bandCol, eyeC, suitA, suitB; uniform vec2 eyeHalf; uniform int design; uniform float fierce; uniform float faceOpen; uniform float veinOn; uniform vec3 veinC;
        uniform float camo, fxTime; uniform vec4 power; uniform int powerKind;
        uniform float hemY, bootY; uniform vec3 wristP, armD, kneeP, elbowP; uniform vec2 pocketY, bandY;
        float fglow = 0.0;
        vec3 fglowC = vec3(1.0, 0.16, 0.04);
        // The suit's pattern, on the bind pose in metres, so it never swims (order: HOODIE_DESIGNS).
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
        }
        vec3 suitPattern(vec3 p, vec3 n) {
          float y = p.y; float ax = abs(p.x);
          vec2 q = abs(n.x) > 0.6 ? p.zy : p.xy;
          float m = 0.0;
          if (design == 1) m = step(y, 0.98);                                  // Two-tone: the legs
          else if (design == 2) m = step(1.2, y) * step(y, 1.29) * step(ax, 0.2); // Chest stripe
          else if (design == 3) m = step(0.5, fract((q.x + q.y) * 9.0)) * step(0.5, fract((q.x - q.y) * 9.0)); // Geometric
          else if (design == 4) m = step(0.98, y) * step(p.x, 0.0);            // Colour block: half the top
          else if (design == 5) m = step(0.72, abs(n.x)) * step(y, 1.42);      // Side stripes: down the arms and legs
          else if (design == 6) m = smoothstep(0.4, 0.62, vnoise(q * 7.0)) * 0.7; // Washed
          else if (design == 7) m = step(0.54, vnoise(q * 11.0));              // Urban camo
          else if (design == 8) m = step(0.55, hash2(floor(q * 26.0)));        // Digital camo
          else if (design == 9) m = step(0.5, fract(p.y * 7.0 + vnoise(q * 5.0) * 1.3)); // Tiger stripe
          else if (design == 10) m = step(0.5, fract((q.x + q.y) * 80.0)) * 0.55; // Carbon weave
          else if (design == 11) m = step(1.2, y) * step(y, 1.24) + step(0.8, abs(n.x)) * step(y, 0.95) * 0.0 + step(0.965, y) * step(y, 0.995); // Gold trim: chest and hip lines
          else if (design == 12) m = step(0.56, vnoise(q * 9.0)) * step(0.5, fract(p.y * 16.0)) + step(1.2, y) * step(y, 1.24); // Titan
          else if (design == 13) m = max(step(0.58, vnoise(q * 5.0)), step(0.64, vnoise(q * 9.0 + 7.3)) * 0.6); // Woodland camo
          else if (design == 14) m = step(1.02, y) * step(y, 1.36) * step(ax, 0.15) + step(0.55, y) * step(y, 0.8) * step(0.05, ax) * step(ax, 0.15) * step(0.0, n.z); // Ballistic plates: the chest and the thighs' fronts
          else if (design == 15) { vec2 h = q * 24.0; vec2 rr = vec2(1.0, 1.7320508); vec2 ha = mod(h, rr) - rr * 0.5; vec2 hb = mod(h - rr * 0.5, rr) - rr * 0.5; vec2 hg = dot(ha, ha) < dot(hb, hb) ? ha : hb; float hd = max(dot(abs(hg), vec2(0.5, 0.8660254)), abs(hg.x)); m = smoothstep(0.42, 0.47, hd) * 0.85; } // Hex weave: thin lines round each cell
          else if (design == 16) m = smoothstep(0.44, 0.56, vnoise(q * 4.0 + vnoise(q * 13.0) * 0.7)) * 0.75 + step(0.7, vnoise(q * 17.0)) * 0.25; // Multi-terrain
          return mix(suitA, suitB, clamp(m, 0.0, 1.0));
        }
        vec3 tri(vec3 p, vec3 n) {
          vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z + 1e-5);
          return texture2D(weaveMap, p.zy).rgb * w.x + texture2D(weaveMap, p.xz).rgb * w.y + texture2D(weaveMap, p.xy).rgb * w.z;
        }
        float hgt; float rough = 0.85; float metal = 0.0;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec3 wv = tri(vBind * 9.0, vBindN);
          vec3 wear = tri(vBind * 3.0, vBindN);
          int r = vReg;
          {
            // Where a triangle spans two regions, the flat region alone switches per triangle
            // (a sawtooth edge). From the region's mean and mean square, find the other region
            // and how far toward it this point is: the boundary runs straight through the
            // triangle, the same on both sides of an edge (v4 rework: no jagged cuffs and pads).
            float a = float(vReg);
            float d = vRS - a;
            if (abs(d) > 0.01) {
              float v = max(vRS2 - vRS * vRS, 0.0);
              float span = (v + d * d) / d;
              if (d / span > 0.5) r = clamp(int(floor(a + span + 0.5)), 0, 11);
            }
          }
          vec3 q = vec3(abs(vBind.x), vBind.yz);
          float bandM = 0.0;
          {
            // v6 2.13: the suit's edges from the joints, not the mesh (see the top of the file).
            float y = vBind.y;
            // A part far from where it lives (an eye on a shin; a boot up the shin, where a long triangle reaches from
            // the boot to the knee) is the suit.
            if ((r == 9 && y < 1.45) || (r == 4 && y < hemY - 0.1) || ((r == 3 || r == 11) && y > bootY + 0.08) || ((r == 2 || r == 10) && vLimb.x < 0.5)) r = 0;
            // The mask's hem: level round the neck.
            bool done = false;
            if ((r <= 1 || r == 4) && q.x < 0.11 && y > hemY - 0.08 && y < hemY + 0.06) { r = y > hemY ? 4 : 0; done = true; }
            // The gloves' cuffs: a ring 5 cm up the forearm from the wrist.
            vec3 w = q - wristP;
            float t = dot(w, armD);
            if ((r <= 1 || r == 2) && vLimb.x > 0.5 && t > -0.03 && t < 0.12 && length(w - armD * t) < 0.08) { r = t < 0.05 ? 2 : 0; done = true; }
            // The boots' tops: level.
            if ((r <= 1 || r == 3) && y > bootY - 0.08 && y < bootY + 0.08) { r = y < bootY ? 3 : 0; done = true; }
            // Oval pads on the knees' fronts and the elbows' backs; a squared pocket on each thigh's outside.
            // (A triangle touching three regions can guess a fourth: its own region counts too.)
            bool fam = r <= 1 || r == 5 || r == 6 || r == 7 || r == 8;
            bool famV = vReg <= 1 || vReg == 5 || vReg == 6 || vReg == 7 || vReg == 8;
            if ((fam || famV) && !done) {
              if (r != 8 && r != 6) r = r == 1 ? 1 : 0;
              if (!fam) r = 0;
              // Positions only (the low-poly mesh's normals step from triangle to triangle): ellipsoids on the surface.
              vec3 dk = (q - kneeP) / vec3(0.05, 0.062, 0.05);
              if (vLimb.y > 0.5 && dot(dk, dk) < 1.0) r = 5;
              vec3 de = (q - elbowP) / vec3(0.045, 0.05, 0.045);
              if (vLimb.x > 0.5 && dot(de, de) < 1.0) r = 5;
              if (vLimb.y > 0.5 && q.x > kneeP.x + 0.045 && y > pocketY.x && y < pocketY.y && abs(q.z - kneeP.z + 0.074) < 0.062) r = 7;
              // The armband: level edges, on the left arm only (the triangles that touch its ring).
              bandM = vBind.x > 0.0 && y > bandY.x && y < bandY.y && vAcc > 0.001 && r != 5 && r != 7 ? 1.0 : 0.0;
              if (r == 8) r = 0;
            }
          }
          // The blended palette: colour (×0.1) and roughness per vertex.
          vec3 c = vPal.rgb * 0.1;
          rough = vPal.a;
          hgt = wv.r * 0.6;
          if (r == 0 || r == 1 || r == 7) {
            // One black for the suit and the mannequin's joint gussets (no darker V at the hips,
            // no outlined shoulder caps): the suit reads as one garment.
            c = suitPattern(vBind, vBindN); rough = 0.88;
            if (r == 7) {
              // The cargo pocket (v6 2.13): the suit's own colour a shade down, stitched round, a flap across the top.
              float e = min(min(vBind.y - pocketY.x, pocketY.y - vBind.y), 0.062 - abs(q.z - kneeP.z + 0.074));
              float flap = abs(vBind.y - (pocketY.y - 0.03));
              c *= 0.86;
              c *= 1.0 - 0.45 * (1.0 - smoothstep(0.002, 0.005, min(e, flap)));
              rough = 0.84;
            }
            if (fierce > 0.5 || veinOn > 0.0) {
              // Grown: darker, and from level 2 red veins that glow through it. v9: the mythic operator's veins, in
              // its core's colour, branching up through the suit (the brighter of the two shows).
              c *= 1.0 - 0.12 * max(fierce, veinOn * 1.5);
              vec2 vq = abs(vBindN.x) > 0.6 ? vBind.zy : vBind.xy;
              float vein = 1.0 - smoothstep(0.0, 0.035, abs(vnoise(vq * 7.0 + vBind.y * 3.0) - 0.5));
              float fv = vein * step(1.5, fierce) * (0.35 + 0.3 * (fierce - 2.0));
              float mv = vein * veinOn * (0.5 + 0.18 * sin(fxTime * 2.2 - vBind.y * 5.0));
              if (mv > fv) { fglow = mv; fglowC = veinC; } else fglow = fv;
            }
            // Ripstop, worn a little grey at the knees, the seat, the elbows.
            c *= 0.82 + 0.36 * wv.r;
            c = mix(c, vec3(0.075, 0.072, 0.068), smoothstep(0.35, 0.9, wear.b) * 0.16);
          } else if (r == 5) {
            // Cordura pads in a darker tone of the suit under them (black on the black suit, as before; camo stays camo).
            c = (suitPattern(vBind, vBindN) * 0.55 + 0.03) * (0.9 + 0.15 * wv.g); rough = 0.72; hgt = wv.g * 0.5;
          } else if (r == 6) {
            // The mannequin's hip piece: the suit itself (v5: its buckle read as a pale, then a dark, patch at the front of the hips).
            c = suitPattern(vBind, vBindN) * (0.82 + 0.36 * wv.r); rough = 0.88;
          } else if (r == 2 || r == 10) {
            c *= 0.9 + 0.2 * wear.g; hgt = r == 10 ? 0.7 : wear.g * 0.3;
            // v8 (B11): a fitted glove's make: the creases across the fingers at their joints and a stitched seam
            // round the back of the hand.
            float gt = dot(vBind - wristP, armD);
            float creases = 0.0;
            for (int j = 0; j < 3; j++) creases = max(creases, 1.0 - smoothstep(0.0009, 0.0024, abs(gt - (0.098 + 0.024 * float(j)))));
            c *= 1.0 - 0.3 * creases * step(0.085, gt);
            float seam = (1.0 - smoothstep(0.0006, 0.0016, abs(gt - 0.075))) * step(0.0, gt);
            c = mix(c, c * 1.9 + 0.03, 0.45 * seam);
          } else if (r == 11) {
            hgt = step(0.5, fract(vBind.z * 60.0));
          } else if (r == 3) {
            // Leather with creases; laces up the front of the shaft and over the instep; a darker toe cap.
            c *= 0.85 + 0.25 * wear.r;
            float lace = step(0.72, fract(vBind.y * 70.0 + abs(vBind.x - sign(vBind.x) * 0.09) * 30.0));
            if (vBindN.z > 0.55 && vBind.y > 0.05 && vBind.y < 0.24) { c = mix(c, vec3(0.012), lace); hgt = lace; }
            if (vBind.z > 0.1 && vBind.y < 0.07) c *= 0.7;
          } else if (r == 4) {
            // The balaclava: open round the eyes and the nose, or (the closed mask) one slit for the eyes.
            vec3 d = vBind - eyeC;
            float e = (d.x * d.x) / (eyeHalf.x * eyeHalf.x);
            bool slit = abs(d.x) < eyeHalf.x && abs(d.y + 0.002) < eyeHalf.y * (1.0 - 0.45 * e) && d.z > -0.06;
            bool bridge = abs(d.x) < 0.010 && d.y < 0.0 && d.y > -0.03 && d.z > -0.02;
            // v5 (3.5): the open face (the default): an upside-down shield from the brows to under the nose,
            // across the eyes to past their corners, narrowing to the nose. The closed mask keeps the slit.
            float top = 0.022, bot = -0.066;
            float yy = clamp((d.y - bot) / (top - bot), 0.0, 1.0);
            float halfW = mix(0.022, eyeHalf.x + 0.006, smoothstep(0.3, 0.72, yy));
            bool face = faceOpen > 0.5 && d.z > -0.02 && d.y < top && d.y > bot && abs(d.x) < halfW;
            if (face) {
              c = mix(skinCol, vec3(dot(skinCol, vec3(0.33))), 0.12);
              // In the fabric's shadow at the edge; the sockets deeper round the eyes; the nose's tip a little warmer.
              float edge = min(min(halfW - abs(d.x), top - d.y), d.y - bot);
              c *= 0.5 + 0.5 * smoothstep(0.0, 0.009, edge);
              float sock = exp(-((abs(d.x) - 0.03) * (abs(d.x) - 0.03)) / 0.00035 - (d.y * d.y) / 0.00018);
              c *= 1.0 - 0.28 * sock;
              if (d.y < -0.034 && abs(d.x) < 0.016) c = mix(c, c * vec3(1.06, 0.9, 0.86), 0.45);
              // v8 (B11, "the face, nose and eyes as a premium figurine"): painted as a fine figurine is. The brows:
              // an arch over each eye, full at the head and tapering to the tail.
              float sx = abs(d.x);
              float bu = clamp((sx - 0.011) / 0.04, 0.0, 1.0);
              float by = 0.0125 + 0.0065 * sin(bu * 2.6);
              float bt = mix(0.0034, 0.0012, bu);
              float brow = (1.0 - smoothstep(bt * 0.45, bt, abs(d.y - by))) * smoothstep(0.009, 0.013, sx) * (1.0 - smoothstep(0.047, 0.053, sx));
              c = mix(c, vec3(0.05, 0.035, 0.026), 0.82 * brow);
              // The lash line round each eye, darkest along the top lid, and a soft shadow in the crease above it.
              float de = length(vec2((sx - 0.031) / 0.0138, d.y / 0.0078));
              float liner = smoothstep(0.86, 1.0, de) * (1.0 - smoothstep(1.0, 1.22, de));
              c *= 1.0 - liner * (d.y > 0.0 ? 0.62 : 0.28);
              float crease = exp(-pow((de - 1.45) / 0.22, 2.0)) * step(0.0, d.y);
              c *= 1.0 - 0.16 * crease;
              // The nose: lit down the bridge, its sides falling into shade, two small nostrils under the tip (it reads
              // narrower and finer than the mesh's wedge).
              float along = smoothstep(-0.004, -0.014, d.y) * (1.0 - smoothstep(-0.05, -0.058, d.y));
              c *= 1.0 + 0.1 * along * (1.0 - smoothstep(0.0015, 0.0045, sx));
              c *= 1.0 - 0.2 * along * smoothstep(0.005, 0.011, sx) * (1.0 - smoothstep(0.013, 0.02, sx));
              float nos = length(vec2((sx - 0.0072) / 0.0034, (d.y + 0.0595) / 0.0019));
              c *= 1.0 - 0.65 * (1.0 - smoothstep(0.7, 1.0, nos));
              // The cheeks a little warmer under the eyes.
              float cheek = exp(-pow((sx - 0.034) / 0.012, 2.0) - pow((d.y + 0.03) / 0.012, 2.0));
              c = mix(c, c * vec3(1.06, 0.93, 0.9), 0.5 * cheek);
              rough = 0.55; hgt = 0.0;
            } else if (slit || bridge) { c = mix(skinCol, vec3(dot(skinCol, vec3(0.33))), 0.3) * (0.24 + 0.2 * smoothstep(-0.03, 0.01, d.z)) * (0.75 + 0.25 * smoothstep(eyeHalf.y, 0.0, d.y)); rough = 0.6; hgt = 0.0; }
            else { c *= 0.85 + 0.3 * wv.g; hgt = wv.g; }
            // Grown: the eyes burn (the band across them, open face or closed).
            if (slit && fierce > 0.5) fglow = 0.55 + 0.25 * fierce;
            // v6 max (3.2): a booster: light from the sockets round the eyes (the eyes themselves burn: region 9).
            if (power.a > 0.01 && face) {
              float sk = exp(-((abs(d.x) - 0.03) * (abs(d.x) - 0.03)) / 0.0005 - (d.y * d.y) / 0.0003);
              if (sk * power.a > fglow) { fglow = sk * power.a * 0.9; fglowC = power.rgb; }
            }
            if (power.a > 0.01 && slit) { fglow = max(fglow, 0.9 + 0.8 * power.a); fglowC = power.rgb; }
          } else if (r == 9) {
            vec3 en = normalize(vBindN);
            float z = en.z;
            // v8 (B11): a figurine's painted eye: the white a little shaded under the top lid; the iris dark at its rim,
            // warm brown with fine fibres running in to the pupil; a black pupil; a catchlight up and to one side.
            c = vec3(0.78, 0.76, 0.72) * (1.0 - 0.35 * smoothstep(0.1, 0.32, en.y));
            float ir = clamp((1.0 - z) / 0.16, 0.0, 1.0);
            if (z > 0.84) {
              float ang = atan(en.y, en.x);
              float fib = 0.85 + 0.15 * sin(ang * 23.0) * sin(ang * 7.0 + 1.3);
              c = mix(vec3(0.24, 0.13, 0.05), vec3(0.06, 0.035, 0.018), smoothstep(0.55, 1.0, ir)) * fib;
            }
            if (z > 0.955) c = vec3(0.006);
            float glint = 1.0 - smoothstep(0.035, 0.06, length(en.xy - vec2(-0.13, 0.12)));
            c = mix(c, vec3(1.0), 0.85 * glint);
            rough = 0.12; hgt = 0.0;
            // The lids over the top and bottom of the ball: an almond opening.
            float lid = en.y > 0.36 + 0.1 * abs(en.x) || en.y < -0.3 - 0.08 * abs(en.x) ? 1.0 : 0.0;
            if (lid > 0.5) { c = mix(skinCol, vec3(dot(skinCol, vec3(0.33))), 0.3) * 0.3; rough = 0.6; }
            // v6 max (3.2): a booster: the eyes burn in its colour, brightest in the iris, flickering.
            if (power.a > 0.01 && lid < 0.5) {
              float fl = 0.85 + 0.15 * sin(fxTime * 23.0 + en.x * 9.0);
              c = mix(c, power.rgb, 0.7);
              fglow = (1.2 + 1.4 * smoothstep(0.8, 0.97, z)) * power.a * fl;
              fglowC = mix(power.rgb, vec3(1.0), 0.35 * smoothstep(0.9, 0.98, z));
            }
          }
          c = mix(c, bandCol * (0.8 + 0.25 * wv.r), bandM);
          // v6 max: camouflage: the whole body takes on a mottled earth-and-leaf pattern (the eyes stay), and a faint
          // heat shimmer runs up it, the look of active camouflage.
          if (camo > 0.01 && r != 9) {
            vec2 cq = abs(vBindN.x) > 0.6 ? vBind.zy : vBind.xy;
            float n1 = vnoise(cq * 6.0 + 3.1), n2 = vnoise(cq * 13.0 + 7.7);
            vec3 cc = mix(vec3(0.045, 0.043, 0.032), vec3(0.075, 0.085, 0.045), smoothstep(0.45, 0.55, n1));
            cc = mix(cc, vec3(0.022, 0.02, 0.016), smoothstep(0.58, 0.66, n2));
            cc = mix(cc, vec3(0.12, 0.11, 0.08), step(0.72, vnoise(cq * 21.0)) * 0.5);
            float shim = 0.5 + 0.5 * sin(vBind.y * 46.0 - fxTime * 7.0 + n1 * 6.0);
            cc *= 0.85 + 0.3 * shim * camo;
            c = mix(c, cc, camo * 0.92);
            rough = mix(rough, 0.95, camo);
          }
          // v6 max (3.2): a booster's energy lines: strength, cracks of fire that pulse; speed, electric lines that crawl.
          if (power.a > 0.01 && (r <= 1 || r == 5 || r == 6 || r == 7)) {
            vec2 pq = abs(vBindN.x) > 0.6 ? vBind.zy : vBind.xy;
            float line;
            if (powerKind == 1) line = 1.0 - smoothstep(0.0, 0.03, abs(vnoise(pq * 8.0 + vBind.y * 2.0) - 0.5));
            else line = 1.0 - smoothstep(0.0, 0.02, abs(vnoise(pq * 10.0 + vec2(0.0, fxTime * 1.6)) - 0.5));
            float pulse = powerKind == 1 ? 0.65 + 0.35 * sin(fxTime * 5.0 + vBind.y * 4.0) : 0.5 + 0.5 * step(0.4, fract(fxTime * 7.0 + vnoise(pq * 3.0) * 4.0));
            float g = line * pulse * power.a;
            if (g > fglow) { fglow = g; fglowC = power.rgb; }
          }
          diffuseColor.rgb = c;
        }`,
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += fglow * fglowC;");
    if (!lit) {
      s.fragmentShader = s.fragmentShader
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = rough;")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = metal;")
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          {
            // Bump from the weave's height (screen-space derivatives): stitches and knit catch the light.
            vec3 sp = -vViewPosition;
            vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp));
            vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
            float det = dot(sx, r1);
            vec2 dh = vec2(dFdx(hgt), dFdy(hgt)) * 0.06;
            vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
            normal = normalize(abs(det) * normal - g);
          }`,
        );
    }
  };
  mat.customProgramCacheKey = () => `suit5:${lit ? "l" : "s"}`;
  // The growth level, set per body (Human.setFierce).
  mat.userData.fierce = u.fierce;
  // v9: the mythic veins (Human.showArmour).
  mat.userData.veinOn = u.veinOn;
  mat.userData.veinC = u.veinC;
  // v6 max: camouflage, the booster's power, the effects' clock.
  mat.userData.camo = u.camo;
  mat.userData.fxTime = u.fxTime;
  mat.userData.power = u.power;
  mat.userData.powerKind = u.powerKind;
  return mat;
}
