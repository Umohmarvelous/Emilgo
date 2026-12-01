// v9, the mythic operator's stage 3 (the owner: "a torn heroic cape ... cool glowing dark flames (like the CODM mythic
// avatars) emanating from the body"), for everyone near enough to see it:
//
//   flames  dark tongues of fire licking up off the hands, forearms, shoulders, shins and feet: black at the heart,
//           their edges lit in the body's core colour, each its own flicker. One instanced draw for every body.
//   cape    a cloth cape across the back of the shoulders, falling to the calves: a grid of points (Verlet) pinned
//           along its top to the chest, swinging with every move, blown by the wind (the grass's own: the gusts
//           roll through both), kept off the body by spheres on the back, the hips and the legs. Its hem is torn,
//           its edge trimmed in the core's light. A draw and a few hundred sums per cape a frame.
//
// Cost by tier (Low / Medium / High): capes 2 / 4 / 8 (the nearest first, within 30 m), flames on 6 / 10 / 14
// bodies (within 45 m). Nothing allocated per frame.

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Vector3,
} from "three";

import { WIND_DIR } from "../maps/open/grass";
import type { Human, Tier } from "./human";
import { MYTHIC_CORES } from "./human";
import { capeRest } from "./human/gear";
import type { BoneName } from "./human/skeleton";

const CAPES = [2, 4, 8] as const;
const RETIRED = true;
const FLAME_BODIES = [6, 10, 14] as const;
const CAPE_RANGE = 30;
const FLAME_RANGE = 45;

// ── The flames ──────────────────────────────────────────────────────────────

/** Where the flames rise from: a bone, how big (m), how far up the bone toward its child (0 … 1). */
const FLAME_AT: [BoneName, number, BoneName | null, number][] = [
  ["handL", 0.34, null, 0],
  ["handR", 0.34, null, 0],
  ["foreArmL", 0.32, "handL", 0.5],
  ["foreArmR", 0.32, "handR", 0.5],
  ["foreArmL", 0.28, null, 0],
  ["foreArmR", 0.28, null, 0],
  ["upperArmL", 0.4, null, 0],
  ["upperArmR", 0.4, null, 0],
  ["shinL", 0.36, "footL", 0.55],
  ["shinR", 0.36, "footR", 0.55],
  ["footL", 0.4, null, 0],
  ["footR", 0.4, null, 0],
  ["thighL", 0.34, "shinL", 0.5],
  ["thighR", 0.34, "shinR", 0.5],
  ["chest", 0.55, null, 0],
  ["hips", 0.46, null, 0],
];
const PER_BODY = FLAME_AT.length;

const FLAME_VERT = /* glsl */ `
attribute float aSeed;
varying vec2 vUv;
varying vec3 vC;
varying float vSeed;
void main() {
  vUv = uv;
  vC = instanceColor;
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float s = length(instanceMatrix[0].xyz);
  // Facing the camera, standing up: a tongue of fire is taller than it is wide.
  mv.xy += vec2(position.x * s * 0.55, position.y * s * 1.1);
  gl_Position = projectionMatrix * mv;
}`;

const FLAME_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vC;
varying float vSeed;
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float t = uTime * 2.4 + vSeed * 17.0;
  float x = vUv.x * 2.0 - 1.0;
  float y = vUv.y;
  // Rising turbulence: the tongue sways and its edges tear.
  float n = vn(vec2(x * 2.2 + vSeed * 7.0, y * 3.2 - t));
  float n2 = vn(vec2(x * 5.0 - vSeed * 3.0, y * 6.0 - t * 1.6));
  float sway = (n - 0.5) * 0.5 * y;
  float width = (0.55 * (1.0 - y * 0.78) + 0.08) * (0.8 + 0.4 * n2);
  float body = 1.0 - smoothstep(0.0, 1.0, abs(x - sway) / width);
  body *= smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.55, 1.0, y + (n2 - 0.5) * 0.35));
  if (body < 0.02) discard;
  // Black at the heart, the core's colour along the edges, brightest low down.
  float edge = 1.0 - smoothstep(0.15, 0.7, body);
  vec3 col = mix(vec3(0.02, 0.01, 0.035), vC * (2.4 + 1.6 * (1.0 - y)), edge);
  gl_FragColor = vec4(col, min(1.0, body * 1.4) * 0.85 * (1.0 - 0.6 * y));
}`;

// ── The cape ────────────────────────────────────────────────────────────────

const CW = 7;
const CH = 11;
const N = CW * CH;

/** The cape's cloth: black weave, its hem torn, the edges trimmed (the trim in the alpha's partner: the emissive map). */
function capeTextures(): { map: CanvasTexture; trim: CanvasTexture } {
  const W = 128;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  let seed = 17;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#141419";
  g.fillRect(0, 0, W, H);
  // The weave: fine vertical threads and a few long folds' shading.
  for (let x = 0; x < W; x++) {
    g.fillStyle = `rgba(${x % 2 ? 40 : 10},${x % 2 ? 40 : 10},${x % 2 ? 48 : 14},0.25)`;
    g.fillRect(x, 0, 1, H);
  }
  for (let k = 0; k < 7; k++) {
    const x = r() * W;
    const grad = g.createLinearGradient(x - 10, 0, x + 10, 0);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.5, "rgba(0,0,0,0.35)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - 10, 0, 20, H);
  }
  // The torn hem: the bottom edge ragged, slits up from it, a few holes.
  g.globalCompositeOperation = "destination-out";
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) g.lineTo(x, H - 8 - r() * 34 - (Math.sin(x * 0.11) + 1) * 6);
  g.lineTo(W, H);
  g.closePath();
  g.fill();
  for (let k = 0; k < 3; k++) {
    const x = 18 + r() * (W - 36);
    g.beginPath();
    g.moveTo(x - 3, H);
    g.lineTo(x + (r() - 0.5) * 8, H - 50 - r() * 50);
    g.lineTo(x + 4, H);
    g.fill();
  }
  for (let k = 0; k < 5; k++) {
    g.beginPath();
    g.ellipse(10 + r() * (W - 20), H * (0.45 + r() * 0.4), 2 + r() * 4, 3 + r() * 7, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-over";
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  // The trim: a thin line just inside the sides and the top (white: the material's emissive colour is the core).
  const t = document.createElement("canvas");
  t.width = W;
  t.height = H;
  const tg = t.getContext("2d")!;
  tg.fillStyle = "#000";
  tg.fillRect(0, 0, W, H);
  tg.fillStyle = "#fff";
  tg.fillRect(5, 0, 2, H);
  tg.fillRect(W - 7, 0, 2, H);
  tg.fillRect(0, 6, W, 2);
  const trim = new CanvasTexture(t);
  trim.colorSpace = SRGBColorSpace;
  return { map, trim };
}

let capeTex: { map: CanvasTexture; trim: CanvasTexture } | null = null;
const capeMats = new Map<string, Material>();
function capeMaterial(tier: Tier, core: number): Material {
  const key = `${tier > 0 ? 1 : 0}:${core}`;
  const have = capeMats.get(key);
  if (have) return have;
  capeTex ??= capeTextures();
  const glow = new Color(MYTHIC_CORES[core]?.hex ?? MYTHIC_CORES[0].hex);
  const o = { map: capeTex.map, alphaTest: 0.5, side: DoubleSide, emissive: glow, emissiveMap: capeTex.trim, emissiveIntensity: 1.4 };
  const m = tier > 0 ? new MeshStandardMaterial({ ...o, roughness: 0.92, metalness: 0 }) : new MeshLambertMaterial(o);
  capeMats.set(key, m);
  return m;
}

const _v = new Vector3();
const _w = new Vector3();
const _m = new Matrix4();

interface Collider {
  bone: BoneName;
  to: BoneName | null;
  u: number;
  r: number;
}
/** Spheres the cloth keeps out of: the back, the waist, the hips, the thighs and calves. */
const COLLIDERS: Collider[] = [
  { bone: "chest", to: null, u: 0, r: 0.17 },
  { bone: "spine", to: null, u: 0, r: 0.16 },
  { bone: "hips", to: null, u: 0, r: 0.17 },
  { bone: "thighL", to: "shinL", u: 0.45, r: 0.1 },
  { bone: "thighR", to: "shinR", u: 0.45, r: 0.1 },
  { bone: "shinL", to: "footL", u: 0.3, r: 0.075 },
  { bone: "shinR", to: "footR", u: 0.3, r: 0.075 },
];

class Cape {
  readonly mesh: Mesh;
  private readonly p = new Float32Array(N * 3);
  private readonly q = new Float32Array(N * 3);
  /** The top row in rest space, as offsets from the chest bone's rest position. */
  private readonly top: Vector3[];
  private readonly dx: number;
  private readonly dy: number;
  private readonly cons: Uint16Array;
  private readonly rest: Float32Array;
  private readonly col = new Float32Array(COLLIDERS.length * 4);
  private fresh = true;
  core = -1;

  constructor(readonly human: Human, tier: Tier) {
    const rest = human.restJoints;
    const cr = capeRest(rest, human.bodyGeometry, CW);
    const chest = rest.chest;
    this.top = cr.top.map((t) => t.sub(new Vector3(chest.x, chest.y, chest.z)));
    this.dx = cr.top[0].distanceTo(cr.top[1]);
    this.dy = cr.length / (CH - 1);
    // Constraints: across, down, and the two diagonals (shear) of each cell.
    const c: number[] = [];
    const len: number[] = [];
    const at = (i: number, j: number) => j * CW + i;
    for (let j = 0; j < CH; j++)
      for (let i = 0; i < CW; i++) {
        // The cape flares toward its hem (each row a little wider than the one above).
        const wj = this.dx * (1 + 0.45 * (j / (CH - 1)));
        const wj1 = this.dx * (1 + 0.45 * (Math.min(CH - 1, j + 1) / (CH - 1)));
        if (i + 1 < CW) c.push(at(i, j), at(i + 1, j)), len.push(wj);
        if (j + 1 < CH) c.push(at(i, j), at(i, j + 1)), len.push(this.dy);
        if (i + 1 < CW && j + 1 < CH) {
          const d = Math.hypot((wj + wj1) / 2, this.dy);
          c.push(at(i, j), at(i + 1, j + 1)), len.push(d);
          c.push(at(i + 1, j), at(i, j + 1)), len.push(d);
        }
      }
    this.cons = new Uint16Array(c);
    this.rest = new Float32Array(len);
    const g = new BufferGeometry();
    const uv = new Float32Array(N * 2);
    for (let j = 0; j < CH; j++)
      for (let i = 0; i < CW; i++) {
        uv[(j * CW + i) * 2] = i / (CW - 1);
        uv[(j * CW + i) * 2 + 1] = 1 - j / (CH - 1);
      }
    const idx: number[] = [];
    for (let j = 0; j + 1 < CH; j++)
      for (let i = 0; i + 1 < CW; i++) {
        const a = at(i, j);
        const b = at(i + 1, j);
        const d = at(i, j + 1);
        const e = at(i + 1, j + 1);
        idx.push(a, d, b, b, d, e);
      }
    const pos = new BufferAttribute(this.p, 3);
    pos.setUsage(DynamicDrawUsage);
    g.setAttribute("position", pos);
    g.setAttribute("normal", new BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute("uv", new BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new Mesh(g, capeMaterial(tier, 0));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = tier > 0;
  }

  /** The top row's anchors and the colliders, in the world, from the bones as they are. */
  private anchors(): void {
    const h = this.human;
    const chest = h.bone("chest");
    chest.updateWorldMatrix(true, false);
    for (let i = 0; i < CW; i++) {
      _v.copy(this.top[i]).applyMatrix4(chest.matrixWorld);
      this.p[i * 3] = _v.x;
      this.p[i * 3 + 1] = _v.y;
      this.p[i * 3 + 2] = _v.z;
    }
    for (let k = 0; k < COLLIDERS.length; k++) {
      const cdef = COLLIDERS[k];
      const b = h.bone(cdef.bone);
      _v.setFromMatrixPosition(b.matrixWorld);
      if (cdef.to) _v.lerp(_w.setFromMatrixPosition(h.bone(cdef.to).matrixWorld), cdef.u);
      this.col[k * 4] = _v.x;
      this.col[k * 4 + 1] = _v.y;
      this.col[k * 4 + 2] = _v.z;
      this.col[k * 4 + 3] = cdef.r * h.mesh.scale.x;
    }
  }

  /** Hang straight down from the anchors (a new cape, or the body jumped: a respawn). */
  private hang(): void {
    const p = this.p;
    const q = this.q;
    // "Down" and "back" for this body now: the world's down, and away from the chest's front.
    const chest = this.human.bone("chest");
    _w.set(0, 0, -1).transformDirection(chest.matrixWorld);
    const mid = (CW - 1) / 2;
    _v.set(p[(CW - 1) * 3] - p[0], 0, p[(CW - 1) * 3 + 2] - p[2]).normalize();
    for (let j = 1; j < CH; j++)
      for (let i = 0; i < CW; i++) {
        const k = (j * CW + i) * 3;
        const flare = 0.45 * (j / (CH - 1)) * this.dx * (i - mid);
        p[k] = p[i * 3] + _w.x * 0.03 * j + _v.x * flare;
        p[k + 1] = p[i * 3 + 1] - this.dy * this.human.mesh.scale.x * j;
        p[k + 2] = p[i * 3 + 2] + _w.z * 0.03 * j + _v.z * flare;
      }
    q.set(p);
  }

  update(dt: number, time: number, gust: number): void {
    const p = this.p;
    const q = this.q;
    const prevTop = [p[0], p[1], p[2]];
    this.anchors();
    if (this.fresh || Math.hypot(p[0] - prevTop[0], p[1] - prevTop[1], p[2] - prevTop[2]) > 2) {
      this.fresh = false;
      this.hang();
    }
    const step = Math.min(dt, 1 / 30);
    const dt2 = step * step;
    const [wx, wz] = WIND_DIR;
    const wind = 1.2 + 3.2 * gust;
    for (let j = 1; j < CH; j++)
      for (let i = 0; i < CW; i++) {
        const n = j * CW + i;
        const k = n * 3;
        // Verlet: carry on as it went (damped), fall, and the wind (a flutter each its own).
        const vx = (p[k] - q[k]) * 0.982;
        const vy = (p[k + 1] - q[k + 1]) * 0.982;
        const vz = (p[k + 2] - q[k + 2]) * 0.982;
        q[k] = p[k];
        q[k + 1] = p[k + 1];
        q[k + 2] = p[k + 2];
        const flutter = Math.sin(time * 5.3 + n * 0.73) * 0.6 * (j / CH);
        p[k] += vx + (wx * wind + flutter * wz) * dt2 * (j / CH);
        p[k + 1] += vy - 9.8 * dt2;
        p[k + 2] += vz + (wz * wind - flutter * wx) * dt2 * (j / CH);
      }
    // The cloth's threads: three passes, the pinned top row never moving. (Lengths at the body's own scale: the
    // lobby draws its operator larger.)
    const c = this.cons;
    const r = this.rest;
    const sc = this.human.mesh.scale.x;
    for (let it = 0; it < 3; it++) {
      for (let e = 0; e < r.length; e++) {
        const a = c[e * 2];
        const b = c[e * 2 + 1];
        const ka = a * 3;
        const kb = b * 3;
        const dx = p[kb] - p[ka];
        const dy = p[kb + 1] - p[ka + 1];
        const dz = p[kb + 2] - p[ka + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const diff = (d - r[e] * sc) / d;
        const aPin = a < CW;
        const bPin = b < CW;
        if (aPin && bPin) continue;
        const wa = aPin ? 0 : bPin ? 1 : 0.5;
        const wb = bPin ? 0 : aPin ? 1 : 0.5;
        p[ka] += dx * diff * wa;
        p[ka + 1] += dy * diff * wa;
        p[ka + 2] += dz * diff * wa;
        p[kb] -= dx * diff * wb;
        p[kb + 1] -= dy * diff * wb;
        p[kb + 2] -= dz * diff * wb;
      }
      // Off the body.
      const col = this.col;
      for (let n = CW; n < N; n++) {
        const k = n * 3;
        for (let s = 0; s < COLLIDERS.length; s++) {
          const cx = p[k] - col[s * 4];
          const cy = p[k + 1] - col[s * 4 + 1];
          const cz = p[k + 2] - col[s * 4 + 2];
          const rr = col[s * 4 + 3];
          const d2 = cx * cx + cy * cy + cz * cz;
          if (d2 < rr * rr && d2 > 1e-8) {
            const d = Math.sqrt(d2);
            const push = (rr - d) / d;
            p[k] += cx * push;
            p[k + 1] += cy * push;
            p[k + 2] += cz * push;
          }
        }
        // Never through the ground.
        const floor = this.human.mesh.position.y + 0.02;
        if (p[k + 1] < floor) p[k + 1] = floor;
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

export class MythicFx {
  readonly group = new Group();
  private readonly flames: InstancedMesh;
  private readonly seeds: InstancedBufferAttribute;
  private readonly capes = new Map<Human, Cape>();
  private readonly time = { value: 0 };
  private t = 0;
  private readonly near: { h: Human; d: number }[] = [];
  private readonly colour = new Color();

  constructor(private readonly tier: Tier) {
    const max = FLAME_BODIES[tier] * PER_BODY;
    const quad = new PlaneGeometry(1, 1);
    quad.translate(0, 0.5, 0);
    this.seeds = new InstancedBufferAttribute(new Float32Array(max), 1);
    quad.setAttribute("aSeed", this.seeds);
    const mat = new ShaderMaterial({
      uniforms: { uTime: this.time },
      vertexShader: FLAME_VERT,
      fragmentShader: FLAME_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.flames = new InstancedMesh(quad, mat, max);
    this.flames.instanceMatrix.setUsage(DynamicDrawUsage);
    this.flames.setColorAt(0, this.colour.set(1, 1, 1));
    this.flames.instanceColor!.setUsage(DynamicDrawUsage);
    for (let i = 0; i < max; i++) this.seeds.setX(i, (i * 0.61803) % 1);
    this.flames.count = 0;
    this.flames.frustumCulled = false;
    this.flames.renderOrder = 4;
    this.group.add(this.flames);
  }

  /** The bodies to dress, the camera, the clock. Stage 3 bodies get flames and a cape (each unless switched off). */
  update(dt: number, people: readonly (Human | null)[], cam: Vector3): void {
    this.t += dt;
    this.time.value = this.t;
    const wave = -this.t * 1.25;
    let gust = 0.5 + 0.5 * Math.sin(wave) * Math.sin(wave * 0.37 + 1.3);
    gust *= gust;
    // Who's near (stage 3, drawn), nearest first.
    const near = this.near;
    near.length = 0;
    for (const h of people) {
      // (1 Dec 2026: v9's cape and dark flames were the old armoured operator's; ÀṢẸ's evolution is her own
      // light (human/jbwPaint.ts) and the lobby's (lobbyStage.ts), and the owner wants no lights round the
      // operators in a match: none drawn.)
      if (RETIRED || !h || !h.mesh.visible || h.mythicStage < 3) continue;
      const d = Math.hypot(h.mesh.position.x - cam.x, h.mesh.position.z - cam.z);
      if (d < FLAME_RANGE) near.push({ h, d });
    }
    near.sort((a, b) => a.d - b.d);
    // Capes.
    let capes = 0;
    const keep = new Set<Human>();
    for (const { h, d } of near) {
      if (capes >= CAPES[this.tier] || d > CAPE_RANGE) break;
      if (h.mythicOff(2)) continue;
      let c = this.capes.get(h);
      if (!c) {
        c = new Cape(h, this.tier);
        this.capes.set(h, c);
        this.group.add(c.mesh);
      }
      const core = h.look.core ?? 0;
      if (c.core !== core) {
        c.core = core;
        c.mesh.material = capeMaterial(this.tier, core);
      }
      c.update(dt, this.t, gust);
      keep.add(h);
      capes++;
    }
    for (const [h, c] of this.capes) {
      if (keep.has(h)) continue;
      this.group.remove(c.mesh);
      c.dispose();
      this.capes.delete(h);
    }
    // Flames.
    let n = 0;
    let bodies = 0;
    const fl = this.flames;
    for (const { h } of near) {
      if (bodies >= FLAME_BODIES[this.tier]) break;
      if (h.mythicOff(4)) continue;
      bodies++;
      this.colour.set(MYTHIC_CORES[h.look.core ?? 0]?.hex ?? MYTHIC_CORES[0].hex);
      const sc = h.mesh.scale.x;
      for (let k = 0; k < PER_BODY; k++) {
        const [bone, size, to, u] = FLAME_AT[k];
        _v.setFromMatrixPosition(h.bone(bone).matrixWorld);
        if (to) _v.lerp(_w.setFromMatrixPosition(h.bone(to).matrixWorld), u);
        // Each tongue breathes in and out on its own.
        const s = size * sc * (0.75 + 0.35 * Math.sin(this.t * (2.1 + k * 0.37) + k * 1.7));
        _m.makeScale(s, s, s).setPosition(_v.x, _v.y - s * 0.25, _v.z);
        fl.setMatrixAt(n, _m);
        fl.setColorAt(n, this.colour);
        n++;
      }
    }
    fl.count = n;
    fl.visible = n > 0;
    if (n) {
      fl.instanceMatrix.needsUpdate = true;
      fl.instanceColor!.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const c of this.capes.values()) c.dispose();
    this.capes.clear();
    this.flames.geometry.dispose();
    (this.flames.material as ShaderMaterial).dispose();
    this.group.clear();
  }
}
