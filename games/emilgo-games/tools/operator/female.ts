// Dev only (9 Dec 2026, the owner: "replace our existing female warrior with this new one … use its skeleton … I want
// to see all poses the old female model has in the new model and the already existing animation and rig in this new
// model should also remain"): the Meshy female African warrior, rigged and animated in Mixamo (34 joints, one clip,
// "Running"), as the game's female operator (body "f"), worn like the African Warrior on her OWN rig
// (warriorNative.ts, op.ts FEMALE_SPEC): her Running clip plays as hers; every other pose (idle, walk, jump, crouch,
// prone, emotes, dances, the gun holds) is the game's animator retargeted onto her joints, as the old ÀṢẸ had them.
// What the bake does, her rig and clip otherwise untouched:
//   - the FBX read by three's FBXLoader and written as glTF (GLTFExporter), in node;
//   - scaled to HEIGHT (her rest joints, bind matrices and the clip's moves with her);
//   - her UVs turned to glTF's (v from the top) and her base colour PNG put on as it is; the metal/roughness maps
//     dropped (a flat matte);
//   - nothing simplified or compressed (the owner, 9 Dec 2026: "do not compress or cut the model again, I already
//     did that during the processing"): her ~10k triangles at every distance.
//   tsx tools/operator/female.ts   → src/world/human/op/female_warrior.glb
import { readFileSync, writeFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";

const DIR = "../../assets/models/characters/Meshy_AI_Female_african_warrior_20261209_animated_mixamo_Running";
const BASE = "Meshy_AI_Female_african_warrior_20261209_animated_mixamo_Running";
const OUT = "src/world/human/op/female_warrior.glb";
/** Her height (m): the old ÀṢẸ stood 1.69, the African Warrior ~1.8. */
const HEIGHT = 1.74;

// ── FBX → glTF, with three in node (no DOM: its texture loads are stubbed; the texture is put in below) ──
{
  const g = globalThis as Record<string, unknown>;
  g.self = g.window = globalThis;
  const fake = () => ({ addEventListener() {}, removeEventListener() {}, style: {}, set src(_v: string) {} });
  g.document = { createElementNS: fake, createElement: fake };
  g.FileReader = class {
    result: unknown = null;
    onloadend: (() => void) | null = null;
    readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
    readAsDataURL(b: Blob) { void b.arrayBuffer().then((r) => { this.result = `data:application/octet-stream;base64,${Buffer.from(r).toString("base64")}`; this.onloadend?.(); }); }
  };
}
const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
const fbx = readFileSync(`${DIR}/${BASE}.fbx`);
const warn = console.warn;
console.warn = () => {};
const obj = new FBXLoader().parse(fbx.buffer.slice(fbx.byteOffset, fbx.byteOffset + fbx.byteLength) as ArrayBuffer, "");
console.warn = warn;
obj.traverse((o) => {
  const m = (o as { material?: Record<string, unknown> | Record<string, unknown>[] }).material;
  if (m) for (const x of ([] as Record<string, unknown>[]).concat(m)) for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "specularMap", "bumpMap", "alphaMap", "aoMap"]) x[k] = null;
});
const glb = (await new GLTFExporter().parseAsync(obj, { binary: true, animations: obj.animations })) as ArrayBuffer;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(new Uint8Array(glb));
const root = doc.getRoot();

const node = root.listNodes().find((n) => n.getMesh() && n.getSkin())!;
node.setName("female");
const skin = node.getSkin()!;
const prim = node.getMesh()!.listPrimitives()[0];

// Her size.
const P = prim.getAttribute("POSITION")!;
const pos = Float32Array.from(P.getArray()!);
let lo = Infinity, hi = -Infinity;
for (let i = 1; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); }
const k = HEIGHT / (hi - lo);
for (let i = 0; i < pos.length; i++) pos[i] *= k;
P.setArray(pos);
const ibm = skin.getInverseBindMatrices()!;
const ib = Float32Array.from(ibm.getArray()!);
// (an inverse bind matrix of a scaled skeleton: its translation scales by k, its rotation stays)
for (let j = 0; j < ib.length; j += 16) { ib[j + 12] *= k; ib[j + 13] *= k; ib[j + 14] *= k; }
ibm.setArray(ib);
for (const n of root.listNodes()) if (n !== node) n.setTranslation(n.getTranslation().map((x) => x * k) as [number, number, number]);
for (const a of root.listAnimations())
  for (const ch of a.listChannels()) {
    if (ch.getTargetPath() !== "translation") continue;
    const out = ch.getSampler()!.getOutput()!;
    out.setArray(Float32Array.from(out.getArray()!, (x) => x * k));
  }

// Her texture and a matte.
const mat = prim.getMaterial()!;
const tex = doc.createTexture("female").setImage(new Uint8Array(readFileSync(`${DIR}/${BASE}.png`))).setMimeType("image/png");
mat.setBaseColorTexture(tex).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.75).setMetallicFactor(0);

// (an index list over her vertices as they are, nothing merged: the game reads triangles from one)
if (!prim.getIndices()) prim.setIndices(doc.createAccessor().setType("SCALAR").setArray(Uint32Array.from({ length: pos.length / 3 }, (_, i) => i)).setBuffer(root.listBuffers()[0]));
// (three's UVs count v from the bottom, glTF's from the top)
const UV = prim.getAttribute("TEXCOORD_0")!;
const uv = Float32Array.from(UV.getArray()!);
for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
UV.setArray(uv);

console.log(`female warrior: ${pos.length / 3} vertices, ${(prim.getIndices()?.getCount() ?? pos.length / 3) / 3} triangles, ${skin.listJoints().length} joints, height ${(hi - lo).toFixed(3)} → ${HEIGHT}`);
await doc.transform(prune({ keepLeaves: true }));
const bin = await io.writeBinary(doc);
writeFileSync(OUT, bin);
console.log(`→ ${OUT}: ${(bin.byteLength / 1e6).toFixed(2)} MB, clips ${root.listAnimations().map((a) => `${a.getName()} ${a.listChannels().length}`).join(", ")}`);
