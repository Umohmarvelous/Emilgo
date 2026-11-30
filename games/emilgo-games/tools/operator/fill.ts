// Dev only: close a hole with a smooth patch instead of a flat fan. Rings of new vertices step in
// from the rim to a centre (about one rim edge apart, fewer per ring towards the middle), then the
// patch is faired: Kobbelt's umbrella-squared relaxation, rim and the surface round it held, so the
// patch carries on the curvature of the surface it closes (a fist's back, a forearm's wrap) and
// shades without the star a fan gives.
export interface Patch { tris: number[]; verts: number[][]; count: number }

/**
 * @param loop    the rim, in the order that makes (loop[i], loop[i+1], inner) face outwards
 * @param base    the index the first new vertex will have
 * @param arrays  position arrays (flat xyz) to fill; each gets its own faired positions, one topology
 * @param outside the rim vertices' neighbours on the surface (not on the patch)
 */
export function fillHole(loop: number[], base: number, arrays: ArrayLike<number>[], outside: (v: number) => number[]): Patch {
  const n = loop.length;
  const P0 = arrays[0];
  const at = (A: ArrayLike<number>, v: number) => [A[v * 3], A[v * 3 + 1], A[v * 3 + 2]];
  // arc-length parameter of each rim vertex, and the rim's size
  const u: number[] = [0];
  let per = 0;
  for (let i = 0; i < n; i++) {
    const a = at(P0, loop[i]), b = at(P0, loop[(i + 1) % n]);
    per += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (i < n - 1) u.push(per);
  }
  for (let i = 0; i < n; i++) u[i] /= per || 1;
  const edge = per / n, K = Math.max(1, Math.min(16, Math.round(per / (2 * Math.PI) / Math.max(edge, 1e-5))));
  // the rings: ring 0 the rim; ring r has fewer vertices, each at a rim parameter; ring K the centre
  const rings: { ids: number[]; par: number[] }[] = [{ ids: loop, par: u }];
  const newPar: [number, number][] = []; // [ring, parameter] of each new vertex
  for (let r = 1; r <= K; r++) {
    const m = r === K ? 1 : Math.max(3, Math.round((n * (K - r)) / K));
    const ids: number[] = [], par: number[] = [];
    for (let j = 0; j < m; j++) { ids.push(base + newPar.length); par.push(j / m); newPar.push([r, j / m]); }
    rings.push({ ids, par });
  }
  // stitch each pair of rings by walking both parameters together
  const tris: number[] = [];
  for (let r = 0; r < K; r++) {
    const A = rings[r], B = rings[r + 1], a = A.ids.length, b = B.ids.length;
    if (b === 1) { for (let i = 0; i < a; i++) tris.push(A.ids[i], A.ids[(i + 1) % a], B.ids[0]); continue; }
    let i = 0, j = 0;
    while (i < a || j < b) {
      const ua = i < a ? (i + 1 < a ? A.par[i + 1] : 1) : 2, ub = j < b ? (j + 1 < b ? B.par[j + 1] : 1) : 2;
      if (ua <= ub) { tris.push(A.ids[i % a], A.ids[(i + 1) % a], B.ids[j % b]); i++; }
      else { tris.push(A.ids[i % a], B.ids[(j + 1) % b], B.ids[j % b]); j++; }
    }
  }
  // neighbours over the patch
  const nb = new Map<number, Set<number>>();
  const link = (x: number, y: number) => { (nb.get(x) ?? nb.set(x, new Set()).get(x)!).add(y); (nb.get(y) ?? nb.set(y, new Set()).get(y)!).add(x); };
  for (let t = 0; t < tris.length; t += 3) { link(tris[t], tris[t + 1]); link(tris[t + 1], tris[t + 2]); link(tris[t + 2], tris[t]); }
  const rimNb = new Map<number, number[]>();
  for (const v of loop) rimNb.set(v, [...(nb.get(v) ?? []), ...outside(v).filter((x) => !nb.get(v)?.has(x))]);
  const verts: number[][] = [];
  for (const A of arrays) {
    // start: each new vertex on the straight line from its rim point to the centroid
    const c = [0, 0, 0];
    for (const v of loop) for (let k = 0; k < 3; k++) c[k] += A[v * 3 + k] / n;
    const rimAt = (t: number) => {
      let i = 0;
      while (i < n - 1 && u[i + 1] <= t) i++;
      const t0 = u[i], t1 = i + 1 < n ? u[i + 1] : 1, f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
      const a = at(A, loop[i]), b = at(A, loop[(i + 1) % n]);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    };
    const X = new Map<number, number[]>();
    newPar.forEach(([r, t], k) => { const q = rimAt(t), s = r / K; X.set(base + k, [q[0] + (c[0] - q[0]) * s, q[1] + (c[1] - q[1]) * s, q[2] + (c[2] - q[2]) * s]); });
    const pos = (v: number) => X.get(v) ?? at(A, v);
    const nbOf = (v: number) => rimNb.get(v) ?? [...(nb.get(v) ?? [])];
    const umb = (v: number) => { const ns = nbOf(v), p = pos(v), m = [0, 0, 0]; for (const w of ns) { const q = pos(w); for (let k = 0; k < 3; k++) m[k] += q[k] / ns.length; } return [m[0] - p[0], m[1] - p[1], m[2] - p[2]]; };
    const inner = [...X.keys()];
    for (let it = 0; it < 120; it++) {
      const U = new Map<number, number[]>();
      for (const v of [...inner, ...loop]) U.set(v, umb(v));
      for (const v of inner) {
        const ns = nbOf(v), Uv = U.get(v)!, m = [0, 0, 0];
        let nu = 1;
        for (const w of ns) { const Uw = U.get(w) ?? [0, 0, 0]; for (let k = 0; k < 3; k++) m[k] += Uw[k] / ns.length; nu += 1 / ns.length / nbOf(w).length; }
        const p = X.get(v)!;
        for (let k = 0; k < 3; k++) p[k] -= (0.8 / nu) * (m[k] - Uv[k]);
      }
    }
    verts.push(inner.flatMap((v) => X.get(v)!));
  }
  return { tris, verts, count: newPar.length };
}
