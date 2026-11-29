// v9: the stalkers as you see them (game/modules/stalkers.ts decides; this draws). A small horror: a floating thing
// a metre tall with a long pale skull, two red eyes and a red core burning through its ribs, long arms hanging with
// claws, a tattered shroud for legs whose hem never stops moving. It rises out of the ground in a burst of black
// smoke, spits red bolts, latches on with a red thread to the one it hunts, and bursts when shot down.
//
// Everything is instanced: the bodies (one draw), their glow (one), the bolts (one), the threads (one), the smoke and
// sparks (one); drawn only while any are up. Positions come from the module's path (stalkerAt): the same on every
// phone, with nothing sent.

import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Sound } from "../audio/sound";
import { canvasTexture, glow } from "./tex";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import { STALKERS, stalkerAt, type StalkersModule } from "../game/modules/stalkers";

export interface StalkersViewOpts {
  sound: Sound;
  tier: number;
  me: number;
}

const MAX = STALKERS.most;
const BOLTS = 24;
const PARTS = 96;
/** A bolt's flight (s). */
const FLIGHT = 0.24;

const BONE = [0.42, 0.38, 0.3] as const;
const SKIN = [0.045, 0.04, 0.042] as const;
const CLOTH = [0.012, 0.01, 0.014] as const;
const MOUTH = [0.02, 0.005, 0.005] as const;

/** One part of the body, painted one colour. */
function part(g: BufferGeometry, c: readonly [number, number, number], m?: Matrix4): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute("uv");
  if (m) out.applyMatrix4(m);
  const n = out.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set(c, i * 3);
  out.setAttribute("color", new BufferAttribute(col, 3));
  return out;
}

const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));

type V3 = readonly [number, number, number];
const _ya = new Vector3(0, 1, 0);

/** A bone of a limb from a to b, r0 thick at a and r1 at b. */
function limb(a: V3, b: V3, r0: number, r1: number, seg: number, c: readonly [number, number, number]): BufferGeometry {
  const A = new Vector3(...a);
  const B = new Vector3(...b);
  const g = new CylinderGeometry(r1, r0, A.distanceTo(B), seg, 1, false);
  const q = new Quaternion().setFromUnitVectors(_ya, B.clone().sub(A).normalize());
  return part(g, c, new Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
}

/**
 * The body (lit): a gaunt, ash-grey thing. A pale skull face with a jaw hanging wide open and teeth in it; a cowl of
 * black cloth over the back of the head and the shoulders; a narrow chest with its ribs showing; long arms held out to
 * the one it hunts, elbows up, fingers splayed into claws; below the waist, nothing but strips of shroud. Its centre
 * at the origin, facing +z.
 */
function bodyGeometry(lo: boolean): BufferGeometry {
  const s = lo ? 6 : 9;
  const P: BufferGeometry[] = [];
  // The chest: narrow and deep-set, the ribs standing out of it.
  P.push(part(new SphereGeometry(0.1, s, lo ? 5 : 7), SKIN, M(0, 0.07, 0, 0.25, 0, 0, 1.05, 1.5, 0.78)));
  for (let k = 0; k < (lo ? 2 : 4); k++) P.push(part(new TorusGeometry(0.095 - k * 0.008, 0.007, 3, lo ? 8 : 12, Math.PI * 0.9), BONE, M(0, 0.13 - k * 0.042, 0.028, 0.3, 0, Math.PI * 1.05, 1, 0.7, 0.95)));
  // The neck, thin, craning forward; the skull on it.
  P.push(limb([0, 0.16, -0.01], [0, 0.25, 0.06], 0.03, 0.024, lo ? 4 : 6, SKIN));
  P.push(part(new SphereGeometry(0.085, s, lo ? 5 : 7), BONE, M(0, 0.32, 0.075, -0.15, 0, 0, 0.82, 1.08, 1.0)));
  // Cheekbones and brow, the eyes deep under them.
  P.push(part(new SphereGeometry(0.04, 6, 4), BONE, M(-0.04, 0.3, 0.13, 0, 0, 0, 0.9, 0.6, 0.7)));
  P.push(part(new SphereGeometry(0.04, 6, 4), BONE, M(0.04, 0.3, 0.13, 0, 0, 0, 0.9, 0.6, 0.7)));
  P.push(part(new SphereGeometry(0.03, 6, 4), MOUTH, M(-0.034, 0.322, 0.145, 0, 0, 0.4, 1.1, 0.6, 0.5)));
  P.push(part(new SphereGeometry(0.03, 6, 4), MOUTH, M(0.034, 0.322, 0.145, 0, 0, -0.4, 1.1, 0.6, 0.5)));
  // The jaw hanging wide open: the mouth a black hole, teeth along both edges.
  P.push(part(new SphereGeometry(0.05, lo ? 6 : 8, 5), MOUTH, M(0, 0.235, 0.135, 0.5, 0, 0, 0.75, 1.25, 0.55)));
  P.push(part(new SphereGeometry(0.055, lo ? 6 : 8, 5), BONE, M(0, 0.175, 0.13, 0.7, 0, 0, 0.8, 0.45, 1.05)));
  if (!lo) {
    for (let k = -2; k <= 2; k++) {
      P.push(part(new ConeGeometry(0.0065, 0.03, 3), BONE, M(k * 0.014, 0.268, 0.165 - Math.abs(k) * 0.006, Math.PI)));
      P.push(part(new ConeGeometry(0.006, 0.026, 3), BONE, M(k * 0.013, 0.196, 0.175 - Math.abs(k) * 0.006, 0.3)));
    }
  }
  // The cowl: black cloth over the back of the head, down over the shoulders (the face and chest bare).
  P.push(part(new CylinderGeometry(0.075, 0.19, 0.36, s + 2, 2, true, Math.PI * 0.32, Math.PI * 1.36), CLOTH, M(0, 0.2, 0.0, 0.18)));
  P.push(part(new SphereGeometry(0.1, s, 5, Math.PI * 0.3, Math.PI * 1.4, 0, Math.PI * 0.55), CLOTH, M(0, 0.33, 0.06, -0.15, 0, 0, 0.95, 1.15, 1.1)));
  // The arms, long, out to the one it hunts: elbows up and out, the hands low, the fingers splayed into claws.
  for (const sx of [-1, 1]) {
    const sh: V3 = [sx * 0.11, 0.14, 0.0];
    const el: V3 = [sx * 0.27, 0.22, 0.13];
    const wr: V3 = [sx * 0.21, 0.02, 0.36];
    P.push(limb(sh, el, 0.024, 0.017, lo ? 4 : 6, SKIN));
    P.push(part(new SphereGeometry(0.021, 6, 4), BONE, M(...el)));
    P.push(limb(el, wr, 0.017, 0.013, lo ? 4 : 6, SKIN));
    for (let f = -1; f <= 1; f++) {
      const tip: V3 = [wr[0] + sx * 0.03 + f * 0.04, wr[1] - 0.06 + Math.abs(f) * 0.02, wr[2] + 0.11 - Math.abs(f) * 0.025];
      P.push(limb(wr, tip, 0.007, 0.005, 4, SKIN));
      const d = new Vector3(tip[0] - wr[0], tip[1] - wr[1], tip[2] - wr[2]).normalize();
      P.push(limb(tip, [tip[0] + d.x * 0.05, tip[1] + d.y * 0.05 - 0.02, tip[2] + d.z * 0.05], 0.006, 0.001, 4, BONE));
    }
  }
  // The shroud: strips of cloth hanging from the waist, each a different length, the hem ragged (they wave: below
  // the waist the shader keeps them moving).
  const strips = lo ? 6 : 9;
  for (let k = 0; k < strips; k++) {
    const a = (k / strips) * Math.PI * 2 + 0.2;
    const len = 0.5 + ((k * 37) % 11) * 0.025;
    const strip = new PlaneGeometry(lo ? 0.13 : 0.1, len, 1, lo ? 3 : 6);
    const sp = strip.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const v = 0.5 - sp.getY(i) / len;
      // Narrow to a ragged point; flaring out a little as it hangs.
      sp.setX(i, sp.getX(i) * (1 - v * 0.65));
      sp.setZ(i, v * v * 0.06);
    }
    P.push(part(strip, CLOTH, new Matrix4().compose(new Vector3(Math.sin(a) * 0.085, -0.03 - len / 2, Math.cos(a) * 0.07), new Quaternion().setFromEuler(new Euler(0, a, 0)), new Vector3(1, 1, 1))));
  }
  // Each part keeps its own (smooth) normals.
  return mergeGeometries(P, false)!;
}

/** What glows: the eyes and the core in the chest. */
function glowGeometry(): BufferGeometry {
  const parts = [
    part(new SphereGeometry(0.016, 6, 4), [1, 1, 1], M(-0.034, 0.322, 0.152, 0, 0, 0.4, 1.4, 0.55, 0.5)),
    part(new SphereGeometry(0.016, 6, 4), [1, 1, 1], M(0.034, 0.322, 0.152, 0, 0, -0.4, 1.4, 0.55, 0.5)),
    part(new SphereGeometry(0.03, 6, 4), [0.7, 0.7, 0.7], M(0, 0.06, 0.05)),
    part(new SphereGeometry(0.022, 6, 4), [0.45, 0.45, 0.45], M(0, 0.235, 0.14)),
  ];
  return mergeGeometries(parts, false)!;
}

interface Bolt {
  on: boolean;
  t: number;
  fx: number;
  fy: number;
  fz: number;
  tx: number;
  ty: number;
  tz: number;
}

interface Bit {
  on: boolean;
  t: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  dark: boolean;
}

/** A stalker fading or bursting after it's gone: where, which way it faced, how. */
interface Fade {
  x: number;
  y: number;
  z: number;
  yaw: number;
  t: number;
  die: boolean;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const _p = { x: 0, y: 0, z: 0 };
const _up = new Vector3(0, 1, 0);
const _dir = new Vector3();
const _c = new Color();
const _e = new Euler(0, 0, 0, "YXZ");

export class StalkersView {
  readonly group = new Group();
  private readonly bodies: InstancedMesh;
  private readonly glow: InstancedMesh;
  private readonly bolts: InstancedMesh;
  private readonly threads: InstancedMesh;
  private readonly bits: InstancedMesh;
  private readonly boltList: Bolt[] = [];
  private readonly bitList: Bit[] = [];
  private readonly fades: Fade[] = [];
  private readonly time = { value: 0 };
  private readonly threadMat: MeshBasicMaterial;
  private clock = 0;
  private hum = 0;

  constructor(private readonly o: StalkersViewOpts) {
    const lo = o.tier === 0;
    const mat = lo ? new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }) : new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05, side: DoubleSide });
    // The shroud's hem never stops moving (under the waist: the lower, the more).
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
          #else
          float ph = 0.0;
          #endif
          float low = max(0.0, -transformed.y - 0.05);
          float sway = sin(uTime * 5.0 + transformed.y * 9.0 + ph + transformed.x * 20.0);
          transformed.x += sway * low * 0.2;
          transformed.z += cos(uTime * 4.1 + transformed.y * 7.0 + ph + transformed.z * 17.0) * low * 0.14 - low * 0.18;`,
        );
    };
    mat.customProgramCacheKey = () => "stalker-shroud";
    this.bodies = this.inst(bodyGeometry(lo), mat, MAX);
    // Shadows on High only (Medium holds its frame rate).
    this.bodies.castShadow = o.tier >= 2;
    this.glow = this.inst(glowGeometry(), new MeshBasicMaterial({ color: new Color(2.4, 0.06, 0.03), toneMapped: false }), MAX);
    this.bolts = this.inst(new SphereGeometry(0.06, 8, 6), new MeshBasicMaterial({ color: new Color(1.6, 0.18, 0.04), toneMapped: false }), BOLTS * 3);
    const thread = new CylinderGeometry(1, 1, 1, 5, 1, true);
    thread.translate(0, 0.5, 0);
    this.threadMat = new MeshBasicMaterial({ color: new Color(0.9, 0.02, 0.04), toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false });
    this.threads = this.inst(thread, this.threadMat, MAX);
    // Soft round puffs (a glow sprite as each one's shape), not squares.
    const bitMat = new MeshBasicMaterial({ map: canvasTexture("stalker-puff", 64, glow, false), transparent: true, opacity: 0.9, depthWrite: false });
    this.bits = this.inst(new PlaneGeometry(1, 1), bitMat, PARTS);
    this.bits.instanceColor = new InstancedBufferAttribute(new Float32Array(PARTS * 3), 3);
    this.bits.instanceColor.setUsage(DynamicDrawUsage);
    for (let i = 0; i < BOLTS; i++) this.boltList.push({ on: false, t: 0, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0 });
    for (let i = 0; i < PARTS; i++) this.bitList.push({ on: false, t: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0.2, dark: true });
  }

  private inst(g: BufferGeometry, mat: MeshBasicMaterial | MeshLambertMaterial | MeshStandardMaterial, n: number): InstancedMesh {
    const im = new InstancedMesh(g, mat, n);
    im.instanceMatrix.setUsage(DynamicDrawUsage);
    im.count = 0;
    im.frustumCulled = false;
    im.visible = false;
    this.group.add(im);
    return im;
  }

  private mod(m: Match): StalkersModule | null {
    return m.module<StalkersModule>("stalkers");
  }

  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const mod = this.mod(m);
    if (!mod) return;
    for (const e of list) {
      if (e.type === "stk") {
        const near = this.near(cam, e.x, e.h + 1, e.z);
        this.o.sound.stalkerRise(near);
        // Black smoke out of the ground where it rises.
        for (let k = 0; k < 12; k++) this.bit(e.x + (Math.random() - 0.5) * 0.5, e.h + 0.1 + Math.random() * 0.3, e.z + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2, 0.35 + Math.random() * 0.3, 0.9 + Math.random() * 0.5, true);
      } else if (e.type === "stkfire") {
        const s = mod.list[e.s];
        const c = m.get(e.tg);
        if (!s || !c) continue;
        stalkerAt(s, m.elapsed, _p);
        const yaw = Math.atan2(c.x - _p.x, c.z - _p.z);
        // From its jaws; to the chest, or past it.
        const fx = _p.x + Math.sin(yaw) * 0.2;
        const fy = _p.y + 0.22;
        const fz = _p.z + Math.cos(yaw) * 0.2;
        let tx = c.x;
        let ty = c.h + c.y + 1.3;
        let tz = c.z;
        if (!e.hit) {
          // Wide of them, a metre or so to a side, and on past.
          const off = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 0.6);
          tx += Math.cos(yaw) * off + Math.sin(yaw) * 1.5;
          ty += (Math.random() - 0.3) * 0.8;
          tz += -Math.sin(yaw) * off + Math.cos(yaw) * 1.5;
        }
        const b = this.boltList.find((x) => !x.on);
        if (b) Object.assign(b, { on: true, t: 0, fx, fy, fz, tx, ty, tz });
        this.o.sound.stalkerSpit(this.near(cam, fx, fy, fz));
      } else if (e.type === "stkdie" || e.type === "stkgone") {
        const s = mod.list[e.s];
        if (!s) continue;
        stalkerAt(s, m.elapsed, _p);
        const c = m.contestants[s.tg];
        const yaw = c ? Math.atan2(c.x - _p.x, c.z - _p.z) : 0;
        const die = e.type === "stkdie";
        this.fades.push({ x: _p.x, y: _p.y, z: _p.z, yaw, t: 0, die });
        if (die) {
          this.o.sound.stalkerDie(this.near(cam, _p.x, _p.y, _p.z));
          for (let k = 0; k < 16; k++) {
            const dark = k % 3 !== 0;
            this.bit(_p.x, _p.y, _p.z, (Math.random() - 0.5) * 3.2, Math.random() * 2.6, (Math.random() - 0.5) * 3.2, dark ? 0.22 + Math.random() * 0.2 : 0.07, dark ? 0.7 + Math.random() * 0.4 : 0.45, dark);
          }
        } else for (let k = 0; k < 8; k++) this.bit(_p.x, _p.y - 0.2, _p.z, (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8, 0.3, 0.9, true);
      } else if (e.type === "stkdrain" && e.tg === m.contestants[this.o.me]?.id) {
        this.o.sound.stalkerDrain();
      }
    }
  }

  private near(cam: Vector3, x: number, y: number, z: number): number {
    return Math.max(0, 1 - Math.hypot(x - cam.x, y - cam.y, z - cam.z) / 45);
  }

  private bit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, dark: boolean): void {
    const b = this.bitList.find((q) => !q.on);
    if (b) Object.assign(b, { on: true, t: 0, life, x, y, z, vx, vy, vz, size, dark });
  }

  update(dt: number, m: Match, camera: Camera): void {
    const mod = this.mod(m);
    if (!mod) return;
    this.clock += dt;
    this.time.value = this.clock;
    const t = m.elapsed;
    // The bodies and their threads.
    let n = 0;
    let th = 0;
    for (const s of mod.live) {
      if (n >= MAX) break;
      const c = m.contestants[s.tg];
      stalkerAt(s, t, _p);
      const yaw = c ? Math.atan2(c.x - _p.x, c.z - _p.z) : 0;
      const age = t - s.born;
      // Up out of the ground: small, then full; a twitch now and then (its head jerks round).
      const grow = Math.min(1, age / 0.7);
      const twitch = Math.sin(age * 13 + s.seed * 40) > 0.97 ? 0.25 : 0;
      this.place(this.bodies, n, _p.x, _p.y, _p.z, yaw + twitch, 0.18 + Math.sin(age * 2.1 + s.seed * 9) * 0.06, 0.4 + 0.6 * grow);
      this.place(this.glow, n, _p.x, _p.y, _p.z, yaw + twitch, 0.18 + Math.sin(age * 2.1 + s.seed * 9) * 0.06, (0.4 + 0.6 * grow) * (s.latched ? 1 + Math.sin(this.clock * 9) * 0.08 : 1));
      n++;
      if (s.latched && c && c.status === "alive") {
        // The red thread from its core to their chest, flickering.
        _v.set(_p.x, _p.y + 0.05, _p.z);
        _dir.set(c.x - _v.x, c.h + c.y + 1.25 - _v.y, c.z - _v.z);
        const len = _dir.length();
        _dir.divideScalar(len || 1);
        _q.setFromUnitVectors(_up, _dir);
        const w = 0.006 + Math.abs(Math.sin(this.clock * 23 + s.seed * 7)) * 0.008;
        _m.compose(_v, _q, _s.set(w, len, w));
        this.threads.setMatrixAt(th++, _m);
      }
    }
    // The ones going: a burst (shrinking, falling), or a fade into the ground.
    for (let k = this.fades.length - 1; k >= 0; k--) {
      const f = this.fades[k];
      f.t += dt;
      const len = f.die ? 0.35 : 0.6;
      if (f.t >= len) {
        this.fades.splice(k, 1);
        continue;
      }
      if (n >= MAX) continue;
      const u = f.t / len;
      const sc = f.die ? (1 + u * 0.3) * (1 - u * u) : 1 - u;
      this.place(this.bodies, n, f.x, f.y - (f.die ? u * 0.4 : u * 1.2), f.z, f.yaw, 0.18 + u * (f.die ? 0.9 : 0), Math.max(0.01, sc));
      this.place(this.glow, n, f.x, f.y - (f.die ? u * 0.4 : u * 1.2), f.z, f.yaw, 0.18 + u * (f.die ? 0.9 : 0), Math.max(0.01, sc * (1 - u)));
      n++;
    }
    this.show(this.bodies, n);
    this.show(this.glow, n);
    this.show(this.threads, th);
    this.threadMat.opacity = 0.7 + Math.sin(this.clock * 31) * 0.12 + Math.sin(this.clock * 7) * 0.12;
    // The low hum of one latched on you.
    const mine = mod.live.some((s) => s.latched && s.tg === this.o.me);
    this.hum += ((mine ? 1 : 0) - this.hum) * Math.min(1, dt * 3);
    // Bolts: a head and two of its trail behind.
    let bn = 0;
    for (const b of this.boltList) {
      if (!b.on) continue;
      b.t += dt;
      if (b.t >= FLIGHT) {
        b.on = false;
        for (let k = 0; k < 4; k++) this.bit(b.tx, b.ty, b.tz, (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2, 0.06, 0.3, false);
        continue;
      }
      for (let k = 0; k < 3; k++) {
        const u = Math.max(0, b.t / FLIGHT - k * 0.12);
        _v.set(b.fx + (b.tx - b.fx) * u, b.fy + (b.ty - b.fy) * u + Math.sin(u * Math.PI) * 0.25, b.fz + (b.tz - b.fz) * u);
        const sc = 1 - k * 0.3;
        _m.compose(_v, _q.identity(), _s.set(sc, sc, sc));
        this.bolts.setMatrixAt(bn++, _m);
      }
    }
    this.show(this.bolts, bn);
    // Smoke and sparks: billboards, shrinking out.
    let pn = 0;
    camera.getWorldQuaternion(_q);
    for (const b of this.bitList) {
      if (!b.on) continue;
      b.t += dt;
      if (b.t >= b.life) {
        b.on = false;
        continue;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.dark) {
        b.vx *= 1 - dt * 2;
        b.vz *= 1 - dt * 2;
        b.vy *= 1 - dt;
      } else b.vy -= 6 * dt;
      const u = b.t / b.life;
      const sc = b.size * (b.dark ? (0.6 + u) * 1.6 : 1 - u);
      _m.compose(_v.set(b.x, b.y, b.z), _q, _s.set(sc, sc, sc));
      this.bits.setMatrixAt(pn, _m);
      if (b.dark) _c.setRGB(0.03 + u * 0.05, 0.02 + u * 0.04, 0.03 + u * 0.05);
      else _c.setRGB(2, 0.35, 0.15);
      this.bits.setColorAt(pn, _c);
      pn++;
    }
    this.show(this.bits, pn);
    if (pn > 0 && this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }

  /** How strongly one is latched on you now (0–1): the screen's pulse. */
  get drainOnMe(): number {
    return this.hum;
  }

  private place(im: InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, lean: number, sc: number): void {
    _q.setFromEuler(_e.set(lean, yaw, 0, "YXZ"));
    _m.compose(_v.set(x, y, z), _q, _s.set(sc, sc, sc));
    im.setMatrixAt(i, _m);
  }

  private show(im: InstancedMesh, n: number): void {
    im.count = n;
    im.visible = n > 0;
    if (n > 0) im.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const c of this.group.children) {
      const im = c as InstancedMesh;
      im.geometry.dispose();
      (im.material as MeshBasicMaterial).dispose();
    }
  }
}
