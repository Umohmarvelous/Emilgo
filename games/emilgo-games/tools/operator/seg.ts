// Dev only: the sculpt's parts (tools/operator/segment.ts with archer-parts.json) on the full mesh,
// written with the mesh for the measuring sheets (fit.html?f=archer-seg.json&seg=1).
//   tsx tools/operator/seg.ts
import { readFileSync, writeFileSync } from "node:fs";
import { loadLod } from "./mesh";
import { segment, type Parts } from "./segment";
const { P, I } = await loadLod("full");
const parts = JSON.parse(readFileSync("tools/operator/archer-parts.json", "utf8")) as Parts;
const lab = segment(P, I, parts);
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
writeFileSync("dev/operator/out/archer-seg.json", JSON.stringify({ labels: parts.labels, pos: b64(P), idx: b64(I), lab: b64(lab) }));
writeFileSync("dev/operator/out/archer-seg-lab.json", JSON.stringify({ labels: parts.labels, lab: b64(lab) }));
