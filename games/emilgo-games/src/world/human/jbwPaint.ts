// The warrior operator's paint — one material whose colour, roughness and metalness come
// from each vertex's part (_PART, tools/operator/jbw-seg.ts) and its rest position (ground frame), so
// the patterns ride with her. No textures: the sculpt has no UVs. A warrior's kit, from African and
// Mayan warriors: a Maasai red shuka (sash and tie), a jaguar pelt (skirt, armbands, the cord's tail),
// a tanned hide top with a Mayan step-fret band, black war trousers, rawhide leg lacing, Maasai
// beadwork collars, bronze, bone claws, wound cotton at the wrists.
import { COLOURWAYS, SKIN_TONES } from "./colourways";
import { Color, type Material, type Matrix4, MeshPhysicalMaterial, type WebGLProgramParametersWithUniforms } from "three";

/** The clock her evolution's light pulses on (Human.update keeps it: index.ts mythicClock). */
export const mythicClock = { value: 0 };

/** The colourways (src/shop/kit.ts skins), in the order the shaders know them (here and warriorNative.ts). */
export const WAYS = ["jaguar", "night", "jade", "ash", "royal", "obsidian", "bloodmoon"] as const;

export interface PaintCtl {
  /** 0 hides her own hair (the locs): another hair item is worn */
  hair: { value: number };
  /** 0 hides her spear: another weapon is on her back */
  spear: { value: number };
  /** her colourway (WAYS index) */
  way: { value: number };
  /** the skin tone (colourways.ts SKIN_TONES index; 0 "natural": the operator's own) */
  tone?: { value: number };
  /** 1: a plain mannequin (other players in the lobby rooms), every part one clay grey */
  mann: { value: number };
  /**
   * ÀṢẸ's evolution (1–5; the warrior only: human/mythic.ts) and her core's colour (linear RGB): 2 the engravings
   * on her bronze and her band wake, 3 her spear's blade burns, 4 light runs through the pelt's rosettes, 5 all of
   * it white-hot at the heart.
   */
  evo?: { value: number };
  core?: { value: import("three").Color };
}

/**
 * `rest` maps the position attribute to her ground frame (metres, as sculpted). `mat`: the material to
 * paint (the game's own per tier); by default a physical one with a little sheen.
 */
export function jbwPaint<M extends Material = MeshPhysicalMaterial>(rest: Matrix4, mat?: M): { mat: M; hook: (sh: WebGLProgramParametersWithUniforms) => void } & PaintCtl {
  mat ??= new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, sheen: 0.35, sheenColor: new Color(0x6b4a3a), sheenRoughness: 0.6, clearcoat: 0.04, clearcoatRoughness: 0.5 }) as unknown as M;
  const uRest = { value: rest }, hair = { value: 1 }, spear = { value: 1 }, way = { value: 0 }, mann = { value: 0 };
  const evo = { value: 1 }, core = { value: new Color(1, 0.62, 0.16) };
  // 7 Dec 2026: the colourways past her seven hand-set ones, and the skin tone (colourways.ts), set as she's drawn
  const tone = { value: 0 };
  const wCloth = { value: new Color() }, wTrim = { value: new Color() }, wMetal = { value: new Color() }, wPelt = { value: new Color() }, wDark = { value: new Color() };
  const toneC = { value: new Color() }, toneOn = { value: 0 };
  const prev = mat.onBeforeRender;
  mat.onBeforeRender = function (this: Material, ...args: Parameters<Material["onBeforeRender"]>) {
    prev.apply(this, args);
    const w = COLOURWAYS[Math.max(0, Math.min(COLOURWAYS.length - 1, Math.round(way.value)))];
    if (w.cloth >= 0) {
      wCloth.value.setHex(w.cloth);
      wTrim.value.setHex(w.trim);
      wMetal.value.setHex(w.metal);
      wPelt.value.setHex(w.pelt);
      wDark.value.setHex(w.dark);
    }
    const t = SKIN_TONES[Math.round(tone.value)];
    toneOn.value = t && t.hex >= 0 ? 1 : 0;
    if (toneOn.value) toneC.value.setHex(t.hex);
  };
  const hook = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uRest = uRest;
    sh.uniforms.uEvo = evo;
    sh.uniforms.uCore = core;
    sh.uniforms.uPulse = mythicClock;
    sh.uniforms.uHair = hair;
    sh.uniforms.uSpear = spear;
    sh.uniforms.uWay = way;
    sh.uniforms.uMann = mann;
    sh.uniforms.uWCloth = wCloth;
    sh.uniforms.uWTrim = wTrim;
    sh.uniforms.uWMetal = wMetal;
    sh.uniforms.uWPelt = wPelt;
    sh.uniforms.uWDark = wDark;
    sh.uniforms.uToneC = toneC;
    sh.uniforms.uToneOn = toneOn;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _part; uniform mat4 uRest; flat varying float vMat; varying vec3 vRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = _part; vRest = (uRest * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
flat varying float vMat; varying vec3 vRest; uniform float uHair; uniform float uSpear; uniform float uWay; uniform float uMann;
uniform float uEvo; uniform vec3 uCore; uniform float uPulse;
uniform vec3 uWCloth; uniform vec3 uWTrim; uniform vec3 uWMetal; uniform vec3 uWPelt; uniform vec3 uWDark; uniform vec3 uToneC; uniform float uToneOn;
// colourways: jaguar, night, jade, ash, royal, obsidian (gold on black), bloodmoon (crimson on black)
const vec3 PELT_A[7] = vec3[7](vec3(0.3, 0.15, 0.035), vec3(0.014, 0.012, 0.014), vec3(0.3, 0.15, 0.035), vec3(0.5, 0.5, 0.48), vec3(0.55, 0.34, 0.04), vec3(0.016, 0.014, 0.012), vec3(0.2, 0.008, 0.006));
const vec3 PELT_B[7] = vec3[7](vec3(0.42, 0.24, 0.07), vec3(0.035, 0.03, 0.034), vec3(0.42, 0.24, 0.07), vec3(0.68, 0.67, 0.64), vec3(0.78, 0.52, 0.1), vec3(0.045, 0.04, 0.034), vec3(0.32, 0.018, 0.012));
const vec3 INK[7] = vec3[7](vec3(0.02, 0.014, 0.01), vec3(0.07, 0.06, 0.065), vec3(0.02, 0.014, 0.01), vec3(0.05, 0.05, 0.06), vec3(0.06, 0.03, 0.01), vec3(0.62, 0.42, 0.08), vec3(0.012, 0.004, 0.004));
const vec3 CLOTH_A[7] = vec3[7](vec3(0.36, 0.015, 0.012), vec3(0.09, 0.008, 0.008), vec3(0.0, 0.18, 0.12), vec3(0.62, 0.62, 0.6), vec3(0.5, 0.31, 0.03), vec3(0.018, 0.016, 0.016), vec3(0.045, 0.004, 0.004));
const vec3 CLOTH_B[7] = vec3[7](vec3(0.48, 0.03, 0.02), vec3(0.13, 0.012, 0.012), vec3(0.01, 0.26, 0.18), vec3(0.74, 0.74, 0.72), vec3(0.66, 0.44, 0.06), vec3(0.032, 0.028, 0.026), vec3(0.075, 0.006, 0.006));
const vec3 THREAD[7] = vec3[7](vec3(0.03, 0.06, 0.28), vec3(0.02, 0.02, 0.02), vec3(0.02, 0.32, 0.38), vec3(0.03, 0.06, 0.28), vec3(0.02, 0.015, 0.01), vec3(0.55, 0.36, 0.05), vec3(0.5, 0.02, 0.015));
const vec3 TROUSER[7] = vec3[7](vec3(0.022, 0.019, 0.017), vec3(0.016, 0.015, 0.016), vec3(0.012, 0.03, 0.022), vec3(0.16, 0.16, 0.16), vec3(0.02, 0.016, 0.012), vec3(0.012, 0.011, 0.012), vec3(0.02, 0.008, 0.008));
const vec3 BAND[7] = vec3[7](vec3(0.42, 0.08, 0.025), vec3(0.2, 0.02, 0.01), vec3(0.0, 0.28, 0.2), vec3(0.03, 0.06, 0.28), vec3(0.7, 0.48, 0.08), vec3(0.68, 0.46, 0.08), vec3(0.45, 0.015, 0.01));
const vec3 METAL[7] = vec3[7](vec3(0.55, 0.34, 0.14), vec3(0.26, 0.17, 0.09), vec3(0.75, 0.55, 0.2), vec3(0.62, 0.62, 0.64), vec3(0.95, 0.7, 0.25), vec3(1.0, 0.74, 0.3), vec3(0.3, 0.27, 0.26));
// past the seventh: the colourway's five colours (colourways.ts), each part's from them
vec3 wPA(int w){ return w < 7 ? PELT_A[w] : uWPelt*0.62; }
vec3 wPB(int w){ return w < 7 ? PELT_B[w] : uWPelt; }
vec3 wInk(int w){ return w < 7 ? INK[w] : uWDark*0.5; }
vec3 wCA(int w){ return w < 7 ? CLOTH_A[w] : uWCloth*0.72; }
vec3 wCB(int w){ return w < 7 ? CLOTH_B[w] : uWCloth; }
vec3 wTh(int w){ return w < 7 ? THREAD[w] : uWTrim; }
vec3 wTr(int w){ return w < 7 ? TROUSER[w] : uWDark; }
vec3 wBand(int w){ return w < 7 ? BAND[w] : uWTrim*0.85; }
vec3 wMet(int w){ return w < 7 ? METAL[w] : uWMetal; }
// ÀṢẸ's engravings: West African sign lines (chevrons and eye-diamonds, in bands round her), in her rest frame
float glyphs(vec3 p){
  float a = atan(p.x, p.z)*7.6394, y = p.y*48.0;
  float chev = abs(fract(y + abs(fract(a) - 0.5)*1.6) - 0.5);
  float dia = abs(fract(a*0.5) - 0.5) + abs(fract(y*0.5 + 0.25) - 0.5);
  float w = fwidth(y)*1.2 + 0.02;
  return max(1.0 - smoothstep(0.0, w + 0.05, chev), (1.0 - smoothstep(0.0, w + 0.04, abs(dia - 0.32)))*step(0.5, fract(y*0.25)));
}
float gEmit;
float h3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fb(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*vn(p); p *= 2.03; a *= 0.5; } return s; }
float fade(float k){ return 1.0 - smoothstep(0.15, 0.45, fwidth(k)); }
float gR; float gM;
vec3 beads(float k){ float r = mod(floor(k), 6.0);
  return r < 2.0 ? vec3(0.5, 0.02, 0.015) : r < 3.0 ? vec3(0.82, 0.8, 0.74) : r < 4.0 ? vec3(0.02, 0.06, 0.3) : r < 5.0 ? vec3(0.8, 0.32, 0.02) : vec3(0.015, 0.015, 0.015); }
// jaguar rosettes: a broken black ring round a darker heart in each jittered cell, small spots between
float pelt(vec3 p, out float ink){ vec3 q = p*34.0; vec3 i = floor(q); float d1 = 9.0; vec3 o1 = vec3(0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = i + vec3(x, y, z); vec3 j = c + 0.25 + 0.5*vec3(h3(c), h3(c + 7.1), h3(c + 13.7)); float d = length(q - j);
    if (d < d1) { d1 = d; o1 = q - j; } }
  float brk = step(0.4, vn(normalize(o1 + 1e-4)*2.5 + i*1.7));
  float ring = smoothstep(0.24, 0.29, d1)*(1.0 - smoothstep(0.4, 0.46, d1))*brk;
  float heart = 1.0 - smoothstep(0.2, 0.26, d1);
  ink = ring; return heart; }
`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 p = vRest; int M = int(vMat + 0.5), WY = int(uWay + 0.5);
  if ((uHair < 0.5 || uMann > 0.5) && (M == 19 || M == 20)) discard;
  if (uHair < 0.5 && uMann < 0.5 && M == 2) discard;
  gEmit = 0.0;
  if ((uSpear < 0.5 || uMann > 0.5) && (M == 13 || M == 14)) discard;
  vec3 c = vec3(0.5); gR = 0.6; gM = 0.0;
  float n1 = fb(p*9.0), n2 = vn(p*90.0)*fade(p.x*90.0);
  float ang = atan(p.x, p.z);
  // 0 skin 1 necklace 2 locs 3 earring 4 beltbead 5 top 6 sash 7 drape 8 trousers 9 legwrap 10 tie
  // 11 bangle 12 armband 13 shaft 14 blade 15 strap 16 tail 17 armbead 18 wrap (jbw-edit.ts) 19 dread 20 cuff (jbw-hair.ts)
  if (M == 0) {
    c = mix(vec3(0.062, 0.03, 0.018), vec3(0.11, 0.055, 0.032), n1); gR = 0.5 + 0.06*n2;
    // a skin tone chosen (colourways.ts): the same mottle round it
    if (uToneOn > 0.5) c = uToneC * mix(0.78, 1.12, n1);
  } else if (M == 1) {
    // necklaces: rows of glass beads, the pendants brass
    float k = p.y*300.0 + n1*2.0;
    c = mix(beads(k), vec3(0.45, 0.03, 0.02), 1.0 - fade(k)); gR = 0.3;
    if (p.y < 1.47 && p.y > 1.42 && abs(p.x) < 0.03) { c = vec3(0.8, 0.55, 0.2); gR = 0.3; gM = 1.0; }
  } else if (M == 2) {
    // locs rolled in red ochre (otjize), darker at the roots
    c = mix(vec3(0.2, 0.05, 0.025), vec3(0.36, 0.1, 0.04), n1) * (0.75 + 0.35*n2);
    c = mix(vec3(0.03, 0.015, 0.01), c, smoothstep(1.86, 1.7, p.y) * 0.8 + 0.2); gR = 0.75;
  } else if (M == 3 || M == 11) {
    // bronze, dark with wear
    c = wMet(WY)*(0.75 + 0.3*n1); gR = 0.35; gM = 1.0;
  } else if (M == 4) {
    // the bead roll at her waist: bone and red, alternate rows
    float k = p.y*160.0 + n1;
    c = mix(mod(floor(k), 2.0) < 1.0 ? vec3(0.78, 0.72, 0.6) : vec3(0.45, 0.02, 0.015), vec3(0.5, 0.2, 0.12), 1.0 - fade(k)); gR = 0.35;
  } else if (M == 5) {
    // tanned hide, a Mayan step-fret band in red ochre and black across the chest and at the hem
    c = mix(vec3(0.13, 0.07, 0.035), vec3(0.22, 0.12, 0.06), n1) * (0.85 + 0.25*vn(p*160.0)); gR = 0.62;
    float bandY = fract((p.y - 1.25)*7.0);
    if (bandY < 0.3) {
      vec2 g = vec2(ang*16.0, bandY/0.3*3.0); vec2 f = fract(g), cl = floor(g);
      float fret = mod(cl.x + cl.y, 2.0) < 1.0 ? step(f.y, f.x) : step(f.x, f.y);
      float edge = step(bandY, 0.03) + step(0.27, bandY);
      c = mix(mix(wBand(WY), vec3(0.02, 0.015, 0.012), fret*fade(g.x)), wMet(WY)*1.1, min(1.0, edge)); gR = 0.7;
    }
  } else if (M == 7 || M == 12) {
    // jaguar pelt: tawny gold, paler low, black rosettes
    float ink; float heart = pelt(p, ink);
    c = mix(wPA(WY), wPB(WY), n1) * (0.85 + 0.25*vn(p*300.0));
    c = mix(c, c*0.62, heart);
    c = mix(c, wInk(WY), ink*fade(p.y*34.0));
    if (WY == 4) { gM = 0.6; gR = 0.45; }
    gR = 0.85;
  } else if (M == 6 || M == 10) {
    // Maasai shuka: deep red, a check of black and cobalt threads
    vec2 g = vec2(ang*(M == 6 ? 5.0 : 9.0), p.y*(M == 6 ? 18.0 : 30.0));
    vec2 f = fract(g);
    float blk = max(step(f.x, 0.07), step(f.y, 0.07))*fade(g.y), blu = max(step(abs(f.x - 0.5), 0.025), step(abs(f.y - 0.5), 0.025))*fade(g.y);
    c = mix(wCA(WY), wCB(WY), n1);
    c = mix(c, vec3(0.03, 0.02, 0.02), blk*0.85);
    c = mix(c, wTh(WY), blu*0.8);
    gR = 0.82;
  } else if (M == 8 || M == 16) {
    // black war trousers (and the tassel's cord, fused into them): cotton dyed in iron and mud, the weave just showing
    c = mix(wTr(WY), wTr(WY)*2.0 + 0.008, n1) * (0.85 + 0.3*n2); gR = 0.9;
  } else if (M == 9) {
    // rawhide strips bound with crossed thongs
    c = mix(vec3(0.33, 0.22, 0.12), vec3(0.45, 0.32, 0.18), n1);
    float lace = step(0.86, fract((p.y + ang*0.03)*55.0))*fade(p.y*55.0) + step(0.86, fract((p.y - ang*0.03)*55.0))*fade(p.y*55.0);
    c = mix(c, vec3(0.08, 0.04, 0.02), min(1.0, lace)); gR = 0.75;
  } else if (M == 13) {
    // the spear shaft: dark wood
    c = mix(vec3(0.06, 0.03, 0.015), vec3(0.12, 0.065, 0.03), vn(vec3(p.x*40.0, p.y*3.0, p.z*40.0))); gR = 0.5;
  } else if (M == 14) {
    // iron, worn bright
    c = vec3(0.42, 0.43, 0.45)*(0.8 + 0.2*n1); gR = 0.32; gM = 1.0;
  } else if (M == 15) {
    // the strap and dagger: black-brown leather
    c = mix(vec3(0.03, 0.02, 0.014), vec3(0.08, 0.05, 0.03), n1); gR = 0.42;
  } else if (M == 18) {
    // wrist wraps: wound cotton, worn and dirtied
    c = mix(vec3(0.42, 0.34, 0.24), vec3(0.56, 0.47, 0.34), n1) * (0.8 + 0.2*vn(p*400.0));
    gR = 0.9;
  } else if (M == 19) {
    // the dread: black-brown hair, matted fibres along the weave
    float fib = vn(vec3(p.x*900.0, p.y*120.0, p.z*900.0));
    c = mix(vec3(0.018, 0.012, 0.009), vec3(0.06, 0.04, 0.028), n1*0.6 + fib*0.5); gR = 0.8;
  } else if (M == 20) {
    // the cuff: silver with a warm yellow cast, worn bright on the edges, dark in the grooves
    c = vec3(0.8, 0.72, 0.46)*(0.7 + 0.3*n1 + 0.15*vn(p*800.0)); gR = 0.28 + 0.2*n1; gM = 1.0;
  } else {
    // bone claws, darker at the points
    c = mix(vec3(0.82, 0.75, 0.6), vec3(0.3, 0.2, 0.12), smoothstep(1.24, 1.19, p.y))*(0.85 + 0.15*n1); gR = 0.35;
  }
  // another hair worn: her scalp under it dark as hair (hair items are cards over a cap), above her hairline
  if (uHair < 0.5 && M == 0) {
    float fr = atan(p.x, p.z - 0.07), line = 1.74 + 0.055*cos(fr) - 0.02*cos(2.0*fr);
    float cap = smoothstep(line - 0.012, line + 0.006, p.y) * step(abs(p.x), 0.13);
    c = mix(c, vec3(0.012, 0.01, 0.009)*(0.8 + 0.4*vn(p*600.0)), cap); gR = mix(gR, 0.85, cap);
  }
  // ÀṢẸ's evolution: the engravings on her bronze and her band (2+), the blade (3+), the rosettes (4+)
  if (uEvo > 1.5) {
    float pulse = 0.75 + 0.25*sin(uPulse*1.6 + p.y*3.0);
    bool metal = M == 3 || M == 11;
    if (metal || (M == 1 && p.y < 1.47 && p.y > 1.42 && abs(p.x) < 0.03)) gEmit = max(gEmit, glyphs(p)*0.9*pulse);
    if (M == 5 && fract((p.y - 1.25)*7.0) < 0.3) gEmit = max(gEmit, glyphs(p*1.3)*0.7*pulse);
    if (uEvo > 2.5 && M == 14) gEmit = max(gEmit, (0.55 + 0.45*sin(uPulse*3.0 + p.y*40.0))*0.9);
    if (uEvo > 3.5 && (M == 7 || M == 12)) { float ink; pelt(p, ink); gEmit = max(gEmit, ink*0.22*pulse); }
    if (uEvo > 4.5) gEmit *= 1.35;
  }
  if (uMann > 0.5) { c = vec3(0.34, 0.35, 0.37)*(0.9 + 0.1*n1); gR = 0.55; gM = 0.0; gEmit = 0.0; }
  diffuseColor.rgb = c;
}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(uCore, vec3(1.0, 0.97, 0.9), uEvo > 4.5 ? 0.35 : 0.0)*gEmit*1.6;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = gM;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gR;");
  };
  return { mat, hook, hair, spear, way, mann, evo, core, tone };
}
