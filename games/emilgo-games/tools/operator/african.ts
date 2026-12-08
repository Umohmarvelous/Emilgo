// Dev only: the African Warrior, the default operator (the owner's "African_warrior_stylized_[animated]", 7 Dec 2026),
// made light for the game WITHOUT touching his rig: his own 65-joint Mixamo skeleton, skin weights and clips stay as
// they are. What changes:
//   - three lighter levels for distance (LOD), each a new index list over his same vertices (meshopt simplify, seams
//     kept), as extra skinned meshes "lod0".."lod2" on his skin (the full one is level 3);
//   - his 4K PNG texture → a 2048 WebP;
//   - the clips the game doesn't use dropped (Agree_Gesture), each clip's redundant keys removed;
//   - meshopt-compressed (EXT_meshopt_compression: GLTFLoader + MeshoptDecoder in op.ts).
//   tsx tools/operator/african.ts   → src/world/human/op/african_warrior.glb
import { writeFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune, quantize, resample, textureCompress } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const SRC = "../../assets/models/characters/African_warrior_stylized_[animated].glb";
const OUT = "src/world/human/op/african_warrior.glb";
/** Triangles per level (0 far … 2 Medium; level 3 is the file's own ~15.5k). */
const LOD = [1800, 3600, 8000];
const DROP = new Set(["Agree_Gesture"]);
/** What skin paint looks like on his texture (hue as a fraction of the wheel, red either side of 0). Two ways, a vertex
 *  is skin by either:
 *  - ISLAND: his lit skin (the front) is painted a warmer brown: much of its whole UV island (from … to) is;
 *  - TRI: his shaded skin (the back) a mauve, near the red cloth's hue but less saturated: most of the triangle is. */
const SKIN_RULE = { hue: [0.012, 0.078], sat: [0.48, 0.86], val: [0.14, 0.76], island: [0.45, 0.7] };
const SKIN_TRI = { hue: [-0.02, 0.032], sat: [0.4, 0.79], val: [0.12, 0.7], tri: [0.3, 0.55] };
/** Vertices set by hand (their centre in metres, a radius): 1 skin, 0 not. */
/** Above this (m), his head's mauve is the headband's paint, not skin. */
const HEADBAND = 1.645;
const SKIN_FIX: { at: [number, number, number]; r: number; skin: number }[] = [
];
/** 8 Dec 2026 (the owner: his headband off, a bald head, the headdress sold in the store): a piece (island) of the
 *  mesh is his headdress (_HAT 1: the game hides it unless it's worn) when it sits round the head above HAT_LOW and
 *  isn't his scalp (a piece of SCALP triangles or more), or is a small strip hanging past his ears (the feathers). */
const HAT_LOW = 1.6;
const FEATHER = { tris: 40, x: 0.088, low: 1.44 };
/** The headband's pieces that hang lower (their triangles and middle height, m). */
const BAND: [number, number][] = [[110, 1.567]];
/** From here up (m), a piece is pressed in under the crown when he's bald (the band's pieces are painted all his skin). */
const PRESS = 1.55;
/** His bald crown (_HAT 2: drawn only without the headdress): his skull had no top under it, so a cap is made, fitted
 *  to his head round its rim (RIM, m: the brow line) and up to TOP, on his head bone, painted from his scalp. */
const RIM = 1.585;
const TOP = 1.705;
const CAP = { around: 32, up: 10 };
/** His skull: centre, radii (x, up, front) and the radius behind (m). */
const SKULL = { c: [0, 1.6, 0.012], r: [0.088, 0.1, 0.092], back: 0.09 };
/** Where his crown's paint is taken from (m): the back of his head, below the band. */
const PAINT = [0, 1.52, -0.09];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(SRC);
const root = doc.getRoot();

for (const a of root.listAnimations()) if (DROP.has(a.getName())) a.dispose();

const node = root.listNodes().find((n) => n.getMesh() && n.getSkin())!;
const prim = node.getMesh()!.listPrimitives()[0];
let pos = prim.getAttribute("POSITION")!.getArray() as Float32Array;
let idx = Uint32Array.from(prim.getIndices()!.getArray()!);
let full = idx.length / 3;
console.log(`african warrior: ${pos.length / 3} vertices, ${full} triangles, ${node.getSkin()!.listJoints().length} joints`);

// His skin, per vertex (_SKIN, 0 … 1): his texture paints skin and leather near the same browns, so the shader can't
// tell them apart by colour alone. The harness, belts and guards are modelled over the skin (their own triangles and
// islands), so each vertex is judged by the paint round it (SKIN_RULE, SKIN_TRI: sampled inside the triangles); the
// shader then re-checks each texel (warriorNative.ts: real skin tones), and no dye ever lands on skin.
// Set by hand: SKIN_FIX (a centre); never skin: the headdress's feathers and his shin guards (painted in skin colours).
{
  const img = root.listTextures()[0].getImage()!;
  const { data, info } = await sharp(Buffer.from(img)).raw().toBuffer({ resolveWithObject: true });
  const uv = prim.getAttribute("TEXCOORD_0")!.getArray()!;
  const N = pos.length / 3;
  const par = Int32Array.from({ length: N }, (_, i) => i);
  const find = (x: number): number => (par[x] === x ? x : (par[x] = find(par[x])));
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]); par[find(idx[t + 1])] = a; par[find(idx[t + 2])] = a; }
  const like = (r: { hue: number[]; sat: number[]; val: number[] }, u: number, v: number) => {
    const o = (Math.min(info.height - 1, Math.floor(v * info.height)) * info.width + Math.min(info.width - 1, Math.floor(u * info.width))) * info.channels;
    const R = data[o] / 255, G = data[o + 1] / 255, B = data[o + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    let h = mx > mn ? (mx === R ? ((G - B) / (mx - mn) + 6) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4) / 6 : 0;
    if (h > 0.5) h -= 1;
    const s = mx ? (mx - mn) / mx : 0;
    return h > r.hue[0] && h < r.hue[1] && s > r.sat[0] && s < r.sat[1] && mx > r.val[0] && mx < r.val[1];
  };
  const SAMPLES = [[1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2], [0.45, 0.45], [0.1, 0.45], [0.45, 0.1], [0.7, 0.15], [0.15, 0.7]];
  const ramp = (x: number, [a, b]: number[]) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const isl = new Map<number, { k: number; n: number; y: number; t: number }>();
  const triW = new Float32Array(idx.length / 3);
  const zoneOf = new Uint8Array(idx.length / 3);
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    const st = isl.get(r) ?? { k: 0, n: 0, y: 0, t: 0 };
    let k = 0;
    for (const [a, b] of SAMPLES) {
      const w0 = 1 - a - b;
      const u = uv[idx[t] * 2] * w0 + uv[idx[t + 1] * 2] * a + uv[idx[t + 2] * 2] * b;
      const v = uv[idx[t] * 2 + 1] * w0 + uv[idx[t + 1] * 2 + 1] * a + uv[idx[t + 2] * 2 + 1] * b;
      st.n++;
      if (like(SKIN_RULE, u, v)) st.k++;
      if (like(SKIN_TRI, u, v)) k++;
    }
    const y = (pos[idx[t] * 3 + 1] + pos[idx[t + 1] * 3 + 1] + pos[idx[t + 2] * 3 + 1]) / 3;
    st.y += y;
    st.t++;
    isl.set(r, st);
    triW[t / 3] = ramp(k / SAMPLES.length, SKIN_TRI.tri);
    zoneOf[t / 3] = y > 1.74 || (y > 0.12 && y < 0.43) ? 0 : 1;
  }
  // A vertex is skin by the most skin-like triangle round it outside the no-skin zones (a zoned triangle doesn't
  // un-skin its neighbours: the calf right above a shin guard stays skin).
  const w = new Float32Array(N);
  // (_MAUVE: where the skin is the shaded mauve, the shader lets its hue reach the red: elsewhere red paint on skin,
  // the headband's, is not skin)
  const mauve = new Float32Array(N);
  const islW = (i: number) => {
    const st = isl.get(find(i))!;
    // (whole pieces round the head: the headband, the feathers hanging past it)
    const cy = st.y / st.t;
    return cy > 1.74 || (cy > 1.58 && st.t < 90) ? -1 : ramp(st.k / st.n, SKIN_RULE.island);
  };
  for (let t = 0; t < idx.length; t += 3) {
    if (!zoneOf[t / 3]) continue;
    for (let j = 0; j < 3; j++) {
      const i = idx[t + j];
      const iw = islW(i);
      if (iw < 0) continue;
      w[i] = Math.max(w[i], triW[t / 3], iw);
      mauve[i] = Math.max(mauve[i], triW[t / 3]);
    }
  }
  let skinV = 0;
  for (let i = 0; i < N; i++) {
    const fix = SKIN_FIX.find((f) => Math.hypot(f.at[0] - pos[i * 3], f.at[1] - pos[i * 3 + 1], f.at[2] - pos[i * 3 + 2]) < f.r);
    if (fix) w[i] = fix.skin;
    if (pos[i * 3 + 1] > HEADBAND) mauve[i] = 0;
    if (w[i] > 0.5) skinV++;
  }
  // His headdress, by whole pieces (islands).
  const hat = new Float32Array(N);
  const cx = new Map<number, [number, number]>();
  for (let i = 0; i < N; i++) { const r = find(i); const c = cx.get(r) ?? [0, 0]; c[0] += pos[i * 3]; c[1]++; cx.set(r, c); }
  let hatT = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    const st = isl.get(r)!;
    const cy = st.y / st.t;
    const x = cx.get(r)!;
    const feather = st.t <= FEATHER.tris && cy >= FEATHER.low && Math.abs(x[0] / x[1]) >= FEATHER.x && cy < 1.75;
    const band = BAND.some(([n, y]) => n === st.t && Math.abs(cy - y) < 0.002);
    if (cy >= HAT_LOW || feather || band) { for (let j = 0; j < 3; j++) hat[idx[t + j]] = 1; hatT++; }
  }
  console.log(`  headdress: ${hatT} triangles`);

  // His bald crown: an ellipsoid fitted to his skull (its outline at brow height and above, measured: x ±0.085,
  // z −0.08 … +0.10, the scalp's top 1.69), from the brow line up.
  const jn = node.getSkin()!.listJoints().findIndex((j) => /Head$/.test(j.getName()));
  const JA = prim.getAttribute("JOINTS_0")!.getArray()!;
  const WA = prim.getAttribute("WEIGHTS_0")!.getArray()!;
  // (painted with one clean texel of his skin: of his head's skin round the back, the one nearest its median colour)
  const texel = (i: number) => {
    const o = (Math.min(info.height - 1, Math.floor(uv[i * 2 + 1] * info.height)) * info.width + Math.min(info.width - 1, Math.floor(uv[i * 2] * info.width))) * info.channels;
    return [data[o], data[o + 1], data[o + 2]];
  };
  const cand: number[] = [];
  for (let i = 0; i < N; i++) if (!hat[i] && w[i] > 0.9 && pos[i * 3 + 1] > 1.42 && pos[i * 3 + 1] < RIM && pos[i * 3 + 2] < 0.02) cand.push(i);
  const med = [0, 1, 2].map((k) => cand.map((i) => texel(i)[k]).sort((p, q) => p - q)[cand.length >> 1]);
  let skinAt = cand[0];
  {
    let bd = 1e9;
    for (const i of cand) { const c = texel(i); const d = (c[0] - med[0]) ** 2 + (c[1] - med[1]) ** 2 + (c[2] - med[2]) ** 2; if (d < bd) (bd = d), (skinAt = i); }
  }
  const A = CAP.around, U = CAP.up;
  const M = A * U + 1;
  const cpos = new Float32Array(M * 3);
  const ph0 = Math.asin((RIM - SKULL.c[1]) / SKULL.r[1]);
  for (let u = 0; u < U; u++) {
    const ph = ph0 + (u / U) * (Math.PI / 2 - ph0);
    for (let a = 0; a < A; a++) {
      const th = (a / A) * Math.PI * 2;
      const k = (u * A + a) * 3;
      const rz = Math.sin(th) > 0 ? SKULL.r[2] : SKULL.back;
      cpos[k] = SKULL.c[0] + Math.cos(th) * Math.cos(ph) * SKULL.r[0];
      cpos[k + 1] = SKULL.c[1] + Math.sin(ph) * SKULL.r[1];
      cpos[k + 2] = SKULL.c[2] + Math.sin(th) * Math.cos(ph) * rz;
    }
  }
  cpos.set([SKULL.c[0], SKULL.c[1] + SKULL.r[1], SKULL.c[2]], (M - 1) * 3);
  const mx0 = SKULL.c[0], mz0 = SKULL.c[2];
  const ctri: number[] = [];
  for (let u = 0; u < U - 1; u++)
    for (let a = 0; a < A; a++) {
      const p0 = N + u * A + a, p1 = N + u * A + ((a + 1) % A), p2 = p0 + A, p3 = p1 + A;
      ctri.push(p0, p2, p1, p1, p2, p3);
    }
  for (let a = 0; a < A; a++) ctri.push(N + (U - 1) * A + a, N + M - 1, N + (U - 1) * A + ((a + 1) % A));
  // (wound outward: flip if the first one faces in)
  {
    const [i0, i1, i2] = [ctri[0] - N, ctri[1] - N, ctri[2] - N];
    const e1 = [0, 1, 2].map((k) => cpos[i1 * 3 + k] - cpos[i0 * 3 + k]);
    const e2 = [0, 1, 2].map((k) => cpos[i2 * 3 + k] - cpos[i0 * 3 + k]);
    const nx = e1[1] * e2[2] - e1[2] * e2[1], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const out = (cpos[i0 * 3] - mx0) * nx + (cpos[i0 * 3 + 2] - mz0) * nz;
    if (out < 0) for (let t = 0; t < ctri.length; t += 3) [ctri[t + 1], ctri[t + 2]] = [ctri[t + 2], ctri[t + 1]];
  }
  // Normals: the faces' round each vertex.
  const cnor = new Float32Array(M * 3);
  for (let t = 0; t < ctri.length; t += 3) {
    const [a, b, c] = [ctri[t] - N, ctri[t + 1] - N, ctri[t + 2] - N];
    const e1 = [0, 1, 2].map((k) => cpos[b * 3 + k] - cpos[a * 3 + k]);
    const e2 = [0, 1, 2].map((k) => cpos[c * 3 + k] - cpos[a * 3 + k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) cnor[v * 3 + k] += n[k];
  }
  for (let v = 0; v < M; v++) { const l = Math.hypot(cnor[v * 3], cnor[v * 3 + 1], cnor[v * 3 + 2]) || 1; for (let k = 0; k < 3; k++) cnor[v * 3 + k] /= l; }
  const cuv = new Float32Array(M * 2);
  for (let v = 0; v < M; v++) { cuv[v * 2] = uv[skinAt * 2]; cuv[v * 2 + 1] = uv[skinAt * 2 + 1]; }
  const grow = <T extends Float32Array | Uint8Array>(src: T, add: ArrayLike<number>): T => {
    const o = new (src.constructor as { new (n: number): T })(src.length + add.length);
    o.set(src);
    o.set(add, src.length);
    return o;
  };
  const cj = new Uint8Array(M * 4), cw = new Float32Array(M * 4);
  for (let v = 0; v < M; v++) { cj[v * 4] = jn; cw[v * 4] = 1; }
  // The band's pieces that are his skin too (BAND), and any other piece of his head poking out through the crown:
  // drawn bald as a copy pressed in under the crown, the band's whole piece and whatever is pressed
  // painted his skin; under the headdress, as they are.
  const qOf = (x: number, y: number, z: number) =>
    Math.hypot((x - SKULL.c[0]) / SKULL.r[0], (y - SKULL.c[1]) / SKULL.r[1], (z - SKULL.c[2]) / (z - SKULL.c[2] > 0 ? SKULL.r[2] : SKULL.back));
  const isBand = (r: number) => { const st = isl.get(r)!; return BAND.some(([n, y]) => n === st.t && Math.abs(st.y / st.t - y) < 0.002); };
  const pokes = new Set<number>();
  for (let i = 0; i < N; i++) if (!hat[i] && pos[i * 3 + 1] > RIM && qOf(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) > 1) pokes.add(find(i));
  for (let i = 0; i < N; i++) if (isBand(find(i))) pokes.add(find(i));
  const inBand = new Set<number>();
  for (let t = 0; t < idx.length; t += 3) if (pokes.has(find(idx[t]))) for (let j = 0; j < 3; j++) inBand.add(idx[t + j]);
  // (the originals: drawn only under the headdress)
  for (const i of inBand) hat[i] = 1;
  const dupOf = new Map<number, number>();
  for (const i of inBand) dupOf.set(i, N + M + dupOf.size);
  const D = dupOf.size;
  const dpos = new Float32Array(D * 3), dnor = new Float32Array(D * 3), duv = new Float32Array(D * 2), dj = new Uint8Array(D * 4), dw = new Float32Array(D * 4);
  const dsk = new Float32Array(D), dma = new Float32Array(D);
  const NOR = prim.getAttribute("NORMAL")!.getArray()!;
  for (const [i, n] of dupOf) {
    const k = n - N - M;
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const q = qOf(x, y, z);
    const press = y > PRESS && q > 0.985;
    if (press) {
      const f = 0.985 / q;
      x = SKULL.c[0] + (x - SKULL.c[0]) * f;
      y = SKULL.c[1] + (y - SKULL.c[1]) * f;
      z = SKULL.c[2] + (z - SKULL.c[2]) * f;
    }
    dpos.set([x, y, z], k * 3);
    dnor.set([NOR[i * 3], NOR[i * 3 + 1], NOR[i * 3 + 2]], k * 3);
    const hi = press || isBand(find(i));
    duv.set(hi ? [uv[skinAt * 2], uv[skinAt * 2 + 1]] : [uv[i * 2], uv[i * 2 + 1]], k * 2);
    for (let c = 0; c < 4; c++) { dj[k * 4 + c] = JA[i * 4 + c]; dw[k * 4 + c] = WA[i * 4 + c]; }
    dsk[k] = hi ? 1 : w[i];
    dma[k] = mauve[i];
  }
  const dtri: number[] = [];
  for (let t = 0; t < idx.length; t += 3) if (dupOf.has(idx[t]) && dupOf.has(idx[t + 1]) && dupOf.has(idx[t + 2])) dtri.push(dupOf.get(idx[t])!, dupOf.get(idx[t + 1])!, dupOf.get(idx[t + 2])!);
  const cat = <T extends Float32Array | Uint8Array>(a: T, b: T): T => grow(a, b);
  const set = (name: string, arr: Float32Array | Uint8Array) => prim.getAttribute(name)!.setArray(arr);
  pos = grow(grow(pos, cpos), dpos);
  set("POSITION", pos);
  set("NORMAL", grow(grow(NOR as Float32Array, cnor), dnor));
  set("TEXCOORD_0", grow(grow(uv as Float32Array, cuv), duv));
  set("JOINTS_0", grow(grow(JA as Uint8Array, cj), dj));
  set("WEIGHTS_0", grow(grow(WA as Float32Array, cw), dw));
  const add = (name: string, a: Float32Array, cap: number, dup: Float32Array) =>
    prim.setAttribute(name, doc.createAccessor().setType("SCALAR").setArray(cat(grow(a, new Float32Array(M).fill(cap)), dup)).setBuffer(root.listBuffers()[0]));
  add("_SKIN", w, 1, dsk);
  add("_MAUVE", mauve, 0, dma);
  add("_HAT", hat, 2, new Float32Array(D).fill(2));
  idx = Uint32Array.from([...idx, ...ctri, ...dtri]);
  prim.setIndices(doc.createAccessor().setType("SCALAR").setArray(idx).setBuffer(root.listBuffers()[0]));
  full = idx.length / 3;
  console.log(`  bald crown: ${M} vertices, ${ctri.length / 3} triangles (painted from vertex ${skinAt}); the pieces pressed in, bald: ${pokes.size}, ${D} vertices, ${dtri.length / 3} triangles`);
  console.log(`  skin: ${skinV} of ${N} vertices`);
}

const parent = root.listNodes().find((n) => n.listChildren().includes(node));
LOD.forEach((tris, level) => {
  const [ix, err] = MeshoptSimplifier.simplify(idx, pos, 3, tris * 3, 0.08, []);
  const p = prim.clone();
  p.setIndices(doc.createAccessor().setType("SCALAR").setArray(Uint32Array.from(ix)).setBuffer(root.listBuffers()[0]));
  const mesh = doc.createMesh(`lod${level}`).addPrimitive(p);
  const n = doc.createNode(`lod${level}`).setMesh(mesh).setSkin(node.getSkin());
  (parent ?? root.listScenes()[0]).addChild(n);
  console.log(`  level ${level}: ${ix.length / 3} triangles (error ${err.toFixed(4)})`);
});
console.log(`  level 3: ${full} triangles`);

await doc.transform(
  resample(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [2048, 2048], quality: 80 }),
  prune({ keepLeaves: true }),
  // (Not POSITION: quantized positions put a scale into the bind matrices, and the game reads his rest joints and
  // bone frames from those in metres.)
  quantize({ pattern: /^(NORMAL|TEXCOORD_0|WEIGHTS_0)$/, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 8 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const bin = await io.writeBinary(doc);
writeFileSync(OUT, bin);
console.log(`→ ${OUT}: ${(bin.byteLength / 1e6).toFixed(2)} MB, clips ${root.listAnimations().map((a) => a.getName()).join(", ")}`);
