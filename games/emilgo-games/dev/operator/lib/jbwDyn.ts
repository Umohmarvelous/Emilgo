// Dev only (for now): the warrior's dynamics at run time — additive corrections on top of the
// rigger's skinning (tools/operator/jbw.ts bakes the data).
//
// Each particle's GOAL is where the rig itself carries its rest point (the rigger's own weights, LBS).
// A verlet sim lags behind the goals (inertia, stiffness, damping), partly keeps its world rest
// direction when she tilts (hang), keeps its link lengths and stays out of her body capsules (never
// deeper than the goal itself sits). Each link's correction is C = T(x_parent)·R(goal dir → sim dir)·T(−g_parent):
// the identity whenever the sim sits on its goals, so a still (or switched-off) warrior is the
// original rig, vertex for vertex. In the shader, after skinning: v' = Σ w·C·v + (1 − Σw)·v.
import {
  BufferAttribute, BufferGeometry, DataTexture, FloatType, LineBasicMaterial, LineSegments, Material, Matrix4,
  Quaternion, RGBAFormat, SkinnedMesh, Vector3, type WebGLProgramParametersWithUniforms,
} from "three";

export interface JbwData {
  ground: number; labels: string[]; joints: string[]; ibm: number[];
  capsules: [string, string, number][];
  sockets: { name: string; joint: string; at: [number, number, number] }[];
  chains: { name: string; first: number; count: number; feel: { stiff: number; damp: number; hang: number; collide: number; max: number } }[];
  particles: { rest: number[]; parent: number[]; hostJ: number[]; hostW: number[]; chain: number[] };
}

const STEP = 1 / 60;

export class JbwDynamics {
  enabled = true;
  readonly np: number;
  readonly tex: DataTexture;
  readonly lines: LineSegments;
  private x: Float32Array; private xp: Float32Array; private g: Float32Array;
  private ibm: Matrix4[];
  private feel: { stiff: number; damp: number; hang: number; collide: number; max: number }[];
  private acc = 0;
  private fresh = true;

  constructor(readonly mesh: SkinnedMesh, readonly d: JbwData) {
    this.np = d.particles.rest.length / 3;
    this.x = new Float32Array(this.np * 3); this.xp = new Float32Array(this.np * 3); this.g = new Float32Array(this.np * 3);
    this.ibm = d.joints.map((_, j) => new Matrix4().fromArray(d.ibm, j * 16));
    this.feel = d.particles.chain.map((c) => d.chains[c].feel);
    const data = new Float32Array(this.np * 12);
    this.tex = new DataTexture(data, 3, this.np, RGBAFormat, FloatType);
    this.identity();
    const lg = new BufferGeometry();
    lg.setAttribute("position", new BufferAttribute(new Float32Array(this.np * 6), 3));
    this.lines = new LineSegments(lg, new LineBasicMaterial({ color: 0x40e0ff, depthTest: false, transparent: true }));
    this.lines.renderOrder = 10;
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }

  /** the skinning-space matrix that maps a pre-quantize (file-frame) point to its quantized one */
  restFrame(): Matrix4 {
    // the file's IBMs absorb the position quantization: Q = IBM_orig⁻¹ · IBM_file
    return this.ibm[0].clone().invert().multiply(this.mesh.skeleton.boneInverses[0]);
  }

  private identity(): void {
    const a = this.tex.image.data as Float32Array;
    for (let p = 0; p < this.np; p++) a.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], p * 12);
    this.tex.needsUpdate = true;
  }

  reset(): void { this.fresh = true; }

  private v = new Vector3(); private s = new Vector3(); private m = new Matrix4();
  /** where the rig carries every particle's rest point (world) */
  private goals(): void {
    const { d, mesh } = this, bones = mesh.skeleton.bones, out = this.g, v = this.v, s = this.s, m = this.m;
    for (let p = 0; p < this.np; p++) {
      s.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = d.particles.hostW[p * 4 + k];
        if (w <= 0) continue;
        const j = d.particles.hostJ[p * 4 + k];
        v.fromArray(d.particles.rest, p * 3).applyMatrix4(mesh.bindMatrix).applyMatrix4(m.multiplyMatrices(bones[j].matrixWorld, this.ibm[j]));
        s.addScaledVector(v, w);
      }
      s.toArray(out, p * 3);
    }
  }

  private caps: { a: Vector3; b: Vector3; r: number }[] = [];
  private capsules(): void {
    const bones = this.mesh.skeleton.bones;
    if (!this.caps.length) this.caps = this.d.capsules.map(([, , r]) => ({ a: new Vector3(), b: new Vector3(), r }));
    this.d.capsules.forEach(([a, b], i) => {
      this.caps[i].a.setFromMatrixPosition(bones[this.d.joints.indexOf(a)].matrixWorld);
      this.caps[i].b.setFromMatrixPosition(bones[this.d.joints.indexOf(b)].matrixWorld);
    });
  }

  private t1 = new Vector3(); private t2 = new Vector3(); private t3 = new Vector3(); private t4 = new Vector3();
  private closest(p: Vector3, a: Vector3, b: Vector3, out: Vector3): Vector3 {
    const ab = this.t4.subVectors(b, a), t = Math.min(1, Math.max(0, out.subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
    return out.copy(a).addScaledVector(ab, t);
  }

  private sub(): void {
    const { x, xp, g, d } = this, par = d.particles.parent, rest = d.particles.rest;
    const rot = this.q.setFromRotationMatrix(this.m.extractRotation(this.mesh.matrixWorld));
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
  /** call after the mixer has posed her and her matrices are up to date */
  step(dt: number): void {
    const { np, x, xp, g, d } = this, par = d.particles.parent;
    this.goals();
    if (this.fresh || !this.enabled) { x.set(g); xp.set(g); this.fresh = !this.enabled; }
    if (!this.enabled) { this.identity(); this.updateLines(); return; }
    this.capsules();
    this.acc = Math.min(this.acc + dt, STEP * 4);
    while (this.acc >= STEP) { this.sub(); this.acc -= STEP; }
    // the corrections, in the mesh's own (skinned) space
    this.M.copy(this.mesh.matrixWorld); this.Mi.copy(this.M).invert();
    const a = this.tex.image.data as Float32Array, e = this.C.elements;
    for (let p = 0; p < np; p++) {
      const pp = par[p];
      if (pp < 0) { a.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], p * 12); continue; }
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

  /** inject the corrections into a material's vertex shader (after skinning; normals too) */
  patch(mat: Material, prev?: (sh: WebGLProgramParametersWithUniforms) => void): void {
    const tex = this.tex;
    mat.onBeforeCompile = (sh, r) => {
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
      void r;
    };
    mat.customProgramCacheKey = () => "jbw";
    mat.needsUpdate = true;
  }

  /** a socket's world point now: its rest point carried by its joint */
  socket(name: string, out = new Vector3()): Vector3 {
    const s = this.d.sockets.find((k) => k.name === name)!;
    const j = this.d.joints.indexOf(s.joint);
    return out.set(...s.at).applyMatrix4(this.mesh.bindMatrix).applyMatrix4(this.m.multiplyMatrices(this.mesh.skeleton.bones[j].matrixWorld, this.ibm[j]));
  }
}
