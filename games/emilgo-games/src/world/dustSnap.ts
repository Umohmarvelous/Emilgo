// v10 (row 15, F12 "dust-snap eliminations", approved): a body taken out doesn't lie there for the rest of the match;
// once it has fallen it crumbles into dust that the wind carries off.
//
// One draw for every body crumbling at once: a pool of points. A snap samples the fallen body's bones (the body's
// shape: along each limb, thicker round the trunk and head), hides the body, and lets the points go: they stand as
// the body a moment, then crumble from the head down, each drifting up a little and away downwind (the shared wind,
// grass.ts WIND_U), shrinking and fading over ~2.4 s. Coloured from the clothes and ash. Nothing per frame but the
// clock; the pool's attributes are written only when a snap starts.
//
// Low: 200 points a body; Medium 420; High/Max 600. Room for four bodies at once (the oldest gives way).

import { BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial, Vector3, type Bone } from "three";
import { WIND_U } from "../maps/open/grass";
import { BONE_INDEX, BONES, PARENT } from "./human/skeleton";

const LIFE = 2.4;
const SLOTS = 4;
/** Each limb's thickness (m) by its bone (the segment from its parent). */
const RADIUS: Partial<Record<string, number>> = {
  hips: 0.15, spine: 0.15, chest: 0.17, neck: 0.06, head: 0.11, clavL: 0.07, clavR: 0.07,
  upperArmL: 0.055, upperArmR: 0.055, foreArmL: 0.045, foreArmR: 0.045, handL: 0.04, handR: 0.04,
  thighL: 0.085, thighR: 0.085, shinL: 0.06, shinR: 0.06, footL: 0.045, footR: 0.045,
};
const MAIN = BONES.slice(0, 20)
  .map((n, i) => {
    const par = PARENT[n];
    return { n, i, p: par ? BONE_INDEX[par] : -1, r: RADIUS[n] ?? 0 };
  })
  .filter((b) => b.p >= 0 && b.r > 0);

const _a = new Vector3();
const _b = new Vector3();
const _c = new Color();
const _ash = new Color(0x4a4038);
const _dust = new Color(0xb49a78);

export class DustSnap {
  readonly points: Points;
  private readonly per: number;
  private readonly geo = new BufferGeometry();
  private readonly mat: ShaderMaterial;
  private readonly aP: BufferAttribute;
  private readonly aV: BufferAttribute;
  private readonly aT: BufferAttribute;
  private readonly aC: BufferAttribute;
  private next = 0;
  private time = 0;
  private seed = 1;

  constructor(tier: number) {
    this.per = tier <= 0 ? 200 : tier === 1 ? 420 : 600;
    const n = this.per * SLOTS;
    this.aP = new BufferAttribute(new Float32Array(n * 3), 3);
    this.aV = new BufferAttribute(new Float32Array(n * 3), 3);
    // Born, let go (seconds), size.
    this.aT = new BufferAttribute(new Float32Array(n * 3).fill(-99), 3);
    this.aC = new BufferAttribute(new Float32Array(n * 3), 3);
    this.geo.setAttribute("position", this.aP);
    this.geo.setAttribute("aV", this.aV);
    this.geo.setAttribute("aT", this.aT);
    this.geo.setAttribute("aC", this.aC);
    this.mat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uWindDir: WIND_U.uWindDir, uGust: WIND_U.uGust },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      vertexShader: /* glsl */ `uniform float uTime; uniform float uScale; uniform vec2 uWindDir; uniform float uGust;
        attribute vec3 aV; attribute vec3 aT; attribute vec3 aC; varying vec3 vC; varying float vA;
        void main() {
          float age = uTime - aT.x;
          float go = max(0.0, age - aT.y);
          float life = clamp(go / ${LIFE.toFixed(1)}, 0.0, 1.0);
          vec3 p = position + aV * go;
          // Downwind, faster as it goes (and in a gust), a little lift that slows.
          vec2 w = uWindDir * (0.9 + 1.6 * uGust) * go * go * 0.55;
          p.xz += w;
          p.y += 0.35 * go - 0.04 * go * go;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float alive = step(0.0, age) * step(life, 0.999);
          gl_PointSize = aT.z * uScale * (1.0 - 0.75 * life) / max(0.5, -mv.z) * alive;
          gl_Position = projectionMatrix * mv;
          vC = mix(aC, vec3(0.55, 0.48, 0.4), life * 0.7);
          vA = (1.0 - life * life) * alive;
        }`,
      fragmentShader: /* glsl */ `varying vec3 vC; varying float vA;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d);
          if (r > 0.25) discard;
          gl_FragColor = vec4(vC, vA * smoothstep(0.25, 0.08, r));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.name = "dust-snap";
    this.points.renderOrder = 2;
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Crumble a body: its bones (posed, world matrices up to date) and its clothes' colour. */
  snap(bones: readonly Bone[], cloth: Color): void {
    const slot = this.next;
    this.next = (this.next + 1) % SLOTS;
    const o0 = slot * this.per;
    // Each limb's share of the points by its size.
    let total = 0;
    for (const b of MAIN) {
      bones[b.p].getWorldPosition(_a);
      bones[b.i].getWorldPosition(_b);
      total += (_a.distanceTo(_b) + 0.05) * b.r;
    }
    let top = -1e9;
    let bottom = 1e9;
    for (const b of MAIN) {
      bones[b.i].getWorldPosition(_b);
      top = Math.max(top, _b.y);
      bottom = Math.min(bottom, _b.y);
    }
    const span = Math.max(0.3, top - bottom);
    let k = 0;
    for (let bi = 0; bi < MAIN.length && k < this.per; bi++) {
      const b = MAIN[bi];
      bones[b.p].getWorldPosition(_a);
      bones[b.i].getWorldPosition(_b);
      const share = bi === MAIN.length - 1 ? this.per - k : Math.round((this.per * (_a.distanceTo(_b) + 0.05) * b.r) / total);
      for (let q = 0; q < share && k < this.per; q++, k++) {
        const t = this.rnd();
        const x = _a.x + (_b.x - _a.x) * t + (this.rnd() - 0.5) * 2 * b.r;
        const y = _a.y + (_b.y - _a.y) * t + (this.rnd() - 0.5) * 2 * b.r;
        const z = _a.z + (_b.z - _a.z) * t + (this.rnd() - 0.5) * 2 * b.r;
        const o = o0 + k;
        this.aP.setXYZ(o, x, y, z);
        this.aV.setXYZ(o, (this.rnd() - 0.5) * 0.5, 0.15 + this.rnd() * 0.35, (this.rnd() - 0.5) * 0.5);
        // Crumbling from the top down over 0.7 s (a little ragged), each its own size.
        const fromTop = (top - y) / span;
        this.aT.setXYZ(o, this.time, 0.12 + fromTop * 0.7 + this.rnd() * 0.18, 0.028 + this.rnd() * 0.034);
        const m = this.rnd();
        _c.copy(cloth).lerp(m < 0.45 ? _ash : _dust, m < 0.45 ? 0.35 + m : 0.3 + m * 0.4);
        this.aC.setXYZ(o, _c.r, _c.g, _c.b);
      }
    }
    for (const a of [this.aP, this.aV, this.aT, this.aC]) {
      a.addUpdateRange(o0 * 3, this.per * 3);
      a.needsUpdate = true;
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    // Metres to pixels at 1 m (the drawing's height over the lens's ~70° field).
    this.mat.uniforms.uScale.value = window.innerHeight * Math.min(2, window.devicePixelRatio || 1) * 0.72;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
