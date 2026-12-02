// The Black Spider's look (the default operator from 1 Dec 2026; tools/operator/spider.ts): his own texture on
// the near levels, and on the far ones (simplified welded: his texture's charts are too many and small to keep)
// the texture's colour per vertex. On top:
//   - the colourway (src/shop/kit.ts skins, jbwPaint.ts WAYS): his red (the spider on his chest, the eyes, the
//     hood's lining, the trims) becomes the colourway's accent, and the armour takes its tone; the accent glows a
//     little, as the eyes do;
//   - the mannequin: one clay grey (other players in the lobby rooms who haven't bought a body).
import { ImageLoader, type Material, SRGBColorSpace, Texture, type WebGLProgramParametersWithUniforms } from "three";

import type { PaintCtl } from "./jbwPaint";
import { spiderTextureUrl } from "./op";

let tex: Texture | null = null;
/** 1 once his texture has arrived: until then (a slow line) every level draws his colour per vertex, never black. */
const mapOn = { value: 0 };
/**
 * 2 Dec 2026 (the owner: "Re color black spider operator as an african warrior show me picture to confirm before
 * wiring into the game"): three African-warrior styles, picked by region (the bone each point follows: hood, arms,
 * gloves, torso, coat, boots) and woven over his texture's folds:
 *   1 Bronze  Benin bronze armour, coral bead rows at the collar, the coat a dark kola-brown leather, coral accents
 *   2 Kente   the coat and the sleeves in kente weave (gold, green, red, black), the armour gold, the hood black
 *   3 Adire   the coat and the hood in indigo adire (resist-dye circles and lines), the armour iron and brass
 * For the owner's pictures only (dev/humans.html &afro=1..3): not in the Store or the game until approved.
 */
export const spiderStyle = { value: 0 };

/** His texture: one for every body, filled in when it arrives. */
export function spiderTexture(): Texture {
  if (tex) return tex;
  const t = (tex = new Texture());
  t.colorSpace = SRGBColorSpace;
  t.flipY = false; // (glTF's UVs: the image's top row at v = 0)
  void spiderTextureUrl().then((url) =>
    new ImageLoader().load(url, (img) => {
      t.image = img;
      t.needsUpdate = true;
      mapOn.value = 1;
    }),
  );
  return t;
}

/** Paint `mat` (the tier's own: Lambert or Standard, with `map` set to spiderTexture()). */
export function spiderPaint<M extends Material>(mat: M): { mat: M; hook: (sh: WebGLProgramParametersWithUniforms) => void } & PaintCtl {
  const way = { value: 0 }, mann = { value: 0 }, hair = { value: 1 }, spear = { value: 1 };
  const hook = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uWay = way;
    sh.uniforms.uMann = mann;
    sh.uniforms.uMapOn = mapOn;
    sh.uniforms.uStyle = spiderStyle;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 _col; attribute float _tex; varying vec3 vCol; varying float vTex; varying vec3 vRest; varying float vReg;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vCol = _col; vTex = _tex; vRest = position;
// the bone this point follows most (skeleton.ts BONES order) → a region: 1 hood, 2 arm, 3 glove, 4 torso, 5 coat, 6 boot
vReg = 4.0;
#ifdef USE_SKINNING
{
  float b = skinIndex.x; float w = skinWeight.x;
  if (skinWeight.y > w) { b = skinIndex.y; w = skinWeight.y; }
  if (skinWeight.z > w) { b = skinIndex.z; w = skinWeight.z; }
  if (skinWeight.w > w) { b = skinIndex.w; }
  int i = int(b + 0.5);
  if (i == 4 || i == 5 || (i >= 40 && i <= 44)) vReg = 1.0;
  else if (i >= 6 && i <= 11) vReg = 2.0;
  else if (i == 12 || i == 13 || (i >= 20 && i <= 39) || (i >= 45 && i <= 54)) vReg = 3.0;
  else if (i >= 14 && i <= 17) vReg = 5.0;
  else if (i == 18 || i == 19 || i == 55 || i == 56) vReg = 6.0;
}
#endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vCol; varying float vTex; uniform float uWay; uniform float uMann; uniform float uMapOn;
varying vec3 vRest; varying float vReg; uniform float uStyle; float gMetal = 0.0;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// kente: narrow strips sewn side by side; each strip alternates blocks of a weave (gold with green and red weft
// bars, or black with a gold ladder), the neighbouring strips offset, a thin dark line where they're sewn
vec3 kente(vec2 q) {
  vec2 g = q * vec2(9.0, 13.0);
  vec2 cell = floor(vec2(g.x, g.y + 0.5 * mod(floor(g.x), 2.0)));
  vec2 f = fract(vec2(g.x, g.y + 0.5 * mod(floor(g.x), 2.0)));
  float r = h21(cell);
  const vec3 GOLD = vec3(0.93, 0.66, 0.07), GRN = vec3(0.03, 0.34, 0.12), RED = vec3(0.6, 0.05, 0.03), BLK = vec3(0.025);
  vec3 k;
  if (r < 0.45) {
    float bar = fract(f.y * 5.0);
    k = bar < 0.3 ? (mod(cell.y, 2.0) < 1.0 ? GRN : RED) : GOLD;
    k = mix(k, BLK, step(abs(f.x - 0.5), 0.06) * step(0.3, bar));
  } else if (r < 0.75) {
    k = BLK;
    k = mix(k, GOLD, step(0.82, fract(f.y * 4.0)) + step(abs(f.x - 0.5), 0.1) * 0.0);
    k = mix(k, GOLD, step(abs(f.x - 0.5), 0.32) * step(abs(f.x - 0.5), 0.36) * 0.0 + step(0.4, abs(f.x - 0.5)));
  } else {
    float d = abs(fract((f.x + f.y) * 3.0) - 0.5);
    k = mix(GRN, GOLD, step(d, 0.18));
  }
  return mix(k, BLK, step(0.95, f.x));
}
// adire: indigo, resist-dye motifs (circles, lines, dots) in a grid of squares
vec3 adire(vec2 q) {
  vec2 cell = floor(q * 6.0);
  vec2 f = fract(q * 6.0) - 0.5;
  float r = h21(cell);
  float m;
  if (r < 0.4) m = smoothstep(0.05, 0.0, abs(length(f) - 0.28)) + smoothstep(0.08, 0.0, length(f));
  else if (r < 0.7) m = smoothstep(0.05, 0.0, abs(fract(f.y * 4.0 + 0.5) - 0.5) - 0.06);
  else { vec2 g = fract(f * 4.0) - 0.5; m = smoothstep(0.17, 0.1, length(g)); }
  m *= 1.0 - smoothstep(0.43, 0.47, max(abs(f.x), abs(f.y)));
  return mix(vec3(0.035, 0.06, 0.2), vec3(0.62, 0.68, 0.85), clamp(m, 0.0, 1.0) * 0.85);
}
// the African-warrior styles over the texture's colour c (its folds kept as the shade)
vec3 afro(vec3 c, float red) {
  int S = int(uStyle + 0.5);
  int R = int(vReg + 0.5);
  vec3 P = vRest;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float shade = clamp(lum / 0.11, 0.35, 1.9);
  // round the body (the coat, the torso) or round the limb (the arms): a strip pattern's coordinates
  float ang = atan(P.x, P.z + 0.04);
  vec2 q = vec2(ang * 0.32, P.y * 1.1);
  if (R == 2) q = vec2(atan(P.z, P.y - 1.15) * 0.25 + sign(P.x) * 0.5, length(P.xz) * 2.0);
  // the plates: the texture's lighter, sharper parts (armour, buckles, studs) on the torso, arms, boots; and by
  // where they sit: the pauldrons, the forearms' bracers, the shins' guards
  float plate = smoothstep(0.07, 0.15, lum) * (R == 4 || R == 2 || R == 6 ? 1.0 : 0.35);
  float paul = step(1.27, P.y) * step(0.13, abs(P.x)) * step(float(R), 4.5) * step(1.5, float(R));
  float brac = float(R == 2) * (1.0 - step(1.12, P.y));
  float shin = float(R == 5) * (1.0 - step(0.58, P.y)) * step(0.05, P.z);
  // the face: the mask under the hood
  float face = float(R == 1) * step(0.055, P.z) * (1.0 - step(0.1, abs(P.x))) * (1.0 - step(1.72, P.y));
  vec3 cloth, metal, acc;
  if (S == 1) {
    cloth = vec3(0.16, 0.075, 0.035) * shade;
    metal = vec3(0.78, 0.48, 0.2) * shade * 1.1;
    acc = vec3(0.95, 0.32, 0.18);
    plate = max(plate, max(paul, max(brac * 0.9, shin)));
    // the coral bead collar round the neck (Benin's)
    float col = smoothstep(1.38, 1.4, P.y) * (1.0 - smoothstep(1.47, 1.49, P.y)) * step(length(P.xz), 0.16) * step(float(R), 4.5);
    float bead = smoothstep(0.5, 0.2, length(fract(vec2(ang * 11.0, P.y * 60.0)) - 0.5));
    cloth = mix(cloth, mix(vec3(0.8, 0.16, 0.08), vec3(1.0, 0.5, 0.28), bead) * shade * 1.2, col);
    plate *= 1.0 - col;
    if (R == 1) cloth = vec3(0.12, 0.055, 0.03) * shade;
    gMetal = plate;
  } else if (S == 2) {
    vec3 k = kente(q) * shade * 1.05;
    cloth = (R == 5 && shin < 0.5) || (R == 2 && brac < 0.5) ? k : R == 1 ? vec3(0.025) * shade : vec3(0.05, 0.035, 0.02) * shade;
    metal = vec3(0.9, 0.66, 0.18) * shade;
    plate = max(plate * 0.8, paul * 0.9);
    acc = vec3(1.0, 0.75, 0.1);
    gMetal = plate;
  } else {
    vec3 a = adire(q) * shade * 1.1;
    cloth = R == 5 || R == 1 || R == 4 ? a : vec3(0.04, 0.05, 0.11) * shade;
    metal = mix(vec3(0.2, 0.2, 0.22), vec3(0.78, 0.58, 0.25), smoothstep(0.2, 0.3, lum)) * shade;
    acc = vec3(0.92, 0.9, 0.82);
    plate = max(plate, max(paul, brac) * 0.7);
    gMetal = plate * 0.8;
  }
  vec3 o = mix(cloth, metal, plate);
  // the mask: Benin bronze, or black
  if (face > 0.5) { o = S == 1 ? vec3(0.72, 0.44, 0.18) * shade * 1.2 : vec3(0.02, 0.02, 0.025) * shade; gMetal = S == 1 ? 1.0 : 0.3; }
  if (R == 3) o = (S == 3 ? vec3(0.05, 0.045, 0.05) : vec3(0.09, 0.05, 0.03)) * shade;
  if (R == 6) o = mix(vec3(0.07, 0.04, 0.025) * shade, metal, plate);
  return mix(o, acc * max(0.6, c.r * 1.4), red);
}
// colourways (jbwPaint.ts WAYS): his accent in place of the red, the armour's tone, how much the accent glows
const vec3 ACC[7] = vec3[7](vec3(0.0), vec3(0.32, 0.08, 1.0), vec3(0.02, 0.75, 0.42), vec3(0.8, 0.86, 0.95), vec3(1.0, 0.66, 0.12), vec3(1.0, 0.58, 0.1), vec3(1.0, 0.03, 0.015));
const vec3 TONE[7] = vec3[7](vec3(1.0), vec3(0.85, 0.82, 1.0), vec3(0.85, 1.0, 0.95), vec3(3.2, 3.3, 3.5), vec3(1.15, 1.0, 0.8), vec3(0.8, 0.78, 0.75), vec3(1.1, 0.8, 0.8));
const float GLOW[7] = float[7](0.35, 0.5, 0.45, 0.25, 0.45, 0.5, 0.7);
float gAcc; vec3 gAccC;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  int WY = int(uWay + 0.5);
  // the far levels: the colour per vertex (the texture's, averaged), not the texture
  vec3 c = mix(vCol*vCol, diffuseColor.rgb, vTex*uMapOn);
  // his red: strong red, little green or blue
  float red = smoothstep(0.05, 0.25, c.r - max(c.g, c.b)*1.6) * step(0.035, c.r);
  vec3 acc = WY == 0 ? c : ACC[WY]*max(c.r, 0.05)*1.15;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 base = WY == 0 ? c : min(c*TONE[WY], vec3(1.0));
  if (WY == 3) base = vec3(lum)*TONE[3]; // ash: pale grey, the colour gone
  c = mix(base, acc, red);
  gAcc = red*GLOW[WY]; gAccC = WY == 0 ? c : ACC[WY];
  if (uStyle > 0.5) { c = afro(c, red); gAccC = c; gAcc = red*0.3; }
  if (uMann > 0.5) { c = vec3(0.34, 0.35, 0.37)*(0.85 + 0.6*lum); gAcc = 0.0; }
  diffuseColor.rgb = c;
}`,
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += gAccC*gAcc*0.6;")
      // (a Standard material: the styles' metal plates shine as metal)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.85, gMetal);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.38, gMetal);");
  };
  mat.onBeforeCompile = hook;
  return { mat, hook, way, mann, hair, spear };
}
