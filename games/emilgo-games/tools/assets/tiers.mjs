// Dev only (v10): cut one downloaded model into the four graphics tiers, so the owner can see each before it ships.
//
//   node tools/assets/tiers.mjs <in.gltf|glb> <outDir> <name> <lowTris> <medTris> <highTris> <maxTris>
//
// Per tier: weld + meshopt simplify to the triangle target, textures resized (Low 512, Medium 1024, High 2048,
// Max 2048 at higher quality). Writes <name>-<tier>.glb (plain geometry, for a viewer) and prints the shipped size
// (the same file meshopt-compressed) as JSON. DROP=<regex> removes nodes by name first (sky domes, display bases).

import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, weld, simplify, meshopt, resample, flatten, join as joinMeshes} from "@gltf-transform/functions";
import { MeshoptSimplifier, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { mkdirSync, statSync, unlinkSync } from "node:fs";
import { sloppy, thin, tris } from "./cut.mjs";
import { join } from "node:path";

const [src, outDir, name, ...targets] = process.argv.slice(2);
const TIERS = [
  { id: "low", tex: 512, q: 62 },
  { id: "medium", tex: 1024, q: 78 },
  { id: "high", tex: 2048, q: 86 },
  { id: "max", tex: 2048, q: 94 },
];
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
mkdirSync(outDir, { recursive: true });
const report = { name, tiers: [] };
for (let k = 0; k < 4; k++) {
  const T = TIERS[k];
  const doc = await io.read(src);
  // DROP=<regex>: parts that are not the asset (a baked sky dome, a display base) go before anything else
  if (process.env.DROP) for (const n of doc.getRoot().listNodes()) if (new RegExp(process.env.DROP, "i").test(n.getName())) n.dispose();
  if (k === 0) report.srcTris = tris(doc);
  const ratio = Math.min(1, Number(targets[k]) / report.srcTris);
  await doc.transform(dedup(), flatten(), joinMeshes({ keepNamed: false }), weld(), prune(), resample(), simplify({ simplifier: MeshoptSimplifier, ratio, error: [0.03, 0.015, 0.008, 0.004][k] }));
  thin(doc, Number(targets[k]));
  sloppy(doc, Number(targets[k]));
  await doc.transform(prune());
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage();
    if (!img) continue;
    const out = await sharp(Buffer.from(img)).resize(T.tex, T.tex, { fit: "inside", withoutEnlargement: true }).webp({ quality: T.q }).toBuffer();
    t.setImage(new Uint8Array(out)).setMimeType("image/webp").setURI(`${t.getName() || "t"}-${k}.webp`);
  }
  const view = join(outDir, `${name}-${T.id}.glb`);
  await io.write(view, doc);
  const tmp = join(outDir, `.${name}-${T.id}.ship.glb`);
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await io.write(tmp, doc);
  report.tiers.push({ tier: T.id, tris: tris(doc), kb: Math.round(statSync(tmp).size / 1024), tex: T.tex });
  unlinkSync(tmp);
}
console.log(JSON.stringify(report));
