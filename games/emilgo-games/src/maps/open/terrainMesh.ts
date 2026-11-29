// v9 (row 17): the big world's ground drawn on its heightfield (terrain.ts): 200 m chunks on the heightfield's own
// 4 m grid (the same heights the bodies walk on, every edge shared with the next chunk: no cracks), a chunk that is
// level everywhere (the city, the flat places) one quad. Culled per chunk by the camera (and its far plane: Low and
// Medium see a few chunks at a time). The ground's material is the flat ground's: it paints by world x, z.

import { BufferAttribute, BufferGeometry, Group, type Material, Mesh } from "three";
import type { Terrain } from "./terrain";

/** Metres a chunk. */
const CHUNK = 200;

export function terrainGroup(T: Terrain, mat: Material, shadows: boolean): Group {
  const g = new Group();
  g.name = "terrain";
  const n = T.n;
  const per = Math.round(CHUNK / T.step);
  const chunks = Math.ceil((n - 1) / per);
  const H = T.half;
  const S = T.step;
  const h = T.h;
  const at = (q: number, r: number) => h[Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, q))];
  for (let cr = 0; cr < chunks; cr++) {
    for (let cq = 0; cq < chunks; cq++) {
      const q0 = cq * per;
      const r0 = cr * per;
      const q1 = Math.min(n - 1, q0 + per);
      const r1 = Math.min(n - 1, r0 + per);
      let flat = true;
      for (let r = r0; r <= r1 && flat; r++) for (let q = q0; q <= q1; q++) if (h[r * n + q] !== 0) { flat = false; break; }
      const geo = new BufferGeometry();
      if (flat) {
        const x0 = q0 * S - H;
        const x1 = q1 * S - H;
        const z0 = r0 * S - H;
        const z1 = r1 * S - H;
        geo.setAttribute("position", new BufferAttribute(new Float32Array([x0, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1]), 3));
        geo.setAttribute("normal", new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
        geo.setAttribute("uv", new BufferAttribute(new Float32Array([(x0 + H) / (2 * H), 1 - (z0 + H) / (2 * H), (x1 + H) / (2 * H), 1 - (z0 + H) / (2 * H), (x0 + H) / (2 * H), 1 - (z1 + H) / (2 * H), (x1 + H) / (2 * H), 1 - (z1 + H) / (2 * H)]), 2));
        geo.setIndex([0, 2, 1, 1, 2, 3]);
      } else {
        const w = q1 - q0 + 1;
        const d = r1 - r0 + 1;
        const pos = new Float32Array(w * d * 3);
        const nor = new Float32Array(w * d * 3);
        const uv = new Float32Array(w * d * 2);
        let k = 0;
        for (let r = r0; r <= r1; r++) {
          for (let q = q0; q <= q1; q++) {
            const x = q * S - H;
            const z = r * S - H;
            pos[k * 3] = x;
            pos[k * 3 + 1] = h[r * n + q];
            pos[k * 3 + 2] = z;
            // The normal from the neighbours either side (the same at a chunk's edge from both chunks).
            const sx = (at(q + 1, r) - at(q - 1, r)) / (2 * S);
            const sz = (at(q, r + 1) - at(q, r - 1)) / (2 * S);
            const l = Math.hypot(sx, 1, sz);
            nor[k * 3] = -sx / l;
            nor[k * 3 + 1] = 1 / l;
            nor[k * 3 + 2] = -sz / l;
            uv[k * 2] = (x + H) / (2 * H);
            uv[k * 2 + 1] = 1 - (z + H) / (2 * H);
            k++;
          }
        }
        const idx = new Uint16Array((w - 1) * (d - 1) * 6);
        let o = 0;
        for (let r = 0; r < d - 1; r++) {
          for (let q = 0; q < w - 1; q++) {
            const a = r * w + q;
            const b = a + 1;
            const c = a + w;
            const e = c + 1;
            // Split each square along the diagonal that follows the ground better.
            const ha = pos[a * 3 + 1];
            const hb = pos[b * 3 + 1];
            const hc = pos[c * 3 + 1];
            const he = pos[e * 3 + 1];
            if (Math.abs(ha - he) <= Math.abs(hb - hc)) {
              idx[o++] = a; idx[o++] = c; idx[o++] = e;
              idx[o++] = a; idx[o++] = e; idx[o++] = b;
            } else {
              idx[o++] = a; idx[o++] = c; idx[o++] = b;
              idx[o++] = b; idx[o++] = c; idx[o++] = e;
            }
          }
        }
        geo.setAttribute("position", new BufferAttribute(pos, 3));
        geo.setAttribute("normal", new BufferAttribute(nor, 3));
        geo.setAttribute("uv", new BufferAttribute(uv, 2));
        geo.setIndex(new BufferAttribute(idx, 1));
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const m = new Mesh(geo, mat);
      m.receiveShadow = shadows;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      g.add(m);
    }
  }
  return g;
}
