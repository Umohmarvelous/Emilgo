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

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(SRC);
const root = doc.getRoot();

for (const a of root.listAnimations()) if (DROP.has(a.getName())) a.dispose();

const node = root.listNodes().find((n) => n.getMesh() && n.getSkin())!;
const prim = node.getMesh()!.listPrimitives()[0];
const pos = prim.getAttribute("POSITION")!.getArray() as Float32Array;
const idx = Uint32Array.from(prim.getIndices()!.getArray()!);
const full = idx.length / 3;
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
  prim.setAttribute("_SKIN", doc.createAccessor().setType("SCALAR").setArray(w).setBuffer(root.listBuffers()[0]));
  prim.setAttribute("_MAUVE", doc.createAccessor().setType("SCALAR").setArray(mauve).setBuffer(root.listBuffers()[0]));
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
