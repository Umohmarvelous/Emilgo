// The operator bake (dev only, not the game): builds the outfit-as-body form and writes
// dev/operator/out/form.bin for the viewer.   ../../node_modules/.bin/tsx tools/operator/bake.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { buildForm, merge } from "../../dev/operator/lib/form";
import { packForm } from "../../dev/operator/lib/pack";

const t0 = performance.now();
const parts = await buildForm(1);
const { geometry, tris } = merge(parts);
const bin = packForm(geometry, tris);
mkdirSync("dev/operator/out", { recursive: true });
writeFileSync("dev/operator/out/form.bin", bin);
// the same bytes as JSON (base64), for hosts that serve only text and web types
writeFileSync("dev/operator/out/form.json", JSON.stringify({ format: "ashe-form-1", bin: Buffer.from(bin).toString("base64") }));
const total = Object.values(tris).reduce((a, b) => a + b, 0);
console.log(`form.bin: ${(bin.length / 1e6).toFixed(2)} MB, ${total} triangles, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
