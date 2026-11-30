// Dev only: split the sculpt into its parts (skin, hair, beads, scarf, belt, skirt…) from a few seed
// points per part — a crease-aware geodesic watershed. Every vertex takes the label of the seed it
// is "closest" to, walking over the surface, where walking across a crease (a hem, a fold, the line
// where a bead strand lies on the scarf) costs far more than walking over smooth surface. So the
// borders between parts snap to the creases the sculptor made.
//   tools/operator/archer-parts.json: { labels: string[], seeds: [label, view, u, v][] } where a seed
//   is the surface first hit looking straight in from `view` (front|back|side|rside|top) at (u, v)
//   in that view's measuring-sheet axes (dev/operator/fit.html).
import { DoubleSide, Ray, Vector3 } from "three";
import { bvhOf, vertexNormals } from "./mesh";

export interface Parts { labels: string[]; seeds: [string, string, number, number][] }

const ray = (view: string, u: number, v: number): Ray => {
  if (view === "front") return new Ray(new Vector3(u, v, 3), new Vector3(0, 0, -1));
  if (view === "back") return new Ray(new Vector3(-u, v, -3), new Vector3(0, 0, 1));
  if (view === "side") return new Ray(new Vector3(3, v, -u), new Vector3(-1, 0, 0));
  if (view === "rside") return new Ray(new Vector3(-3, v, u), new Vector3(1, 0, 0));
  if (view === "top") return new Ray(new Vector3(u, 3, -v), new Vector3(0, -1, 0));
  throw new Error(`view ${view}`);
};

export function segment(P: Float32Array, I: Uint32Array, parts: Parts, crease = Number(process.env.CREASE ?? 12)): Uint8Array {
  const NV = P.length / 3, N = vertexNormals(P, I), bvh = bvhOf(P, I);
  // edges with the bend across them
  const edge = new Map<number, number[]>();
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k], b = I[t + ((k + 1) % 3)], c = I[t + ((k + 2) % 3)];
    const key = a < b ? a * NV + b : b * NV + a;
    const e = edge.get(key);
    if (e) e.push(c); else edge.set(key, [c]);
  }
  const fn = (a: number, b: number, c: number) => {
    const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  const off = new Uint32Array(NV + 1);
  for (const key of edge.keys()) { off[Math.floor(key / NV) + 1]++; off[(key % NV) + 1]++; }
  for (let i = 0; i < NV; i++) off[i + 1] += off[i];
  const fill = off.slice(0, NV), to = new Uint32Array(off[NV]), cost = new Float32Array(off[NV]);
  for (const [key, opp] of edge) {
    const a = Math.floor(key / NV), b = key % NV;
    const L = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    let bend = 0;
    if (opp.length === 2) {
      const n1 = fn(a, b, opp[0]), n2 = fn(b, a, opp[1]);
      const ang = Math.acos(Math.max(-1, Math.min(1, n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2])));
      const d = opp[1];
      const concave = n1[0] * (P[d * 3] - P[a * 3]) + n1[1] * (P[d * 3 + 1] - P[a * 3 + 1]) + n1[2] * (P[d * 3 + 2] - P[a * 3 + 2]) > 0;
      bend = ang * (concave ? 1 : 0.35);
    } else bend = 1; // the rim of a hole
    const c = L * (1 + crease * bend * bend * 10);
    to[fill[a]] = b; cost[fill[a]++] = c;
    to[fill[b]] = a; cost[fill[b]++] = c;
  }
  // seeds: the surface hit looking in from their view
  const label = new Uint8Array(NV).fill(255), dist = new Float64Array(NV).fill(Infinity), done = new Uint8Array(NV);
  // a binary heap on typed arrays (distance, vertex), grown as needed
  let hd = new Float64Array(1 << 20), hv = new Uint32Array(1 << 20), hn = 0;
  const push = (d: number, v: number) => {
    if (hn === hd.length) { const d2 = new Float64Array(hn * 2), v2 = new Uint32Array(hn * 2); d2.set(hd); v2.set(hv); hd = d2; hv = v2; }
    let k = hn++;
    while (k > 0) { const p = (k - 1) >> 1; if (hd[p] <= d) break; hd[k] = hd[p]; hv[k] = hv[p]; k = p; }
    hd[k] = d; hv[k] = v;
  };
  const pop = (): [number, number] => {
    const d = hd[0], v = hv[0], ld = hd[--hn], lv = hv[hn];
    let k = 0;
    for (;;) {
      const l = 2 * k + 1, r = l + 1;
      let m = -1, md = ld;
      if (l < hn && hd[l] < md) { m = l; md = hd[l]; }
      if (r < hn && hd[r] < md) { m = r; md = hd[r]; }
      if (m < 0) break;
      hd[k] = hd[m]; hv[k] = hv[m]; k = m;
    }
    hd[k] = ld; hv[k] = lv;
    return [d, v];
  };
  let missed = 0;
  for (const [lab, view, u, v] of parts.seeds) {
    const li = parts.labels.indexOf(lab);
    if (li < 0) throw new Error(`label ${lab}`);
    const hit = bvh.raycastFirst(ray(view, u, v), DoubleSide);
    if (!hit) { missed++; console.log(`seed ${lab} ${view} ${u},${v}: no surface`); continue; }
    const f = hit.faceIndex!, c = [I[f * 3], I[f * 3 + 1], I[f * 3 + 2]];
    let best = c[0], bd = Infinity;
    for (const x of c) { const d = hit.point.distanceTo(new Vector3(P[x * 3], P[x * 3 + 1], P[x * 3 + 2])); if (d < bd) { bd = d; best = x; } }
    if (dist[best] > 0) { dist[best] = 0; label[best] = li; push(0, best); }
  }
  let pops = 0;
  while (hn) {
    const [d, v] = pop();
    if (done[v] || d > dist[v]) continue;
    done[v] = 1;
    pops++;
    for (let k = off[v]; k < off[v + 1]; k++) {
      const w = to[k], nd = d + cost[k];
      if (!done[w] && nd < dist[w]) { dist[w] = nd; label[w] = label[v]; push(nd, w); }
    }
  }
  void N;
  const count = parts.labels.map((_, li) => label.reduce((a, x) => a + (x === li ? 1 : 0), 0));
  console.log(`segment: ${parts.seeds.length - missed} seeds; ` + parts.labels.map((l, i) => `${l} ${count[i]}`).join(", ") + `; unreached ${label.reduce((a, x) => a + (x === 255 ? 1 : 0), 0)}`);
  return label;
}
