// Dev only: the owner's second Sketchfab model, "Jungle Beaded Warrior" by kmkrtchyan70 (CC BY 4.0,
// made with Meshy AI). Step 1: what is in the file (nodes, attributes, texture, size, pieces).
//   tsx tools/operator/warrior.ts <model.glb>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const [inp] = process.argv.slice(2);
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(inp);
const root = doc.getRoot();
console.log(`scenes ${root.listScenes().length}, nodes ${root.listNodes().length}, meshes ${root.listMeshes().length}, materials ${root.listMaterials().length}, textures ${root.listTextures().length}, skins ${root.listSkins().length}, animations ${root.listAnimations().length}`);
console.log("extensions used:", root.listExtensionsUsed().map((e) => e.extensionName).join(", ") || "none");
for (const t of root.listTextures()) console.log(`texture ${t.getName() || "(unnamed)"} ${t.getMimeType()} ${t.getSize()?.join("x")} ${(t.getImage()?.byteLength ?? 0) / 1e6} MB`);
for (const m of root.listMaterials()) {
  const slots = ["BaseColor", "MetallicRoughness", "Normal", "Occlusion", "Emissive"].filter((s) => (m as unknown as Record<string, () => unknown>)[`get${s}Texture`]());
  console.log(`material ${m.getName()}: textures ${slots.join(", ") || "none"}, base ${m.getBaseColorFactor().map((x) => x.toFixed(2)).join(",")}, metal ${m.getMetallicFactor()}, rough ${m.getRoughnessFactor()}, ${m.getDoubleSided() ? "double-sided" : "single-sided"}`);
}
for (const n of root.listNodes()) {
  const m = n.getMesh();
  const W = n.getWorldMatrix();
  console.log(`node ${n.getName()} ${m ? `mesh ${m.getName()}` : ""} world scale ${Math.hypot(W[0], W[1], W[2]).toFixed(4)} up-col ${[W[4], W[5], W[6]].map((x) => x.toFixed(2)).join(",")} t ${[W[12], W[13], W[14]].map((x) => x.toFixed(3)).join(",")}`);
  if (!m) continue;
  for (const p of m.listPrimitives()) {
    const a = p.getAttribute("POSITION")!, v = [0, 0, 0], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v);
      const w = [0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); }
    }
    console.log(`  prim: ${p.listSemantics().join(" ")}; verts ${a.getCount()}, tris ${(p.getIndices()?.getCount() ?? a.getCount()) / 3}; world box ${lo.map((x) => x.toFixed(3)).join(",")} -> ${hi.map((x) => x.toFixed(3)).join(",")}`);
  }
}
