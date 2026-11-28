// The pickup light (v6, the owner's "VFX orbit around player"): a body that
// picks something up is wrapped for 1.5 s in streaks of light in the item's
// colour that spiral and weave round it, faster and faster, then snap into
// the chest in a flash.
//
// How it stays cheap enough for a Tecno at 30 fps:
//   - ONE instanced draw for every streak of every pickup on screen (and one
//     for the flashes). Each streak is a ribbon of SEG segments; its whole
//     path (the spin, the weave up the body, the trail, the snap inward) is
//     worked out in the vertex shader from a few numbers per streak (its
//     angle, radius, speed and weave) and the time. No particle physics on
//     the CPU: per frame it only moves each pickup's centre with its body
//     (STREAKS × 4 floats) and sets one time uniform.
//   - Additive blending: the streaks add light, so they glow without a single
//     real light (High and Max's bloom makes them bloom further).
//   - Ribbons face the camera in the shader, so a streak reads from any side.
//   - Low draws fewer streaks per pickup and no flash.
//
// v7 (2.8, the owner: "more new design ... more cinematic and epic ... like
// an electric spark or charge"): four designs, each item its own (STYLE_OF):
//   vortex  the v6 comets spiralling in, now crackling
//   gyro    three rings of charge at three tilts, turning like a gyroscope
//           as they climb from the feet to the chest
//   helix   two strands twisting up the body and out over the head
//   storm   lightning: jagged bolts that strike between points round the
//           body and strike again elsewhere, flickering
// Every streak jitters across itself and flickers (a fresh noise ~28 times a
// second), a white-hot core in a halo of the item's colour; and sparks fly
// off the charge and burst out at the snap (one more instanced draw, their
// flight worked out in the vertex shader too).
//
// v8 (B6), the owner's four pickup FX (gyro and helix retired; STYLE_OF says
// which item gets which):
//   orbit   the original v6 orbit (the comets, no crackle) on the physical
//           items; the body scoops, then (standing still) the absorption pose,
//           and your own gets the 360° camera (ffa.ts, swingOf)
//   spark   electricity along the body's contour, tight on the chest: short
//           jagged arcs that crawl over the torso and jump to the shoulders
//   fire    a fire skin: the suit's glowing cracks (crowd.setFx, through
//           onSkin) and tongues of flame licking up off the body's surface
//   glass   Glass Shatter: a crystal shell forms over the body, cracks from
//           the chest out, bursts into shards that fly out, hang, and fly
//           back into the chest (the shell: one more instanced draw)

import {
  AdditiveBlending,
  CapsuleGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Vector3,
} from "three";

import type { Tier } from "../graphics/tiers";

/** Pickups that can glow at once (the oldest gives way). */
const MAX_FX = 6;
/** Streaks per pickup, by tier (Low, Medium, High+). */
const STREAKS_BY_TIER = [9, 14, 18] as const;
const MAX_STREAKS = 18;
/** Segments along a streak (v7: 14, for the bolts' jags). */
const SEG = 14;
/** v7: sparks per pickup, by tier (Low, Medium, High+). */
const SPARKS_BY_TIER = [10, 18, 28] as const;
const MAX_SPARKS = 28;

/** v8 (B6): the four pickup FX. */
export type OrbitStyle = "orbit" | "spark" | "fire" | "glass";
const STYLE_CODE: Record<OrbitStyle, number> = { orbit: 0, spark: 1, fire: 2, glass: 3 };
/** v8 (B6): Glass Shatter's beats (seconds): the shell formed, cracked through, and the shards back in the chest. */
const GLASS_FORM = 0.4;
const GLASS_BURST = 1.0;
const GLASS_BACK = 1.62;
/** v8 (B6): the orbit's absorption pose starts once the scoop is done; the 360° camera's length. */
const ABSORB_AT = 0.45;
export const PICK_SWING_S = 1.6;
/** The orbit, then the snap into the chest, then the flash's fade (seconds). */
const LIFE = 1.5;
const SNAP = 0.2;
const FADE = 0.35;
export const PICKUP_FX_SECONDS = LIFE + SNAP + FADE;

const STREAK_VERT = /* glsl */ `
uniform float uTime;
// position.x: 0 head … 1 tail along the streak; position.y: −1 / +1 across it.
attribute vec4 aSeed;       // start angle, radius, spin (rad/s), weave (0..1)
attribute vec4 aFx;         // start time, centre x, y, z
attribute vec4 aColor;      // rgb, the design (0 orbit, 1 spark, 2 fire, 3 glass)
varying float vU;
varying float vSide;
varying float vA;
varying vec3 vC;
varying float vMode;

const float LIFE = ${LIFE.toFixed(3)};
const float SNAP = ${SNAP.toFixed(3)};
const float G_BURST = ${GLASS_BURST.toFixed(3)};
const float G_BACK = ${GLASS_BACK.toFixed(3)};

float hash(float n) { return fract(sin(n) * 43758.5453); }

// The original orbit (v6): comets spiralling round the body, faster and faster, then snapping into the chest.
vec3 orbit(float t, vec4 s) {
  float k = clamp((t - LIFE) / SNAP, 0.0, 1.0);
  float ang = s.x + s.z * t + sign(s.z) * 2.4 * t * t;
  float r = s.y * (1.0 - 0.3 * smoothstep(0.0, LIFE, t)) * (1.0 - k * k);
  float h = 0.75 * sin(t * (1.6 + s.w * 1.4) + s.w * 6.283) - 0.15;
  float tilt = (s.w - 0.5) * 0.9;
  h += sin(ang) * tilt * r;
  h *= 1.0 - k;
  return vec3(cos(ang) * r, h, sin(ang) * r);
}

void main() {
  float age = uTime - aFx.x;
  float u = position.x;
  float side = position.y;
  float mode = aColor.w;
  vec3 c = aFx.yzw;
  float k = clamp((age - LIFE) / SNAP, 0.0, 1.0);
  float a = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(LIFE + SNAP * 0.7, LIFE + SNAP, age));
  float tick = floor(uTime * 28.0);
  float id = aSeed.x * 17.0 + aSeed.w * 131.0;
  vec3 p;
  vec3 tang;
  float w;
  if (mode < 0.5) {
    // The orbit: each streak draws an arc of its own path (where the head was a moment ago). No crackle: the v6 look.
    float tr = age - u * 0.3;
    float tt = max(tr, 0.0);
    p = c + orbit(tt, aSeed);
    vec3 q = c + orbit(tt - 0.015, aSeed);
    tang = p - q;
    tang = length(tang) > 1e-5 ? normalize(tang) : vec3(0.0, 1.0, 0.0);
    w = 0.085 * (1.0 - 0.65 * u) * mix(0.15, 1.0, smoothstep(0.0, 0.12, u));
    a *= smoothstep(0.0, 0.04, tr);
  } else if (mode < 1.5) {
    // Electric spark: short jagged arcs along the body's contour, tight on the chest; each strikes again elsewhere
    // ~14 times a second, crawling over the torso, now and then jumping out to a shoulder.
    float strike = floor(age * (11.0 + aSeed.w * 6.0) + aSeed.w * 9.0);
    float h1 = hash(strike * 1.7 + id);
    float h2 = hash(strike * 3.1 + id * 0.7);
    float h3 = hash(strike * 5.3 + id * 1.3);
    float rr = (0.15 + 0.08 * h1) * (1.0 - k * k);
    float a1 = h1 * 6.283;
    float a2 = a1 + (0.45 + h2 * 0.9) * (h3 > 0.5 ? 1.0 : -1.0);
    float y1 = (h2 - 0.5) * 0.62;
    float jump = step(0.82, h3);
    float y2 = mix(y1 + (h3 - 0.5) * 0.3, 0.2, jump);
    float r2 = mix(rr * (0.9 + 0.2 * h3), 0.36, jump);
    vec3 A = vec3(cos(a1) * rr, y1, sin(a1) * rr * 0.75) * (1.0 - k);
    vec3 B = vec3(cos(a2) * r2, y2, sin(a2) * r2 * 0.75) * (1.0 - k);
    p = c + mix(A, B, u);
    tang = normalize(B - A + vec3(1e-4));
    vec3 toCam0 = normalize(cameraPosition - p);
    vec3 n0 = normalize(cross(tang, toCam0) + vec3(1e-5));
    float seg = floor(u * ${SEG}.0 + 0.5);
    float j = (hash(seg + strike * 7.0 + id) - 0.5) * 0.26 + (hash(seg * 2.3 + tick + id) - 0.5) * 0.1;
    p += n0 * j * sin(3.1416 * u) * length(B - A);
    w = 0.026;
    a *= 0.8 + 1.0 * hash(tick + id * 3.0);
  } else if (mode < 2.5) {
    // Fire skin: tongues of flame licking up off the body's surface, each born low, rising and thinning, again and
    // again (the suit's glowing cracks come with it: onSkin).
    float ph = fract(age * 2.3 + aSeed.w * 5.0);
    float r = 0.17 + fract(aSeed.w * 7.1) * 0.09;
    float hb = mix(-1.05, 0.5, fract(aSeed.w * 3.3 + aSeed.x * 0.11));
    float L = 0.34 * (1.0 - ph * 0.4);
    float ang = aSeed.x;
    p = c + vec3(cos(ang) * r, hb + ph * 0.28 + u * L, sin(ang) * r);
    p.x += sin(u * 6.0 + age * 14.0 + id) * 0.03 * u;
    p.z += cos(u * 5.0 + age * 12.0 + id) * 0.03 * u;
    tang = vec3(0.0, 1.0, 0.0);
    w = 0.09 * (1.0 - u * 0.85) * sin(3.1416 * ph);
    a *= smoothstep(0.0, 0.25, age) * (1.0 - smoothstep(1.25, LIFE + SNAP, age)) * (0.8 + 0.4 * hash(tick + id));
  } else {
    // Glass Shatter: the shards. Hidden till the shell bursts; out from its surface, tumbling, slowing and falling;
    // then drawn back into the chest, faster and faster.
    float a0 = aSeed.x;
    float hy = (aSeed.w - 0.5) * 1.55 - 0.3;
    vec3 P0 = vec3(cos(a0) * 0.42, hy, sin(a0) * 0.42);
    vec3 dir = normalize(vec3(cos(a0), 0.35 + aSeed.w * 0.5, sin(a0)));
    float sp = 2.2 + fract(aSeed.w * 9.7) * 2.2;
    float to = G_BURST + 0.32;
    float t1 = clamp(age - G_BURST, 0.0, to - G_BURST);
    vec3 out1 = P0 + dir * sp * t1 * (1.0 - t1 * 0.9) + vec3(0.0, -2.2, 0.0) * t1 * t1;
    float back = clamp((age - to) / (G_BACK - to), 0.0, 1.0);
    vec3 P = mix(out1, vec3(0.0), back * back);
    p = c + P;
    float spin = age * (7.0 + aSeed.w * 6.0) + id;
    tang = normalize(vec3(cos(spin), sin(spin * 1.3) * 0.8, sin(spin)));
    p += tang * (u - 0.5) * (0.09 + fract(aSeed.w * 4.3) * 0.08);
    w = 0.05 * (1.0 - u);
    a *= step(G_BURST, age) * (1.0 - smoothstep(G_BACK - 0.05, G_BACK + 0.04, age)) * (0.7 + 0.6 * hash(floor(spin * 2.0) + id));
  }
  vec3 toCam = normalize(cameraPosition - p);
  vec3 across = cross(tang, toCam);
  across = length(across) > 1e-5 ? normalize(across) : vec3(1.0, 0.0, 0.0);
  p += across * side * w;
  vU = u;
  vSide = side;
  vC = aColor.rgb;
  vMode = mode;
  vA = a * (mode < 0.5 ? 1.0 + 1.5 * k : 1.0);
  // An unused or finished streak (the whole ribbon at once, never a single vertex): behind the camera, nothing drawn.
  gl_Position = a <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const STREAK_FRAG = /* glsl */ `
varying float vU;
varying float vSide;
varying float vA;
varying vec3 vC;
varying float vMode;
void main() {
  float core = exp(-vSide * vSide * 14.0);
  float halo = (1.0 - vSide * vSide) * 0.35;
  vec3 c;
  if (vMode > 1.5 && vMode < 2.5) {
    // Flame: white-yellow at its root, the fire's colour up the tongue, dark red at the tip.
    vec3 fire = mix(vec3(1.0, 0.95, 0.7), mix(vC, vec3(0.6, 0.06, 0.0), smoothstep(0.5, 1.0, vU)), smoothstep(0.0, 0.55, vU));
    c = fire * (core * 1.5 + halo * 1.3) * vA;
  } else if (vMode > 2.5) {
    // A shard of glass: a cold glint with a touch of the item's colour.
    c = (vec3(0.8, 0.93, 1.0) * core * 1.6 + vC * halo) * vA;
  } else {
    float tail = vMode < 0.5 ? pow(1.0 - vU * 0.85, 0.8) : 1.0;
    float k = tail * vA;
    // A white-hot core (a touch of electric blue in it) inside the item's colour.
    c = vC * (core * 1.7 + halo) * k + vec3(0.85, 0.92, 1.0) * core * core * k * (vMode > 0.5 ? 1.3 : 0.75);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// v8 (B6): Glass Shatter's crystal shell over the body: it forms (in from a little larger), facets catching the
// light, cracks spreading from the chest, then gone the moment it bursts (the shards are the streaks).
const SHELL_VERT = /* glsl */ `
attribute float aStart;
attribute vec3 aCol;
varying vec3 vW;
varying vec3 vO;
varying float vAge;
varying vec3 vC;
uniform float uTime;
void main() {
  vAge = uTime - aStart;
  vC = aCol;
  vO = position;
  float form = smoothstep(0.0, ${GLASS_FORM.toFixed(3)}, vAge);
  vec3 p = position * mix(1.18, 1.0, form);
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vW = w.xyz;
  float on = step(0.0, vAge) * step(vAge, ${GLASS_BURST.toFixed(3)});
  gl_Position = on <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * w;
}`;

const SHELL_FRAG = /* glsl */ `
varying vec3 vW;
varying vec3 vO;
varying float vAge;
varying vec3 vC;
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float edges(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = g + h2(i + g) - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
void main() {
  // Facets: the face's own normal (flat), so the crystal catches the light plane by plane.
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 v = normalize(cameraPosition - vW);
  float fres = pow(1.0 - abs(dot(n, v)), 2.2);
  float form = smoothstep(0.0, ${GLASS_FORM.toFixed(3)}, vAge);
  // The cracks: cell edges on the shell (round it, up it), spreading from the chest as the burst nears.
  float crack = smoothstep(${GLASS_FORM.toFixed(3)}, ${GLASS_BURST.toFixed(3)}, vAge);
  vec2 cyl = vec2(atan(vO.z, vO.x) * 1.6, vO.y * 2.6);
  float e = 1.0 - smoothstep(0.0, 0.05, edges(cyl * 1.4));
  float reach = 1.0 - smoothstep(crack * 1.4 - 0.15, crack * 1.4, length(vec2(vO.x, vO.y - 0.35)));
  float glint = pow(max(0.0, dot(reflect(-v, n), normalize(vec3(0.4, 1.0, 0.3)))), 24.0);
  vec3 c = vec3(0.7, 0.88, 1.0) * (0.06 + fres * 0.75) + vC * fres * 0.25 + vec3(glint * 0.8) + vec3(0.95, 1.0, 1.0) * e * reach * 1.6;
  float flash = smoothstep(${GLASS_BURST.toFixed(3)} - 0.08, ${GLASS_BURST.toFixed(3)}, vAge);
  gl_FragColor = vec4((c + vec3(flash * 0.8)) * form, 1.0);
}`;

/**
 * v7 (2.8): sparks thrown off the charge: each a short streak along its own flight (out, up, falling), white turning
 * to the item's colour as it cools. Thrown all through the orbit, and a burst at the snap.
 */
const SPARK_VERT = /* glsl */ `
uniform float uTime;
attribute vec4 aSp;     // thrown at (s after the start), bearing, up speed, out speed
attribute vec4 aFx;     // the pickup's start time, centre x, y, z
attribute vec3 aColor;
varying vec2 vP;
varying float vA;
varying vec3 vC;
void main() {
  float age = uTime - aFx.x - aSp.x;
  float life = 0.4 + fract(aSp.y * 7.13) * 0.3;
  float on = step(0.0, age) * step(age, life) * step(-90.0, aFx.x);
  float k = clamp(age / life, 0.0, 1.0);
  vec3 dir = vec3(cos(aSp.y), 0.0, sin(aSp.y));
  vec3 v = dir * aSp.w + vec3(0.0, aSp.z, 0.0);
  vec3 o = aFx.yzw + dir * 0.4 + vec3(0.0, (fract(aSp.y * 3.17) - 0.5) * 1.3, 0.0);
  vec3 p = o + v * age + vec3(0.0, -4.9, 0.0) * age * age;
  vec3 vel = v + vec3(0.0, -9.8, 0.0) * age;
  vec3 t = length(vel) > 1e-4 ? normalize(vel) : vec3(0.0, 1.0, 0.0);
  vec3 toCam = normalize(cameraPosition - p);
  vec3 across = normalize(cross(t, toCam) + vec3(1e-5));
  float len = 0.05 + length(vel) * 0.028;
  p += t * position.y * len + across * position.x * 0.016;
  vP = position.xy;
  vA = on * (1.0 - k * k);
  vC = mix(vec3(1.0, 0.97, 0.9), aColor, k);
  gl_Position = on <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SPARK_FRAG = /* glsl */ `
varying vec2 vP;
varying float vA;
varying vec3 vC;
void main() {
  float c = (1.0 - vP.x * vP.x) * (1.0 - abs(vP.y) * 0.6);
  gl_FragColor = vec4(vC * c * vA * 2.2, 1.0);
}`;

const FLASH_VERT = /* glsl */ `
uniform float uTime;
attribute vec4 aFx;
attribute vec3 aColor;
varying vec2 vP;
varying float vA;
varying vec3 vC;
const float LIFE = ${LIFE.toFixed(3)};
const float SNAP = ${SNAP.toFixed(3)};
const float FADE = ${FADE.toFixed(3)};
void main() {
  float age = uTime - aFx.x - LIFE - SNAP * 0.6;
  float k = clamp(age / FADE, 0.0, 1.0);
  float size = mix(0.2, 1.1, sqrt(k));
  vA = (age < 0.0 ? 0.0 : 1.0 - k);
  vP = position.xy;
  vC = aColor;
  vec3 c = aFx.yzw;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = c + (right * position.x + up * position.y) * size;
  gl_Position = vA <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FLASH_FRAG = /* glsl */ `
varying vec2 vP;
varying float vA;
varying vec3 vC;
void main() {
  float d = length(vP);
  float body = pow(max(0.0, 1.0 - d), 3.0);
  float ring = smoothstep(0.08, 0.0, abs(d - 0.75)) * 0.8;
  gl_FragColor = vec4((vC * (body * 1.6 + ring) + vec3(body * body)) * vA, 1.0);
}`;

/** One ribbon: SEG+1 pairs of vertices; each vertex's position is (u along it, side across it, 0). */
function ribbonGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  const pos: number[] = [];
  for (let i = 0; i <= SEG; i++) for (const s of [-1, 1]) pos.push(i / SEG, s, 0);
  const idx: number[] = [];
  for (let i = 0; i < SEG; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  g.setIndex(idx);
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  return g;
}

function quadGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

interface Fx {
  /** The body it follows (−1: none). */
  who: number;
  start: number;
  /** v8 (B6): its design, its colour; the orbit's absorption pose started; the fire skin showing. */
  style: OrbitStyle;
  rgb: readonly [number, number, number];
  absorbed: boolean;
  skin: boolean;
}

/** v8 (B6): the fire skin's colour (the suit's cracks), whatever the item. */
const FIRE_RGB = [1.0, 0.42, 0.08] as const;
const _shellM = new Matrix4();

/**
 * v8 (B6): which of the four each item gets (any other: by its name). The orbit for what changes the body (the
 * physical items); sparks for the electric and the gear; fire for what burns, stings or blasts; Glass Shatter for
 * the tricks and disguises.
 */
const STYLE_OF: Readonly<Record<string, OrbitStyle>> = {
  "med-kit": "orbit", medkit: "orbit", "titan-serum": "orbit", armour: "orbit", shaku: "orbit", odogwu: "orbit", breakdance: "orbit", zanku: "orbit",
  battery: "spark", ammo: "spark", "map-print": "spark", "talking-drum": "spark", nv: "spark",
  "pepper-powder": "fire", megaphone: "fire", "smoke-pot": "fire", "banana-peel": "fire",
  "aso-ebi": "glass", "decoy-flag": "glass", "fools-gold": "glass",
};
const STYLES: readonly OrbitStyle[] = ["orbit", "spark", "fire", "glass"];

/** v7 (2.8): an item's orbit design. */
export function styleOf(kind: string): OrbitStyle {
  const s = STYLE_OF[kind];
  if (s) return s;
  let h = 0;
  for (let i = 0; i < kind.length; i++) h = (h * 31 + kind.charCodeAt(i)) >>> 0;
  return STYLES[h % STYLES.length];
}

export class PickupFx {
  readonly group = new Group();
  private readonly streaks: Mesh;
  private readonly flash: Mesh | null;
  private readonly sparks: Mesh;
  private readonly sMat: ShaderMaterial;
  private readonly fMat: ShaderMaterial | null;
  private readonly pMat: ShaderMaterial;
  private readonly seed: InstancedBufferAttribute;
  private readonly fx: InstancedBufferAttribute;
  private readonly col: InstancedBufferAttribute;
  private readonly fFx: InstancedBufferAttribute | null;
  private readonly fCol: InstancedBufferAttribute | null;
  private readonly pSp: InstancedBufferAttribute;
  private readonly pFx: InstancedBufferAttribute;
  private readonly pCol: InstancedBufferAttribute;
  private readonly per: number;
  private readonly perSpark: number;
  private readonly slots: Fx[] = Array.from({ length: MAX_FX }, () => ({ who: -1, start: -99, style: "orbit" as OrbitStyle, rgb: [1, 1, 1] as const, absorbed: true, skin: false }));
  /** v8 (B6): Glass Shatter's crystal shells, one a slot. */
  private readonly shells: InstancedMesh;
  private readonly shellStart: InstancedBufferAttribute;
  private readonly shellCol: InstancedBufferAttribute;
  private readonly shellMat: ShaderMaterial;
  /** v8 (B6): the orbit's scoop is done: the body's absorption pose (matchScene: only standing still). */
  onAbsorb: (who: number) => void = () => {};
  /** v8 (B6): the fire skin on a body: how strongly (0 at the end), in its colour (crowd.setFx). */
  onSkin: (who: number, a: number, rgb: readonly [number, number, number], time: number) => void = () => {};
  private time = 0;
  private readonly at = new Vector3();

  constructor(tier: Tier) {
    this.per = STREAKS_BY_TIER[Math.min(2, tier)];
    this.perSpark = SPARKS_BY_TIER[Math.min(2, tier)];
    const g = ribbonGeometry();
    const n = MAX_FX * MAX_STREAKS;
    this.seed = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.fx = new InstancedBufferAttribute(new Float32Array(n * 4).fill(-99), 4);
    this.col = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
    g.setAttribute("aSeed", this.seed);
    g.setAttribute("aFx", this.fx);
    g.setAttribute("aColor", this.col);
    g.instanceCount = n;
    this.sMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      // The ribbon turns to face the camera, but its triangles' winding flips along the orbit: draw both sides.
      side: DoubleSide,
    });
    this.streaks = new Mesh(g, this.sMat);
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    this.streaks.renderOrder = 5;
    this.group.add(this.streaks);
    // v7 (2.8): the sparks: one instanced draw for all of them.
    const sq = quadGeometry();
    const ns = MAX_FX * MAX_SPARKS;
    this.pSp = new InstancedBufferAttribute(new Float32Array(ns * 4), 4);
    this.pFx = new InstancedBufferAttribute(new Float32Array(ns * 4).fill(-99), 4);
    this.pCol = new InstancedBufferAttribute(new Float32Array(ns * 3), 3);
    sq.setAttribute("aSp", this.pSp);
    sq.setAttribute("aFx", this.pFx);
    sq.setAttribute("aColor", this.pCol);
    sq.instanceCount = ns;
    this.pMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.sparks = new Mesh(sq, this.pMat);
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    this.sparks.renderOrder = 5;
    this.group.add(this.sparks);
    // v8 (B6): the crystal shells.
    {
      const geo = new CapsuleGeometry(0.4, 1.1, 3, 12);
      this.shellStart = new InstancedBufferAttribute(new Float32Array(MAX_FX).fill(-99), 1);
      this.shellCol = new InstancedBufferAttribute(new Float32Array(MAX_FX * 3), 3);
      geo.setAttribute("aStart", this.shellStart);
      geo.setAttribute("aCol", this.shellCol);
      this.shellMat = new ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: SHELL_VERT,
        fragmentShader: SHELL_FRAG,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      });
      this.shells = new InstancedMesh(geo, this.shellMat, MAX_FX);
      this.shells.frustumCulled = false;
      this.shells.visible = false;
      this.shells.renderOrder = 5;
      this.group.add(this.shells);
    }
    if (tier > 0) {
      const q = quadGeometry();
      this.fFx = new InstancedBufferAttribute(new Float32Array(MAX_FX * 4).fill(-99), 4);
      this.fCol = new InstancedBufferAttribute(new Float32Array(MAX_FX * 3), 3);
      q.setAttribute("aFx", this.fFx);
      q.setAttribute("aColor", this.fCol);
      q.instanceCount = MAX_FX;
      this.fMat = new ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: FLASH_VERT,
        fragmentShader: FLASH_FRAG,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: DoubleSide,
      });
      this.flash = new Mesh(q, this.fMat);
      this.flash.frustumCulled = false;
      this.flash.visible = false;
      this.flash.renderOrder = 6;
      this.group.add(this.flash);
    } else {
      this.flash = null;
      this.fMat = null;
      this.fFx = null;
      this.fCol = null;
    }
  }

  /**
   * A body picked something up: its light, in `rgb` (the item's colour; values over 1 burn hotter). v6 max:
   * `power` (a booster's rise): a vortex: twice the streaks (two slots), wider and faster. v7: `style`, the design
   * (styleOf the item); a booster's rise is a storm round a vortex.
   */
  spawn(who: number, rgb: readonly [number, number, number], power = false, style: OrbitStyle = "orbit"): void {
    if (power) {
      this.one(who, rgb, 1.25, 1.6, "orbit");
      this.one(who, rgb, 0.85, 2.1, "spark");
      return;
    }
    this.one(who, rgb, 1, 1, style);
  }

  private one(who: number, rgb: readonly [number, number, number], wide: number, fast: number, style: OrbitStyle): void {
    // A free slot, or the oldest.
    let k = 0;
    for (let i = 1; i < MAX_FX; i++) if (this.slots[i].start < this.slots[k].start) k = i;
    const s = this.slots[k];
    if (s.skin && s.who >= 0) this.onSkin(s.who, 0, FIRE_RGB, this.time);
    s.who = who;
    s.start = this.time;
    s.style = style;
    s.rgb = rgb;
    s.absorbed = style !== "orbit";
    s.skin = false;
    const mode = STYLE_CODE[style];
    (this.shellStart.array as Float32Array)[k] = style === "glass" ? this.time : -99;
    const sc = this.shellCol.array as Float32Array;
    sc[k * 3] = rgb[0];
    sc[k * 3 + 1] = rgb[1];
    sc[k * 3 + 2] = rgb[2];
    this.shellStart.needsUpdate = this.shellCol.needsUpdate = true;
    const seed = this.seed.array as Float32Array;
    const col = this.col.array as Float32Array;
    const fx = this.fx.array as Float32Array;
    // Sparks need fewer, brighter arcs.
    const per = mode === 1 ? Math.max(6, Math.round(this.per * 0.7)) : this.per;
    for (let j = 0; j < MAX_STREAKS; j++) {
      const i = k * MAX_STREAKS + j;
      const on = j < per;
      seed[i * 4] = (j / per) * Math.PI * 2 + Math.random() * 0.6;
      seed[i * 4 + 1] = (0.3 + Math.random() * 0.22) * wide;
      // Most turn one way (a vortex), a few the other (the weave).
      seed[i * 4 + 2] = (j % 4 === 3 ? -1 : 1) * (4 + Math.random() * 2.5) * fast;
      // The fire's tongues and the glass's shards spread evenly up the body (the weave); the rest at random.
      seed[i * 4 + 3] = mode >= 2 ? (j + Math.random() * 0.8) / per : Math.random();
      // Some streaks whiter, some deeper: the colour breathes. (The fire is the fire's colour.)
      const w = 0.75 + Math.random() * 0.5;
      const base = mode === 2 ? FIRE_RGB : rgb;
      col[i * 4] = base[0] * w;
      col[i * 4 + 1] = base[1] * w;
      col[i * 4 + 2] = base[2] * w;
      col[i * 4 + 3] = mode;
      fx[i * 4] = on ? this.time : -99;
    }
    this.seed.needsUpdate = this.col.needsUpdate = this.fx.needsUpdate = true;
    // The sparks: two thirds thrown through the orbit, a third in a burst at the snap.
    const sp = this.pSp.array as Float32Array;
    const pf = this.pFx.array as Float32Array;
    const pc = this.pCol.array as Float32Array;
    for (let j = 0; j < MAX_SPARKS; j++) {
      const i = k * MAX_SPARKS + j;
      const burst = j >= this.perSpark * 0.66;
      sp[i * 4] = burst ? LIFE + SNAP * 0.8 + Math.random() * 0.05 : Math.random() * LIFE * 0.95;
      sp[i * 4 + 1] = Math.random() * Math.PI * 2;
      sp[i * 4 + 2] = burst ? 1.5 + Math.random() * 2.5 : 0.8 + Math.random() * 2.2;
      sp[i * 4 + 3] = burst ? 2.5 + Math.random() * 2.5 : 1.2 + Math.random() * 1.8;
      pf[i * 4] = j < this.perSpark ? this.time : -99;
      pc[i * 3] = rgb[0];
      pc[i * 3 + 1] = rgb[1];
      pc[i * 3 + 2] = rgb[2];
    }
    this.pSp.needsUpdate = this.pFx.needsUpdate = this.pCol.needsUpdate = true;
    if (this.fCol && this.fFx) {
      const fc = this.fCol.array as Float32Array;
      fc[k * 3] = rgb[0];
      fc[k * 3 + 1] = rgb[1];
      fc[k * 3 + 2] = rgb[2];
      (this.fFx.array as Float32Array)[k * 4] = this.time;
      this.fCol.needsUpdate = this.fFx.needsUpdate = true;
    }
  }

  /** Every frame: the clock, and each live pickup's centre on its body (`chest` fills it; false: gone). */
  update(dt: number, chest: (who: number, out: Vector3) => boolean): void {
    this.time += dt;
    this.sMat.uniforms.uTime.value = this.time;
    this.pMat.uniforms.uTime.value = this.time;
    this.shellMat.uniforms.uTime.value = this.time;
    let glass = false;
    if (this.fMat) this.fMat.uniforms.uTime.value = this.time;
    let live = false;
    const fx = this.fx.array as Float32Array;
    const pf = this.pFx.array as Float32Array;
    const ffx = this.fFx ? (this.fFx.array as Float32Array) : null;
    for (let k = 0; k < MAX_FX; k++) {
      const s = this.slots[k];
      if (s.who < 0) continue;
      const age = this.time - s.start;
      if (age > PICKUP_FX_SECONDS + 0.3) {
        if (s.skin) this.onSkin(s.who, 0, FIRE_RGB, this.time);
        s.skin = false;
        s.who = -1;
        continue;
      }
      if (!chest(s.who, this.at)) continue;
      live = true;
      // v8 (B6): the orbit's absorption pose; the fire skin on the suit; the glass shell over the body.
      if (!s.absorbed && age >= ABSORB_AT) {
        s.absorbed = true;
        this.onAbsorb(s.who);
      }
      if (s.style === "fire") {
        const a = Math.min(1, age / 0.25) * (1 - Math.min(1, Math.max(0, (age - 1.3) / 0.45)));
        this.onSkin(s.who, a, FIRE_RGB, this.time);
        s.skin = a > 0;
      }
      if (s.style === "glass" && age <= GLASS_BURST + 0.05) {
        glass = true;
        this.shells.setMatrixAt(k, _shellM.makeTranslation(this.at.x, this.at.y - 0.35, this.at.z));
      }
      for (let j = 0; j < MAX_STREAKS; j++) {
        const i = (k * MAX_STREAKS + j) * 4;
        fx[i + 1] = this.at.x;
        fx[i + 2] = this.at.y;
        fx[i + 3] = this.at.z;
      }
      for (let j = 0; j < this.perSpark; j++) {
        const i = (k * MAX_SPARKS + j) * 4;
        pf[i + 1] = this.at.x;
        pf[i + 2] = this.at.y;
        pf[i + 3] = this.at.z;
      }
      if (ffx) {
        ffx[k * 4 + 1] = this.at.x;
        ffx[k * 4 + 2] = this.at.y;
        ffx[k * 4 + 3] = this.at.z;
      }
    }
    if (live) {
      this.fx.needsUpdate = true;
      this.pFx.needsUpdate = true;
      if (this.fFx) this.fFx.needsUpdate = true;
    }
    this.streaks.visible = live;
    this.sparks.visible = live;
    this.shells.visible = glass;
    if (glass) this.shells.instanceMatrix.needsUpdate = true;
    if (this.flash) this.flash.visible = live;
  }

  /** v8 (B6): your orbit pickup's 360° camera: seconds into it (−1: none, or not the orbit). */
  swingOf(who: number): number {
    let best = -1;
    for (const s of this.slots) {
      if (s.who !== who || s.style !== "orbit") continue;
      const age = this.time - s.start;
      if (age >= 0 && age <= PICK_SWING_S && (best < 0 || age < best)) best = age;
    }
    return best;
  }

  dispose(): void {
    this.shells.geometry.dispose();
    this.shellMat.dispose();
    this.streaks.geometry.dispose();
    this.sMat.dispose();
    this.sparks.geometry.dispose();
    this.pMat.dispose();
    if (this.flash) {
      this.flash.geometry.dispose();
      this.fMat?.dispose();
    }
  }
}
