// Dev only: the body the sculpt never had. The generated archer is one shell: under her wrap skirt
// there are no hips, and her thighs end in open stumps where the skirt met them. Once the skirt
// hangs or swings, that void shows. This builds the hidden part as a game character would have it:
// hips and upper thighs (snug dark shorts), one smooth surface fitted to her own waist and thigh
// stumps, the thigh tubes running down inside the stumps so no seam shows.
// An implicit surface (a smooth union of an ellipsoid round the pelvis and a capsule down each
// thigh), polygonised by surface nets, then cut open at the top inside her waist.
type V = [number, number, number];

export interface UnderSpec {
  pelvis: V; radii: V; // the hips: an ellipsoid
  legs: { a: V; b: V; r: number }[]; // the thigh tubes: flat-ended at b (a hem), round at a
  topY: number; // cut open above this height (inside the waist)
  blend: number; // how softly the tubes join the hips (m)
}

const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

export function underbody(s: UnderSpec, cell: number): { P: Float32Array; I: Uint32Array } {
  const sdf = (x: number, y: number, z: number) => {
    // ellipsoid (a good-enough distance: scaled by the smallest radius)
    const ex = (x - s.pelvis[0]) / s.radii[0], ey = (y - s.pelvis[1]) / s.radii[1], ez = (z - s.pelvis[2]) / s.radii[2];
    let d = (Math.hypot(ex, ey, ez) - 1) * Math.min(...s.radii);
    for (const l of s.legs) {
      // a cylinder from a (extended up past it, into the hips) to a flat end at b
      const ab = [l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]], L = Math.hypot(ab[0], ab[1], ab[2]), u = [ab[0] / L, ab[1] / L, ab[2] / L];
      const ap = [x - l.a[0], y - l.a[1], z - l.a[2]], h = ap[0] * u[0] + ap[1] * u[1] + ap[2] * u[2];
      const rad = Math.hypot(ap[0] - u[0] * h, ap[1] - u[1] * h, ap[2] - u[2] * h);
      const dr = rad - l.r, dy = Math.abs(h - (L - 0.1) / 2) - (L + 0.1) / 2;
      const cyl = Math.min(Math.max(dr, dy), 0) + Math.hypot(Math.max(dr, 0), Math.max(dy, 0));
      d = smin(d, cyl, s.blend);
    }
    return d;
  };
  // the grid round it all
  const lo = [s.pelvis[0] - s.radii[0], s.pelvis[1] - s.radii[1], s.pelvis[2] - s.radii[2]], hi = [s.pelvis[0] + s.radii[0], s.pelvis[1] + s.radii[1], s.pelvis[2] + s.radii[2]];
  for (const l of s.legs) for (const p of [l.a, l.b]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - l.r); hi[k] = Math.max(hi[k], p[k] + l.r); }
  for (let k = 0; k < 3; k++) { lo[k] -= 3 * cell; hi[k] += 3 * cell; }
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1);
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const F = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) F[at(i, j, k)] = sdf(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  // a vertex in every cell the surface crosses, at the mean of its edges' crossings
  const vid = new Int32Array(n[0] * n[1] * n[2]).fill(-1), P: number[] = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = corners.map(([a, b, c]) => F[at(i + a, j + b, k + c)]);
    if (v.every((x) => x > 0) || v.every((x) => x <= 0)) continue;
    const m = [0, 0, 0];
    let c = 0;
    for (const [e0, e1] of edges) {
      if ((v[e0] > 0) === (v[e1] > 0)) continue;
      const t = v[e0] / (v[e0] - v[e1]);
      for (let q = 0; q < 3; q++) m[q] += corners[e0][q] + (corners[e1][q] - corners[e0][q]) * t;
      c++;
    }
    vid[at(i, j, k)] = P.length / 3;
    P.push(lo[0] + (i + m[0] / c) * cell, lo[1] + (j + m[1] / c) * cell, lo[2] + (k + m[2] / c) * cell);
  }
  // a quad for every grid edge the surface crosses (the four cells round it), facing outwards
  const I: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if ([a, b, c, d].some((x) => x < 0)) return;
    if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const f0 = F[at(i, j, k)] > 0;
    if (f0 !== F[at(i + 1, j, k)] > 0) quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], !f0);
    if (f0 !== F[at(i, j + 1, k)] > 0) quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], !f0);
    if (f0 !== F[at(i, j, k + 1)] > 0) quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], !f0);
  }
  // each triangle faces down the field's slope (outwards), whatever the quad's winding gave
  const g = (x: number, y: number, z: number): V => {
    const e = cell * 0.5;
    return [sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)];
  };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const G = g((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3);
    if (nx * G[0] + ny * G[1] + nz * G[2] < 0) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
  }
  // open at the top: faces wholly above the cut go, then the vertices nothing uses
  const keep: number[] = [];
  for (let t = 0; t < I.length; t += 3) if (![I[t], I[t + 1], I[t + 2]].every((v) => P[v * 3 + 1] > s.topY)) keep.push(I[t], I[t + 1], I[t + 2]);
  const remap = new Int32Array(P.length / 3).fill(-1), P2: number[] = [];
  for (const v of keep) if (remap[v] < 0) { remap[v] = P2.length / 3; P2.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
  return { P: Float32Array.from(P2), I: Uint32Array.from(keep.map((v) => remap[v])) };
}
