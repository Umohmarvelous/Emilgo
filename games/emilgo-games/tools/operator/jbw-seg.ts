// Dev only: the rigged warrior's parts (tools/operator/segment.ts with jbw-parts.json) on her welded
// mesh, in the ground frame (+0.95), written for the measuring sheets (fit.html?f=jbw-seg.json[&seg]).
// With no jbw-parts.json yet it writes the bare mesh, to read seeds off.
//   tsx tools/operator/jbw-seg.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { GROUND, loadJbw, pieces } from "./jbw-load";
import { segment, type Parts } from "./segment";

export const PARTS = "tools/operator/jbw-parts.json";

/** her welded vertices, compacted, in the ground frame; `of` maps each original vertex to its compact one */
export async function jbwWelded() {
  const m = await loadJbw();
  const nv = m.P.length / 3, of = new Uint32Array(nv), keep: number[] = [];
  for (let i = 0; i < nv; i++) if (m.weld[i] === i) { of[i] = keep.length; keep.push(i); }
  for (let i = 0; i < nv; i++) of[i] = of[m.weld[i]];
  const P = new Float32Array(keep.length * 3);
  keep.forEach((o, k) => { P[k * 3] = m.P[o * 3]; P[k * 3 + 1] = m.P[o * 3 + 1] - GROUND; P[k * 3 + 2] = m.P[o * 3 + 2]; });
  const I = m.I.map((x) => of[x]);
  return { m, P, I, of, keep };
}

if (process.argv[1]?.endsWith("jbw-seg.ts")) {
  const { P, I } = await jbwWelded();
  const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
  const out: Record<string, unknown> = { pos: b64(P), idx: b64(I) };
  if (existsSync(PARTS)) {
    const parts = JSON.parse(readFileSync(PARTS, "utf8")) as Parts;
    const lab = segment(P, I, parts);
    // the armband's dangling beads are the only loose pieces: every vertex off the main body is one
    const bead = parts.labels.indexOf("armbead");
    if (bead >= 0) {
      const { comp, size } = pieces(P.length / 3, I);
      const main = [...size].sort((a, b) => b[1] - a[1])[0][0];
      let n = 0;
      // the beads are ~180 vertices each; smaller loose pieces are specks: they take the nearest body part
      const big = new Set([...size].filter(([c, t]) => c !== main && t > 150).map(([c]) => c));
      const speck: number[] = [];
      for (let i = 0; i < comp.length; i++) if (comp[i] !== main) { if (big.has(comp[i])) { lab[i] = bead; n++; } else speck.push(i); }
      for (const i of speck) {
        let bd = Infinity, bl = 0;
        for (let k = 0; k < comp.length; k++) if (comp[k] === main) {
          const d = (P[k * 3] - P[i * 3]) ** 2 + (P[k * 3 + 1] - P[i * 3 + 1]) ** 2 + (P[k * 3 + 2] - P[i * 3 + 2]) ** 2;
          if (d < bd) { bd = d; bl = lab[k]; }
        }
        lab[i] = bl;
      }
      console.log(`armbead: ${big.size} beads, ${n} verts; ${speck.length} speck verts relabelled`);
    }
    out.labels = parts.labels; out.lab = b64(lab);
    writeFileSync("dev/operator/out/jbw-seg-lab.json", JSON.stringify({ labels: parts.labels, lab: b64(lab) }));
  }
  writeFileSync("dev/operator/out/jbw-seg.json", JSON.stringify(out));
  console.log(`jbw-seg: ${P.length / 3} verts, ${I.length / 3} tris${out.lab ? ", labelled" : ""}`);
}
