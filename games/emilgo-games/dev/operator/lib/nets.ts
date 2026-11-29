// Dev only (operator bake): naive surface nets — any field to a closed, shared-vertex mesh —
// for the parts a sweep can't follow (the head: eye sockets, lids, nostrils). Vertices are
// projected back onto the surface, then meshoptimizer simplifies where it is flat.
import { MeshoptSimplifier } from "meshoptimizer";
import { grad, type Field, type Vec } from "./sdf";

export interface NetMesh {
  pos: Float32Array;
  nrm: Float32Array;
  idx: Uint32Array;
}

export async function surfaceNet(f: Field, lo: Vec, hi: Vec, cell: number, targetTris: number, maxError = 0.0004): Promise<NetMesh> {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const val = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[id(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  // a vertex per cell the surface crosses
  const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cid = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos: number[] = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const c = corners.map(([a, b, d]) => val[id(i + a, j + b, k + d)]);
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [a, b] of edges) {
          if (c[a] < 0 !== c[b] < 0) {
            const t = c[a] / (c[a] - c[b]);
            const A = corners[a], Bc = corners[b];
            sx += A[0] + (Bc[0] - A[0]) * t;
            sy += A[1] + (Bc[1] - A[1]) * t;
            sz += A[2] + (Bc[2] - A[2]) * t;
            n++;
          }
        }
        if (!n) continue;
        let p: Vec = [lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell];
        for (let it = 0; it < 3; it++) {
          const d = f(p[0], p[1], p[2]);
          const g = grad(f, p[0], p[1], p[2], cell * 0.25);
          p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d];
        }
        cellV[cid(i, j, k)] = pos.length / 3;
        pos.push(...p);
      }
  // a quad per grid edge the surface crosses, round the 4 cells that share it
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, out: Vec) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const P = (v: number): Vec => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    const pa = P(a), pb = P(b), pc = P(c);
    const u: Vec = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], w: Vec = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (nn[0] * out[0] + nn[1] * out[1] + nn[2] * out[2] >= 0) idx.push(a, b, c, a, c, d);
    else idx.push(a, c, b, a, d, c);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v0 = val[id(i, j, k)];
        if (i < nx - 1) {
          const v1 = val[id(i + 1, j, k)];
          if (v0 < 0 !== v1 < 0) quad(cellV[cid(i, j, k)], cellV[cid(i, j - 1, k)], cellV[cid(i, j - 1, k - 1)], cellV[cid(i, j, k - 1)], [v1 > v0 ? 1 : -1, 0, 0]);
        }
        if (j < ny - 1) {
          const v1 = val[id(i, j + 1, k)];
          if (v0 < 0 !== v1 < 0) quad(cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)], cellV[cid(i - 1, j, k - 1)], cellV[cid(i, j, k - 1)], [0, v1 > v0 ? 1 : -1, 0]);
        }
        if (k < nz - 1) {
          const v1 = val[id(i, j, k + 1)];
          if (v0 < 0 !== v1 < 0) quad(cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)], cellV[cid(i - 1, j - 1, k)], cellV[cid(i, j - 1, k)], [0, 0, v1 > v0 ? 1 : -1]);
        }
      }
  await MeshoptSimplifier.ready;
  const P32 = new Float32Array(pos);
  let I32 = new Uint32Array(idx);
  if (I32.length / 3 > targetTris) {
    const [out] = MeshoptSimplifier.simplify(I32, P32, 3, targetTris * 3, maxError, ["LockBorder"]);
    I32 = out;
  }
  // compact
  const remap = new Int32Array(P32.length / 3).fill(-1);
  const pOut: number[] = [], nOut: number[] = [];
  const iOut = new Uint32Array(I32.length);
  for (let t = 0; t < I32.length; t++) {
    const v = I32[t];
    if (remap[v] < 0) {
      remap[v] = pOut.length / 3;
      const p: Vec = [P32[v * 3], P32[v * 3 + 1], P32[v * 3 + 2]];
      pOut.push(...p);
      nOut.push(...grad(f, p[0], p[1], p[2], cell * 0.3));
    }
    iOut[t] = remap[v];
  }
  return { pos: new Float32Array(pOut), nrm: new Float32Array(nOut), idx: iOut };
}
