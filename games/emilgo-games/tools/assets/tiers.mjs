// Dev only (v10): cut one downloaded model into the four graphics tiers, so the owner can see each before it ships.
//
//   node tools/assets/tiers.mjs <in.gltf|glb> <outDir> <name> <lowTris> <medTris> <highTris> <maxTris>
//
// Per tier: weld + meshopt simplify to the triangle target, textures resized (Low 512, Medium 1024, High 2048,
// Max 2048 at higher quality). Writes <name>-<tier>.glb (plain geometry, for a viewer) and prints the shipped size
// (the same file meshopt-compressed) as JSON. DROP=<regex> removes nodes by name first (sky domes, display bases).

import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, weld, simplify, meshopt, resample, flatten, join as joinMeshes, compactPrimitive } from "@gltf-transform/functions";
import { MeshoptSimplifier, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { mkdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const [src, outDir, name, ...targets] = process.argv.slice(2);
const TIERS = [
  { id: "low", tex: 512, q: 62 },
  { id: "medium", tex: 1024, q: 78 },
  { id: "high", tex: 2048, q: 86 },
  { id: "max", tex: 2048, q: 94 },
];
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const tris = (doc) => {
  let n = 0;
  for (const m of doc.getRoot().listMeshes())
    for (const p of m.listPrimitives()) n += Math.floor((p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3);
  return n;
};
// Leaf cards and loose pebbles are separate little pieces the simplifier cannot merge. When it stalls above the
// target, thin them: keep a seeded share of the small pieces and grow each kept one about its centre so the
// canopy keeps its coverage (what game trees do), then drop the vertices nothing uses.
function thin(doc, target) {
  let total = tris(doc);
  if (total <= target * 1.15) return;
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      if (!prim.getIndices() || !prim.getAttribute("POSITION")) continue;
      // own copies: accessors can be shared between primitives
      for (const sem of prim.listSemantics()) prim.setAttribute(sem, prim.getAttribute(sem).clone());
      prim.setIndices(prim.getIndices().clone());
      const idx = prim.getIndices(), pos = prim.getAttribute("POSITION");
      const I = idx.getArray(), nV = pos.getCount(), par = new Int32Array(nV).map((_, i) => i);
      const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
      for (let t = 0; t < I.length; t += 3) { const a = find(I[t]); par[find(I[t + 1])] = a; par[find(I[t + 2])] = a; }
      // join vertices that share a position (texture seams split them), so a trunk counts as one piece
      { const Pp = pos.getArray(), seen = new Map();
        for (let v = 0; v < nV; v++) { const k = `${Math.round(Pp[v * 3] * 1e4)},${Math.round(Pp[v * 3 + 1] * 1e4)},${Math.round(Pp[v * 3 + 2] * 1e4)}`; const o = seen.get(k); if (o === undefined) seen.set(k, v); else par[find(v)] = find(o); } }
      const count = new Map();
      for (let t = 0; t < I.length; t += 3) { const r = find(I[t]); count.set(r, (count.get(r) ?? 0) + 1); }
      let small = 0;
      for (const n of count.values()) if (n <= 24) small += n;
      if (!small) continue;
      const share = (I.length / 3) / total, want = target * share;
      const keepP = Math.max(0.15, Math.min(1, 1 - (I.length / 3 - want) / small));
      const grow = Math.min(1.9, 1 / Math.sqrt(keepP));
      const keep = (r) => count.get(r) > 24 || ((Math.imul(r, 2654435761) >>> 0) / 4294967296) < keepP;
      // grow kept pieces about their centres
      const P = pos.getArray().slice(), cen = new Map();
      for (let v = 0; v < nV; v++) { const r = find(v); const c = cen.get(r) ?? [0, 0, 0, 0]; c[0] += P[v * 3]; c[1] += P[v * 3 + 1]; c[2] += P[v * 3 + 2]; c[3]++; cen.set(r, c); }
      for (let v = 0; v < nV; v++) { const r = find(v); if (count.get(r) > 24 || !count.has(r)) continue; const c = cen.get(r); for (let j = 0; j < 3; j++) { const m = c[j] / c[3]; P[v * 3 + j] = m + (P[v * 3 + j] - m) * grow; } }
      pos.setArray(P);
      const out = [];
      for (let t = 0; t < I.length; t += 3) if (keep(find(I[t]))) out.push(I[t], I[t + 1], I[t + 2]);
      // compact: only the vertices the kept triangles use
      const map = new Int32Array(nV).fill(-1); let n = 0;
      for (const v of out) if (map[v] < 0) map[v] = n++;
      for (const sem of prim.listSemantics()) {
        const acc = prim.getAttribute(sem), sz = acc.getElementSize(), A = acc.getArray(), B = new A.constructor(n * sz);
        for (let v = 0; v < nV; v++) if (map[v] >= 0) for (let j = 0; j < sz; j++) B[map[v] * sz + j] = A[v * sz + j];
        acc.setArray(B);
      }
      if (!out.length) { prim.dispose(); continue; }
      idx.setArray(new Uint32Array(out.map((v) => map[v])));
    }
}

// Last resort when texture seams stop the simplifier: weld by position only (ignoring UV seams), simplify that,
// then point each kept corner back at one original vertex. A few seams smear, so only for what is still far over.
function sloppy(doc, target) {
  const total = tris(doc);
  if (total <= target * 1.3) return;
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices(), pos = prim.getAttribute("POSITION");
      if (!idx || !pos) continue;
      const n = idx.getCount(), want = Math.max(3, Math.floor((n * target) / total / 3) * 3);
      if (want >= n) continue;
      const P = pos.getArray(), nV = pos.getCount(), key = new Map(), rep = [], remap = new Uint32Array(nV);
      for (let v = 0; v < nV; v++) {
        const k = `${Math.round(P[v * 3] * 1e4)},${Math.round(P[v * 3 + 1] * 1e4)},${Math.round(P[v * 3 + 2] * 1e4)}`;
        let r = key.get(k);
        if (r === undefined) { r = rep.length; key.set(k, r); rep.push(v); }
        remap[v] = r;
      }
      const Q = new Float32Array(rep.length * 3);
      rep.forEach((v, i) => { Q[i * 3] = P[v * 3]; Q[i * 3 + 1] = P[v * 3 + 1]; Q[i * 3 + 2] = P[v * 3 + 2]; });
      const I = idx.getArray(), J = new Uint32Array(n);
      for (let i = 0; i < n; i++) J[i] = remap[I[i]];
      const [out] = MeshoptSimplifier.simplify(J, Q, 3, want, 1, []);
      if (!out.length) { prim.dispose(); continue; }
      prim.setIndices(idx.clone().setArray(new Uint32Array(Array.from(out, (r) => rep[r]))));
      compactPrimitive(prim);
    }
}

mkdirSync(outDir, { recursive: true });
const report = { name, tiers: [] };
for (let k = 0; k < 4; k++) {
  const T = TIERS[k];
  const doc = await io.read(src);
  // DROP=<regex>: parts that are not the asset (a baked sky dome, a display base) go before anything else
  if (process.env.DROP) for (const n of doc.getRoot().listNodes()) if (new RegExp(process.env.DROP, "i").test(n.getName())) n.dispose();
  if (k === 0) report.srcTris = tris(doc);
  const ratio = Math.min(1, Number(targets[k]) / report.srcTris);
  await doc.transform(dedup(), flatten(), joinMeshes({ keepNamed: false }), weld(), prune(), resample(), simplify({ simplifier: MeshoptSimplifier, ratio, error: [0.03, 0.015, 0.008, 0.004][k] }));
  thin(doc, Number(targets[k]));
  sloppy(doc, Number(targets[k]));
  await doc.transform(prune());
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage();
    if (!img) continue;
    const out = await sharp(Buffer.from(img)).resize(T.tex, T.tex, { fit: "inside", withoutEnlargement: true }).webp({ quality: T.q }).toBuffer();
    t.setImage(new Uint8Array(out)).setMimeType("image/webp").setURI(`${t.getName() || "t"}-${k}.webp`);
  }
  const view = join(outDir, `${name}-${T.id}.glb`);
  await io.write(view, doc);
  const tmp = join(outDir, `.${name}-${T.id}.ship.glb`);
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await io.write(tmp, doc);
  report.tiers.push({ tier: T.id, tris: tris(doc), kb: Math.round(statSync(tmp).size / 1024), tex: T.tex });
  unlinkSync(tmp);
}
console.log(JSON.stringify(report));
