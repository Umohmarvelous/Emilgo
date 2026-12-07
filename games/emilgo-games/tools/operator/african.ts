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
