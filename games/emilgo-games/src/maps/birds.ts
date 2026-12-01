// Birds (SPEC-V2 §6.1): small flocks crossing the sky now and then — swallow-
// sized, dark against the light, never circling (no vultures: §10). Daylight,
// sunrise and sunset only; none in the rain or at night.
//
// One instanced mesh for every bird. Wings flap in the vertex shader (each
// bird at its own pace), so the only CPU work is one matrix per bird.

import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";

import { Rng } from "../core/rng";

const FLOCKS = 3;
const PER = 7;

/** A bird: a body and two swept wings; the `aWing` attribute says how far out each vertex is. */
function birdGeometry(): BufferGeometry {
  const p: number[] = [];
  const w: number[] = [];
  const tri = (a: number[], b: number[], c: number[], wa: number, wb: number, wc: number) => {
    p.push(...a, ...b, ...c);
    w.push(wa, wb, wc);
  };
  // Body (a thin diamond), nose along +Z.
  tri([0, 0, 0.32], [0.06, 0, 0], [0, 0.04, -0.28], 0, 0, 0);
  tri([0, 0, 0.32], [0, 0.04, -0.28], [-0.06, 0, 0], 0, 0, 0);
  tri([0, 0.04, -0.28], [0.06, 0, 0], [0, 0, 0.32], 0, 0, 0);
  // Tail fork.
  tri([0, 0.02, -0.24], [0.1, 0.02, -0.46], [0, 0.02, -0.34], 0, 0.1, 0);
  tri([0, 0.02, -0.24], [0, 0.02, -0.34], [-0.1, 0.02, -0.46], 0, 0, 0.1);
  // Wings: root to a swept tip, both faces.
  for (const s of [1, -1]) {
    const root1 = [0.05 * s, 0.01, 0.12];
    const root2 = [0.05 * s, 0.01, -0.08];
    const elbow = [0.32 * s, 0.03, 0.02];
    const tip = [0.6 * s, 0.02, -0.18];
    tri(root1, elbow, root2, 0, 0.55, 0);
    tri(root1, root2, elbow, 0, 0, 0.55);
    tri(elbow, tip, root2, 0.55, 1, 0);
    tri(elbow, root2, tip, 0.55, 0, 1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setAttribute("aWing", new Float32BufferAttribute(w, 1));
  g.computeVertexNormals();
  return g;
}

interface Flock {
  /** Where it is, where it's heading (unit), how fast. */
  at: Vector3;
  dir: Vector3;
  speed: number;
  /** Seconds before it appears (when waiting off-stage). */
  wait: number;
  active: boolean;
  /** Each bird's place in the flock. */
  offs: Vector3[];
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const UP = new Vector3(0, 1, 0);

export class Birds {
  readonly group = new Group();
  private readonly mesh: InstancedMesh;
  private readonly flocks: Flock[] = [];
  private readonly rng: Rng;
  private readonly uTime = { value: 0 };
  private time = 0;
  /**
   * v8 (A19): where the flocks cross (the big world: round the camera, set each frame by follow()). In Red Light,
   * Green Light: x 0 and the field's middle, as before.
   */
  private ax = 0;
  private az: number;

  /** `centreZ`: the middle of the field (flocks cross near it). */
  /** v8 (A19): `near`: the big world's flocks cross closer to you, lower and a little larger (seen from the ground). */
  constructor(seed: number, centreZ: number, private readonly near = false) {
    this.az = centreZ;
    this.rng = new Rng(seed ^ 0x51ed27);
    const geo = birdGeometry();
    const phase = new Float32Array(FLOCKS * PER);
    for (let i = 0; i < phase.length; i++) phase[i] = this.rng.range(0, 6.28);
    geo.setAttribute("aPhase", new InstancedBufferAttribute(phase, 1));
    const mat = new MeshLambertMaterial({ color: 0x24221f });
    mat.side = 2; // both sides: seen from below
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aWing;\nattribute float aPhase;\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float f = sin(uTime * 11.0 + aPhase);
          transformed.y += f * aWing * 0.32;
          transformed.x *= 1.0 - abs(f) * aWing * 0.12;`,
        );
    };
    this.mesh = new InstancedMesh(geo, mat, FLOCKS * PER);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    for (let f = 0; f < FLOCKS; f++) {
      const offs: Vector3[] = [];
      for (let i = 0; i < PER; i++) {
        // A loose V.
        const row = Math.ceil(i / 2);
        const side = i === 0 ? 0 : i % 2 ? 1 : -1;
        offs.push(new Vector3(side * row * 1.4 + this.rng.range(-0.4, 0.4), this.rng.range(-0.6, 0.6), -row * 1.3 + this.rng.range(-0.4, 0.4)));
      }
      this.flocks.push({ at: new Vector3(), dir: new Vector3(), speed: 0, wait: f * 6 + this.rng.range(1, 5), active: false, offs });
    }
    this.hideAll();
  }

  private hideAll(): void {
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < FLOCKS * PER; i++) this.mesh.setMatrixAt(i, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** A flock enters from one side, crosses near the field, and leaves. */
  private launch(f: Flock): void {
    const r = this.rng;
    const side = r.chance(0.5) ? 1 : -1;
    const spread = this.near ? 45 : 120;
    const z = this.az + r.range(-spread, spread);
    f.at.set(this.ax + side * 260, this.ay + (this.near ? r.range(18, 34) : r.range(28, 60)), z);
    const to = new Vector3(this.ax - side * 260, f.at.y + r.range(-8, 8), this.az + r.range(-spread * 1.3, spread * 1.3));
    f.dir.subVectors(to, f.at).normalize();
    f.speed = r.range(8, 12);
    f.active = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.uTime.value = this.time;
    this.flocks.forEach((f, fi) => {
      if (!f.active) {
        f.wait -= dt;
        if (f.wait <= 0) this.launch(f);
        _m.makeScale(0, 0, 0);
        for (let i = 0; i < PER; i++) this.mesh.setMatrixAt(fi * PER + i, _m);
        return;
      }
      f.at.addScaledVector(f.dir, f.speed * dt);
      if (Math.abs(f.at.x - this.ax) > 280) {
        f.active = false;
        f.wait = this.rng.range(6, 18);
      }
      const yaw = Math.atan2(f.dir.x, f.dir.z);
      _q.setFromAxisAngle(UP, yaw);
      f.offs.forEach((o, i) => {
        _p.copy(o).applyQuaternion(_q).add(f.at);
        _p.y += Math.sin(this.time * 0.8 + i) * 0.3;
        _s.setScalar(this.near ? 2.3 : 1.6);
        _m.compose(_p, _q, _s);
        this.mesh.setMatrixAt(fi * PER + i, _m);
      });
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** v8 (A19): the flocks cross near here (x, the ground's height, z): the big world's camera. */
  follow(x: number, y: number, z: number): void {
    this.ax = x;
    this.ay = y;
    this.az = z;
  }
  private ay = 0;

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshLambertMaterial).dispose();
  }
}

/**
 * v10 (row 15, F11 "vultures", approved; cost asked: ~6 birds, one draw): a kettle of vultures riding a thermal over
 * the Africa world by day. They circle wide and slow, banked into the turn, wings held out (a slow flex, rarely a
 * flap), high over the land round you; when someone falls near you they drift over to circle there. The flocks'
 * shape (birdGeometry), bigger and broader-winged. One instanced mesh; a matrix a bird a frame.
 */
const KETTLE = 6;

export class Vultures {
  readonly group = new Group();
  private readonly mesh: InstancedMesh;
  private readonly uTime = { value: 0 };
  private time = 0;
  /** The thermal's middle (where they circle), where it's going, and since when that was chosen. */
  private readonly at = new Vector3(1e9, 0, 0);
  private readonly to = new Vector3();
  private since = 0;
  private readonly ring: { r: number; w: number; a: number; h: number }[] = [];
  private seed = 4111;

  constructor() {
    const geo = birdGeometry();
    const phase = new Float32Array(KETTLE);
    for (let i = 0; i < KETTLE; i++) phase[i] = this.rnd() * 6.28;
    geo.setAttribute("aPhase", new InstancedBufferAttribute(phase, 1));
    const mat = new MeshLambertMaterial({ color: 0x2a221c });
    mat.side = 2;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aWing;\nattribute float aPhase;\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          // Gliding: the wings flex slowly; now and then (a few seconds in thirty) a few deep beats.
          float beat = smoothstep(0.93, 0.97, sin(uTime * 0.21 + aPhase * 3.0));
          float f = sin(uTime * 1.3 + aPhase) * 0.25 * (1.0 - beat) + sin(uTime * 7.0 + aPhase) * beat;
          transformed.y += f * aWing * 0.26 + aWing * aWing * 0.06;
          // Broader, fingered wings than the flocks' swallows.
          transformed.z += aWing * 0.09;`,
        );
    };
    this.mesh = new InstancedMesh(geo, mat, KETTLE);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = "vultures";
    this.group.add(this.mesh);
    for (let i = 0; i < KETTLE; i++) this.ring.push({ r: 16 + this.rnd() * 22, w: (0.16 + this.rnd() * 0.1) * (this.rnd() < 0.3 ? -1 : 1), a: this.rnd() * 6.28, h: 28 + this.rnd() * 24 });
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Someone fell at (x, z): they come over to circle there (if it's near enough to matter to you). */
  gather(x: number, z: number): void {
    this.to.set(x, 0, z);
    this.since = this.time;
  }

  /** Per frame: round the camera (x, ground y, z). */
  update(dt: number, x: number, y: number, z: number): void {
    this.time += dt;
    this.uTime.value = this.time;
    // Too far from you (a new match, a portal, a long run): a new thermal near you.
    const far = Math.hypot(this.at.x - x, this.at.z - z) > 320;
    if (far || (this.time - this.since > 75 && Math.hypot(this.to.x - x, this.to.z - z) > 200)) {
      const a = this.rnd() * 6.28;
      const d = 70 + this.rnd() * 90;
      this.to.set(x + Math.cos(a) * d, 0, z + Math.sin(a) * d);
      if (far) this.at.copy(this.to);
      this.since = this.time;
    }
    // The thermal drifts to where they're going (they glide there at ~7 m/s).
    const dx = this.to.x - this.at.x;
    const dz = this.to.z - this.at.z;
    const l = Math.hypot(dx, dz);
    if (l > 0.5) {
      const s = Math.min(l, 7 * dt);
      this.at.x += (dx / l) * s;
      this.at.z += (dz / l) * s;
    }
    this.at.y += (y - this.at.y) * Math.min(1, dt * 0.3);
    for (let i = 0; i < KETTLE; i++) {
      const b = this.ring[i];
      b.a += b.w * dt;
      const px = this.at.x + Math.cos(b.a) * b.r;
      const pz = this.at.z + Math.sin(b.a) * b.r;
      // Heading along the circle; banked into the turn.
      const s = Math.sign(b.w);
      const yaw = Math.atan2(-Math.sin(b.a) * s, Math.cos(b.a) * s);
      _q.setFromAxisAngle(UP, yaw);
      _q2.setFromAxisAngle(FWD, 0.38 * s);
      _q.multiply(_q2);
      _p.set(px, this.at.y + b.h + Math.sin(this.time * 0.3 + i) * 2, pz);
      _s.setScalar(2.8);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshLambertMaterial).dispose();
  }
}

const _q2 = new Quaternion();
const FWD = new Vector3(0, 0, 1);
