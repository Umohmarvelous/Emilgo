// Dev only: the operator meshes as plain arrays (ground frame, metres: the same frame as <MODEL>-*.json).
//   loadLod("full") reads the full-detail glb (meshopt, quantised), the others their JSON.
//   MODEL (env) picks the model: archer (default) or warrior.
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Triangle, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";

export interface RawMesh { P: Float32Array; I: Uint32Array }

export const MODEL = process.env.MODEL ?? "archer";

export async function loadLod(lod: string): Promise<RawMesh> {
  if (lod !== "full") {
    const j = JSON.parse(readFileSync(`dev/operator/out/${MODEL}-${lod}.json`, "utf8"));
    return {
      P: new Float32Array(Uint8Array.from(Buffer.from(j.pos, "base64")).buffer),
      I: new Uint32Array(Uint8Array.from(Buffer.from(j.idx, "base64")).buffer),
    };
  }
  await MeshoptDecoder.ready;
  const doc = await new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder })
    .read(`dev/operator/out/${MODEL}-full.glb`);
  const node = doc.getRoot().listNodes().find((n) => n.getMesh())!;
  const M = node.getWorldMatrix();
  const prim = node.getMesh()!.listPrimitives()[0];
  const a = prim.getAttribute("POSITION")!, n = a.getCount();
  const P = new Float32Array(n * 3), v = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    a.getElement(i, v); // de-normalised by gltf-transform
    P[i * 3] = M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12];
    P[i * 3 + 1] = M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13];
    P[i * 3 + 2] = M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14];
  }
  return { P, I: Uint32Array.from(prim.getIndices()!.getArray()!) };
}

/** Vertex neighbours, compressed rows: nb[off[i] .. off[i+1]). */
export function neighbours(NV: number, I: Uint32Array): { off: Uint32Array; nb: Uint32Array } {
  const deg = new Uint32Array(NV + 1);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { deg[I[t + k]] += 2; }
  const off = new Uint32Array(NV + 1);
  for (let i = 0; i < NV; i++) off[i + 1] = off[i] + deg[i];
  const fill = off.slice(0, NV), raw = new Uint32Array(off[NV]);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k], b = I[t + ((k + 1) % 3)], c = I[t + ((k + 2) % 3)];
    raw[fill[a]++] = b; raw[fill[a]++] = c;
  }
  // de-duplicate each row
  const o2 = new Uint32Array(NV + 1), out: number[] = [];
  for (let i = 0; i < NV; i++) {
    const row = Array.from(new Set(raw.subarray(off[i], off[i + 1])));
    for (const x of row) out.push(x);
    o2[i + 1] = out.length;
  }
  return { off: o2, nb: Uint32Array.from(out) };
}

// ── Thickness: a ray from each vertex straight into the surface, to whatever it meets ─────────

export function vertexNormals(P: Float32Array, I: Uint32Array): Float32Array {
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
    const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    for (const v of [a, b, c]) { N[v] += nx; N[v + 1] += ny; N[v + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

export function bvhOf(P: Float32Array, I: Uint32Array): MeshBVH {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(P, 3));
  g.setIndex(new BufferAttribute(I, 1));
  return new MeshBVH(g);
}

/** Per vertex: the distance straight in (against the normal) to the next surface, median of 3 rays; 0.3 if none. */
export function thickness(P: Float32Array, I: Uint32Array): Float32Array {
  const NV = P.length / 3, N = vertexNormals(P, I), bvh = bvhOf(P, I), T = new Float32Array(NV);
  const ray = new Ray(), d = new Vector3(), a = new Vector3(), b = new Vector3();
  for (let i = 0; i < NV; i++) {
    d.set(-N[i * 3], -N[i * 3 + 1], -N[i * 3 + 2]);
    a.set(Math.abs(d.x) < 0.9 ? 1 : 0, Math.abs(d.x) < 0.9 ? 0 : 1, 0).cross(d).normalize();
    b.crossVectors(d, a);
    const hits: number[] = [];
    for (const [u, w] of [[0, 0], [0.35, 0], [-0.18, 0.3]]) {
      ray.origin.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).addScaledVector(d, 0.0006);
      ray.direction.copy(d).addScaledVector(a, u).addScaledVector(b, w).normalize();
      const h = bvh.raycastFirst(ray, DoubleSide, 0, 0.3);
      hits.push(h ? h.distance + 0.0006 : 0.3);
    }
    hits.sort((x, y) => x - y);
    T[i] = hits[1];
  }
  return T;
}

// ── Wrap: carry a dense mesh on a coarse cage (Maya's wrap deformer) ───────────────────────────
// Each dense vertex binds to its closest point on the cage: the face, the barycentric weights, and
// its offset from that point in the cage's local frame there (the three corners' frames blended).
// When the cage moves, the vertex follows the point and the turned frame, so every fine detail
// (beads, braids, the face) keeps its exact shape on the deformed cage.
export interface WrapBind { face: Uint32Array; bary: Float32Array; local: Float32Array }

function frames(P: Float32Array, I: Uint32Array): Float32Array {
  const NV = P.length / 3, N = vertexNormals(P, I), F = new Float32Array(NV * 9), first = new Int32Array(NV).fill(-1);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) if (first[I[t + k]] < 0) first[I[t + k]] = I[t + ((k + 1) % 3)];
  for (let i = 0; i < NV; i++) {
    const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], j = first[i] < 0 ? i : first[i];
    let t = [P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]];
    const dn = t[0] * n[0] + t[1] * n[1] + t[2] * n[2];
    t = [t[0] - n[0] * dn, t[1] - n[1] * dn, t[2] - n[2] * dn];
    let l = Math.hypot(t[0], t[1], t[2]);
    if (l < 1e-10) { t = Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [-n[2], 0, n[0]]; l = Math.hypot(t[0], t[1], t[2]) || 1; }
    t = [t[0] / l, t[1] / l, t[2] / l];
    const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    F.set([...t, ...b, ...n], i * 9);
  }
  return F;
}
/** Per cage vertex: the rotation taking its rest frame to its moved frame (row-major 3x3). */
function turns(F0: Float32Array, F1: Float32Array): Float32Array {
  const n = F0.length / 9, R = new Float32Array(n * 9);
  for (let v = 0; v < n; v++) {
    const a = F0.subarray(v * 9, v * 9 + 9), b = F1.subarray(v * 9, v * 9 + 9);
    // R = B^T A (frames stored as rows: world → local is A, local → world is B^T)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[v * 9 + i * 3 + j] = b[i] * a[j] + b[3 + i] * a[3 + j] + b[6 + i] * a[6 + j];
  }
  return R;
}
/** Blend the corners' rotations and make the result a rotation again (Gram–Schmidt on the columns). */
function blendTurn(R: Float32Array, c: number[], w: number[]): number[] {
  const m = new Array(9).fill(0);
  for (let k = 0; k < 3; k++) for (let e = 0; e < 9; e++) m[e] += R[c[k] * 9 + e] * w[k];
  let x = [m[0], m[3], m[6]], y = [m[1], m[4], m[7]];
  const lx = Math.hypot(x[0], x[1], x[2]) || 1;
  x = x.map((u) => u / lx);
  const d = x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  y = [y[0] - x[0] * d, y[1] - x[1] * d, y[2] - x[2] * d];
  const ly = Math.hypot(y[0], y[1], y[2]) || 1;
  y = y.map((u) => u / ly);
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/**
 * @param group optional: each dense vertex's group (a sculpt part) and each cage vertex's; a dense
 *   vertex binds to the nearest cage face touching its own group unless that is over 1 cm farther
 *   than the nearest face of any group (so a fist binds to the fist, not to the scarf it lies on)
 */
export function wrapBind(cageP: Float32Array, cageI: Uint32Array, dense: Float32Array, group?: { dense: Uint8Array; cage: Uint8Array }): WrapBind {
  const NV = dense.length / 3, bvh = bvhOf(cageP, cageI);
  const face = new Uint32Array(NV), bary = new Float32Array(NV * 3), local = new Float32Array(NV * 3);
  const v = new Vector3(), bc = new Vector3(), tri = new Triangle(), hit = { point: new Vector3(), distance: 0, faceIndex: 0 };
  const hit2 = { point: new Vector3(), distance: 0, faceIndex: 0 };
  const A = new Vector3(), B = new Vector3(), C = new Vector3();
  // one BVH per group, over the cage faces with a corner in it (face numbers mapped back)
  const byGroup = new Map<number, { bvh: MeshBVH; faces: Uint32Array }>();
  if (group) {
    const lists = new Map<number, number[]>();
    for (let f = 0; f < cageI.length / 3; f++) {
      const gs = new Set([group.cage[cageI[f * 3]], group.cage[cageI[f * 3 + 1]], group.cage[cageI[f * 3 + 2]]]);
      for (const g of gs) (lists.get(g) ?? lists.set(g, []).get(g)!).push(f);
    }
    // (a BVH reorders its index in place, whole triangles: map each back by its three corners)
    const faceOf = new Map<string, number>();
    for (let f = 0; f < cageI.length / 3; f++) faceOf.set(`${cageI[f * 3]},${cageI[f * 3 + 1]},${cageI[f * 3 + 2]}`, f);
    for (const [g, fs] of lists) {
      const sub = new Uint32Array(fs.length * 3);
      fs.forEach((f, k) => sub.set(cageI.subarray(f * 3, f * 3 + 3), k * 3));
      const b = bvhOf(cageP, sub), faces = new Uint32Array(fs.length);
      for (let k = 0; k < fs.length; k++) faces[k] = faceOf.get(`${sub[k * 3]},${sub[k * 3 + 1]},${sub[k * 3 + 2]}`)!;
      byGroup.set(g, { bvh: b, faces });
    }
  }
  let own = 0;
  for (let i = 0; i < NV; i++) {
    v.set(dense[i * 3], dense[i * 3 + 1], dense[i * 3 + 2]);
    bvh.closestPointToPoint(v, hit as never);
    const mine = group ? byGroup.get(group.dense[i]) : undefined;
    if (mine) {
      if (mine.bvh.closestPointToPoint(v, hit2 as never, 0, hit.distance + 0.01)) {
        hit.point.copy(hit2.point); hit.distance = hit2.distance; hit.faceIndex = mine.faces[hit2.faceIndex];
        own++;
      }
    }
    const f = hit.faceIndex, c = [cageI[f * 3], cageI[f * 3 + 1], cageI[f * 3 + 2]];
    A.fromArray(cageP, c[0] * 3); B.fromArray(cageP, c[1] * 3); C.fromArray(cageP, c[2] * 3);
    tri.set(A, B, C);
    tri.getBarycoord(hit.point, bc);
    let w = [bc.x, bc.y, bc.z].map((x) => Math.max(0, x));
    const s = w[0] + w[1] + w[2] || 1;
    w = w.map((x) => x / s);
    face[i] = f;
    bary.set(w, i * 3);
    // the offset from the cage point, in world axes (turned at apply time)
    local.set([v.x - (A.x * w[0] + B.x * w[1] + C.x * w[2]), v.y - (A.y * w[0] + B.y * w[1] + C.y * w[2]), v.z - (A.z * w[0] + B.z * w[1] + C.z * w[2])], i * 3);
  }
  if (group) console.log(`wrap: ${own} of ${NV} bound within their own part`);
  return { face, bary, local };
}

export function wrapApply(w: WrapBind, cageI: Uint32Array, cageRest: Float32Array, cageMoved: Float32Array): Float32Array {
  const NV = w.face.length, R = turns(frames(cageRest, cageI), frames(cageMoved, cageI)), out = new Float32Array(NV * 3);
  for (let i = 0; i < NV; i++) {
    const f = w.face[i], c = [cageI[f * 3], cageI[f * 3 + 1], cageI[f * 3 + 2]], b = [w.bary[i * 3], w.bary[i * 3 + 1], w.bary[i * 3 + 2]];
    const m = blendTurn(R, c, b), o = [w.local[i * 3], w.local[i * 3 + 1], w.local[i * 3 + 2]];
    for (let k = 0; k < 3; k++) {
      const p = cageMoved[c[0] * 3 + k] * b[0] + cageMoved[c[1] * 3 + k] * b[1] + cageMoved[c[2] * 3 + k] * b[2];
      out[i * 3 + k] = p + m[k * 3] * o[0] + m[k * 3 + 1] * o[1] + m[k * 3 + 2] * o[2];
    }
  }
  return out;
}
