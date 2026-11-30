// Dev only: write a rigged archer mesh compactly — vertices reordered for the GPU cache, positions
// quantised to 16 bits over their box (0.03 mm steps at her size), weights to bytes, every stream
// meshopt-compressed, all as base64 in one JSON (the artifact host serves no .bin files).
// Read back in the browser by dev/operator/lib/rigpack.ts.
import { writeFileSync } from "node:fs";
import { MeshoptEncoder } from "meshoptimizer";

export interface RigStreams {
  rest: Float32Array; archer: Float32Array; index: Uint32Array;
  skinIndex: Uint16Array; skinWeight: Float32Array;
  mat: Uint8Array; hair: Uint8Array; cloth: Uint8Array; ao?: Uint8Array; tone?: Uint8Array; mark?: Uint8Array;
}

export async function writeRig(path: string, meta: Record<string, unknown>, s: RigStreams): Promise<number> {
  await MeshoptEncoder.ready;
  const I = s.index.slice();
  const [remap, nv] = MeshoptEncoder.reorderMesh(I, true, false);
  const NV = s.rest.length / 3;
  const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
  const enc = (u8: Uint8Array, size: number) => b64(MeshoptEncoder.encodeVertexBuffer(u8, nv, size));
  const quant = (X: Float32Array): [string, number[]] => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < NV; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], X[i * 3 + k]); hi[k] = Math.max(hi[k], X[i * 3 + k]); }
    const q = new Uint16Array(nv * 4);
    for (let i = 0; i < NV; i++) {
      const j = remap[i];
      if (j === 0xffffffff) continue;
      for (let k = 0; k < 3; k++) q[j * 4 + k] = Math.round(((X[i * 3 + k] - lo[k]) / (hi[k] - lo[k] || 1)) * 65535);
    }
    return [enc(new Uint8Array(q.buffer), 8), [...lo, ...hi]];
  };
  const skin = new Uint8Array(nv * 4), wt = new Uint8Array(nv * 4), extra = new Uint8Array(nv * 4);
  for (let i = 0; i < NV; i++) {
    const j = remap[i];
    if (j === 0xffffffff) continue;
    const w = [0, 1, 2, 3].map((k) => Math.round(s.skinWeight[i * 4 + k] * 255));
    w[0] += 255 - w.reduce((a, x) => a + x, 0); // sum exactly 255, the error on the strongest
    for (let k = 0; k < 4; k++) { skin[j * 4 + k] = s.skinIndex[i * 4 + k]; wt[j * 4 + k] = Math.max(0, w[k]); }
    extra[j * 4] = s.mat[i];
    extra[j * 4 + 1] = s.ao ? s.ao[i] : 255;
    extra[j * 4 + 2] = (s.hair[i] ? 1 : 0) | (s.cloth[i] ? 2 : 0) | (s.mark?.[i] ? 4 : 0);
    extra[j * 4 + 3] = s.tone ? s.tone[i] : 128;
  }
  const [rest, restBox] = quant(s.rest), [archer, archerBox] = quant(s.archer);
  const json = JSON.stringify({
    ...meta, nv, nt: I.length / 3, restBox, archerBox, rest, archer,
    skin: enc(skin, 4), weight: enc(wt, 4), extra: enc(extra, 4),
    index: b64(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(I.buffer), I.length, 4)),
  });
  writeFileSync(path, json);
  console.log(`packed ${nv} verts, ${I.length / 3} tris → ${(json.length / 1e6).toFixed(2)} MB`);
  return json.length;
}
