import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const scene = doc.getRoot().listScenes()[0];
const f = (v) => v.map((x) => x.toFixed(1)).join(",");
const b = getBounds(scene);
console.log("scene", f(b.min), "→", f(b.max));
let k = 0;
for (const n of doc.getRoot().listNodes()) if (n.getMesh() && k++ < 40) { const nb = getBounds(n); console.log(n.getName().slice(0, 34).padEnd(34), f(nb.min), "→", f(nb.max), n.getMesh().listPrimitives().length + "p"); }
