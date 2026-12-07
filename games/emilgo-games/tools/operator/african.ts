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
/** What skin paint looks like on his texture (hue as a fraction of the wheel, red either side of 0), and how much of an island must be. */
const SKIN_RULE = { hue: [0.012, 0.078], sat: [0.48, 0.86], val: [0.14, 0.76], island: [0.45, 0.7] };
/** Islands set by hand (their centre in metres, a radius): 1 skin, 0 not. */
const SKIN_FIX: { at: [number, number, number]; r: number; skin: number }[] = [];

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

// His skin, per vertex (_SKIN, 0 … 1): his texture paints skin and leather the same orange-brown, so the shader can't
// tell them apart by colour alone. Each UV island (a chart of the texture) is judged by how much of it is skin-like
// paint (warm hue, the skin's saturation and brightness: sampled inside its triangles); the shader then re-checks each
// texel (warriorNative.ts: real skin tones). Islands the rule gets wrong are set by hand (SKIN_FIX: their centre).
{
  const img = root.listTextures()[0].getImage()!;
  const { data, info } = await sharp(Buffer.from(img)).raw().toBuffer({ resolveWithObject: true });
  const uv = prim.getAttribute("TEXCOORD_0")!.getArray()!;
  const N = pos.length / 3;
  const par = Int32Array.from({ length: N }, (_, i) => i);
  const find = (x: number): number => (par[x] === x ? x : (par[x] = find(par[x])));
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]); par[find(idx[t + 1])] = a; par[find(idx[t + 2])] = a; }
  const skinlike = (u: number, v: number) => {
    const o = (Math.min(info.height - 1, Math.floor(v * info.height)) * info.width + Math.min(info.width - 1, Math.floor(u * info.width))) * info.channels;
    const R = data[o] / 255, G = data[o + 1] / 255, B = data[o + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    let h = mx > mn ? (mx === R ? ((G - B) / (mx - mn) + 6) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4) / 6 : 0;
    if (h > 0.5) h -= 1;
    const s = mx ? (mx - mn) / mx : 0;
    return h > SKIN_RULE.hue[0] && h < SKIN_RULE.hue[1] && s > SKIN_RULE.sat[0] && s < SKIN_RULE.sat[1] && mx > SKIN_RULE.val[0] && mx < SKIN_RULE.val[1];
  };
  const isl = new Map<number, { k: number; n: number; c: number[]; t: number }>();
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    const st = isl.get(r) ?? { k: 0, n: 0, c: [0, 0, 0], t: 0 };
    st.t++;
    for (let j = 0; j < 3; j++) for (let a = 0; a < 3; a++) st.c[a] += pos[idx[t + j] * 3 + a] / 3;
    for (const [a, b] of [[1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2], [0.45, 0.45], [0.1, 0.45]]) {
      const w0 = 1 - a - b;
      st.n++;
      if (skinlike(uv[idx[t] * 2] * w0 + uv[idx[t + 1] * 2] * a + uv[idx[t + 2] * 2] * b, uv[idx[t] * 2 + 1] * w0 + uv[idx[t + 1] * 2 + 1] * a + uv[idx[t + 2] * 2 + 1] * b)) st.k++;
    }
    isl.set(r, st);
  }
  const w = new Float32Array(N);
  let skinTris = 0;
  for (let i = 0; i < N; i++) {
    const st = isl.get(find(i));
    if (!st) continue;
    const fr = st.k / st.n;
    const c = st.c.map((x) => x / st.t);
    const fix = SKIN_FIX.find((f) => Math.hypot(f.at[0] - c[0], f.at[1] - c[1], f.at[2] - c[2]) < f.r);
    // (the headdress's feathers and his shin guards are painted in the skin's colours too: never skin)
    // (and the feathers hanging past his head: small islands above the neck)
    const zone = c[1] > 1.74 || (c[1] > 0.12 && c[1] < 0.43) || (c[1] > 1.58 && st.t < 90) ? 0 : 1;
    w[i] = fix ? fix.skin : zone * Math.min(1, Math.max(0, (fr - SKIN_RULE.island[0]) / (SKIN_RULE.island[1] - SKIN_RULE.island[0])));
  }
  for (const st of isl.values()) if (st.k / st.n > SKIN_RULE.island[1]) skinTris += st.t;
  prim.setAttribute("_SKIN", doc.createAccessor().setType("SCALAR").setArray(w).setBuffer(root.listBuffers()[0]));
  console.log(`  skin: ${isl.size} islands, ~${skinTris} triangles judged skin`);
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
