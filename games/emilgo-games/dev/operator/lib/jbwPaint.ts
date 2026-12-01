// Dev only: the warrior's paint — one MeshPhysicalMaterial whose colour, roughness and metalness come
// from each vertex's part (_PART, tools/operator/jbw-seg.ts) and its rest position (ground frame), so
// the patterns ride with her. No textures: the sculpt has no UVs. African textiles: ochre locs, kente
// top, indigo adire drape, bogolan (mud cloth) trousers, brass, cowries, glass beads.
import { Color, Matrix4, MeshPhysicalMaterial, type WebGLProgramParametersWithUniforms } from "three";

/** `rest` maps the file's (quantized) position attribute to the ground frame */
export function jbwPaint(rest: Matrix4): { mat: MeshPhysicalMaterial; hook: (sh: WebGLProgramParametersWithUniforms) => void } {
  const mat = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, sheen: 0.35, sheenColor: new Color(0x6b4a3a), sheenRoughness: 0.6, clearcoat: 0.04, clearcoatRoughness: 0.5 });
  const uRest = { value: rest };
  const hook = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uRest = uRest;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _part; uniform mat4 uRest; flat varying float vMat; varying vec3 vRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = _part; vRest = (uRest * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
flat varying float vMat; varying vec3 vRest;
float h3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fb(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*vn(p); p *= 2.03; a *= 0.5; } return s; }
float fade(float k){ return 1.0 - smoothstep(0.15, 0.45, fwidth(k)); }
float gR; float gM;
vec3 beads(float k){ float r = mod(floor(k), 6.0);
  return r < 1.0 ? vec3(0.45, 0.03, 0.02) : r < 2.0 ? vec3(0.8, 0.76, 0.66) : r < 3.0 ? vec3(0.02, 0.05, 0.2) : r < 4.0 ? vec3(0.75, 0.45, 0.05) : r < 5.0 ? vec3(0.02, 0.02, 0.02) : vec3(0.05, 0.3, 0.12); }
`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 p = vRest; int M = int(vMat + 0.5);
  vec3 c = vec3(0.5); gR = 0.6; gM = 0.0;
  float n1 = fb(p*9.0), n2 = vn(p*90.0)*fade(p.x*90.0);
  float ang = atan(p.x, p.z);
  // 0 skin 1 necklace 2 locs 3 earring 4 beltbead 5 top 6 sash 7 drape 8 trousers 9 legwrap 10 tie
  // 11 bangle 12 armband 13 shaft 14 blade 15 strap 16 tail 17 armbead 18 wrap (jbw-edit.ts)
  if (M == 0) {
    c = mix(vec3(0.062, 0.03, 0.018), vec3(0.11, 0.055, 0.032), n1); gR = 0.5 + 0.06*n2;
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
    // brass: hoops and bangles
    c = vec3(0.78, 0.55, 0.22)*(0.8 + 0.2*n1); gR = 0.3; gM = 1.0;
  } else if (M == 4) {
    // the bead roll at her waist: bands round the body
    float k = (ang*12.0 + p.y*80.0) + n1;
    c = mix(beads(k), vec3(0.45, 0.03, 0.02), 1.0 - fade(k)); gR = 0.3;
  } else if (M == 5 || M == 12) {
    // kente: gold, green, red and black blocks and stripes
    vec2 g = vec2(ang*(M == 5 ? 4.0 : 9.0), p.y*(M == 5 ? 22.0 : 40.0));
    vec2 f = floor(g); float blk = mod(f.x + f.y, 2.0);
    float st = step(0.7, fract(g.y*3.0)) * fade(g.y*3.0);
    vec3 a = blk < 1.0 ? vec3(0.6, 0.38, 0.03) : vec3(0.03, 0.18, 0.06);
    c = mix(a, mod(f.y, 3.0) < 1.0 ? vec3(0.38, 0.03, 0.02) : vec3(0.015, 0.012, 0.01), st);
    c *= 0.85 + 0.25*n1; gR = 0.8;
  } else if (M == 6 || M == 10) {
    // the sash and its tie: madder red, a gold stripe
    c = mix(vec3(0.22, 0.02, 0.015), vec3(0.34, 0.04, 0.025), n1);
    c = mix(c, vec3(0.6, 0.38, 0.05), step(0.85, fract(p.y*(M == 6 ? 14.0 : 30.0)))*fade(p.y*14.0));
    gR = 0.8;
  } else if (M == 7) {
    // the drape: indigo adire, resist-dyed rings
    vec2 g = vec2(ang*0.5, p.y)*22.0;
    vec2 f = fract(g) - 0.5;
    float res = (1.0 - smoothstep(0.03, 0.07, abs(length(f) - 0.28)))*fade(g.y);
    c = mix(vec3(0.012, 0.018, 0.06), vec3(0.03, 0.045, 0.12), n1);
    c = mix(c, vec3(0.42, 0.45, 0.55), res*0.7);
    gR = 0.85;
  } else if (M == 8) {
    // bogolan: mud-brown cloth, cream zigzags and dots
    vec2 g = vec2(ang*3.0, p.y*16.0);
    float zz = abs(fract(g.x*2.0) - 0.5)*2.0;
    float line = step(abs(fract(g.y) - 0.3 - 0.4*zz), 0.06)*fade(g.y);
    float dots = step(length(fract(g*vec2(4.0, 2.0)) - 0.5), 0.12)*step(0.5, fract(g.y*0.5))*fade(g.y*2.0);
    c = mix(vec3(0.12, 0.075, 0.04), vec3(0.18, 0.11, 0.06), n1);
    c = mix(c, vec3(0.62, 0.55, 0.42), max(line, dots)*0.9); gR = 0.88;
  } else if (M == 9) {
    // linen leg wraps
    c = mix(vec3(0.32, 0.24, 0.15), vec3(0.46, 0.36, 0.23), n1); gR = 0.86;
  } else if (M == 13) {
    // the spear shaft: dark wood
    c = mix(vec3(0.06, 0.03, 0.015), vec3(0.12, 0.065, 0.03), vn(vec3(p.x*40.0, p.y*3.0, p.z*40.0))); gR = 0.5;
  } else if (M == 14) {
    // iron, worn bright
    c = vec3(0.42, 0.43, 0.45)*(0.8 + 0.2*n1); gR = 0.32; gM = 1.0;
  } else if (M == 15) {
    // the strap and dagger: black-brown leather
    c = mix(vec3(0.03, 0.02, 0.014), vec3(0.08, 0.05, 0.03), n1); gR = 0.42;
  } else if (M == 16) {
    // the tassel: tan hide
    c = mix(vec3(0.2, 0.12, 0.06), vec3(0.32, 0.2, 0.1), n1); gR = 0.7;
  } else if (M == 18) {
    // wrist wraps: unbleached cotton strip, a darker edge where each turn laps the last
    float lap = fract(p.y*42.0 + atan(p.x, p.z)*0.0);
    c = mix(vec3(0.5, 0.42, 0.3), vec3(0.62, 0.54, 0.4), n1) * (0.82 + 0.18*vn(p*400.0));
    gR = 0.9;
  } else {
    // cowries
    c = vec3(0.85, 0.8, 0.68)*(0.85 + 0.15*n1); gR = 0.25;
  }
  diffuseColor.rgb = c;
}`)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = gM;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gR;");
  };
  return { mat, hook };
}
