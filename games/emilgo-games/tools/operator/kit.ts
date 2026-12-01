// Dev only: the warrior's wearable kit (hair, masks, back weapons) from downloaded models, made light
// for the game: each flattened to world space, its extra maps and attributes dropped, simplified to a
// budget, its colour texture shrunk to WebP, fitted to her (the game frame: her skull, her back, from
// src/world/human/op/jbw.bin) and written meshopt-compressed to src/world/human/op/kit/<id>.glb.
// Her own long locs (cut off her head in tools/operator/jbw-edit.ts) become an item too.
// Every model is CC BY 4.0: credits in tools/assets/in/CREDITS.md and src/shop/kit.ts.
//   tsx tools/operator/kit.ts [id …]       (after tools/operator/jbw.ts)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Document, NodeIO, type Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from "@gltf-transform/extensions";
import { dedup, flatten, getBounds, join, metalRough, normals, prune, quantize, reorder, simplify, textureCompress, transformMesh, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { jbwWelded } from "./jbw-seg";

const IN = (uid: string) => `tools/assets/in/${uid}/${uid}.glb`;
const OUT = "src/world/human/op/kit";

/** How an item sits on her. Head and face items fit her skull; back items her back. */
interface Fit {
  slot: "head" | "face" | "back";
  /** head: the item's width over her skull's; face: its height in metres; back: its length in metres */
  size: number;
  /** turn the model first (degrees, XYZ), to stand it up or face it forward (after `lay`) */
  rot?: [number, number, number];
  /** lay it flat on her first: its thinnest side front-to-back, its longest side up (back, face items) */
  lay?: boolean;
  /** head: its top over her skull's top; face: its centre over her eyes' level; back: its centre over the chest (m) */
  y?: number;
  /** forward (+) or back (−) of the skull's centre (head), of her face (face), of her back (back) (m) */
  z?: number;
  x?: number;
}
export interface KitSrc { id: string; uid: string; tris: number; tex: number; fit: Fit; colour?: [number, number, number]; drop?: RegExp; flip?: boolean; raw?: boolean }

export const KIT_SRC: KitSrc[] = [
  { id: "afro", uid: "4b2ab828306a4369a0665d9860b13541", tris: 10000, tex: 512, fit: { slot: "head", size: 1.5, y: 0.07, z: 0.02 } },
  { id: "cornrows", uid: "c8052613e7894027a272e5af04ca8da4", tris: 3500, tex: 512, fit: { slot: "head", size: 1.08, y: 0.008, z: -0.01 } },
  { id: "nubian", uid: "cdc2aa02d18f40cd9fbbe2762554520f", tris: 2600, tex: 512, fit: { slot: "head", size: 1.22, y: 0.02, z: -0.01 } },
  { id: "headwrap", uid: "30cddcf08c2e4f0fbdc19eb3ced5ed75", tris: 2600, tex: 0, colour: [0.42, 0.05, 0.03], fit: { slot: "head", size: 1.16, y: 0.045, z: -0.005 } },
  { id: "tribal_mask", uid: "b7f862cd268d46a5a8080ffe1ec290fd", tris: 2400, tex: 512, fit: { slot: "face", size: 0.25, lay: true, y: -0.035, z: 0.0 } },
  { id: "pharaoh_mask", uid: "992c57047cdf4412b970ad798d5ad0c9", tris: 6600, tex: 256, drop: /^Default/, raw: true, fit: { slot: "head", size: 1.95, y: 0.05, z: 0.025 } },
  { id: "shotel", uid: "913667de0cef49b586fb427644df30bf", tris: 1600, tex: 256, fit: { slot: "back", size: 0.78, lay: true, rot: [0, 0, -18], y: 0.06 } },
  { id: "war_axe", uid: "2f2a744043044a11be8143b3e3d83341", tris: 1800, tex: 256, fit: { slot: "back", size: 0.7, lay: true, rot: [0, 0, 204], y: 0.08 } },
  { id: "iron_spear", uid: "f115418436394be99775e7e59732868b", tris: 900, tex: 256, fit: { slot: "back", size: 1.45, lay: true, rot: [0, 0, -24], y: 0.22 } },
  { id: "war_shield", uid: "d8ed2b4e8f98484bb409fb8004f08bac", tris: 1600, tex: 512, fit: { slot: "back", size: 0.62, lay: true, y: 0.0 } },
];

interface Her { skull: { c: number[]; r: number[] }; rest: Record<string, number[]>; scale: number }
function her(): Her {
  const b = readFileSync("src/world/human/op/jbw.bin");
  const h = JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString());
  return { skull: h.skull, rest: h.rest, scale: h.dyn.scale };
}

/** the model's world-space bounds after a turn */
function turned(_doc: Document, rot?: [number, number, number]): Matrix4 {
  return new Matrix4().makeRotationFromEuler(new Euler(...(rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180) as [number, number, number]));
}

/** Principal axes of a point set: unit eigenvectors and eigenvalues of its covariance (Jacobi). */
function principal(pts: Vector3[]): [Vector3[], number[]] {
  const c = new Vector3(); for (const p of pts) c.add(p); c.divideScalar(pts.length || 1);
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += d[i] * d[j] / pts.length; }
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(A[p][q]) < 1e-12) continue;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const ap = A[k][p], aq = A[k][q]; A[k][p] = cs * ap - sn * aq; A[k][q] = sn * ap + cs * aq; }
    for (let k = 0; k < 3; k++) { const ap = A[p][k], aq = A[q][k]; A[p][k] = cs * ap - sn * aq; A[q][k] = sn * ap + cs * aq; }
    for (let k = 0; k < 3; k++) { const vp = V[k][p], vq = V[k][q]; V[k][p] = cs * vp - sn * vq; V[k][q] = sn * vp + cs * vq; }
  }
  return [[0, 1, 2].map((j) => new Vector3(V[0][j], V[1][j], V[2][j]).normalize()), [A[0][0], A[1][1], A[2][2]]];
}

/** the matrix that puts the model (world space, turned) on her */
function fitMatrix(f: Fit, lo: Vector3, hi: Vector3, h: Her): Matrix4 {
  const size = new Vector3().subVectors(hi, lo), ctr = new Vector3().addVectors(lo, hi).multiplyScalar(0.5);
  const { c, r } = h.skull;
  let s = 1;
  const at = new Vector3();
  if (f.slot === "head") {
    s = (2 * r[0] * f.size) / size.x;
    // its top over her skull's top, centred over her head
    at.set(c[0] + (f.x ?? 0), c[1] + r[1] + (f.y ?? 0), c[2] + (f.z ?? 0));
    return new Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new Matrix4().makeScale(s, s, s)).multiply(new Matrix4().makeTranslation(-ctr.x, -hi.y, -ctr.z));
  }
  if (f.slot === "face") {
    s = f.size / size.y;
    // its back against her face: the front of her skull, at her eyes
    at.set(c[0] + (f.x ?? 0), (h.rest.eyeL[1] + h.rest.eyeR[1]) / 2 + (f.y ?? 0), c[2] + r[2] + (f.z ?? 0));
    return new Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new Matrix4().makeScale(s, s, s)).multiply(new Matrix4().makeTranslation(-ctr.x, -ctr.y, -lo.z));
  }
  // back: its longest side to `size`, its front against her back at the chest
  s = f.size / Math.max(size.x, size.y, size.z);
  const chest = h.rest.chest;
  at.set(chest[0] + (f.x ?? 0), chest[1] + (f.y ?? 0), -0.085 + (f.z ?? 0));
  return new Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new Matrix4().makeScale(s, s, s)).multiply(new Matrix4().makeTranslation(-ctr.x, -ctr.y, -hi.z));
}

async function bakeItem(io: NodeIO, it: KitSrc, h: Her): Promise<void> {
  const doc = await io.read(IN(it.uid));
  const root = doc.getRoot();
  for (const a of root.listAnimations()) a.dispose();
  // old spec-gloss materials (their colour in the extension) to metal-rough; parts left out
  await doc.transform(metalRough());
  if (it.drop) for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (it.drop.test(p.getMaterial()?.getName() ?? "")) p.dispose();
  // every mesh into world space, one node each, then the turn
  await doc.transform(flatten());
  let R = turned(doc, it.fit.rot);
  if (it.fit.lay) {
    // its principal axes (the spread of its vertices): the longest up (y), the thinnest front-to-back (z)
    const pts: Vector3[] = [];
    for (const n of root.listNodes()) {
      const m = n.getMesh(); if (!m) continue;
      const W = new Matrix4().fromArray(n.getWorldMatrix());
      for (const p of m.listPrimitives()) { const a = p.getAttribute("POSITION")!, v = [0, 0, 0]; for (let i = 0; i < a.getCount(); i++) pts.push(new Vector3().fromArray(a.getElement(i, v)).applyMatrix4(W)); }
    }
    const [vecs, vals] = principal(pts);
    const ord = [0, 1, 2].sort((x, y) => vals[x] - vals[y]); // thin … long
    const up = vecs[ord[2]], fwd = vecs[ord[0]], side = new Vector3().crossVectors(up, fwd).normalize();
    const L = new Matrix4().makeBasis(side, up, fwd).transpose();
    R = R.multiply(L);
    if (process.env.DBG) console.log(it.id, "spread", ord.map((k) => Math.sqrt(vals[k]).toFixed(2)));
  }
  for (const n of root.listNodes()) {
    const m = n.getMesh();
    n.setSkin(null);
    if (!m) continue;
    transformMesh(m, R.clone().multiply(new Matrix4().fromArray(n.getWorldMatrix())).toArray() as never);
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as never);
  }
  for (const s of root.listSkins()) s.dispose();
  for (const n of root.listNodes()) if (!n.getMesh() && !n.listChildren().length) n.dispose();
  // only what the game draws: positions, normals, one UV set; one colour map per material
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    for (const sem of p.listSemantics()) if (!["POSITION", "NORMAL", "TEXCOORD_0"].includes(sem)) p.setAttribute(sem, null);
    if (!it.tex) p.setAttribute("TEXCOORD_0", null);
  }
  for (const mat of root.listMaterials()) {
    mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
    if (!it.tex) mat.setBaseColorTexture(null);
    if (it.colour) mat.setBaseColorFactor([...it.colour, 1] as never);
    mat.setMetallicFactor(Math.min(mat.getMetallicFactor(), 0.6)).setRoughnessFactor(Math.max(0.35, mat.getRoughnessFactor()));
  }
  await doc.transform(prune(), dedup(), ...(it.raw ? [] : [weld()]), join({ keepMeshes: false, keepNamed: false }));
  // simplify to the budget
  await MeshoptSimplifier.ready;
  let tris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices()!.getCount() / 3;
  if (tris > it.tris && !it.raw) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: it.tris / tris, error: 0.06, lockBorder: false }));
  // its triangles wound the other way round (their normals face in)
  if (it.flip) for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const ix = p.getIndices()!, a = ix.getArray()!.slice();
    for (let t = 0; t < a.length; t += 3) { const x = a[t + 1]; a[t + 1] = a[t + 2]; a[t + 2] = x; }
    ix.setArray(a);
    const n = p.getAttribute("NORMAL");
    if (n) { const v = n.getArray()!.slice(); for (let i = 0; i < v.length; i++) v[i] = -v[i]; n.setArray(v); }
  }
  // normals where a model came without them (after simplifying: computing them unwelds)
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (!p.getAttribute("NORMAL")) { await doc.transform(normals({ overwrite: false }), weld()); break; }
  // onto her
  const bb = getBounds(root.listScenes()[0]);
  const F = fitMatrix(it.fit, new Vector3(...bb.min), new Vector3(...bb.max), h);
  for (const n of root.listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, F.toArray() as never); }
  if (it.tex) await doc.transform(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [it.tex, it.tex], quality: 80 }));
  await MeshoptEncoder.ready;
  await doc.transform(prune(), reorder({ encoder: MeshoptEncoder, target: "size" }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const bin = await io.writeBinary(doc);
  writeFileSync(`${OUT}/${it.id}.glb`, bin);
  let t2 = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) t2 += p.getIndices()!.getCount() / 3;
  const b2 = getBounds(root.listScenes()[0]);
  console.log(`${it.id.padEnd(13)} ${String(Math.round(tris)).padStart(6)} → ${String(Math.round(t2)).padStart(5)} tris, ${root.listMaterials().length} mat, ${(bin.byteLength / 1e3).toFixed(0).padStart(4)} KB  x ${b2.min[0].toFixed(2)}..${b2.max[0].toFixed(2)} y ${b2.min[1].toFixed(2)}..${b2.max[1].toFixed(2)} z ${b2.min[2].toFixed(2)}..${b2.max[2].toFixed(2)}`);
}

/** Her own long locs: the hair cut off in jbw-edit.ts, as a hair item (ochre, baked into vertex colours). */
async function bakeLocs(io: NodeIO, h: Her): Promise<void> {
  const { P, I } = await jbwWelded();
  const s = JSON.parse(readFileSync("dev/operator/out/jbw-seg-lab.json", "utf8"));
  const lab = new Uint8Array(Buffer.from(s.lab, "base64")), LOCS = (s.labels as string[]).indexOf("locs");
  const idx: number[] = [];
  for (let t = 0; t < I.length; t += 3) if (lab[I[t]] === LOCS && lab[I[t + 1]] === LOCS && lab[I[t + 2]] === LOCS) idx.push(I[t], I[t + 1], I[t + 2]);
  await MeshoptSimplifier.ready;
  const k = h.scale, Pk = P.map((x) => x * k);
  const [ix] = MeshoptSimplifier.simplify(Uint32Array.from(idx), Pk, 3, 5000 * 3, 0.02, []);
  const map = new Map<number, number>(), pos: number[] = [], col: number[] = [];
  const hash = (x: number) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
  const out = Array.from(ix, (v) => {
    let m = map.get(v);
    if (m === undefined) {
      m = map.size; map.set(v, m);
      pos.push(Pk[v * 3], Pk[v * 3 + 1], Pk[v * 3 + 2]);
      // red ochre (otjize), darker at the roots, a little variation strand to strand
      const y = P[v * 3 + 1], root = Math.min(1, Math.max(0, (1.86 - y) / 0.16)), n = 0.8 + 0.35 * hash(Math.round(P[v * 3] * 300) + Math.round(P[v * 3 + 2] * 300) * 7);
      col.push((0.06 + 0.24 * root) * n, (0.02 + 0.06 * root) * n, (0.012 + 0.025 * root) * n, 1);
    }
    return m;
  });
  const doc = new Document(), buf = doc.createBuffer();
  const prim = doc.createPrimitive()
    .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(Float32Array.from(pos)).setBuffer(buf))
    .setAttribute("COLOR_0", doc.createAccessor().setType("VEC4").setArray(Float32Array.from(col)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType("SCALAR").setArray(Uint32Array.from(out)).setBuffer(buf))
    .setMaterial(doc.createMaterial("locs").setRoughnessFactor(0.75).setMetallicFactor(0));
  doc.createScene().addChild(doc.createNode("locs").setMesh(doc.createMesh("locs").addPrimitive(prim as Primitive)));
  await MeshoptEncoder.ready;
  await doc.transform(normals({ overwrite: true }), reorder({ encoder: MeshoptEncoder, target: "size" }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeColor: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const bin = await io.writeBinary(doc);
  writeFileSync(`${OUT}/locs.glb`, bin);
  console.log(`locs          ${idx.length / 3} → ${out.length / 3} tris, vertex colours, ${(bin.byteLength / 1e3).toFixed(0)} KB`);
}

if (process.argv[1]?.endsWith("kit.ts")) {
  mkdirSync(OUT, { recursive: true });
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions([...ALL_EXTENSIONS, EXTTextureWebP]).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const h = her(), only = process.argv.slice(2);
  for (const it of KIT_SRC) if (!only.length || only.includes(it.id)) await bakeItem(io, it, h);
  // (1 Dec 2026, evening: her locs are back on her body, as sent: no longer an item. LOCS=1 bakes it, for comparing.)
  if (process.env.LOCS && (!only.length || only.includes("locs"))) await bakeLocs(io, h);
}
