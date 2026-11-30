// Dev only: the archer's paint — one MeshPhysicalMaterial whose colour, roughness and metalness come
// from each vertex's part of the sculpt (tools/operator/seg.ts) and its rest-pose position, so the
// patterns ride with her when she moves. No textures: the sculpt has no UVs.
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
  // the parts (tools/operator/archer-parts.json): 0 skin 1 face 2 hair 3 metal 4 beads 5 scarf 6 top
  // 7 band 8 wraps 9 sash 10 skirt 11 fur 12 sandal 13 blade 14 sheath 15 strap
  if (M == 0 || M == 1) {
    // skin: deep brown, warmer in the hollows
    c = mix(vec3(0.062, 0.03, 0.018), vec3(0.11, 0.055, 0.032), n1);
    gR = 0.5 + 0.06*n2; gH = n2*0.06 + n1*0.12;
    if (M == 1) {
      // white nzu dots: an arc over the brows, three under each eye
      vec3 q = p - uHead;
      float dots = 0.0;
      for (int k = -3; k <= 3; k++) { vec2 d = vec2(q.x - float(k)*0.0125, q.y - 0.118 + 0.002*float(k*k)); dots = max(dots, 1.0 - smoothstep(0.0022, 0.0034, length(d))); }
      for (int s = -1; s <= 1; s += 2) for (int k = 0; k < 3; k++) { vec2 d = vec2(q.x - float(s)*(0.04 + 0.004*float(k)), q.y - 0.06 + float(k)*0.011); dots = max(dots, 1.0 - smoothstep(0.0018, 0.0028, length(d))); }
      dots *= step(uHead.z + 0.045, p.z);
      c = mix(c, vec3(0.8, 0.78, 0.72), dots);
      gR = mix(gR, 0.85, dots);
    }
  } else if (M == 2) {
    // braids: near-black, rubbed with red ochre at the tips
    c = mix(vec3(0.016, 0.011, 0.009), vec3(0.11, 0.032, 0.018), smoothstep(0.35, 0.8, n1)*0.8);
    c *= 0.8 + 0.3*n2;
    gR = 0.7;
  } else if (M == 3) {
    // the brow ornament: polished gold
    c = vec3(0.85, 0.62, 0.24)*(0.85 + 0.15*n1); gR = 0.28; gM = 1.0;
  } else if (M == 4) {
    // bead strands: rows of red, white and black beads, coral and bone
    float k = floor(p.y*260.0 + n1*2.0);
    float r = mod(k, 5.0);
    c = r < 2.0 ? vec3(0.42, 0.03, 0.02) : r < 3.0 ? vec3(0.78, 0.74, 0.66) : r < 4.0 ? vec3(0.02, 0.02, 0.02) : vec3(0.6, 0.32, 0.08);
    c = mix(c, vec3(0.42, 0.03, 0.02), 1.0 - fade(p.y*260.0));
    gR = 0.3;
  } else if (M == 5) {
    // the shoulder guard: dark tooled leather
    c = mix(vec3(0.07, 0.035, 0.018), vec3(0.13, 0.07, 0.035), n1); gR = 0.45;
  } else if (M == 6) {
    // the top: terracotta woven cloth, black-and-ochre zigzag bands
    float band = fract(p.y*14.0);
    float zz = abs(fract(p.x*30.0 + p.z*30.0) - 0.5)*2.0;
    float zig = step(abs(band - (0.3 + 0.4*zz)), 0.08)*step(0.5, fract(p.y*7.0))*fade(p.y*14.0);
    c = mix(vec3(0.3, 0.075, 0.03), vec3(0.42, 0.13, 0.04), n1);
    c = mix(c, vec3(0.02, 0.015, 0.012), zig*0.85);
    gR = 0.82;
  } else if (M == 7) {
    // belts, arm and under-bust bands: oxblood leather
    c = mix(vec3(0.09, 0.02, 0.012), vec3(0.16, 0.04, 0.02), n1); gR = 0.42;
  } else if (M == 8) {
    // linen wraps
    c = mix(vec3(0.32, 0.24, 0.15), vec3(0.46, 0.36, 0.23), n1); gR = 0.86;
  } else if (M == 9) {
    // the sash: indigo with a red border stripe
    c = mix(vec3(0.02, 0.03, 0.09), vec3(0.04, 0.06, 0.16), n1);
    c = mix(c, vec3(0.35, 0.03, 0.02), step(0.82, fract(p.y*9.0))*fade(p.y*9.0));
    gR = 0.8;
  } else if (M == 10) {
    // the skirt: indigo adire, resist-dyed rings
    vec2 g = vec2(atan(p.x, p.z)*0.12, p.y)*22.0;
    vec2 f = fract(g) - 0.5;
    float res = (1.0 - smoothstep(0.03, 0.07, abs(length(f) - 0.28)))*fade(g.y);
    c = mix(vec3(0.012, 0.018, 0.06), vec3(0.03, 0.045, 0.12), n1);
    c = mix(c, vec3(0.42, 0.45, 0.55), res*0.7);
    gR = 0.85;
  } else if (M == 11) {
    // fur
    float t = vn(p*160.0)*fade(p.x*160.0) + 0.3*n1;
    c = mix(vec3(0.34, 0.26, 0.17), vec3(0.56, 0.47, 0.35), t); gR = 0.95;
  } else if (M == 12) {
    // sandals: tan leather
    c = mix(vec3(0.16, 0.09, 0.045), vec3(0.24, 0.14, 0.07), n1); gR = 0.55;
  } else if (M == 13) {
    // the dagger: iron, worn bright
    c = vec3(0.42, 0.43, 0.45)*(0.8 + 0.2*n1); gR = 0.32; gM = 1.0;
  } else if (M == 14) {
    // the sheath: black leather
    c = mix(vec3(0.02, 0.016, 0.012), vec3(0.05, 0.035, 0.025), n1); gR = 0.4;
  } else if (M == 15) {
    // the cord and its knot: plaited red-brown
    c = mix(vec3(0.18, 0.05, 0.02), vec3(0.28, 0.1, 0.04), n1); gR = 0.7;
  } else {
    // 16, the hidden body under the skirt: snug indigo-black woven shorts
    float weave = 0.5 + 0.5*sin(p.x*900.0)*sin(p.y*900.0);
    c = mix(vec3(0.012, 0.012, 0.02), vec3(0.03, 0.028, 0.045), n1*0.7 + weave*0.3); gR = 0.85; gH = weave*0.03;
  }
  diffuseColor.rgb = c;
}`)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = gM;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gR;")
      .replace("#include <normal_fragment_maps>", bump > 0 ? "#include <normal_fragment_maps>\nnormal = bumpN(-vViewPosition, normal, gH, " + bump.toFixed(2) + ");" : "#include <normal_fragment_maps>");
  };
  return m;
}
