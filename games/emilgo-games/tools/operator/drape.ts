// Dev only: let the free parts of a posed mesh (hair, cloth) settle under gravity — position-based
// dynamics. Every edge keeps the sculpt's length and every crease its bend (the distance across the
// two triangles at an edge), so the folds and the braiding stay as sculpted; the rest of the body
// holds still and is a solid surface they rest on.
import { Vector3 } from "three";
import { bvhOf } from "./mesh";

export interface DrapeOpts {
  steps?: number; iters?: number; gravity?: number; stretch?: number; bend?: number; margin?: number; damping?: number;
  /** extra stiffness for vertices near where the part is held (by hops from a held vertex) */
  rootHops?: number;
}

export function drape(X: Float32Array, rest: Float32Array, I: Uint32Array, free: Uint8Array, o: DrapeOpts = {}): void {
  const t0 = Date.now();
  const NV = X.length / 3, steps = o.steps ?? 160, iters = o.iters ?? 12, g = o.gravity ?? 9.81, dt = 1 / 60;
  const ks = o.stretch ?? 1, kb = o.bend ?? 0.6, margin = o.margin ?? 0.004, damp = o.damping ?? 0.94;
  const dist = (P: Float32Array, a: number, b: number) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  // edges, and the two vertices across each edge's triangles (the bend)
  const edge = new Map<number, number[]>();
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k], b = I[t + ((k + 1) % 3)], c = I[t + ((k + 2) % 3)];
    const key = a < b ? a * NV + b : b * NV + a;
    const e = edge.get(key);
    if (e) e.push(c); else edge.set(key, [c]);
  }
  const S: number[] = [], B: number[] = [];
  const nbr: number[][] = Array.from({ length: NV }, () => []);
  for (const [key, opp] of edge) {
    const a = Math.floor(key / NV), b = key % NV;
    nbr[a].push(b); nbr[b].push(a);
    if (free[a] || free[b]) S.push(a, b, dist(rest, a, b));
    if (opp.length === 2 && (free[opp[0]] || free[opp[1]])) B.push(opp[0], opp[1], dist(rest, opp[0], opp[1]));
  }
  // hops from the held part: the first few rows are stiffer, and are not pushed by collisions
  const hops = new Int32Array(NV).fill(1 << 20), q: number[] = [];
  for (let i = 0; i < NV; i++) if (!free[i]) { hops[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) for (const j of nbr[q[h]]) if (hops[j] > hops[q[h]] + 1) { hops[j] = hops[q[h]] + 1; q.push(j); }
  // islands of free vertices with no held vertex: nothing holds them up, so they stay put
  let islands = 0;
  for (let i = 0; i < NV; i++) if (free[i] && hops[i] >= 1 << 20) { islands++; free[i] = 0; hops[i] = 0; }
  if (islands) console.log(`drape: ${islands} free vertices not joined to anything held, kept still`);
  const w = new Float32Array(NV);
  for (let i = 0; i < NV; i++) w[i] = free[i] ? (hops[i] < (o.rootHops ?? 0) ? 0.25 : 1) : 0;
  // the body to rest on: triangles with no free corner, as they stand in the pose
  const bodyIdx: number[] = [];
  for (let t = 0; t < I.length; t += 3) if (!free[I[t]] && !free[I[t + 1]] && !free[I[t + 2]]) bodyIdx.push(I[t], I[t + 1], I[t + 2]);
  const BI = Uint32Array.from(bodyIdx), bvh = bvhOf(X, BI);
  const hit = { point: new Vector3(), distance: 0, faceIndex: 0 }, p = new Vector3();
  const collide = () => {
    let n = 0;
    for (let i = 0; i < NV; i++) {
      if (!free[i] || hops[i] < 3) continue;
      p.set(X[i * 3], X[i * 3 + 1], X[i * 3 + 2]);
      if (!bvh.closestPointToPoint(p, hit as never, 0, 0.04)) continue;
      const f = hit.faceIndex, a = BI[f * 3] * 3, b = BI[f * 3 + 1] * 3, c = BI[f * 3 + 2] * 3;
      const e1 = [X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]], e2 = [X[c] - X[a], X[c + 1] - X[a + 1], X[c + 2] - X[a + 2]];
      const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(nn[0], nn[1], nn[2]) || 1;
      const d = (p.x - hit.point.x) * nn[0] / l + (p.y - hit.point.y) * nn[1] / l + (p.z - hit.point.z) * nn[2] / l;
      if (d >= margin) continue;
      X[i * 3] = hit.point.x + (nn[0] / l) * margin; X[i * 3 + 1] = hit.point.y + (nn[1] / l) * margin; X[i * 3 + 2] = hit.point.z + (nn[2] / l) * margin;
      n++;
    }
    return n;
  };
  const project = (C: number[], k: number) => {
    for (let c = 0; c < C.length; c += 3) {
      const a = C[c], b = C[c + 1], L = C[c + 2], wa = w[a], wb = w[b];
      if (wa + wb === 0) continue;
      const dx = X[b * 3] - X[a * 3], dy = X[b * 3 + 1] - X[a * 3 + 1], dz = X[b * 3 + 2] - X[a * 3 + 2];
      const l = Math.hypot(dx, dy, dz);
      if (l < 1e-9) continue;
      const s = (k * (l - L)) / (l * (wa + wb));
      X[a * 3] += wa * s * dx; X[a * 3 + 1] += wa * s * dy; X[a * 3 + 2] += wa * s * dz;
      X[b * 3] -= wb * s * dx; X[b * 3 + 1] -= wb * s * dy; X[b * 3 + 2] -= wb * s * dz;
    }
  };
  // the floor: the lowest held vertex (her soles)
  let floor = 1e9;
  for (let i = 0; i < NV; i++) if (!free[i]) floor = Math.min(floor, X[i * 3 + 1]);
  const prev = X.slice();
  let pushed = 0;
  for (let st = 0; st < steps; st++) {
    for (let i = 0; i < NV; i++) {
      if (!w[i]) continue;
      for (let k = 0; k < 3; k++) {
        const v = (X[i * 3 + k] - prev[i * 3 + k]) * damp;
        prev[i * 3 + k] = X[i * 3 + k];
        X[i * 3 + k] += v - (k === 1 ? g * dt * dt * w[i] : 0);
      }
    }
    for (let it = 0; it < iters; it++) { project(S, ks); project(B, kb); }
    for (let i = 0; i < NV; i++) if (w[i] && X[i * 3 + 1] < floor + margin) X[i * 3 + 1] = floor + margin;
    if (st % 2 === 0 || st > steps - 8) pushed = collide();
  }
  console.log(`drape: ${steps} steps × ${iters}, ${S.length / 3} edges, ${B.length / 3} bends, ${pushed} pushed out at the end, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
