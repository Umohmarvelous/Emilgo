// Dev only (F14, 9–10 Dec 2026, the owner: "new realistic lightweight assets for all items"): the items on the ground as
// real models (Sketchfab, CC BY: credited in tools/assets/in/CREDITS.md and the game's credits), each made light for
// the item view's one-draw-per-kind instancing (world/items.ts):
//   - every mesh of the model flattened into one, its texture (or colour) baked into each vertex's colour;
//   - simplified to BUDGET triangles (meshopt, attribute-aware), laid on the ground and sized to SIZE (its longest side);
//   - all of them in one file, quantised: src/world/items/models.bin (header JSON + per item int16 positions, u8 colours,
//     u16 indices). world/items.ts swaps each kind's drawn shape for its model once the file has come.
//   tsx tools/assets/items.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { NodeIO, type Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { Matrix4, Vector3 } from "three";

interface Src {
  uid: string;
  /** longest side (m) */
  size: number;
  /** turn (radians, x then z) so it stands/lies as it should */
  rot?: [number, number];
  /** colour multiplier (r, g, b) */
  tint?: [number, number, number];
  budget?: number;
}
const ITEMS: Record<string, Src> = {
  "med-kit": { uid: "011c33c121284bc88bb765a85511dae1", size: 0.34 },
  "smoke-pot": { uid: "6dbb48151a9147b4830aa7bf55fc8282", size: 0.24 },
  "titan-serum": { uid: "370fc9fa4f6b4abb955ff9eaf435e056", size: 0.3, rot: [-Math.PI / 2, 0] },
  "strength-booster": { uid: "88384e50a69941e0a4afaed11b212dd5", size: 0.32, tint: [1.6, 0.62, 0.28] },
  "speed-booster": { uid: "2d557cd4e00b427b8460fc43cfaec1e3", size: 0.3, tint: [0.35, 0.78, 1.7] },
  "talking-drum": { uid: "ae964cbdad074ca9954f3f149169ddf6", size: 0.26 },
  "map-print": { uid: "cbae3c8fa2614323a642fdef73db5865", size: 0.32 },
  "fools-gold": { uid: "bb072372d8d64b068ae6eb15cb609c41", size: 0.26 },
  "aso-ebi": { uid: "fe9fa262adf040f1bddfe0217557c9a7", size: 0.34, tint: [0.62, 0.28, 0.95] },
  "decoy-flag": { uid: "8ce564a7185646b4a787f5d2b84f8cca", size: 0.5 },
  "big-bag": { uid: "95a4fc7300584384b56ce3add58dbc9f", size: 0.5 },
};
const BUDGET = 1200;
const OUT = "src/world/items/models.bin";

await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

const textures = new Map<object, { data: Buffer; w: number; h: number; ch: number }>();
async function texOf(p: Primitive) {
  const t = p.getMaterial()?.getBaseColorTexture();
  if (!t) return null;
  let e = textures.get(t);
  if (!e) {
    const { data, info } = await sharp(Buffer.from(t.getImage()!)).raw().toBuffer({ resolveWithObject: true });
    e = { data, w: info.width, h: info.height, ch: info.channels };
    textures.set(t, e);
  }
  return e;
}
const toLin = (c: number) => c; // vertex colours are given as sRGB bytes; the game's material treats them as it does its others

const head: { id: string; n: number; idx: number; min: number[]; max: number[] }[] = [];
const blobs: Buffer[] = [];
for (const [id, src] of Object.entries(ITEMS)) {
  const doc = await io.read(`tools/assets/in/${src.uid}/${src.uid}.glb`);
  const root = doc.getRoot();
  const P: number[] = [];
  const C: number[] = [];
  const I: number[] = [];
  const world = (n: import("@gltf-transform/core").Node) => new Matrix4().fromArray(n.getWorldMatrix());
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || node.getSkin()) continue;
    const M = world(node);
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const pos = prim.getAttribute("POSITION");
      if (!pos) continue;
      const uv = prim.getAttribute("TEXCOORD_0");
      const vc = prim.getAttribute("COLOR_0");
      const mat = prim.getMaterial();
      const f = mat?.getBaseColorFactor() ?? [1, 1, 1, 1];
      const tex = await texOf(prim);
      const base = P.length / 3;
      const v = new Vector3();
      const el: number[] = [];
      for (let i = 0; i < pos.getCount(); i++) {
        v.fromArray(pos.getElement(i, el)).applyMatrix4(M);
        P.push(v.x, v.y, v.z);
        let r = f[0] * 255, g = f[1] * 255, b = f[2] * 255;
        if (tex && uv) {
          const [u, w] = uv.getElement(i, el);
          const x = Math.min(tex.w - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * tex.w)));
          const y = Math.min(tex.h - 1, Math.max(0, Math.floor((((w % 1) + 1) % 1) * tex.h)));
          const o = (y * tex.w + x) * tex.ch;
          r *= tex.data[o] / 255;
          g *= tex.data[o + 1] / 255;
          b *= tex.data[o + 2] / 255;
        }
        if (vc) {
          const c = vc.getElement(i, el);
          r *= c[0];
          g *= c[1];
          b *= c[2];
        }
        const t = src.tint ?? [1, 1, 1];
        C.push(Math.min(255, toLin(r) * t[0]), Math.min(255, toLin(g) * t[1]), Math.min(255, toLin(b) * t[2]));
      }
      const ix = prim.getIndices()?.getArray();
      if (ix) for (let k = 0; k < ix.length; k++) I.push(base + ix[k]);
      else for (let k = 0; k < pos.getCount(); k++) I.push(base + k);
    }
  }
  // turn, then lay on the ground, centred, sized
  const R = new Matrix4().makeRotationX(src.rot?.[0] ?? 0).premultiply(new Matrix4().makeRotationZ(src.rot?.[1] ?? 0));
  const v = new Vector3();
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(R);
    P[i] = v.x; P[i + 1] = v.y; P[i + 2] = v.z;
    for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[i + c]); hi[c] = Math.max(hi[c], P[i + c]); }
  }
  const k = src.size / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  for (let i = 0; i < P.length; i += 3) {
    P[i] = (P[i] - (lo[0] + hi[0]) / 2) * k;
    P[i + 1] = (P[i + 1] - lo[1]) * k;
    P[i + 2] = (P[i + 2] - (lo[2] + hi[2]) / 2) * k;
  }
  // weld (a vertex per position and colour: a model split by UV seams simplifies as one surface)
  const wkey = new Map<string, number>();
  const WP: number[] = [], WC: number[] = [];
  const remap = new Int32Array(P.length / 3);
  for (let i = 0; i < P.length / 3; i++) {
    const kk = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)},${Math.round(C[i * 3] / 12)},${Math.round(C[i * 3 + 1] / 12)},${Math.round(C[i * 3 + 2] / 12)}`;
    let w = wkey.get(kk);
    if (w === undefined) {
      w = WP.length / 3;
      wkey.set(kk, w);
      WP.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      WC.push(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]);
    }
    remap[i] = w;
  }
  // simplify (positions + colours as attributes, so colour seams hold)
  const pos = Float32Array.from(WP);
  const col = Float32Array.from(WC, (c) => c / 255);
  let idx = Uint32Array.from(I, (i) => remap[i]);
  const tris0 = idx.length / 3;
  const budget = src.budget ?? BUDGET;
  if (tris0 > budget) {
    const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, col, 3, [0.6, 0.6, 0.6], null, budget * 3, 0.02, []);
    idx = Uint32Array.from(out);
  }
  // compact the used vertices
  const map = new Int32Array(pos.length / 3).fill(-1);
  const keep: number[] = [];
  for (let t = 0; t < idx.length; t++) if (map[idx[t]] < 0) { map[idx[t]] = keep.length; keep.push(idx[t]); }
  const n = keep.length;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const i of keep) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], pos[i * 3 + c]); mx[c] = Math.max(mx[c], pos[i * 3 + c]); }
  const q = new Int16Array(n * 3);
  const cc = new Uint8Array(n * 3);
  keep.forEach((i, j) => {
    for (let c = 0; c < 3; c++) {
      q[j * 3 + c] = Math.round(((pos[i * 3 + c] - mn[c]) / Math.max(1e-6, mx[c] - mn[c])) * 65535 - 32768);
      cc[j * 3 + c] = Math.round(col[i * 3 + c] * 255);
    }
  });
  const ix16 = new Uint16Array(idx.length);
  for (let t = 0; t < idx.length; t++) ix16[t] = map[idx[t]];
  const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  blobs.push(pad(Buffer.from(q.buffer)), pad(Buffer.from(cc.buffer)), pad(Buffer.from(ix16.buffer)));
  head.push({ id, n, idx: ix16.length, min: mn.map((x) => +x.toFixed(5)), max: mx.map((x) => +x.toFixed(5)) });
  console.log(`${id}: ${tris0} → ${idx.length / 3} triangles, ${n} vertices, ${(mx[0] - mn[0]).toFixed(2)}×${(mx[1] - mn[1]).toFixed(2)}×${(mx[2] - mn[2]).toFixed(2)} m`);
}
const hj = Buffer.from(JSON.stringify(head));
const hp = Buffer.concat([hj, Buffer.alloc((4 - (hj.length % 4)) % 4, 32)]);
const pre = Buffer.alloc(8);
pre.write("ITM1", 0);
pre.writeUInt32LE(hp.length, 4);
mkdirSync("src/world/items", { recursive: true });
const all = Buffer.concat([pre, hp, ...blobs]);
writeFileSync(OUT, all);
console.log(`→ ${OUT}: ${(all.length / 1024).toFixed(0)} KB`);
