// Dev only: the archer's paint — one MeshPhysicalMaterial whose colour, roughness and fine relief
// come from a per-vertex material id (tools/operator/rig.ts) and the rest-pose position, so the
// patterns ride with the skin when she moves. No textures: the sculpt has no UVs.
//   0 skin · 1 dreadlocks (red-ochre tinted) · 2 crop top & scarf (terracotta, woven, zigzag bands)
//   3 skirt (indigo adire: resist-dyed circles, red border) · 4 linen wraps · 5 fur cuffs
//   6 boot leather · 7 belt & props (leather, red/white beads) · 8 face (skin + white nzu dots)
import { Color, MeshPhysicalMaterial, Vector3 } from "three";

export function archerMaterial(head: [number, number, number], bump = 0.6): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, sheen: 0.35, sheenColor: new Color(0x6b4a3a), sheenRoughness: 0.6, clearcoat: 0.05, clearcoatRoughness: 0.5 });
  const uHead = { value: new Vector3(...head) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHead = uHead;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float mat; flat varying float vMat; varying vec3 vRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = mat; vRest = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
flat varying float vMat; varying vec3 vRest; uniform vec3 uHead;
float h3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fb(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*vn(p); p *= 2.03; a *= 0.5; } return s; }
float fade(float k){ return 1.0 - smoothstep(0.15, 0.45, fwidth(k)); }
vec3 bumpN(vec3 sp, vec3 n, float h, float k){
  vec3 dx = dFdx(sp), dy = dFdy(sp); vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1); vec3 g = sign(det)*(dFdx(h)*r1 + dFdy(h)*r2)*k;
  return normalize(abs(det)*n - g); }
float gH; float gR; float gM;
`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 p = vRest; int M = int(vMat + 0.5);
  vec3 c = vec3(0.5); gH = 0.0; gR = 0.6; gM = 0.0;
  float n1 = fb(p*9.0), n2 = vn(p*90.0)*fade(p.x*90.0);
  if (M == 0 || M == 8) {
    // skin: deep brown, warmer in the hollows, fine pores
    c = mix(vec3(0.062, 0.03, 0.018), vec3(0.11, 0.055, 0.032), n1);
    gR = 0.5 + 0.06*n2; gH = n2*0.06 + n1*0.12;
    if (M == 8) {
      // white nzu dots: an arc over the brows, three under each eye, one on the chin
      vec3 q = p - uHead;
      float dots = 0.0;
      for (int k = -3; k <= 3; k++) { vec2 d = vec2(q.x - float(k)*0.0125, q.y - 0.118 + 0.002*float(k*k)); dots = max(dots, 1.0 - smoothstep(0.0022, 0.0034, length(d))); }
      for (int s = -1; s <= 1; s += 2) for (int k = 0; k < 3; k++) { vec2 d = vec2(q.x - float(s)*(0.04 + 0.004*float(k)), q.y - 0.06 + float(k)*0.011); dots = max(dots, 1.0 - smoothstep(0.0018, 0.0028, length(d))); }
      dots *= step(uHead.z + 0.045, p.z);
      c = mix(c, vec3(0.8, 0.78, 0.72), dots);
      gR = mix(gR, 0.85, dots); gH += dots*0.4;
    }
  } else if (M == 1) {
    // dreads: near-black, rubbed with red ochre, twisted
    float tw = sin(p.y*120.0 + atan(p.x, p.z)*6.0 + n1*8.0)*0.5 + 0.5;
    c = mix(vec3(0.016, 0.011, 0.009), vec3(0.11, 0.032, 0.018), smoothstep(0.35, 0.8, n1)*0.8);
    c *= 0.75 + 0.45*tw;
    gR = 0.72; gH = tw*0.4*fade(p.y*120.0);
  } else if (M == 2) {
    // terracotta woven cloth, black-and-ochre zigzag bands
    float wv = (sin(p.x*500.0)*sin(p.y*500.0))*0.5 + 0.5;
    float band = fract(p.y*14.0);
    float zz = abs(fract(p.x*30.0 + p.z*30.0) - 0.5)*2.0;
    float zig = step(abs(band - (0.3 + 0.4*zz)), 0.08)*step(0.5, fract(p.y*7.0));
    c = mix(vec3(0.3, 0.075, 0.03), vec3(0.42, 0.13, 0.04), n1);
    c = mix(c, vec3(0.02, 0.015, 0.012), zig*0.85);
    c = mix(c, vec3(0.6, 0.42, 0.12), step(0.93, band)*0.8);
    gR = 0.82; gH = wv*0.15*fade(p.x*500.0) + n1*0.15;
  } else if (M == 3) {
    // indigo adire: resist-dyed rings in a grid, a red border low on each panel
    vec2 g = vec2(atan(p.x, p.z)*0.12, p.y)*22.0;
    vec2 f = fract(g) - 0.5;
    float ring = abs(length(f) - 0.28);
    float res = (1.0 - smoothstep(0.03, 0.07, ring))*fade(g.y);
    float lines = (1.0 - smoothstep(0.02, 0.05, min(abs(f.x), abs(f.y))))*0.6*fade(g.y);
    c = mix(vec3(0.012, 0.018, 0.06), vec3(0.03, 0.045, 0.12), n1);
    c = mix(c, vec3(0.42, 0.45, 0.55), max(res, lines)*0.7);
    float hem = step(fract(p.y*5.0), 0.12);
    c = mix(c, vec3(0.28, 0.02, 0.015), hem*0.85);
    gR = 0.85; gH = n2*0.15 + max(res, lines)*0.15;
  } else if (M == 4) {
    // linen wraps: wound bands, shaded at each overlap
    float w = fract(p.y*42.0 + atan(p.x, p.z)*0.4);
    c = mix(vec3(0.32, 0.24, 0.15), vec3(0.46, 0.36, 0.23), n1) * (0.72 + 0.4*smoothstep(0.0, 0.25, w));
    gR = 0.86; gH = smoothstep(0.0, 0.25, w)*0.45*fade(p.y*42.0) + n2*0.08;
  } else if (M == 5) {
    // fur: pale, tufted
    float t = vn(p*160.0)*fade(p.x*160.0) + 0.3*n1;
    c = mix(vec3(0.34, 0.26, 0.17), vec3(0.56, 0.47, 0.35), t);
    gR = 0.95; gH = t*0.9;
  } else if (M == 6) {
    // boot leather: dark, creased
    c = mix(vec3(0.045, 0.025, 0.014), vec3(0.09, 0.05, 0.028), n1);
    gR = 0.45 + 0.08*n2; gH = n2*0.08 + n1*0.2;
  } else {
    // belt & props: dark leather with rows of red and white beads
    vec2 g = vec2(atan(p.x - 0.0, p.z)*40.0, p.y*160.0);
    vec2 f = fract(g) - 0.5;
    float bead = (1.0 - smoothstep(0.32, 0.42, length(f)))*fade(g.y);
    float row = mod(floor(g.y), 3.0);
    vec3 bc = row < 1.0 ? vec3(0.5, 0.03, 0.02) : row < 2.0 ? vec3(0.75, 0.72, 0.65) : vec3(0.02);
    c = mix(vec3(0.05, 0.025, 0.014), vec3(0.08, 0.04, 0.02), n1);
    c = mix(c, bc, bead*0.9);
    gR = mix(0.5, 0.25, bead); gH = bead*0.6 + n2*0.1;
  }
  diffuseColor.rgb = c;
}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gR;")
      .replace("#include <normal_fragment_maps>", bump > 0 ? "#include <normal_fragment_maps>\nnormal = bumpN(-vViewPosition, normal, gH, " + bump.toFixed(2) + ");" : "#include <normal_fragment_maps>");
  };
  return m;
}
