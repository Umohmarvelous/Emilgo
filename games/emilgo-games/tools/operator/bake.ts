// The operator bake (dev only, not the game): builds the outfit-as-body form at four detail
// levels from the one sculpt and writes, to dev/operator/out (gitignored):
//   form-<lod>.json   the viewer's compact form (base64 of pack.ts)
//   ashe-<lod>.glb    a skinned glTF on the game's 57 bones, meshopt-compressed, a primitive per
//                     material, the shading zone as _ZONE (the procedural shaders key off it)
//   ../../node_modules/.bin/tsx tools/operator/bake.ts [hero,lod0,...]
import { mkdirSync, writeFileSync } from "node:fs";
import { Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import type { BufferGeometry } from "three";
import { BONES, PARENT, type BoneName } from "../../src/world/human/skeleton";
import { REST } from "../../dev/operator/lib/sdf";
import { MATS, buildForm, merge } from "../../dev/operator/lib/form";
import { packForm } from "../../dev/operator/lib/pack";

export const LODS: Record<string, number> = { hero: 0.72, lod0: 0.33, lod1: 0.22, lod2: 0.14 };
const want = process.argv[2]?.split(",") ?? Object.keys(LODS);
mkdirSync("dev/operator/out", { recursive: true });

// rough PBR factors per material for engines that don't run our shaders
const PBR: Record<string, [number[], number, number]> = {
  suit: [[0.105, 0.016, 0.013, 1], 0, 0.5], skin: [[0.07, 0.032, 0.02, 1], 0, 0.5], glove: [[0.012, 0.011, 0.011, 1], 0, 0.42],
  boot: [[0.02, 0.012, 0.009, 1], 0, 0.32], eye: [[0.8, 0.78, 0.74, 1], 0, 0.1], gold: [[0.86, 0.6, 0.24, 1], 1, 0.22],
  bronze: [[0.56, 0.35, 0.16, 1], 1, 0.35], strap: [[0.012, 0.012, 0.02, 1], 0, 0.45], beads: [[0.3, 0.2, 0.12, 1], 0, 0.25],
  flap: [[0.085, 0.04, 0.02, 1], 0, 0.55], veil: [[0.8, 0.72, 0.6, 0.6], 0.4, 0.2], wood: [[0.025, 0.014, 0.008, 1], 0, 0.36],
  iron: [[0.08, 0.078, 0.075, 1], 1, 0.4],
};

async function glb(g: BufferGeometry, name: string): Promise<number> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const joints = BONES.map((n) => {
    const r = REST[n as BoneName], p = PARENT[n as BoneName];
    const pr = p ? REST[p] : { x: 0, y: 0, z: 0 };
    return doc.createNode(n).setTranslation([r.x - pr.x, r.y - pr.y, r.z - pr.z]);
  });
  BONES.forEach((n, i) => {
    const p = PARENT[n as BoneName];
    if (p) joints[BONES.indexOf(p)].addChild(joints[i]);
  });
  const ibm = new Float32Array(16 * BONES.length);
  BONES.forEach((n, i) => {
    const r = REST[n as BoneName];
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -r.x, -r.y, -r.z, 1], i * 16);
  });
  const skin = doc.createSkin("ashe").setSkeleton(joints[0]).setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(ibm).setBuffer(buffer));
  joints.forEach((j) => skin.addJoint(j));
  const A = (type: "VEC2" | "VEC3" | "VEC4" | "SCALAR", arr: ArrayLike<number> & { buffer: ArrayBufferLike }, norm = false) =>
    doc.createAccessor().setType(type).setArray(arr as never).setBuffer(buffer).setNormalized(norm);
  const pos = A("VEC3", g.attributes.position.array as Float32Array);
  const nrm = A("VEC3", g.attributes.normal.array as Float32Array);
  const uv = A("VEC2", g.attributes.uv.array as Float32Array);
  const jn = A("VEC4", Uint16Array.from(g.attributes.skinIndex.array as ArrayLike<number>));
  const wt = A("VEC4", g.attributes.skinWeight.array as Float32Array);
  const zone = A("SCALAR", Float32Array.from(g.attributes.zone.array as ArrayLike<number>));
  const index = g.index!.array as ArrayLike<number>;
  const mesh = doc.createMesh("ashe");
  for (const grp of g.groups) {
    const m = MATS[grp.materialIndex ?? 0];
    const [c, metal, rough] = PBR[m];
    const mat = doc.createMaterial(m).setBaseColorFactor(c as [number, number, number, number]).setMetallicFactor(metal).setRoughnessFactor(rough);
    if (m === "veil") mat.setAlphaMode("BLEND").setDoubleSided(true);
    const ix = new Uint32Array(grp.count);
    for (let i = 0; i < grp.count; i++) ix[i] = index[grp.start + i];
    const prim = doc.createPrimitive().setMaterial(mat).setIndices(A("SCALAR", ix))
      .setAttribute("POSITION", pos).setAttribute("NORMAL", nrm).setAttribute("TEXCOORD_0", uv)
      .setAttribute("JOINTS_0", jn).setAttribute("WEIGHTS_0", wt).setAttribute("_ZONE", zone);
    mesh.addPrimitive(prim);
  }
  const body = doc.createNode("ashe").setMesh(mesh).setSkin(skin);
  doc.createScene("ashe").addChild(joints[0]).addChild(body);
  await MeshoptEncoder.ready;
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const bin = await io.writeBinary(doc);
  writeFileSync(`dev/operator/out/${name}.glb`, bin);
  return bin.byteLength;
}

for (const lod of want) {
  const t0 = performance.now();
  const q = LODS[lod];
  const { geometry, tris } = merge(await buildForm(q));
  const pack = packForm(geometry, tris, q);
  writeFileSync(`dev/operator/out/form-${lod}.json`, JSON.stringify({ format: "ashe-form-2", lod, bin: Buffer.from(pack).toString("base64") }));
  const glbBytes = await glb(geometry, `ashe-${lod}`);
  const total = Object.values(tris).reduce((a, b) => a + b, 0);
  const per = geometry.groups.map((gr) => `${MATS[gr.materialIndex ?? 0]} ${gr.count / 3}`).join(", ");
  console.log(`${lod.padEnd(5)} q=${q}  ${String(total).padStart(7)} tris  ${geometry.groups.length} draws  view ${(pack.length / 1e6).toFixed(2)} MB  glb ${(glbBytes / 1e6).toFixed(2)} MB  ${((performance.now() - t0) / 1000).toFixed(0)} s\n      ${per}`);
}
