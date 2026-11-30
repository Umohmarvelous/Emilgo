// Dev only: inspect / clean the owner's Sketchfab models ("African Archer Girl" and "Jungle Beaded
// Warrior" by kmkrtchyan70, CC BY 4.0). Flattens the scene, welds, splits into connected pieces,
// cuts what MASK names (the archer's bow), writes the detail levels as <MODEL>-<level>.
//   MODEL=archer|warrior tsx tools/operator/archer.ts <in.glb> [levels] [outDir]
import { NodeIO } from "@gltf-transform/core";
import { readFileSync, writeFileSync } from "node:fs";
import { fillHole } from "./fill";

const [inp] = process.argv.slice(2);
const doc = await new NodeIO().read(inp);
const pos: number[] = [], idx: number[] = [];
for (const n of doc.getRoot().listNodes()) {
  const m = n.getMesh();
  if (!m) continue;
  const W = n.getWorldMatrix();
  for (const p of m.listPrimitives()) {
    const a = p.getAttribute("POSITION")!, base = pos.length / 3;
    const v = [0, 0, 0];
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v);
      pos.push(W[0] * v[0] + W[4] * v[1] + W[8] * v[2] + W[12], W[1] * v[0] + W[5] * v[1] + W[9] * v[2] + W[13], W[2] * v[0] + W[6] * v[1] + W[10] * v[2] + W[14]);
    }
    const ix = p.getIndices()!;
    for (let i = 0; i < ix.getCount(); i++) idx.push(ix.getScalar(i) + base);
  }
}
// weld by quantised position
const key = new Map<string, number>(), remap: number[] = [], wp: number[] = [];
for (let i = 0; i < pos.length / 3; i++) {
  const k = `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`;
  let j = key.get(k);
  if (j === undefined) {
    j = wp.length / 3;
    key.set(k, j);
    wp.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  }
  remap.push(j);
}
const tri = idx.map((i) => remap[i]);
// connected components
const par = new Int32Array(wp.length / 3).map((_, i) => i);
const find = (x: number): number => { let r = x; while (par[r] !== r) r = par[r]; while (par[x] !== r) { const n = par[x]; par[x] = r; x = n; } return r; };
for (let t = 0; t < tri.length; t += 3) {
  const a = find(tri[t]), b = find(tri[t + 1]), c = find(tri[t + 2]);
  par[b] = a;
  par[c] = a;
}
const comps = new Map<number, { tris: number; lo: number[]; hi: number[] }>();
for (let t = 0; t < tri.length; t += 3) {
  const r = find(tri[t]);
  let c = comps.get(r);
  if (!c) comps.set(r, (c = { tris: 0, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }));
  c.tris++;
  for (let k = 0; k < 3; k++) {
    const v = tri[t + k];
    for (let a = 0; a < 3; a++) {
      c.lo[a] = Math.min(c.lo[a], wp[v * 3 + a]);
      c.hi[a] = Math.max(c.hi[a], wp[v * 3 + a]);
    }
  }
}
const list = [...comps.values()].sort((a, b) => b.tris - a.tris);
console.log(`verts ${wp.length / 3}, tris ${tri.length / 3}, pieces ${list.length}`);
for (const c of list.slice(0, 25)) console.log(String(c.tris).padStart(8), c.lo.map((x) => x.toFixed(2)).join(","), "->", c.hi.map((x) => x.toFixed(2)).join(","));
// ── The cut: what goes (bow, string, the drawn arrow, the quiver and its arrows, the hip arrows) ─
// world: y up, +z her front, +x her left. Masks are tuned against red renders (archer.html?mask=1).
type V3 = [number, number, number];
const segD = (p: V3, a: V3, b: V3) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
};
const near = (p: V3, c: V3, r: number) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < r;
const MASK = JSON.parse(process.env.MASK ?? "{}") as { caps?: [V3, V3, number][]; boxes?: [V3, V3][]; keep?: [V3, number][]; thin?: [V3, V3, number][]; screen?: [[number, number], [number, number], number][]; ortho?: [[number, number], [number, number], number, string?, number?][]; force?: [V3, V3, number][]; nofill?: [V3, number][] };
const cut = (p: V3) => {
  if (MASK.force?.some(([a, b, r]) => segD(p, a, b) < r)) return true;
  if (MASK.keep?.some(([c, r]) => near(p, c, r))) return false;
  if (MASK.boxes?.some(([lo, hi]) => p[0] >= lo[0] && p[0] <= hi[0] && p[1] >= lo[1] && p[1] <= hi[1] && p[2] >= lo[2] && p[2] <= hi[2])) return true;
  if (MASK.caps?.some(([a, b, r]) => segD(p, a, b) < r)) return true;
  return false;
};
const gone = new Uint8Array(wp.length / 3);
for (let i = 0; i < gone.length; i++) gone[i] = cut([wp[i * 3], wp[i * 3 + 1], wp[i * 3 + 2]]) ? 1 : 0;
// screen lines (the string where it lies on the body): front view, the front-most vertices on the line
if (MASK.screen?.length) {
  const { PerspectiveCamera, Vector3 } = await import("three");
  const cam = new PerspectiveCamera(30, 700 / 900, 0.01, 50);
  cam.position.set(0, 0.1, 4.2); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const nv = wp.length / 3, W = 1400, H = 1800, v = new Vector3();
  const sx = new Float32Array(nv), sy = new Float32Array(nv), sd = new Float32Array(nv), depth = new Float32Array(W * H).fill(1e9);
  for (let i = 0; i < nv; i++) {
    v.set(wp[i * 3], wp[i * 3 + 1], wp[i * 3 + 2]);
    sd[i] = v.distanceTo(cam.position);
    v.project(cam);
    sx[i] = ((v.x + 1) / 2) * 700; sy[i] = ((1 - v.y) / 2) * 900;
    const k = Math.round(sy[i] * 2) * W + Math.round(sx[i] * 2);
    if (k >= 0 && k < W * H && sd[i] < depth[k]) depth[k] = sd[i];
  }
  let n = 0;
  for (let i = 0; i < nv; i++)
    for (const [a, b, w] of MASK.screen) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = ((sx[i] - a[0]) * dx + (sy[i] - a[1]) * dy) / (dx * dx + dy * dy);
      if (t < 0 || t > 1 || Math.hypot(sx[i] - a[0] - dx * t, sy[i] - a[1] - dy * t) > w) continue;
      let m = 1e9;
      const X = Math.round(sx[i] * 2), Y = Math.round(sy[i] * 2);
      for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) m = Math.min(m, depth[(Y + oy) * W + X + ox]);
      if (sd[i] < m + 0.006) { gone[i] = 1; n++; }
    }
  console.log(`screen: ${n} cut`);
}
// ortho front lines (the string over the body): within the 2D line's width, the front-most surface
if (MASK.ortho?.length) {
  // per line its view: front (u=x, depth=z), side (u=-z, depth=x), back (u=-x, depth=-z)
  const nv = wp.length / 3, cell = 0.006;
  let n = 0;
  for (const [a, b, w, view = "front", depthTol] of MASK.ortho) {
    const proj = (i: number): [number, number, number] => {
      const x = wp[i * 3], y = wp[i * 3 + 1], z = wp[i * 3 + 2];
      return view === "side" ? [-z, y, x] : view === "back" ? [-x, y, -z] : [x, y, z];
    };
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const dist = (u: number, v: number) => {
      const t = Math.max(0, Math.min(1, ((u - a[0]) * dx + (v - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(u - a[0] - dx * t, v - a[1] - dy * t);
    };
    const grid = new Map<string, number>();
    const P = new Map<number, [number, number, number]>();
    for (let i = 0; i < nv; i++) {
      const [u, v, d] = proj(i);
      if (dist(u, v) > w + 0.01) continue;
      P.set(i, [u, v, d]);
      const k = `${Math.floor(u / cell)},${Math.floor(v / cell)}`;
      grid.set(k, Math.max(grid.get(k) ?? -9, d));
    }
    for (const [i, [u, v, d]] of P) {
      if (dist(u, v) > w) continue;
      let m = -9;
      for (let p2 = -1; p2 <= 1; p2++) for (let q2 = -1; q2 <= 1; q2++) m = Math.max(m, grid.get(`${Math.floor(u / cell) + p2},${Math.floor(v / cell) + q2}`) ?? -9);
      if (d > m - (depthTol ?? Number(process.env.ORTHO_DEPTH ?? 0.012))) { gone[i] = 1; n++; }
    }
  }
  console.log(`ortho: ${n} cut`);
}
// thin parts (the string): inside the thin tubes, a vertex with an opposite-facing surface within 4 mm
if (MASK.thin?.length) {
  const nv = wp.length / 3, nrmv = new Float32Array(nv * 3);
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    const e1 = [wp[b * 3] - wp[a * 3], wp[b * 3 + 1] - wp[a * 3 + 1], wp[b * 3 + 2] - wp[a * 3 + 2]], e2 = [wp[c * 3] - wp[a * 3], wp[c * 3 + 1] - wp[a * 3 + 1], wp[c * 3 + 2] - wp[a * 3 + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) nrmv[v * 3 + k] += n[k];
  }
  for (let v = 0; v < nv; v++) { const l = Math.hypot(nrmv[v * 3], nrmv[v * 3 + 1], nrmv[v * 3 + 2]) || 1; for (let k = 0; k < 3; k++) nrmv[v * 3 + k] /= l; }
  const inTube = (p: V3, m: number) => MASK.thin!.some(([a, b, r]) => segD(p, a, b) < r + m);
  const cell = 0.004, grid = new Map<string, number[]>();
  const ck = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const cand: number[] = [];
  for (let v = 0; v < nv; v++) {
    const p: V3 = [wp[v * 3], wp[v * 3 + 1], wp[v * 3 + 2]];
    if (!inTube(p, 0.006)) continue;
    const k = ck(...p);
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(v);
    if (inTube(p, 0)) cand.push(v);
  }
  let thinN = 0;
  for (const v of cand) {
    const p = [wp[v * 3], wp[v * 3 + 1], wp[v * 3 + 2]];
    const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
    let thin = false;
    for (let dx = -1; dx <= 1 && !thin; dx++) for (let dy = -1; dy <= 1 && !thin; dy++) for (let dz = -1; dz <= 1 && !thin; dz++) {
      for (const u of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
        const d = Math.hypot(wp[u * 3] - p[0], wp[u * 3 + 1] - p[1], wp[u * 3 + 2] - p[2]);
        if (d < 0.004 && nrmv[u * 3] * nrmv[v * 3] + nrmv[u * 3 + 1] * nrmv[v * 3 + 1] + nrmv[u * 3 + 2] * nrmv[v * 3 + 2] < -0.6) { thin = true; break; }
      }
    }
    if (thin) { gone[v] = 1; thinN++; }
  }
  console.log(`thin: ${cand.length} in tubes, ${thinN} cut`);
}
const keepT: number[] = [], cutT: number[] = [];
// slivers: long thin triangles (the bowstring is a long cylinder with vertices only at its ends)
let slivers = 0;
const P3 = (v: number): V3 => [wp[v * 3], wp[v * 3 + 1], wp[v * 3 + 2]];
for (let t = 0; t < tri.length; t += 3) {
  let g = gone[tri[t]] + gone[tri[t + 1]] + gone[tri[t + 2]];
  const a = P3(tri[t]), b = P3(tri[t + 1]), c = P3(tri[t + 2]);
  const e = [Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]), Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2])];
  const L = Math.max(...e);
  if (L > Number(process.env.SLIVER ?? 0.05)) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const area2 = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    if (area2 / L < 0.006) { g = 3; slivers++; }
  }
  (g >= 2 ? cutT : keepT).push(tri[t], tri[t + 1], tri[t + 2]);
}
console.log(`slivers cut: ${slivers}`);
// drop what the cut leaves floating (stubs smaller than 1% of the body) — only pieces the cut split
// off: a bead or a charm that was its own piece in the sculpt stays, however small
{
  const srcTris = new Map<number, number>();
  for (let t = 0; t < tri.length; t += 3) srcTris.set(find(tri[t]), (srcTris.get(find(tri[t])) ?? 0) + 1);
  const par2 = new Int32Array(wp.length / 3).map((_, i) => i);
  const f2 = (x: number): number => { let r = x; while (par2[r] !== r) r = par2[r]; while (par2[x] !== r) { const n = par2[x]; par2[x] = r; x = n; } return r; };
  for (let t = 0; t < keepT.length; t += 3) { const a = f2(keepT[t]); par2[f2(keepT[t + 1])] = a; par2[f2(keepT[t + 2])] = a; }
  const cnt = new Map<number, number>();
  for (let t = 0; t < keepT.length; t += 3) cnt.set(f2(keepT[t]), (cnt.get(f2(keepT[t])) ?? 0) + 1);
  let big = 0; for (const v of cnt.values()) big = Math.max(big, v);
  const k2: number[] = [];
  for (let t = 0; t < keepT.length; t += 3) {
    const whole = cnt.get(f2(keepT[t]))! === srcTris.get(find(keepT[t]));
    (whole || cnt.get(f2(keepT[t]))! > big * 0.01 ? k2 : cutT).push(keepT[t], keepT[t + 1], keepT[t + 2]);
  }
  keepT.length = 0; for (const x of k2) keepT.push(x);
}
// trim the cut's sawtooth: triangles left hanging by two rim edges, a few rounds, near the cut only
{
  const touched = new Uint8Array(wp.length / 3);
  for (const v of cutT) touched[v] = 1;
  let ears = 0;
  for (let pass = 0; pass < 3; pass++) {
    const use = new Map<string, number>(), ek = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
    for (let t = 0; t < keepT.length; t += 3) for (let k = 0; k < 3; k++) { const key = ek(keepT[t + k], keepT[t + ((k + 1) % 3)]); use.set(key, (use.get(key) ?? 0) + 1); }
    const k2: number[] = [];
    for (let t = 0; t < keepT.length; t += 3) {
      const v = [keepT[t], keepT[t + 1], keepT[t + 2]];
      const rim = [0, 1, 2].filter((k) => use.get(ek(v[k], v[(k + 1) % 3])) === 1).length;
      if (rim >= 2 && v.some((x) => touched[x])) { cutT.push(...v); for (const x of v) touched[x] = 1; ears++; } else k2.push(...v);
    }
    keepT.length = 0; for (const x of k2) keepT.push(x);
  }
  console.log(`sawtooth trimmed: ${ears} triangles`);
}
// fill the holes the cut opened (the fist the bow went through, the skirt the arrows pierced):
// boundary loops that touch a cut triangle, closed with a smooth faired patch (tools/operator/fill.ts)
{
  const touched = new Uint8Array(wp.length / 3);
  for (const v of cutT) touched[v] = 1;
  const edges = new Map<string, number>();
  const ek = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let t = 0; t < keepT.length; t += 3) for (let k = 0; k < 3; k++) { const key = ek(keepT[t + k], keepT[t + ((k + 1) % 3)]); edges.set(key, (edges.get(key) ?? 0) + 1); }
  // directed boundary edges (keep the triangle's winding so the cap faces out)
  const next = new Map<number, number[]>();
  for (let t = 0; t < keepT.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = keepT[t + k], b = keepT[t + ((k + 1) % 3)];
    if (edges.get(ek(a, b)) === 1) (next.get(b) ?? next.set(b, []).get(b)!).push(a);
  }
  // the rim vertices' neighbours on the surface
  const rimNb = new Map<number, Set<number>>();
  for (let t = 0; t < keepT.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = keepT[t + k];
    if (!next.has(v)) continue;
    const s2 = rimNb.get(v) ?? rimNb.set(v, new Set()).get(v)!;
    s2.add(keepT[t + ((k + 1) % 3)]); s2.add(keepT[t + ((k + 2) % 3)]);
  }
  const seen = new Set<number>();
  let filled = 0, added = 0;
  const newTris: number[] = [];
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: number[] = [];
    let v = start, ok = true;
    while (true) {
      if (seen.has(v)) { ok = v === start; break; }
      seen.add(v); loop.push(v);
      const n = next.get(v);
      if (!n?.length) { ok = false; break; }
      v = n[0];
      if (loop.length > 2000) { ok = false; break; }
    }
    if (!ok || loop.length < 3 || !loop.some((x) => touched[x])) continue;
    let per = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      per += Math.hypot(wp[a * 3] - wp[b * 3], wp[a * 3 + 1] - wp[b * 3 + 1], wp[a * 3 + 2] - wp[b * 3 + 2]);
    }
    if (per > Number(process.env.FILL_MAX ?? 0.3)) continue;
    const cen = [0, 0, 0];
    for (const x of loop) for (let k = 0; k < 3; k++) cen[k] += wp[x * 3 + k] / loop.length;
    if (MASK.nofill?.some(([c, r]) => near(cen as V3, c, r))) continue;
    const patch = fillHole(loop, wp.length / 3, [wp], (x) => [...(rimNb.get(x) ?? [])]);
    for (const x of patch.verts[0]) wp.push(x);
    newTris.push(...patch.tris);
    filled++; added += patch.tris.length / 3;
  }
  for (const x of newTris) keepT.push(x);
  console.log(`holes filled: ${filled} (${added} triangles, faired patches)`);
}
console.log(`kept ${keepT.length / 3}, cut ${cutT.length / 3}`);

// ── Out: the cleaned model as glb (full, and detail levels) and the viewer's JSON ─────────────
import { MeshoptSimplifier, MeshoptEncoder } from "meshoptimizer";
import { Document } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
function compact(T: ArrayLike<number>): { P: Float32Array; I: Uint32Array; N: Float32Array } {
  const used = new Map<number, number>(), op: number[] = [], oi: number[] = [];
  for (let k = 0; k < T.length; k++) {
    const v = T[k];
    let u = used.get(v);
    if (u === undefined) { u = op.length / 3; used.set(v, u); op.push(wp[v * 3], wp[v * 3 + 1] + 0.95, wp[v * 3 + 2]); }
    oi.push(u);
  }
  const P = new Float32Array(op), I = new Uint32Array(oi), N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
    const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v * 3 + k] += n[k];
  }
  for (let v = 0; v < N.length / 3; v++) { const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[v * 3 + k] /= l; }
  return { P, I, N };
}
async function glb(m: { P: Float32Array; I: Uint32Array; N: Float32Array }, path: string): Promise<number> {
  const doc = new Document(), buf = doc.createBuffer();
  const acc = (t: "VEC3" | "SCALAR", a: Float32Array | Uint32Array) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
  const mat = doc.createMaterial("clay").setBaseColorFactor([0.72, 0.69, 0.65, 1]).setRoughnessFactor(0.65).setMetallicFactor(0);
  const prim = doc.createPrimitive().setAttribute("POSITION", acc("VEC3", m.P)).setAttribute("NORMAL", acc("VEC3", m.N)).setIndices(acc("SCALAR", m.I)).setMaterial(mat);
  doc.createScene().addChild(doc.createNode("archer").setMesh(doc.createMesh("archer").addPrimitive(prim)));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const bin = await new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.encoder": MeshoptEncoder }).writeBinary(doc);
  writeFileSync(path, bin);
  return bin.byteLength;
}
const NAME = process.env.MODEL ?? "archer";
const levels: [string, number][] = (process.argv[3] ?? "full:0,hero:120000,lod0:30000,lod1:12000").split(",").map((x) => { const [n, t] = x.split(":"); return [n, Number(t)]; });
const outDir = process.argv[4] ?? "dev/operator/out";
const rows: string[] = [];
for (const [name, target] of levels) {
  const T = target && target * 3 < keepT.length ? MeshoptSimplifier.simplify(new Uint32Array(keepT), new Float32Array(wp), 3, target * 3, 0.02, [])[0] : new Uint32Array(keepT);
  const m = compact(T);
  const bytes = await glb(m, `${outDir}/${NAME}-${name}.glb`);
  if (name !== "full") writeFileSync(`${outDir}/${NAME}-${name}.json`, JSON.stringify({ pos: Buffer.from(m.P.buffer).toString("base64"), idx: Buffer.from(m.I.buffer).toString("base64"), nrm: Buffer.from(new Int8Array(Array.from(m.N, (x) => Math.round(x * 127))).buffer).toString("base64") }));
  rows.push(`${name.padEnd(5)} ${String(m.I.length / 3).padStart(8)} tris  ${String(m.P.length / 3).padStart(7)} verts  glb ${(bytes / 1e6).toFixed(2)} MB`);
}
// the red check preview
{
  const lite = (T: number[], n: number) => {
    const [s2] = n * 3 < T.length ? MeshoptSimplifier.simplify(new Uint32Array(T), new Float32Array(wp), 3, n * 3, 0.01, []) : [new Uint32Array(T)];
    const m = compact(s2);
    for (let i = 1; i < m.P.length; i += 3) m.P[i] -= 0.95;
    return { pos: Buffer.from(m.P.buffer).toString("base64"), idx: Buffer.from(m.I.buffer).toString("base64") };
  };
  writeFileSync(`${outDir}/${NAME}-preview.json`, JSON.stringify({ ...lite(keepT, 150000), cut: lite(cutT, 40000) }));
}
console.log(`${NAME}: removed ${cutT.length / 3} tris\n` + rows.join("\n"));
void readFileSync;
