// The boosters on screen (v6 max, 3.2: the owner's "transformation"), and the
// suit's other effect, camouflage (the solo Squad Disguise).
//
//   the rise     a body that takes a Strength or Speed Booster strikes the
//                power-up pose (animator "powerup"), its first half second in
//                slow motion (the animation's clock only: the rules never slow),
//                wrapped in a vortex of streaks (pickupFx, power mode). At the
//                end, a ground shockwave: a ring of light racing out and a pillar
//                of light. Your own rise is also the camera's: ffa.ts swings it
//                round you (the rig's arm keeps it out of walls).
//   the power    while it lasts: the eyes burn (the suit shader's eyes, and
//                two flame sprites over them), energy lines glow over the suit
//                (strength: fire cracks that pulse; speed: electric lines that
//                crawl), and an aura: strength, flames licking up round the body;
//                speed, crackling arcs, and after-images trailing the body as it
//                runs. All of it fades out over the last 0.6 s.
//
// v8 (B5), the owner's Goku brief: the rise is now a cinematic. The body blends from
// run or idle into the stance (feet wide, knees bent, chest out, head back, fists
// flexed, a roar) at 0.4x for SLOW_S; your input waits; the camera (ffa.ts) drops
// to a worm's-eye shot in front of you, pushes in and tilts up, shakes at the
// peak, then eases back. At the peak (PEAK_S) the aura erupts: a pillar of fire
// shoots up from the feet round the body (the shell, stretched), the ground
// cracks and glows under you with a swirling ring and a shockwave. While the
// booster lasts the shell is a looping silhouette aura (noise, a vertex wobble,
// additive): gold for Strength, cyan for Speed. Three draw calls in all: the
// shells (aura and pillar), the ground discs (cracks, ring, wave), the eye flames.
//
// How it stays cheap (a Tecno at 30 fps): no lights; additive blending, so it
// glows without them (High and Max's bloom carries it further); one instanced
// draw for every eye flame, one for every aura shell, one for the shockwaves;
// the after-images reuse the body's own skeleton and geometry (no copy, no
// skinning on the CPU), three per fast body, only near the camera, none on Low.

import {
  AdditiveBlending,
  CylinderGeometry,
  DetachedBindMode,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  SkinnedMesh,
  Vector3,
} from "three";

import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import type { GadgetsModule } from "../game/modules/gadgets";
import type { Tier } from "../graphics/tiers";
import type { Crowd } from "./crowd";
import type { PickupFx } from "./pickupFx";

/** Booster colours (linear; over 1 burns hot under additive blending). */
export const POWER_RGB = {
  // v8 (B5): gold for Strength (it was orange), a fierce cyan for Speed.
  1: [1.0, 0.68, 0.1] as const,
  2: [0.18, 0.86, 1.0] as const,
};
/** v8 (B5): the HUD's flash, per booster. */
export const POWER_CSS = { 1: "#ffc23a", 2: "#3ee0ff" } as const;
/** The rise: the whole cinematic, the camera's return included (ffa.ts's camera and input use it). */
export const RISE_SECONDS = 2.4;
/** v8 (B5): the slow motion (the body's animation clock at SLOW_RATE) and the shot before the camera eases back. */
export const SLOW_S = 1.75;
const SLOW_RATE = 0.4;
/** v8 (B5): the peak: the surge fully in (the pose's 0.42 s, slowed), the eruption, the camera's shake. */
export const PEAK_S = 1.05;
/** v8 (B5): how long the eruption's pillar and the ground's wave last. */
const ERUPT_S = 1.1;

const RANGE = 70;
/** v8 (A17): the nearest after-image's strength (additive: it glows). */
const GHOST_A = 0.42;
const MAX_BODIES = 10;
/** Speed's after-images: copies per body (3 frames apart), and bodies at once. v8 (A17): Low too, fewer. */
const GHOSTS = [2, 3, 3] as const;
const MAX_GHOST_BODIES = [2, 3, 3] as const;

const FLAME_VERT = /* glsl */ `
attribute vec4 aAt;    // x, y, z, size
attribute vec4 aCol;   // r, g, b, alpha
varying vec2 vUv;
varying vec4 vCol;
varying float vSeed;
void main() {
  vUv = position.xy;
  vCol = aCol;
  vSeed = aAt.x * 3.1 + aAt.z * 1.7;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(0.0, 1.0, 0.0);
  // A tongue of flame: as wide as it's sized, twice as tall, rising from just under the eye.
  vec3 p = aAt.xyz + right * (position.x - 0.5) * aAt.w + up * (position.y - 0.12) * aAt.w * 2.2;
  gl_Position = aCol.a <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FLAME_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec4 vCol;
varying float vSeed;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vUv;
  float t = uTime * 3.2 + vSeed;
  // Narrowing upward, licked sideways by noise that rises.
  float wob = (n(vec2(p.y * 4.0 - t, vSeed)) - 0.5) * 0.35 * p.y;
  float x = (p.x - 0.5 - wob) / mix(0.5, 0.06, pow(p.y, 0.8));
  float body = (1.0 - smoothstep(0.55, 1.0, abs(x))) * smoothstep(0.0, 0.1, p.y) * (1.0 - smoothstep(0.55, 1.0, p.y + n(vec2(p.x * 5.0, p.y * 3.0 - t * 1.4)) * 0.35));
  float core = body * (1.0 - smoothstep(0.0, 0.45, abs(x))) * (1.0 - smoothstep(0.1, 0.5, p.y));
  vec3 c = vCol.rgb * body * 1.5 + vec3(1.0, 0.95, 0.85) * core * 1.2;
  gl_FragColor = vec4(c * vCol.a, 1.0);
}`;

const SHELL_VERT = /* glsl */ `
uniform float uTime;
attribute vec4 aCol;   // r, g, b, alpha
attribute float aKind; // 1 strength, 2 speed
attribute float aErupt; // v8 (B5): 0 … 1, the eruption's pillar
varying vec2 vUv;
varying vec4 vCol;
varying float vKind;
varying float vRim;
varying float vErupt;
void main() {
  vUv = uv;
  vCol = aCol;
  vKind = aKind;
  vErupt = aErupt;
  // v8 (B5): the silhouette breathes: a wobble out from the body that grows up the shell and runs upward; the
  // eruption stretches it into a pillar (up to ~3x as tall) and swells its foot.
  vec3 p = position;
  float ang = atan(p.z, p.x);
  float w = sin(p.y * 3.1 - uTime * 7.0 + ang * 3.0) * 0.55 + sin(p.y * 7.3 - uTime * 11.0 + ang * 5.0 + aKind) * 0.3;
  p.xz *= 1.0 + w * 0.09 * (0.35 + uv.y) + aErupt * 0.4 * (1.0 - uv.y * 0.6);
  p.y *= 1.0 + aErupt * 2.1;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  // The shell glows at its edges, seen side-on (a silhouette of light), faint where it faces you.
  vec3 nv = normalize(mat3(modelViewMatrix * instanceMatrix) * normal);
  vRim = 1.0 - abs(dot(nv, normalize(-mv.xyz)));
  gl_Position = aCol.a <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * mv;
}`;

const SHELL_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec4 vCol;
varying float vKind;
varying float vRim;
varying float vErupt;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float u = vUv.x, y = vUv.y;
  float rim = 0.25 + 0.75 * pow(vRim, 1.5);
  // v8 (B5): the pillar glows through (less rim), fading higher up as it climbs.
  rim = mix(rim, 0.85, vErupt);
  float top = 1.0 - smoothstep(mix(0.5, 0.7, vErupt), 0.97, y);
  // The aura, both boosters (a Super Saiyan's): tongues of fire licking up round the body, hottest at the feet,
  // glowing at the edges; faster and taller in the eruption.
  float t = uTime * (1.6 + vErupt * 1.4);
  float f = n(vec2(u * 14.0, y * 2.5 - t * 2.2)) * 0.65 + n(vec2(u * 33.0, y * 5.0 - t * 3.6)) * 0.35;
  float tongue = smoothstep(0.0, 0.12, f - (0.27 + y * mix(0.68, 0.3, vErupt)));
  float base = pow(1.0 - y, 4.0) * 0.36;
  vec3 c = vCol.rgb * (tongue * 1.9 + base) + vec3(1.0, 0.9, 0.65) * tongue * pow(1.0 - y, 3.0) * 0.5;
  if (vKind > 1.5) {
    // Speed: arcs of electricity crawling through it too, flickering.
    float ts = floor(uTime * 14.0);
    float lane = floor(u * 9.0);
    float on = step(0.62, h(vec2(lane, ts)));
    float path = 0.5 + (n(vec2(y * 9.0, lane * 3.7 + ts)) - 0.5) * 0.9;
    float arc = on * (1.0 - smoothstep(0.0, 0.05, abs(fract(u * 9.0) - path))) * smoothstep(0.05, 0.25, y) * (1.0 - smoothstep(0.75, 1.0, y));
    c += vCol.rgb * arc * 1.4 + vec3(arc * 0.6);
  }
  // The eruption's core: white-hot up the middle of the pillar (bloom on High and Max carries it further).
  c += vec3(1.0, 0.97, 0.9) * vErupt * (0.35 + tongue * 0.9) * (1.0 - y * 0.7);
  gl_FragColor = vec4(c * rim * top * vCol.a, 1.0);
}`;

// v8 (B5): the ground under a powered body: glowing cracks (cells' edges) round the feet, a ring of energy swirling
// round them, and the eruption's shockwave racing out. One disc per body, its size what it needs that moment.
const GROUND_VERT = /* glsl */ `
attribute vec4 aShock; // x, y, z, strength (≤ 0: none)
attribute float aWave; // the eruption's wave, 0 … 1 (−1: none)
attribute vec3 aCol;
varying vec2 vM;
varying float vA;
varying float vWave;
varying vec3 vCol;
void main() {
  vA = aShock.w;
  vWave = aWave;
  vCol = aCol;
  float R = aWave >= 0.0 ? 7.5 : 2.0;
  vM = position.xz * R;
  vec3 p = aShock.xyz + vec3(vM.x, 0.06, vM.y);
  gl_Position = aShock.w <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const GROUND_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vM;
varying float vA;
varying float vWave;
varying vec3 vCol;
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// Distance to the nearest cell edge (the cracks).
float cracks(vec2 p) {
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
  float d = length(vM);
  float ang = atan(vM.y, vM.x);
  // The cracks: thin and white-hot near the feet, fading out by 1.7 m; they throb.
  float edge = 1.0 - smoothstep(0.0, 0.07, cracks(vM * 2.3));
  float reach = 1.0 - smoothstep(0.6, 1.7, d);
  float throb = 0.75 + 0.25 * sin(uTime * 6.0 + d * 4.0);
  vec3 c = (vCol * 1.6 + vec3(0.5)) * edge * reach * throb;
  // A pool of light round the feet, and the swirling ring.
  c += vCol * (1.0 - smoothstep(0.0, 1.2, d)) * 0.35;
  float ring = (1.0 - smoothstep(0.0, 0.12, abs(d - 1.25))) * (0.55 + 0.45 * sin(ang * 6.0 - uTime * 5.0));
  c += vCol * ring * 1.3;
  c *= vA;
  // The eruption's wave: a bright ring racing out to 7.5 m, a faint fill behind it.
  if (vWave >= 0.0) {
    float rw = mix(0.4, 7.4, sqrt(vWave));
    float wv = (1.0 - smoothstep(0.0, 0.35, abs(d - rw))) * (1.0 - vWave);
    c += (vCol * 2.2 + vec3(0.5)) * wv + vCol * step(d, rw) * 0.18 * (1.0 - vWave);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/** One quad per flame (x 0…1 across, y 0…1 up). */
function flameQuad(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** A flat disc, unit radius, in the xz plane. */
function shockDisc(): InstancedBufferGeometry {
  const ring = new RingGeometry(0, 1, 40, 1).rotateX(-Math.PI / 2);
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", ring.getAttribute("position"));
  g.setIndex(ring.getIndex());
  return g;
}

interface BodyFx {
  /** 0 none, 1 strength, 2 speed. */
  kind: number;
  /** 0 … 1: how strongly it shows (fades in and out). */
  a: number;
  /** v11: how strongly its light shows (only through the rise), last frame. */
  lit: number;
  camo: number;
  /** The rise's start (the view's clock), or −1. */
  rise: number;
  shocked: boolean;
  /** Where the body was, for the after-images (ring of the last 12 frames). */
  trail: Float32Array;
  trailN: number;
}


const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _eye = new Vector3();
const UP = new Vector3(0, 1, 0);

export class PowerView {
  readonly group = new Group();
  private readonly flames: Mesh;
  private readonly flameAt: InstancedBufferAttribute;
  private readonly flameCol: InstancedBufferAttribute;
  private readonly flameMat: ShaderMaterial;
  private readonly shells: InstancedMesh;
  private readonly shellCol: InstancedBufferAttribute;
  private readonly shellKind: InstancedBufferAttribute;
  private readonly shellErupt: InstancedBufferAttribute;
  private readonly shellMat: ShaderMaterial;
  /** v8 (B5): the ground under each powered body (cracks, the ring, the eruption's wave). */
  private readonly ground: Mesh;
  private readonly groundAt: InstancedBufferAttribute;
  private readonly groundWave: InstancedBufferAttribute;
  private readonly groundCol: InstancedBufferAttribute;
  private readonly groundMat: ShaderMaterial;
  private readonly fx: BodyFx[] = [];
  private readonly ghosts: { mesh: SkinnedMesh[]; who: number }[] = [];
  private readonly ghostMat: MeshBasicMaterial[] = [];
  private readonly ghostN: number;
  private readonly ghostMax: number;
  private time = 0;
  /** Called when a shockwave goes off (the mode's sound and flash): who, and which booster. */
  onShock: (who: number, kind: number) => void = () => {};
  /** Called when a booster wears off: who. */
  onFade: (who: number) => void = () => {};

  constructor(
    private readonly crowd: Crowd,
    private readonly pickFx: PickupFx | null,
    tier: Tier,
  ) {
    // Eye flames: two per body.
    const fq = flameQuad();
    this.flameAt = new InstancedBufferAttribute(new Float32Array(MAX_BODIES * 2 * 4), 4).setUsage(DynamicDrawUsage);
    this.flameCol = new InstancedBufferAttribute(new Float32Array(MAX_BODIES * 2 * 4), 4).setUsage(DynamicDrawUsage);
    fq.setAttribute("aAt", this.flameAt);
    fq.setAttribute("aCol", this.flameCol);
    fq.instanceCount = MAX_BODIES * 2;
    this.flameMat = new ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    this.flames = new Mesh(fq, this.flameMat);
    this.flames.frustumCulled = false;
    this.flames.renderOrder = 7;
    this.group.add(this.flames);

    // Aura shells: an open cylinder round each powered body.
    const shell = new CylinderGeometry(0.5, 0.42, 2.15, 20, 1, true).translate(0, 1.07, 0);
    this.shellMat = new ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    this.shells = new InstancedMesh(shell, this.shellMat, MAX_BODIES);
    this.shellCol = new InstancedBufferAttribute(new Float32Array(MAX_BODIES * 4), 4).setUsage(DynamicDrawUsage);
    this.shellKind = new InstancedBufferAttribute(new Float32Array(MAX_BODIES), 1).setUsage(DynamicDrawUsage);
    this.shellErupt = new InstancedBufferAttribute(new Float32Array(MAX_BODIES), 1).setUsage(DynamicDrawUsage);
    this.shells.geometry.setAttribute("aCol", this.shellCol);
    this.shells.geometry.setAttribute("aKind", this.shellKind);
    this.shells.geometry.setAttribute("aErupt", this.shellErupt);
    this.shells.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shells.frustumCulled = false;
    this.shells.count = 0;
    this.shells.renderOrder = 6;
    this.group.add(this.shells);

    // v8 (B5): the ground under each powered body.
    const sd = shockDisc();
    this.groundAt = new InstancedBufferAttribute(new Float32Array(MAX_BODIES * 4), 4).setUsage(DynamicDrawUsage);
    this.groundWave = new InstancedBufferAttribute(new Float32Array(MAX_BODIES).fill(-1), 1).setUsage(DynamicDrawUsage);
    this.groundCol = new InstancedBufferAttribute(new Float32Array(MAX_BODIES * 3), 3).setUsage(DynamicDrawUsage);
    sd.setAttribute("aShock", this.groundAt);
    sd.setAttribute("aWave", this.groundWave);
    sd.setAttribute("aCol", this.groundCol);
    sd.instanceCount = MAX_BODIES;
    this.groundMat = new ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    this.ground = new Mesh(sd, this.groundMat);
    this.ground.frustumCulled = false;
    this.ground.visible = false;
    this.ground.renderOrder = 6;
    this.group.add(this.ground);

    // After-images: a glowing blue copy of the body per step back. v8 (A17, "speed ghosting back"): they were
    // Medium and up only, so most phones (Low) never showed them; now every tier, Low with two copies on two bodies.
    this.ghostN = GHOSTS[tier];
    this.ghostMax = MAX_GHOST_BODIES[tier];
    for (let k = 0; k < this.ghostN; k++) {
      this.ghostMat.push(new MeshBasicMaterial({ color: 0x5cc4ff, transparent: true, opacity: GHOST_A * (1 - k / this.ghostN), blending: AdditiveBlending, depthWrite: false }));
    }
  }

  private of(i: number): BodyFx {
    while (this.fx.length <= i) this.fx.push({ kind: 0, a: 0, lit: 0, camo: 0, rise: -1, shocked: true, trail: new Float32Array(12 * 3), trailN: 0 });
    return this.fx[i];
  }

  /** The match's events: a booster taken starts that body's rise. */
  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    for (const e of list) {
      if (e.type !== "use" || (e.kind !== "strength-booster" && e.kind !== "speed-booster")) continue;
      const c = m.get(e.id);
      if (!c) continue;
      const kind = e.kind === "strength-booster" ? 1 : 2;
      const f = this.of(c.index);
      f.kind = kind;
      if (Math.hypot(c.x - cam.x, c.z - cam.z) > RANGE * 1.5) continue;
      f.rise = this.time;
      f.shocked = false;
      this.crowd.act(c.index, "powerup");
      // v8 (B5): slow motion through the shot (the animation's clock only: the rules never slow).
      this.crowd.slowFall(c.index, SLOW_RATE, SLOW_S);
      // The roar: the mouth opens with it (as long as a long shout takes).
      this.crowd.talk(c.index, "RRRAAAAAAAAAHHHHHHHHHHH");
      const rgb = POWER_RGB[kind as 1 | 2];
      this.pickFx?.spawn(c.index, [rgb[0] * 1.6, rgb[1] * 1.6, rgb[2] * 1.6], true);
    }
  }

  /** Every frame. */
  update(dt: number, m: Match, cam: Vector3, me: number, firstPerson: boolean): void {
    this.time += dt;
    this.flameMat.uniforms.uTime.value = this.time;
    this.shellMat.uniforms.uTime.value = this.time;
    this.groundMat.uniforms.uTime.value = this.time;
    const ga = this.groundAt.array as Float32Array;
    const gw = this.groundWave.array as Float32Array;
    const gc = this.groundCol.array as Float32Array;
    const se = this.shellErupt.array as Float32Array;
    ga.fill(0);
    gw.fill(-1);
    let ng = 0;
    const g = m.module<GadgetsModule>("gadgets");
    const fa = this.flameAt.array as Float32Array;
    const fc = this.flameCol.array as Float32Array;
    const sc = this.shellCol.array as Float32Array;
    const sk = this.shellKind.array as Float32Array;
    fc.fill(0);
    let nf = 0;
    let ns = 0;
    let ghostBodies = 0;
    for (const c of m.contestants) {
      const i = c.index;
      const f = this.of(i);
      const alive = c.status === "alive";
      // What it has now, and how long is left (the last 0.6 s fades it).
      const str = alive ? m.effect(c, "strength") : 0;
      const spd = alive && m.effectValue(c, "speed") >= 1.3 ? m.effect(c, "speed") : 0;
      const left = Math.max(str, spd);
      const kind = str > 0 ? 1 : spd > 0 ? 2 : 0;
      if (kind) f.kind = kind;
      const want = left > 0 ? Math.min(1, left / 0.6) : 0;
      const before = f.a;
      f.a = want > f.a ? Math.min(want, f.a + dt * 3) : Math.max(want, f.a - dt * 2);
      if (before > 0 && f.a === 0 && left <= 0) this.onFade(i);
      const camoWant = alive && g && g.wearing.length > i && g.camo(i) ? 1 : 0;
      f.camo = camoWant > f.camo ? Math.min(1, f.camo + dt * 2) : Math.max(0, f.camo - dt * 2);
      // v8 (B5): the eruption at the peak of the rise (the mode's sound, flash and haptic go with it).
      const since = f.rise >= 0 ? this.time - f.rise - PEAK_S : -1;
      if (f.rise >= 0 && !f.shocked && since >= 0) {
        f.shocked = true;
        this.onShock(i, f.kind);
      }
      const erupt = since < 0 ? 0 : since < 0.12 ? since / 0.12 : since < 0.45 ? 1 : Math.max(0, 1 - (since - 0.45) / 0.65);
      const wave = since >= 0 && since < ERUPT_S ? since / ERUPT_S : -1;
      // v11 (the owner: "remove all those lights round the operator ... leaving only the one they collect, the power
      // pose the camera moves round"): the booster's light shows through its rise alone and fades as the camera comes
      // back; then the body is just the body while the booster lasts (no aura, eye flames, glowing suit, after-images).
      const rt = f.rise >= 0 ? this.time - f.rise : -1;
      const lit = f.a * (rt < 0 ? 0 : rt < RISE_SECONDS ? 1 : Math.max(0, 1 - (rt - RISE_SECONDS)));
      const litBefore = f.lit;
      f.lit = lit;
      if (f.rise >= 0 && this.time - f.rise > RISE_SECONDS + 1) f.rise = -1;
      // The suit (only when something shows or just stopped showing).
      if (lit > 0 || f.camo > 0 || litBefore > 0 || (this.lastCamo[i] ?? 0) > 0) {
        const rgb = POWER_RGB[(f.kind || 1) as 1 | 2];
        this.crowd.setFx(i, f.camo, f.kind || 1, rgb[0] * 1.4, rgb[1] * 1.4, rgb[2] * 1.4, lit, this.time);
      }
      this.lastCamo[i] = f.camo;
      // F18 (9 Dec 2026, the owner: "the cool vfx that follows just disappear … especially the super speed"): after
      // the rise, while the booster lasts, a lighter sign stays: Speed's after-images as you run, Strength's burning
      // eyes; both fade with the booster's last 0.6 s (f.a), never at once.
      const keep = alive && rt >= RISE_SECONDS ? f.a : 0;
      if ((lit <= 0.01 && keep <= 0.01) || !alive) {
        f.trailN = 0;
        continue;
      }
      const after = lit <= 0.01;
      const dx = c.x - cam.x;
      const dz = c.z - cam.z;
      if (dx * dx + dz * dz > RANGE * RANGE) continue;
      const rgb = POWER_RGB[f.kind as 1 | 2];
      // Eye flames (not your own in first person: they'd fill the lens).
      if (nf < MAX_BODIES * 2 && !(firstPerson && i === me) && (!after || f.kind === 1) && this.crowd.eye(i, _eye)) {
        const el = after ? keep * 0.85 : lit;
        const hd = c.heading;
        const rx = Math.cos(hd) * 0.032;
        const rz = -Math.sin(hd) * 0.032;
        for (const s of [-1, 1]) {
          const o = nf * 4;
          fa[o] = _eye.x + rx * s + Math.sin(hd) * 0.02;
          fa[o + 1] = _eye.y - 0.11;
          fa[o + 2] = _eye.z + rz * s + Math.cos(hd) * 0.02;
          fa[o + 3] = 0.07 + 0.015 * f.kind;
          fc[o] = rgb[0] * 1.5;
          fc[o + 1] = rgb[1] * 1.5;
          fc[o + 2] = rgb[2] * 1.5;
          fc[o + 3] = el;
          nf++;
        }
      }
      // The aura shell.
      if (ns < MAX_BODIES && !after && !(firstPerson && i === me)) {
        const lean = c.stance === 2 ? 0.4 : c.stance === 1 ? 0.72 : 1;
        this.shells.setMatrixAt(ns, _m.compose(_p.set(c.x, c.h + c.y, c.z), _q.setFromAxisAngle(UP, c.heading), _s.set(1, lean, 1)));
        sc[ns * 4] = rgb[0];
        sc[ns * 4 + 1] = rgb[1];
        sc[ns * 4 + 2] = rgb[2];
        sc[ns * 4 + 3] = lit * (f.kind === 1 ? 0.9 : 1);
        sk[ns] = f.kind;
        se[ns] = erupt;
        ns++;
      }
      // v8 (B5): the ground under it.
      if (ng < MAX_BODIES && !after) {
        ga[ng * 4] = c.x;
        ga[ng * 4 + 1] = c.h;
        ga[ng * 4 + 2] = c.z;
        ga[ng * 4 + 3] = lit;
        gw[ng] = wave;
        gc[ng * 3] = rgb[0];
        gc[ng * 3 + 1] = rgb[1];
        gc[ng * 3 + 2] = rgb[2];
        ng++;
      }
      // Speed's after-images, while it runs.
      if (f.kind === 2 && this.ghostMat.length && ghostBodies < this.ghostMax) {
        const sp = Math.hypot(c.vx, c.vz);
        this.trail(f, c.x, c.h + c.y, c.z);
        if (sp > 3.5 && f.trailN >= 12) this.ghostsFor(ghostBodies++, i, f, c.heading, (after ? keep * 0.8 : lit) * Math.min(1, (sp - 3.5) / 3));
      }
    }
    for (let k = ghostBodies; k < this.ghosts.length; k++) for (const gm of this.ghosts[k].mesh) gm.visible = false;
    this.flameAt.needsUpdate = this.flameCol.needsUpdate = true;
    this.flames.visible = nf > 0;
    this.shells.count = ns;
    if (ns) {
      this.shells.instanceMatrix.needsUpdate = true;
      this.shellCol.needsUpdate = this.shellKind.needsUpdate = this.shellErupt.needsUpdate = true;
    }
    this.ground.visible = ng > 0;
    if (ng) this.groundAt.needsUpdate = this.groundWave.needsUpdate = this.groundCol.needsUpdate = true;
  }
  private readonly lastCamo: number[] = [];

  /** Keep the last 12 positions (one a frame). */
  private trail(f: BodyFx, x: number, y: number, z: number): void {
    const t = f.trail;
    t.copyWithin(3, 0, 33);
    t[0] = x;
    t[1] = y;
    t[2] = z;
    f.trailN = Math.min(12, f.trailN + 1);
  }

  /** Glowing copies of body i, 3, 6 (and 9) frames back, in the body's pose now. */
  private ghostsFor(slot: number, i: number, f: BodyFx, heading: number, a: number): void {
    const h = this.crowd.human(i);
    if (!h) return;
    while (this.ghosts.length <= slot) this.ghosts.push({ mesh: [], who: -1 });
    const gs = this.ghosts[slot];
    if (gs.who !== i || !gs.mesh.length) {
      for (const gm of gs.mesh) gm.removeFromParent();
      gs.mesh = this.ghostMat.map((mat) => {
        const s = new SkinnedMesh(h.mesh.geometry, mat);
        s.bind(h.mesh.skeleton, new Matrix4());
        s.bindMode = DetachedBindMode;
        s.frustumCulled = false;
        s.renderOrder = 4;
        this.group.add(s);
        return s;
      });
      gs.who = i;
    }
    gs.mesh.forEach((gm, k) => {
      const back = (k + 1) * 3;
      const t = f.trail;
      gm.geometry = h.mesh.geometry;
      gm.position.set(t[back * 3], t[back * 3 + 1], t[back * 3 + 2]);
      gm.quaternion.setFromAxisAngle(UP, heading);
      gm.scale.copy(h.mesh.scale);
      (gm.material as MeshBasicMaterial).opacity = GHOST_A * (1 - k / this.ghostN) * a;
      gm.visible = a > 0.02;
    });
  }

  /** Your rise, if one is playing: seconds into it (−1: none). */
  riseOf(i: number): number {
    const f = this.fx[i];
    return f && f.rise >= 0 ? this.time - f.rise : -1;
  }

  dispose(m: Match): void {
    for (const c of m.contestants) {
      const f = this.fx[c.index];
      if (f && (f.a > 0 || f.camo > 0)) this.crowd.setFx(c.index, 0, 1, 1, 0.16, 0.04, 0, 0);
    }
    for (const gs of this.ghosts) for (const gm of gs.mesh) gm.removeFromParent();
    for (const mat of this.ghostMat) mat.dispose();
    this.flames.geometry.dispose();
    this.flameMat.dispose();
    this.shells.geometry.dispose();
    this.shellMat.dispose();
    this.ground.geometry.dispose();
    this.groundMat.dispose();
    this.group.removeFromParent();
  }
}
