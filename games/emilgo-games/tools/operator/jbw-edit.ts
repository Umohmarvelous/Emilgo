// Dev only: the owner's 1 Dec edits to the warrior's sculpt, run inside the bake (tools/operator/jbw.ts)
// on her welded mesh (ground frame) after the weight fixes:
//   1. shaved head: the locs are gone, and the cranium above a hairline (with 6–9 mm round all of it, so
//      no slivers stay) is rebuilt as a dome on an ellipsoid fitted to her clean skull skin, relaxed
//      and blended into the skin at the seam. The sculpt is one shell, so the spots where the locs
//      touched her neck, necklace and back are patched: rings to the middle on a quadric of the skin
//      round each, relaxed;
//   2. lap-length skirt: the drape is her outer surface over the thighs (no trousers under it), so it
//      is not cut: below a wavy hem it is pulled in onto the trouser line, painted as the trousers and
//      weighted to its own leg. A short lip at the hem keeps the indigo. The trousers below the hip
//      (which now show) get the same per-leg weights: the rigger's stretched into fans between the knees;
//   3. wrist wraps: the wrist bangles are gone; each wrist gets a strip of cloth wound round it, a tube
//      fitted to her forearm with a step at every turn, weighted from the skin under it.
import { writeFileSync } from "node:fs";
import { Matrix4, Vector3 } from "three";

export interface Body { P: Float32Array; N: Float32Array; J: Uint16Array; W: Float32Array; lab: Uint8Array; I: Uint32Array }
type V3 = [number, number, number];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** a growable copy of the body, so the edits can add vertices */
class Grow {
  P: number[]; N: number[]; J: number[]; W: number[]; lab: number[];
  constructor(b: Body) { this.P = Array.from(b.P); this.N = Array.from(b.N); this.J = Array.from(b.J); this.W = Array.from(b.W); this.lab = Array.from(b.lab); }
  get n() { return this.lab.length; }
  p(i: number): V3 { return [this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]]; }
  add(p: V3, w: Map<number, number>, lab: number): number { this.P.push(...p); this.N.push(0, 1, 0); this.lab.push(lab); this.setW(this.n - 1, w); return this.n - 1; }
  w(i: number, f = 1, into = new Map<number, number>()) { for (let k = 0; k < 4; k++) { const x = this.W[i * 4 + k]; if (x > 0) into.set(this.J[i * 4 + k], (into.get(this.J[i * 4 + k]) ?? 0) + x * f); } return into; }
  setW(i: number, m: Map<number, number>) {
    const top = [...m].filter(([, w]) => w > 1e-5).sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, [, w]) => a + w, 0) || 1;
    for (let k = 0; k < 4; k++) { this.J[i * 4 + k] = top[k]?.[0] ?? 0; this.W[i * 4 + k] = top[k] ? top[k][1] / s : 0; }
  }
}

/** nearest-vertex lookups over a subset */
class Grid {
  cells = new Map<string, number[]>();
  constructor(private g: Grow, ids: number[], private h = 0.02) { for (const i of ids) { const k = this.key(g.p(i)); (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(i); } }
  key(p: V3) { return `${Math.floor(p[0] / this.h)},${Math.floor(p[1] / this.h)},${Math.floor(p[2] / this.h)}`; }
  nearest(p: V3, maxR = 6): number {
    const c = p.map((x) => Math.floor(x / this.h));
    let best = -1, bd = Infinity;
    for (let r = 0; r <= maxR; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let d = -r; d <= r; d++) {
        if (Math.max(Math.abs(a), Math.abs(b), Math.abs(d)) !== r) continue;
        for (const i of this.cells.get(`${c[0] + a},${c[1] + b},${c[2] + d}`) ?? []) {
          const q = this.g.p(i), dd = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
          if (dd < bd) { bd = dd; best = i; }
        }
      }
      if (best >= 0 && Math.sqrt(bd) < r * this.h) break;
    }
    return best;
  }
  within(p: V3, rad: number): number[] {
    const out: number[] = [], c = p.map((x) => Math.floor(x / this.h)), R = Math.ceil(rad / this.h);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let d = -R; d <= R; d++)
      for (const i of this.cells.get(`${c[0] + a},${c[1] + b},${c[2] + d}`) ?? []) { const q = this.g.p(i); if ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < rad * rad) out.push(i); }
    return out;
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const madd = (a: V3, b: V3, s: number): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
function solve(A: number[][], b: number[]): number[] { // Gaussian elimination, small dense
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / (M[c][c] || 1e-12); for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}

export function editJbw(b: Body, o: { labels: string[]; joints: string[]; ibm: number[]; skull?: { c: V3; r: V3 } }): Body {
  const g = new Grow(b);
  const L = (n: string) => { const i = o.labels.indexOf(n); if (i < 0) throw new Error(n); return i; };
  if (!o.labels.includes("wrap")) o.labels.push("wrap");
  const SKIN = L("skin"), LOCS = L("locs"), BANGLE = L("bangle"), DRAPE = L("drape"), TROUSERS = L("trousers"), TAIL = L("tail"), WRAP = L("wrap");
  const jp = (name: string): V3 => { // a joint's rest position, ground frame
    const j = o.joints.indexOf(name); if (j < 0) throw new Error(name);
    const v = new Vector3().applyMatrix4(new Matrix4().fromArray(o.ibm, j * 16).invert());
    return [v.x, v.y + 0.95, v.z];
  };
  const NV0 = g.n, touched = new Set<number>();

  // ---- 2. the skirt to the lap
  {
    const cx = -0.004, cz = 0.067;
    const legs = (["l", "r"] as const).map((s) => ({ s, a: jp(`thigh_${s}`), b: jp(`calf_${s}`) }));
    const axisAt = (leg: (typeof legs)[number], y: number): V3 => { const t = (y - leg.a[1]) / (leg.b[1] - leg.a[1]); return [leg.a[0] + (leg.b[0] - leg.a[0]) * t, y, leg.a[2] + (leg.b[2] - leg.a[2]) * t]; };
    const legOf = (p: V3) => { const d = legs.map((l) => { const a = axisAt(l, p[1]); return (p[0] - a[0]) ** 2 + (p[2] - a[2]) ** 2; }); return d[0] < d[1] ? 0 : 1; };
    // the trouser line: per leg, height (1 cm) and angle (24), the median radius of the trousers
    const Y0 = 0.3, NYB = 70, NA = 24, prof = legs.map(() => Array.from({ length: NYB }, () => Array.from({ length: NA }, () => [] as number[])));
    const polar = (leg: (typeof legs)[number], p: V3) => { const a = axisAt(leg, p[1]); const dx = p[0] - a[0], dz = p[2] - a[2]; return { r: Math.hypot(dx, dz), th: Math.atan2(dz, dx), a, dx, dz }; };
    const abin = (th: number) => ((Math.round((th / (2 * Math.PI)) * NA) % NA) + NA) % NA;
    const trouserIds: number[] = [];
    for (let v = 0; v < NV0; v++) {
      if (g.lab[v] !== TROUSERS) continue;
      trouserIds.push(v);
      const p = g.p(v), li = legOf(p), yb = Math.round((p[1] - Y0) / 0.01);
      if (yb < 0 || yb >= NYB) continue;
      const pl = polar(legs[li], p);
      if (pl.r < 0.2) prof[li][yb][abin(pl.th)].push(pl.r);
    }
    const R = prof.map((tab) => tab.map((row) => row.map((rs) => (rs.length >= 3 ? rs.sort((x, y) => x - y)[rs.length >> 1] : NaN))));
    for (const tab of R) for (let a = 0; a < NA; a++) { // fill gaps from the nearest height with data (below first)
      for (let y = 0; y < NYB; y++) if (Number.isNaN(tab[y][a])) {
        for (let d = 1; d < NYB; d++) { const lo = tab[y - d]?.[a], hi = tab[y + d]?.[a]; if (lo !== undefined && !Number.isNaN(lo)) { tab[y][a] = lo; break; } if (hi !== undefined && !Number.isNaN(hi)) { tab[y][a] = hi; break; } }
      }
    }
    const pelvisJ = o.joints.indexOf("pelvis");
    // a leg's share: the thigh, handing over to the calf across the knee (±kw); near the middle the two
    // legs cross over smoothly (±8 cm) and the pelvis takes the very middle, so a stride spreads the
    // cloth between her legs instead of tearing it along one line
    const legShare = (p: V3, amount: number, kw: number, m: Map<number, number>) => {
      const add = (j: number, x: number) => m.set(j, (m.get(j) ?? 0) + x);
      const d = p[0] - cx, f = 1 - smooth(0.0, 0.05, Math.abs(d)), sl = smooth(-0.08, 0.08, d);
      add(pelvisJ, amount * f);
      legs.forEach((l, li) => {
        const share = amount * (1 - f) * (li === 0 ? sl : 1 - sl), sc = smooth(l.b[1] + kw, l.b[1] - kw, p[1]);
        add(o.joints.indexOf(`thigh_${l.s}`), share * (1 - sc));
        add(o.joints.indexOf(`calf_${l.s}`), share * sc);
      });
    };
    const hem = (p: V3) => { const th = Math.atan2(p[2] - cz, p[0] - cx); return 0.795 + 0.01 * Math.sin(3 * th + 0.4) + 0.006 * Math.sin(7 * th + 1.3); };
    let nIn = 0;
    for (let v = 0; v < NV0; v++) {
      if (g.lab[v] !== DRAPE) continue;
      const p = g.p(v), t = smooth(0, 0.035, hem(p) - p[1]);
      if (t <= 0) continue;
      const li = legOf(p), pl = polar(legs[li], p), yb = Math.min(NYB - 1, Math.max(0, Math.round((p[1] - Y0) / 0.01)));
      // the profile, interpolated across angle
      const fa = ((pl.th / (2 * Math.PI)) * NA + NA) % NA, a0 = Math.floor(fa) % NA, a1 = (a0 + 1) % NA, fr = fa - Math.floor(fa);
      const rt = (R[li][yb][a0] * (1 - fr) + R[li][yb][a1] * fr) - 0.006;
      const rn = Math.min(pl.r, rt);
      const q: V3 = [pl.a[0] + (pl.dx / (pl.r || 1)) * rn, p[1], pl.a[2] + (pl.dz / (pl.r || 1)) * rn];
      const np: V3 = [p[0] + (q[0] - p[0]) * t, p[1], p[2] + (q[2] - p[2]) * t];
      g.P.splice(v * 3, 3, ...np);
      // weights: her legs'
      const m = g.w(v, 1 - t);
      legShare(np, t, 0.05, m);
      g.setW(v, m);
      if (t > 0.5) g.lab[v] = TROUSERS;
      touched.add(v); nIn++;
    }
    console.log(`skirt: ${nIn} drape vertices below the hem pulled onto the trouser line`);
    // the trousers below the hip, which the shorter skirt now shows: the rigger's weights stretched them
    // into fans between the knees; now each follows its own leg (thigh to calf across the knee, the
    // crotch on the pelvis), blending into the rigger's own at the hip
    let nT = 0;
    for (let v = 0; v < NV0; v++) {
      if ((g.lab[v] !== TROUSERS && g.lab[v] !== TAIL) || touched.has(v)) continue;
      const p = g.p(v), u = smooth(0.78, 0.68, p[1]);
      if (u <= 0) continue;
      const m = g.w(v, 1 - u);
      legShare(p, u, 0.08, m);
      g.setW(v, m); nT++;
    }
    console.log(`trousers (and the cord fused to them): ${nT} re-weighted to their own leg`);
  }

  // ---- the skull: an ellipsoid (symmetric in x) fitted to the clean skin of her cranium
  const skull = (() => {
    const pts: V3[] = [];
    for (let v = 0; v < NV0; v++) {
      if (g.lab[v] !== SKIN) continue;
      const [x, y, z] = g.p(v);
      if (y < 1.66 || Math.hypot(x, z - 0.03) > 0.13) continue;
      if (Math.abs(x) > 0.062 && y < 1.79) continue; // ears
      if (z > 0.08 && y < 1.79) continue; // face
      pts.push([x, y, z], [-x, y, z]);
    }
    let use = pts, q = [0, 0, 0, 0, 0];
    const geo = (q: number[]) => {
      const A = q[0], B = q[1], C = q[2], cy = -q[3] / (2 * B), cz = -q[4] / (2 * C), k = 1 + B * cy * cy + C * cz * cz;
      return { c: [0, cy, cz] as V3, r: [Math.sqrt(k / A), Math.sqrt(k / B), Math.sqrt(k / C)] as V3 };
    };
    for (let it = 0; it < 4; it++) {
      const M = Array.from({ length: 5 }, () => new Array(5).fill(0)), rhs = new Array(5).fill(0);
      for (const [x, y, z] of use) { const f = [x * x, y * y, z * z, y, z]; for (let r = 0; r < 5; r++) { rhs[r] += f[r]; for (let s = 0; s < 5; s++) M[r][s] += f[r] * f[s]; } }
      q = solve(M, rhs);
      const { c, r } = geo(q);
      const dist = (p: V3) => { const u = [(p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]], l = Math.hypot(...u); return (l - 1) * Math.min(...r); };
      use = pts.filter((p) => Math.abs(dist(p)) < (it < 2 ? 0.008 : 0.004));
    }
    const s = geo(q);
    o.skull = s;
    console.log(`skull: centre ${s.c.map((x) => x.toFixed(3))}, radii ${s.r.map((x) => x.toFixed(3))} from ${use.length} of ${pts.length} points`);
    return s;
  })();
  // the hairline: everything of the head above it is rebuilt on the skull (front 1.785, over the ears
  // 1.7775, the nape 1.66)
  const hairline = (x: number, z: number) => { const f = Math.atan2(x, z - skull.c[2]); return 1.75 + 0.0625 * Math.cos(f) - 0.0275 * Math.cos(2 * f); };
  // her ears (kept out of every cut and smoothing): out from the head, level with the eyes
  const isEar = (p: V3) => Math.abs(p[0]) > 0.066 && p[1] > 1.64 && p[1] < 1.78 && p[2] > -0.015 && p[2] < 0.095;
  const cranium = (v: number) => { const [x, y, z] = g.p(v); return y > 1.6 && Math.hypot(x, z - skull.c[2]) < 0.14 && y > hairline(x, z) && g.lab[v] !== 3 /* earring */; };

  // ---- delete the locs, the cranium and the wrist bangles; and 6 mm round what the locs and the
  // cranium leave, so no slivers of the old hairline or loc tips stay standing
  const gone = new Uint8Array(NV0), seeds: number[] = [];
  for (let v = 0; v < NV0; v++) if (g.lab[v] === LOCS || cranium(v)) { gone[v] = 1; seeds.push(v); }
  {
    const near = new Grid(g, seeds, 0.01);
    let n = 0;
    for (let v = 0; v < NV0; v++) {
      if (gone[v] || g.lab[v] === 3 /* earring */) continue;
      const p = g.p(v);
      if (p[1] < 1.4 || isEar(p)) continue;
      if (near.within(p, 0.009).length) { gone[v] = 1; n++; }
    }
    console.log(`cut widened by ${n} vertices round the locs and the cranium`);
  }
  const keepTri: number[] = [];
  for (let t = 0; t < b.I.length; t += 3) {
    const vs = [b.I[t], b.I[t + 1], b.I[t + 2]];
    if (vs.some((v) => gone[v])) continue;
    if (vs.some((v) => g.lab[v] === BANGLE && g.P[v * 3 + 1] < 1.08)) continue;
    keepTri.push(...vs);
  }
  {
    // islands the cut left (bits of skin between the locs): any small piece of the upper body goes
    const par = new Int32Array(NV0).map((_, i) => i);
    const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < keepTri.length; t += 3) { const a = find(keepTri[t]), c = find(keepTri[t + 1]), d = find(keepTri[t + 2]); par[c] = a; par[find(d)] = a; }
    const size = new Map<number, number>();
    for (let t = 0; t < keepTri.length; t += 3) { const r = find(keepTri[t]); size.set(r, (size.get(r) ?? 0) + 1); }
    let dropped = 0;
    const kt = keepTri.splice(0);
    for (let t = 0; t < kt.length; t += 3) {
      const r = find(kt[t]), y = g.P[kt[t] * 3 + 1];
      if ((size.get(r) ?? 0) < 400 && y > 1.4 && g.lab[kt[t]] !== 17 /* armbead */ && g.lab[kt[t]] !== 3) { dropped++; continue; }
      keepTri.push(kt[t], kt[t + 1], kt[t + 2]);
    }
    console.log(`islands dropped: ${dropped} triangles`);
  }
  const cutAway: number[] = [];
  for (let v = 0; v < NV0; v++) { const [x, y, z] = g.p(v); if (gone[v] && y > 1.62 && Math.hypot(x, z - skull.c[2]) < 0.14) cutAway.push(v); }
  // where the sculpt fused her hands to her hips (the right hand rests on the skirt): the triangles that
  // join a forearm or hand to the hips or the skirt would stretch from hip to hand once she moves
  {
    const isJ = (re: RegExp) => new Set(o.joints.map((n, i) => (re.test(n) ? i : -1)).filter((i) => i >= 0));
    const handJ = isJ(/^(lowerarm|hand)_/), hipJ = isJ(/^(pelvis|thigh_|spine_01)/);
    const share = (v: number, set: Set<number>) => { let w = 0; for (let k = 0; k < 4; k++) if (set.has(g.J[v * 4 + k])) w += g.W[v * 4 + k]; return w; };
    const kt = keepTri.splice(0);
    let cut = 0;
    for (let t = 0; t < kt.length; t += 3) {
      const vs = [kt[t], kt[t + 1], kt[t + 2]];
      if (vs.some((v) => share(v, handJ) > 0.5) && vs.some((v) => share(v, hipJ) > 0.5)) { cut++; continue; }
      keepTri.push(...vs);
    }
    console.log(`hands parted from the hips: ${cut} triangles`);
  }
  const removedBangle = new Set<number>();
  for (let v = 0; v < NV0; v++) if (g.lab[v] === BANGLE && g.P[v * 3 + 1] < 1.08) removedBangle.add(v);

  // ---- 1. patch the holes (not the wrists: the wraps cover those)
  {
    const und = new Map<string, number>();
    for (let t = 0; t < b.I.length; t += 3) for (let k = 0; k < 3; k++) { const a = b.I[t + k], c = b.I[t + (k + 1) % 3]; const key = a < c ? `${a},${c}` : `${c},${a}`; und.set(key, (und.get(key) ?? 0) + 1); }
    const dirEdge = new Set<string>(), und1 = new Map<string, number>();
    for (let t = 0; t < keepTri.length; t += 3) for (let k = 0; k < 3; k++) { const a = keepTri[t + k], c = keepTri[t + (k + 1) % 3]; dirEdge.add(`${a}>${c}`); const key = a < c ? `${a},${c}` : `${c},${a}`; und1.set(key, (und1.get(key) ?? 0) + 1); }
    // the holes' rims, walked the patch's way round (a pinched rim splits into simple cycles)
    const out = new Map<number, number[]>();
    for (const [key, c] of und1) {
      if (c !== 1 || und.get(key) === 1) continue;
      const [a, d] = key.split(",").map(Number);
      const [from, to] = dirEdge.has(`${a}>${d}`) ? [d, a] : [a, d];
      (out.get(from) ?? out.set(from, []).get(from)!).push(to);
    }
    const cycles: number[][] = [];
    for (const st of out.keys()) {
      const path = [st], pos = new Map([[st, 0]]);
      let v = st;
      for (;;) {
        const nx = out.get(v);
        if (!nx?.length) break;
        const w = nx.pop()!;
        const at = pos.get(w);
        if (at !== undefined) {
          const cyc = path.slice(at);
          if (cyc.length >= 3) cycles.push(cyc);
          for (const x of cyc.slice(1)) pos.delete(x);
          path.length = at + 1; v = w;
          continue;
        }
        pos.set(w, path.length); path.push(w); v = w;
      }
    }
    const skinIds: number[] = [];
    const used = new Set<number>(); for (const v of keepTri) used.add(v);
    for (const v of used) if (g.lab[v] === SKIN) skinIds.push(v);
    const skinGrid = new Grid(g, skinIds);
    const headJ = o.joints.indexOf("head");
    let nPatch = 0;
    for (const loop of cycles) {
      const c: V3 = [0, 0, 0];
      for (const i of loop) { const p = g.p(i); c[0] += p[0] / loop.length; c[1] += p[1] / loop.length; c[2] += p[2] / loop.length; }
      if (Math.abs(c[0]) > 0.18 && c[1] < 1.1) continue; // a wrist: the wrap covers it
      if (loop.length < 3) continue;
      const labs = new Map<number, number>(); for (const i of loop) labs.set(g.lab[i], (labs.get(g.lab[i]) ?? 0) + 1);
      const plab = [...labs].sort((x, y) => y[1] - x[1])[0][0];
      const lw = loop.map((i) => g.w(i)), all = new Map<number, number>();
      for (const m of lw) for (const [j, x] of m) all.set(j, (all.get(j) ?? 0) + x);
      // the outward normal from her normals round the hole
      let n: V3 = [0, 0, 0];
      for (const i of loop) n = madd(n, [g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]], 1);
      n = norm(n);
      let ringOf: (i: number, t: number) => V3, K: number, centre: V3;
      let spot: { c: V3; e1: V3; e2: V3; n: V3; H: (u: number, w: number) => number; uvh: (p: V3) => number[] } | null = null;
      const isSkull = c[1] > 1.68 && Math.hypot(c[0], c[2] - skull.c[2]) < 0.1 && loop.length > 100;
      if (isSkull) {
        // the dome: each rim point slides over the skull to the top of the cap
        const { c: sc, r } = skull;
        const toU = (p: V3): V3 => [(p[0] - sc[0]) / r[0], (p[1] - sc[1]) / r[1], (p[2] - sc[2]) / r[2]];
        const du = loop.map((i) => norm(toU(g.p(i)))), res = loop.map((i) => Math.hypot(...toU(g.p(i))) - 1);
        // the pole: towards the middle of what was cut away (the rim alone points at the face)
        let pole: V3 = [0, 0, 0];
        for (const v of cutAway) pole = madd(pole, norm(toU(g.p(v))), 1);
        pole = norm(pole);
        const slerp = (a: V3, b2: V3, t: number): V3 => { const om = Math.acos(Math.min(1, Math.max(-1, dot(a, b2)))); if (om < 1e-5) return a; const s0 = Math.sin((1 - t) * om) / Math.sin(om), s1 = Math.sin(t * om) / Math.sin(om); return norm([a[0] * s0 + b2[0] * s1, a[1] * s0 + b2[1] * s1, a[2] * s0 + b2[2] * s1]); };
        const maxAng = Math.max(...du.map((d) => Math.acos(Math.min(1, dot(d, pole)))));
        K = Math.min(40, Math.max(4, Math.ceil((maxAng * 0.1) / 0.005)));
        ringOf = (i, t) => { const d = slerp(du[i], pole, t), s = 1 + res[i] * (1 - t) ** 2; return [sc[0] + d[0] * r[0] * s, sc[1] + d[1] * r[1] * s, sc[2] + d[2] * r[2] * s]; };
        centre = [sc[0] + pole[0] * r[0], sc[1] + pole[1] * r[1], sc[2] + pole[2] * r[2]];
      } else {
        // a spot: rings shrinking to the middle, on a quadric fitted to the skin round it
        const e1 = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), e2 = cross(n, e1);
        const uvh = (p: V3) => { const d = sub(p, c); return [dot(d, e1), dot(d, e2), dot(d, n)]; };
        const fit = new Set<number>();
        for (const i of loop) for (const k of skinGrid.within(g.p(i), 0.025)) fit.add(k);
        const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), rhs = new Array(6).fill(0);
        const inLoop = new Set(loop);
        for (const i of [...fit, ...loop]) {
          const [u, w, h] = uvh(g.p(i)), f = [1, u, w, u * u, u * w, w * w], wt = inLoop.has(i) ? 3 : 1;
          for (let r = 0; r < 6; r++) { rhs[r] += wt * f[r] * h; for (let s = 0; s < 6; s++) A[r][s] += wt * f[r] * f[s]; }
        }
        const q = solve(A, rhs), H = (u: number, w: number) => q[0] + q[1] * u + q[2] * w + q[3] * u * u + q[4] * u * w + q[5] * w * w;
        const L2 = loop.map((i) => uvh(g.p(i)));
        const rmax = Math.max(...L2.map(([u, w]) => Math.hypot(u, w)));
        K = Math.min(30, Math.max(2, Math.ceil(rmax / 0.005)));
        ringOf = (i, t) => { const [u, w, h] = L2[i], s = 1 - t, uu = u * s, ww = w * s; return madd(madd(madd(c, e1, uu), e2, ww), n, H(uu, ww) + (h - H(u, w)) * s); };
        centre = madd(c, n, H(0, 0));
        spot = { c, e1, e2, n, H, uvh };
      }
      const wAt = (i: number, t: number) => {
        if (!isSkull) return lw[i];
        const f = smooth(0, 0.35, t), m = new Map<number, number>();
        for (const [j, x] of lw[i]) m.set(j, x * (1 - f));
        m.set(headJ, (m.get(headJ) ?? 0) + f);
        return m;
      };
      let prev = loop;
      const triStart = keepTri.length, patchIds: number[] = [];
      for (let k = 1; k <= K; k++) {
        const t = k / K;
        const ring = k === K ? [g.add(centre, isSkull ? new Map([[headJ, 1]]) : all, plab)] : loop.map((_, i) => g.add(ringOf(i, t), wAt(i, t), plab));
        for (let i = 0; i < loop.length; i++) {
          const i1 = (i + 1) % loop.length;
          if (ring.length === 1) keepTri.push(prev[i], prev[i1], ring[0]);
          else keepTri.push(prev[i], prev[i1], ring[i1], prev[i], ring[i1], ring[i]);
        }
        for (const r of ring) { touched.add(r); patchIds.push(r); }
        prev = ring;
      }
      if (isSkull) {
        // relax the dome: each inside vertex to the middle of its neighbours, then back onto the skull
        // scaled by (1 + ρ), ρ the rim's offset from the skull spread smoothly inward. Unfolds the
        // zigzags of the old hairline.
        const { c: sc, r } = skull;
        const nb = new Map<number, Set<number>>();
        for (let t = triStart; t < keepTri.length; t += 3) for (let k = 0; k < 3; k++) {
          const a = keepTri[t + k], d = keepTri[t + (k + 1) % 3];
          (nb.get(a) ?? nb.set(a, new Set()).get(a)!).add(d); (nb.get(d) ?? nb.set(d, new Set()).get(d)!).add(a);
        }
        const rho = new Map<number, number>();
        loop.forEach((i) => { const p = g.p(i); rho.set(i, Math.hypot((p[0] - sc[0]) / r[0], (p[1] - sc[1]) / r[1], (p[2] - sc[2]) / r[2]) - 1); });
        for (const v of patchIds) rho.set(v, 0);
        for (let it = 0; it < 300; it++) {
          for (const v of patchIds) {
            const ns = nb.get(v)!; let x = 0, y = 0, z = 0, rr = 0;
            for (const w of ns) { x += g.P[w * 3]; y += g.P[w * 3 + 1]; z += g.P[w * 3 + 2]; rr += rho.get(w)!; }
            x /= ns.size; y /= ns.size; z /= ns.size; rr /= ns.size;
            const d = norm([(x - sc[0]) / r[0], (y - sc[1]) / r[1], (z - sc[2]) / r[2]]), sf = 1 + rr;
            g.P[v * 3] = sc[0] + d[0] * r[0] * sf; g.P[v * 3 + 1] = sc[1] + d[1] * r[1] * sf; g.P[v * 3 + 2] = sc[2] + d[2] * r[2] * sf;
            rho.set(v, rr);
          }
        }
        let outw = 0, inw = 0;
        for (let t = triStart; t < keepTri.length; t += 3) {
          const a0 = g.p(keepTri[t]), fn = cross(sub(g.p(keepTri[t + 1]), a0), sub(g.p(keepTri[t + 2]), a0));
          if (dot(fn, sub(a0, sc)) > 0) outw++; else inw++;
        }
        console.log(`skull dome: ${outw} triangles face out, ${inw} in`);
      }
      if (spot) {
        // relax the spot in its own (u, w, ρ): ρ the rim's height off the quadric, spread smoothly in
        const S = spot, nb = new Map<number, Set<number>>();
        for (let t = triStart; t < keepTri.length; t += 3) for (let k = 0; k < 3; k++) {
          const a = keepTri[t + k], d = keepTri[t + (k + 1) % 3];
          (nb.get(a) ?? nb.set(a, new Set()).get(a)!).add(d); (nb.get(d) ?? nb.set(d, new Set()).get(d)!).add(a);
        }
        const st = new Map<number, number[]>();
        for (const i of loop) { const [u, w, h] = S.uvh(g.p(i)); st.set(i, [u, w, h - S.H(u, w)]); }
        for (const v of patchIds) { const [u, w, h] = S.uvh(g.p(v)); st.set(v, [u, w, h - S.H(u, w)]); }
        for (let it = 0; it < 200; it++) for (const v of patchIds) {
          const ns = nb.get(v)!, a = [0, 0, 0];
          for (const x of ns) { const q2 = st.get(x)!; a[0] += q2[0]; a[1] += q2[1]; a[2] += q2[2]; }
          st.set(v, [a[0] / ns.size, a[1] / ns.size, a[2] / ns.size]);
        }
        for (const v of patchIds) { const [u, w, r] = st.get(v)!; g.P.splice(v * 3, 3, ...madd(madd(madd(S.c, S.e1, u), S.e2, w), S.n, S.H(u, w) + r)); }
      }
    // soften the seam: a band D edges deep each side of the rim, smoothed more the nearer the rim
    {
      const D = isSkull ? 12 : 6, R2 = (isSkull ? 0.2 : 0.12) ** 2;
        const adj = new Map<number, Set<number>>();
        for (let t = 0; t < keepTri.length; t += 3) {
          { const q0 = g.p(keepTri[t]); if ((q0[0] - c[0]) ** 2 + (q0[1] - c[1]) ** 2 + (q0[2] - c[2]) ** 2 > R2) continue; }
          for (let k = 0; k < 3; k++) { const a = keepTri[t + k], d = keepTri[t + (k + 1) % 3]; (adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(d); (adj.get(d) ?? adj.set(d, new Set()).get(d)!).add(a); }
        }
        const depth = new Map<number, number>(loop.map((i) => [i, 0]));
        let front = [...loop];
        for (let dd = 1; dd <= D; dd++) {
          const nx: number[] = [];
          for (const v of front) for (const w of adj.get(v) ?? []) if (!depth.has(w) && g.lab[w] !== 3 && !isEar(g.p(w))) { depth.set(w, dd); nx.push(w); }
          front = nx;
        }
        for (let it = 0; it < 20; it++) for (const [v, dd] of depth) {
          if (dd >= D) continue;
          const ns = adj.get(v)!; const a: V3 = [0, 0, 0];
          for (const w of ns) { a[0] += g.P[w * 3] / ns.size; a[1] += g.P[w * 3 + 1] / ns.size; a[2] += g.P[w * 3 + 2] / ns.size; }
          const lam = 0.5 * (1 - dd / D);
          for (let k = 0; k < 3; k++) g.P[v * 3 + k] += lam * (a[k] - g.P[v * 3 + k]);
        }
        for (const v of depth.keys()) touched.add(v);
      }
      nPatch++;
      if (loop.length > 20) console.log(`patched ${isSkull ? "the skull" : "a hole"} (${loop.length} round, ${o.labels[plab]}) at ${c.map((x) => x.toFixed(2)).join(",")}: ${K} rings`);
    }
    console.log(`holes patched: ${nPatch} of ${cycles.length} rims`);
  }

  // ---- 3. wrist wraps
  {
    const skinIds: number[] = [];
    for (let v = 0; v < NV0; v++) if (g.lab[v] === SKIN) skinIds.push(v);
    const skinGrid = new Grid(g, skinIds);
    for (const s of ["l", "r"] as const) {
      const A = jp(`lowerarm_${s}`), B = jp(`hand_${s}`), u = norm(sub(B, A));
      const e1 = norm(cross(Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u)), e2 = cross(u, e1);
      const side = s === "l" ? 1 : -1;
      // how far along the forearm the bangles sat
      let s0 = Infinity, s1 = -Infinity;
      for (const v of removedBangle) if (g.P[v * 3] * side > 0) { const d = dot(sub(g.p(v), B), u); s0 = Math.min(s0, d); s1 = Math.max(s1, d); }
      s0 -= 0.035; s1 += 0.008; // up the forearm a little further than the bangles; just onto the hand
      const NA = 32, step = 0.0025, NR = Math.ceil((s1 - s0) / step) + 1;
      // her forearm's radius at each ring and angle (skin within ±4 mm along the arm)
      const rad: number[][] = [];
      for (let k = 0; k < NR; k++) {
        const sk = s0 + k * step, ctr = madd(B, u, sk), row = new Array(NA).fill(NaN);
        for (const v of skinGrid.within(ctr, 0.07)) {
          const d = sub(g.p(v), ctr), al = dot(d, u);
          if (Math.abs(al) > 0.004) continue;
          const x = dot(d, e1), y = dot(d, e2), a = ((Math.round((Math.atan2(y, x) / (2 * Math.PI)) * NA) % NA) + NA) % NA, r = Math.hypot(x, y);
          if (r < 0.06 && !(r < row[a])) row[a] = Number.isNaN(row[a]) ? r : Math.max(row[a], r);
        }
        rad.push(row);
      }
      // gaps (under the old bangles): from the nearest ring with data, then across angle
      for (let a = 0; a < NA; a++) for (let k = 0; k < NR; k++) if (Number.isNaN(rad[k][a])) {
        for (let d = 1; d < NR; d++) { const lo = rad[k - d]?.[a], hi = rad[k + d]?.[a]; const okLo = lo !== undefined && !Number.isNaN(lo), okHi = hi !== undefined && !Number.isNaN(hi); if (okLo || okHi) { rad[k][a] = okLo && okHi ? (lo + hi) / 2 : okLo ? lo : hi; break; } }
      }
      for (let k = 0; k < NR; k++) for (let a = 0; a < NA; a++) if (Number.isNaN(rad[k][a])) rad[k][a] = 0.025;
      // smooth: the cloth bridges the bumps
      for (let it = 0; it < 3; it++) {
        const c = rad.map((r) => r.slice());
        for (let k = 0; k < NR; k++) for (let a = 0; a < NA; a++) {
          const nb = [c[k][(a + 1) % NA], c[k][(a + NA - 1) % NA], c[Math.max(0, k - 1)][a], c[Math.min(NR - 1, k + 1)][a]];
          rad[k][a] = Math.max(c[k][a], (c[k][a] * 2 + nb.reduce((x, y) => x + y, 0)) / 6);
        }
      }
      const pitch = 0.024, thick = 0.0035;
      const ids: number[][] = [];
      for (let k = 0; k < NR; k++) {
        const sk = s0 + k * step, ctr = madd(B, u, sk), row: number[] = [];
        const endIn = Math.min(k, NR - 1 - k); // the two end rings tuck under
        for (let a = 0; a < NA; a++) {
          const th = (a / NA) * 2 * Math.PI, ph = (sk / pitch + a / NA) % 1, saw = ph < 0 ? ph + 1 : ph;
          const r = rad[k][a] + (endIn === 0 ? -0.002 : thick + 0.0016 * saw);
          const p = madd(madd(ctr, e1, Math.cos(th) * r), e2, Math.sin(th) * r);
          const near = skinGrid.nearest(p);
          row.push(g.add(p, near >= 0 ? g.w(near) : new Map([[o.joints.indexOf(`hand_${s}`), 1]]), WRAP));
        }
        ids.push(row);
      }
      for (let k = 0; k + 1 < NR; k++) for (let a = 0; a < NA; a++) {
        const a1 = (a + 1) % NA, p00 = ids[k][a], p01 = ids[k][a1], p10 = ids[k + 1][a], p11 = ids[k + 1][a1];
        keepTri.push(p00, p01, p11, p00, p11, p10);
      }
      for (const r of ids) for (const v of r) touched.add(v);
      console.log(`wrap ${s}: ${NR} rings × ${NA}, ${(s1 - s0).toFixed(3)} m of forearm`);
    }
  }

  // ---- normals for what moved or is new; then drop vertices nothing uses
  {
    const acc = new Float64Array(g.n * 3);
    for (let t = 0; t < keepTri.length; t += 3) {
      const [a, c, d] = [keepTri[t], keepTri[t + 1], keepTri[t + 2]];
      if (!touched.has(a) && !touched.has(c) && !touched.has(d)) continue;
      const fn = cross(sub(g.p(c), g.p(a)), sub(g.p(d), g.p(a)));
      for (const v of [a, c, d]) { acc[v * 3] += fn[0]; acc[v * 3 + 1] += fn[1]; acc[v * 3 + 2] += fn[2]; }
    }
    for (const v of touched) { const nn = norm([acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]]); g.N.splice(v * 3, 3, ...nn); }
  }
  const used = new Int32Array(g.n).fill(-1);
  let nu = 0;
  for (const v of keepTri) if (used[v] < 0) used[v] = nu++;
  const out: Body = { P: new Float32Array(nu * 3), N: new Float32Array(nu * 3), J: new Uint16Array(nu * 4), W: new Float32Array(nu * 4), lab: new Uint8Array(nu), I: new Uint32Array(keepTri.length) };
  for (let v = 0; v < g.n; v++) {
    const k = used[v]; if (k < 0) continue;
    for (let c = 0; c < 3; c++) { out.P[k * 3 + c] = g.P[v * 3 + c]; out.N[k * 3 + c] = g.N[v * 3 + c]; }
    for (let c = 0; c < 4; c++) { out.J[k * 4 + c] = g.J[v * 4 + c]; out.W[k * 4 + c] = g.W[v * 4 + c]; }
    out.lab[k] = g.lab[v];
  }
  keepTri.forEach((v, i) => (out.I[i] = used[v]));
  if (process.env.DUMP) { // dev: the edited mesh for the measuring sheets (fit.html?f=jbw-edit.json)
    const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
    const lab2 = out.lab.slice(); if (process.env.DUMP === "patch") for (let v = 0; v < nu; v++) lab2[v] = 0;
    if (process.env.DUMP === "patch") for (const v of touched) if (used[v] >= 0 && v >= NV0) lab2[used[v]] = 2;
    writeFileSync("dev/operator/out/jbw-edit.json", JSON.stringify({ pos: b64(out.P), idx: b64(out.I), labels: o.labels, lab: b64(lab2) }));
  }
  console.log(`edit: ${NV0} → ${nu} vertices, ${b.I.length / 3} → ${keepTri.length / 3} triangles`);
  return out;
}

/**
 * The owner, 1 Dec 2026 (evening): "Restore the female model operator body design to the way i sent it to you …
 * only the body, not the bones or skeleton". Her sculpt as sent (locs, bangles, the long drape, her head); only
 * the rig's own faults stay fixed, with no vertex moved:
 *   - the trousers below the hip (and the cord fused to them) follow their own leg (the rigger's weights
 *     stretched them into fans between the knees in a stride);
 *   - the triangles where the sculpt fused a hand or forearm to her hips are dropped (they stretched from
 *     hip to hand once she moved).
 */
export function fixJbw(b: Body, o: { labels: string[]; joints: string[]; ibm: number[] }): Body {
  const g = new Grow(b);
  const L = (n: string) => { const i = o.labels.indexOf(n); if (i < 0) throw new Error(n); return i; };
  const TROUSERS = L("trousers"), TAIL = L("tail");
  const jp = (name: string): V3 => {
    const j = o.joints.indexOf(name); if (j < 0) throw new Error(name);
    const v = new Vector3().applyMatrix4(new Matrix4().fromArray(o.ibm, j * 16).invert());
    return [v.x, v.y + 0.95, v.z];
  };
  const cx = -0.004, pelvisJ = o.joints.indexOf("pelvis");
  const legs = (["l", "r"] as const).map((s) => ({ s, a: jp(`thigh_${s}`), b: jp(`calf_${s}`) }));
  const legShare = (p: V3, amount: number, kw: number, m: Map<number, number>) => {
    const add = (j: number, x: number) => m.set(j, (m.get(j) ?? 0) + x);
    const d = p[0] - cx, f = 1 - smooth(0.0, 0.05, Math.abs(d)), sl = smooth(-0.08, 0.08, d);
    add(pelvisJ, amount * f);
    legs.forEach((l, li) => {
      const share = amount * (1 - f) * (li === 0 ? sl : 1 - sl), sc = smooth(l.b[1] + kw, l.b[1] - kw, p[1]);
      add(o.joints.indexOf(`thigh_${l.s}`), share * (1 - sc));
      add(o.joints.indexOf(`calf_${l.s}`), share * sc);
    });
  };
  let nT = 0;
  for (let v = 0; v < g.n; v++) {
    if (g.lab[v] !== TROUSERS && g.lab[v] !== TAIL) continue;
    const p = g.p(v), u = smooth(0.78, 0.68, p[1]);
    if (u <= 0) continue;
    const m = g.w(v, 1 - u);
    legShare(p, u, 0.08, m);
    g.setW(v, m); nT++;
  }
  const isJ = (re: RegExp) => new Set(o.joints.map((n, i) => (re.test(n) ? i : -1)).filter((i) => i >= 0));
  const handJ = isJ(/^(lowerarm|hand)_/), hipJ = isJ(/^(pelvis|thigh_|spine_01)/);
  const share = (v: number, set: Set<number>) => { let w = 0; for (let k = 0; k < 4; k++) if (set.has(g.J[v * 4 + k])) w += g.W[v * 4 + k]; return w; };
  const keep: number[] = [];
  let cut = 0;
  for (let t = 0; t < b.I.length; t += 3) {
    const vs = [b.I[t], b.I[t + 1], b.I[t + 2]];
    if (vs.some((v) => share(v, handJ) > 0.5) && vs.some((v) => share(v, hipJ) > 0.5)) { cut++; continue; }
    keep.push(...vs);
  }
  console.log(`rig fixes: trousers ${nT} re-weighted to their own leg, hands parted from the hips (${cut} triangles); her sculpt as sent`);
  return { P: b.P, N: b.N, J: Uint16Array.from(g.J), W: Float32Array.from(g.W), lab: b.lab, I: Uint32Array.from(keep) };
}
