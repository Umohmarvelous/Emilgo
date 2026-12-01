// The warrior operator's dynamics (her dread, earrings, beads, skirt, sash tie, necklaces): additive
// corrections on top of her skinning, baked by tools/operator/jbw.ts (chains, particles, capsules).
//
// Each particle's GOAL is where the skin itself carries its rest point (its host bones' weights, LBS).
// A verlet sim lags behind the goals (inertia, stiffness, damping), partly keeps its world rest
// direction when she tilts (hang), keeps its link lengths and stays out of her body capsules (never
// deeper than the goal itself sits). Each link's correction is C = T(x_parent)·R(goal dir → sim dir)·T(−g_parent):
// the identity whenever the sim sits on its goals, so a still (or switched-off) body is the plain
// skin, vertex for vertex. In the shader, after skinning: v' = Σ w·C·v + (1 − Σw)·v.
//
// The rig is whatever skins her: the game's skeleton (src/world/human/index.ts) or her own glTF joints
// (the dev viewer, dev/operator/warrior.ts).
import {
  BufferAttribute, BufferGeometry, DataTexture, FloatType, LineBasicMaterial, LineSegments, type Material, Matrix4,
  Quaternion, RGBAFormat, Vector3, type WebGLProgramParametersWithUniforms,
} from "three";

export interface DynFeel { stiff: number; damp: number; hang: number; collide: number; max: number }
export interface DynData {
  chains: { name: string; first: number; count: number; feel: DynFeel }[];
  /** rest: skinning space before the bind matrix; host: bone indices and weights */
  particles: { rest: number[]; parent: number[]; hostJ: number[]; hostW: number[]; chain: number[] };
  /** bone names and radius */
  capsules: [string, string, number][];
}
export interface DynRig {
  /** bone j's world matrix as posed now */
  bone(j: number): Matrix4;
  /** bone j's inverse bind (skinning space) */
  ibm(j: number): Matrix4;
  /** the skinned mesh's world matrix and its bind matrix */
  world(): Matrix4;
  bind(): Matrix4;
  /** a bone's index by name (−1: none) */
  index(name: string): number;
}

const STEP = 1 / 60;
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export class JbwDynamics {
  enabled = true;
  readonly np: number;
  readonly tex: DataTexture;
  readonly lines: LineSegments;
  private x: Float32Array; private xp: Float32Array; private g: Float32Array;
  private feel: DynFeel[];
  private acc = 0;
  private fresh = true;
  private still = false;

  constructor(readonly d: DynData, readonly rig: DynRig) {
    this.np = d.particles.rest.length / 3;
    this.x = new Float32Array(this.np * 3); this.xp = new Float32Array(this.np * 3); this.g = new Float32Array(this.np * 3);
    this.feel = d.particles.chain.map((c) => d.chains[c].feel);
    this.tex = new DataTexture(new Float32Array(Math.max(1, this.np) * 12), 3, Math.max(1, this.np), RGBAFormat, FloatType);
    this.identity();
    const lg = new BufferGeometry();
    lg.setAttribute("position", new BufferAttribute(new Float32Array(this.np * 6), 3));
    this.lines = new LineSegments(lg, new LineBasicMaterial({ color: 0x40e0ff, depthTest: false, transparent: true }));
    this.lines.renderOrder = 10;
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }

  private identity(): void {
    if (this.still) return;
    const a = this.tex.image.data as Float32Array;
    for (let p = 0; p < this.np; p++) a.set(ID, p * 12);
    this.tex.needsUpdate = true;
    this.still = true;
  }

  reset(): void { this.fresh = true; }

  private v = new Vector3(); private s = new Vector3(); private m = new Matrix4();
  /** where the skin carries every particle's rest point (world) */
  private goals(): void {
    const { d, rig } = this, out = this.g, v = this.v, s = this.s, m = this.m, bind = rig.bind();
    for (let p = 0; p < this.np; p++) {
      s.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = d.particles.hostW[p * 4 + k];
        if (w <= 0) continue;
        const j = d.particles.hostJ[p * 4 + k];
        v.fromArray(d.particles.rest, p * 3).applyMatrix4(bind).applyMatrix4(m.multiplyMatrices(rig.bone(j), rig.ibm(j)));
        s.addScaledVector(v, w);
      }
      s.toArray(out, p * 3);
    }
  }

  private caps: { a: Vector3; b: Vector3; r: number; ia: number; ib: number }[] = [];
  private capsules(): void {
    if (!this.caps.length) this.caps = this.d.capsules.map(([a, b, r]) => ({ a: new Vector3(), b: new Vector3(), r, ia: this.rig.index(a), ib: this.rig.index(b) })).filter((c) => c.ia >= 0 && c.ib >= 0);
    for (const c of this.caps) { c.a.setFromMatrixPosition(this.rig.bone(c.ia)); c.b.setFromMatrixPosition(this.rig.bone(c.ib)); }
  }

  private t1 = new Vector3(); private t2 = new Vector3(); private t3 = new Vector3(); private t4 = new Vector3();
  private closest(p: Vector3, a: Vector3, b: Vector3, out: Vector3): Vector3 {
    const ab = this.t4.subVectors(b, a), t = Math.min(1, Math.max(0, out.subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
    return out.copy(a).addScaledVector(ab, t);
  }

  private sub(): void {
    const { x, xp, g, d } = this, par = d.particles.parent, rest = d.particles.rest;
    const rot = this.q.setFromRotationMatrix(this.m.extractRotation(this.rig.world()));
    const xi = this.t1, gd = this.t2, rd = this.t3, c = this.v, h = this.s;
    for (let p = 0; p < this.np; p++) {
      const pp = par[p];
      if (pp < 0) { for (let k = 0; k < 3; k++) xp[p * 3 + k] = x[p * 3 + k] = g[p * 3 + k]; continue; }
      const f = this.feel[p];
      gd.set(g[p * 3] - g[pp * 3], g[p * 3 + 1] - g[pp * 3 + 1], g[p * 3 + 2] - g[pp * 3 + 2]);
      const len = gd.length();
      gd.divideScalar(len || 1);
      rd.set(rest[p * 3] - rest[pp * 3], rest[p * 3 + 1] - rest[pp * 3 + 1], rest[p * 3 + 2] - rest[pp * 3 + 2]).normalize().applyQuaternion(rot);
      gd.lerp(rd, f.hang).normalize();
      // verlet: inertia, then pulled toward where the parent's link wants it
      xi.fromArray(x, p * 3);
      const vx = (x[p * 3] - xp[p * 3]) * (1 - f.damp), vy = (x[p * 3 + 1] - xp[p * 3 + 1]) * (1 - f.damp), vz = (x[p * 3 + 2] - xp[p * 3 + 2]) * (1 - f.damp);
      xi.toArray(xp, p * 3);
      xi.x += vx; xi.y += vy; xi.z += vz;
      h.fromArray(x, pp * 3).addScaledVector(gd, len); // target
      xi.lerp(h, f.stiff);
      // keep the link's length
      h.fromArray(x, pp * 3);
      xi.sub(h).setLength(len).add(h);
      // out of the body, never deeper than the goal itself sits
      if (f.collide) {
        const gp = gd.fromArray(g, p * 3);
        for (const cap of this.caps) {
          this.closest(gp, cap.a, cap.b, c);
          const rr = Math.min(cap.r, gp.distanceTo(c));
          this.closest(xi, cap.a, cap.b, c);
          const dd = xi.distanceTo(c);
          if (dd < rr && dd > 1e-6) xi.sub(c).multiplyScalar(rr / dd).add(c);
        }
      }
      xi.toArray(x, p * 3);
    }
  }

  private q = new Quaternion(); private qi = new Quaternion(); private M = new Matrix4(); private Mi = new Matrix4(); private C = new Matrix4(); private R = new Matrix4();
  /** Call once a frame, after the pose, with the bones' and the mesh's matrices up to date. */
  step(dt: number): void {
    const { np, x, xp, g, d } = this, par = d.particles.parent;
    if (!this.enabled) { this.fresh = true; this.identity(); this.updateLines(); return; }
    this.goals();
    if (this.fresh) { x.set(g); xp.set(g); this.fresh = false; }
    this.capsules();
    this.acc = Math.min(this.acc + dt, STEP * 4);
    while (this.acc >= STEP) { this.sub(); this.acc -= STEP; }
    // the corrections, in the mesh's own (skinned) space
    this.M.copy(this.rig.world()); this.Mi.copy(this.M).invert();
    const a = this.tex.image.data as Float32Array, e = this.C.elements;
    for (let p = 0; p < np; p++) {
      const pp = par[p];
      if (pp < 0) { a.set(ID, p * 12); continue; }
      const gd = this.t1.set(g[p * 3] - g[pp * 3], g[p * 3 + 1] - g[pp * 3 + 1], g[p * 3 + 2] - g[pp * 3 + 2]).normalize();
      const sd = this.t2.set(x[p * 3] - x[pp * 3], x[p * 3 + 1] - x[pp * 3 + 1], x[p * 3 + 2] - x[pp * 3 + 2]).normalize();
      // never more than the chain's max swing off the goal
      this.q.setFromUnitVectors(gd, sd);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(this.q.w))), mx = (this.feel[p].max * Math.PI) / 180;
      if (ang > mx) this.q.slerp(this.qi, 1 - mx / ang);
      this.R.makeRotationFromQuaternion(this.q);
      this.C.makeTranslation(x[pp * 3], x[pp * 3 + 1], x[pp * 3 + 2]).multiply(this.R).multiply(this.m.makeTranslation(-g[pp * 3], -g[pp * 3 + 1], -g[pp * 3 + 2]));
      this.C.premultiply(this.Mi).multiply(this.M);
      a.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], p * 12);
    }
    this.tex.needsUpdate = true;
    this.still = false;
    this.updateLines();
  }

  private updateLines(): void {
    if (!this.lines.visible) return;
    const a = this.lines.geometry.attributes.position as BufferAttribute, par = this.d.particles.parent, x = this.x;
    for (let p = 0; p < this.np; p++) {
      const pp = par[p] < 0 ? p : par[p];
      a.setXYZ(p * 2, x[pp * 3], x[pp * 3 + 1], x[pp * 3 + 2]);
      a.setXYZ(p * 2 + 1, x[p * 3], x[p * 3 + 1], x[p * 3 + 2]);
    }
    a.needsUpdate = true;
  }

  /** Inject the corrections into a material's vertex shader (after skinning; normals too). */
  patch(mat: Material, prev?: (sh: WebGLProgramParametersWithUniforms) => void, key = "jbw"): void {
    const tex = this.tex;
    mat.onBeforeCompile = (sh) => {
      prev?.(sh);
      sh.uniforms.jbwTex = { value: tex };
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>
uniform highp sampler2D jbwTex; attribute vec4 _dynidx; attribute vec4 _dynw;
mat4 jbwM(float i){ int r = int(i + 0.5);
  return transpose(mat4(texelFetch(jbwTex, ivec2(0, r), 0), texelFetch(jbwTex, ivec2(1, r), 0), texelFetch(jbwTex, ivec2(2, r), 0), vec4(0, 0, 0, 1))); }
mat4 jbwMix(){ float s = dot(_dynw, vec4(1.0)); if (s <= 0.0) return mat4(1.0);
  mat4 m = mat4(1.0) * (1.0 - s);
  if (_dynw.x > 0.0) m += jbwM(_dynidx.x) * _dynw.x;
  if (_dynw.y > 0.0) m += jbwM(_dynidx.y) * _dynw.y;
  if (_dynw.z > 0.0) m += jbwM(_dynidx.z) * _dynw.z;
  if (_dynw.w > 0.0) m += jbwM(_dynidx.w) * _dynw.w;
  m[3][3] = 1.0; return m; }`)
        .replace("#include <skinnormal_vertex>", "#include <skinnormal_vertex>\nobjectNormal = mat3(jbwMix()) * objectNormal;")
        .replace("#include <skinning_vertex>", "#include <skinning_vertex>\ntransformed = (jbwMix() * vec4(transformed, 1.0)).xyz;");
    };
    mat.customProgramCacheKey = () => key;
    mat.needsUpdate = true;
  }
}
