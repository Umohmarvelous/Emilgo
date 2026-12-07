// Dev only: the owner's rigged mannequin ("StichlessMannequin-[animated]", 7 Dec 2026): what other players look like
// in the lobby rooms unless they bought a body (the owner, 1 Dec). His own Unreal-style skeleton (66 joints: root,
// pelvis, spine_01–03 …) and clips stay his; the bake only puts the file in the game's terms:
//   - centimetres → metres (the mesh, the joints, the clips' moves, the bind);
//   - the root joint's turn (−90° about X, the exporter's Z-up) folded into the pelvis, so the root rests unturned at
//     the origin and the pelvis moves in his mesh's space, as the African Warrior's hips do (warriorNative.ts);
//   - welded (the file comes unindexed), lightened to 10k triangles plus three distance levels on the same skin;
//   - a plain studio-mannequin finish (the file has no texture), meshopt-compressed.
//   tsx tools/operator/mannequin.ts   → src/world/human/op/mannequin.glb
import { writeFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune, quantize, resample, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { Matrix4, Quaternion, Vector3 } from "three";

const SRC = "../../assets/models/characters/StichlessMannequin-[animated].glb";
const OUT = "src/world/human/op/mannequin.glb";
const CM = 0.01;
/** Triangles per level (0 far … 3 the lobby's). */
const LOD = [1500, 3000, 6000, 10000];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(SRC);
const R = doc.getRoot();
const skin = R.listSkins()[0];
const joints = skin.listJoints();
const root = joints.find((j) => j.getName() === "root")!;
const pelvis = joints.find((j) => j.getName() === "pelvis")!;

// The root's turn and place, folded into the pelvis (its rest and every key of its clips).
const rq = new Quaternion(...root.getRotation());
const rt = new Vector3(...root.getTranslation());
const fold = (t: number[]) => new Vector3(...t).applyQuaternion(rq).add(rt);
pelvis.setRotation(rq.clone().multiply(new Quaternion(...pelvis.getRotation())).toArray() as never);
pelvis.setTranslation(fold(pelvis.getTranslation()).toArray() as never);
root.setRotation([0, 0, 0, 1]).setTranslation([0, 0, 0]);
for (const a of R.listAnimations()) {
  for (const c of a.listChannels()) {
    const n = c.getTargetNode();
    const out = c.getSampler()!.getOutput()!;
    const v = out.getArray()!.slice() as Float32Array;
    if (n === root) {
      c.dispose();
      continue;
    }
    if (n === pelvis && c.getTargetPath() === "rotation")
      for (let i = 0; i < v.length; i += 4) new Quaternion().fromArray(v, i).premultiply(rq).toArray(v, i);
    if (c.getTargetPath() === "translation")
      for (let i = 0; i < v.length; i += 3) {
        const p = n === pelvis ? fold([v[i], v[i + 1], v[i + 2]]) : new Vector3(v[i], v[i + 1], v[i + 2]);
        p.multiplyScalar(CM).toArray(v, i);
      }
    out.setArray(v);
  }
}
// Metres: the joints' rest places, the bind (rotation kept, place scaled; the root's now identity), the mesh.
for (const j of joints) if (j !== root) j.setTranslation(new Vector3(...j.getTranslation()).multiplyScalar(CM).toArray() as never);
const ibm = skin.getInverseBindMatrices()!;
const m = ibm.getArray()!.slice() as Float32Array;
for (let k = 0; k < joints.length; k++) {
  if (joints[k] === root) new Matrix4().identity().toArray(m, k * 16);
  else for (const e of [12, 13, 14]) m[k * 16 + e] *= CM;
}
ibm.setArray(m);
await doc.transform(weld());
const node = R.listNodes().find((n) => n.getMesh() && n.getSkin())!;
const prim = node.getMesh()!.listPrimitives()[0];
const P = prim.getAttribute("POSITION")!;
const pa = P.getArray()!.slice() as Float32Array;
for (let i = 0; i < pa.length; i++) pa[i] *= CM;
P.setArray(pa);
const idx = Uint32Array.from(prim.getIndices()!.getArray()!);
console.log(`mannequin: ${pa.length / 3} vertices (welded), ${idx.length / 3} triangles, ${joints.length} joints, clips ${R.listAnimations().map((a) => a.getName()).join(", ")}`);

// The lobby's level replaces his own index list; the lighter ones ride beside it on his skin.
const parent = R.listNodes().find((n) => n.listChildren().includes(node));
const simp = (tris: number) => Uint32Array.from(MeshoptSimplifier.simplify(idx, pa, 3, Math.min(idx.length, tris * 3), 0.08, [])[0]);
prim.setIndices(doc.createAccessor().setType("SCALAR").setArray(simp(LOD[3])).setBuffer(R.listBuffers()[0]));
LOD.slice(0, 3).forEach((tris, level) => {
  const p = prim.clone();
  p.setIndices(doc.createAccessor().setType("SCALAR").setArray(simp(tris)).setBuffer(R.listBuffers()[0]));
  const n = doc.createNode(`lod${level}`).setMesh(doc.createMesh(`lod${level}`).addPrimitive(p)).setSkin(skin);
  (parent ?? R.listScenes()[0]).addChild(n);
  console.log(`  level ${level}: ${p.getIndices()!.getCount() / 3} triangles`);
});
console.log(`  level 3: ${prim.getIndices()!.getCount() / 3} triangles`);
// A studio mannequin: pale warm grey, a soft sheen.
for (const mat of R.listMaterials()) mat.setBaseColorFactor([0.74, 0.72, 0.69, 1]).setRoughnessFactor(0.55).setMetallicFactor(0);

await doc.transform(resample(), prune({ keepLeaves: true }), quantize({ pattern: /^(NORMAL|WEIGHTS_0)$/, quantizeNormal: 10, quantizeWeight: 8 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const bin = await io.writeBinary(doc);
writeFileSync(OUT, bin);
console.log(`→ ${OUT}: ${(bin.byteLength / 1e6).toFixed(2)} MB`);
