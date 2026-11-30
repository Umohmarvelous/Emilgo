// Dev only: the owner's rigged "Jungle Beaded Warrior" (assets/models/characters/
// jungle_beaded_warrior-rigged.glb, rigged by an auto-rigger: 66 bones, 22 deforming, 3 walk clips).
// Its seven 65k-vertex pieces as one mesh: positions (the file's frame: the ground at y −0.95),
// normals, the rigger's joints and weights, untouched; plus a welded index for walking the surface.
import { NodeIO } from "@gltf-transform/core";

export const JBW_SRC = "dev/operator/out/jbw-src.glb";
export const GROUND = -0.95; // the file's ground height

export interface JbwMesh {
  P: Float32Array; N: Float32Array; J: Uint16Array; W: Float32Array; I: Uint32Array;
  /** each vertex's welded twin (one vertex per position), and the index over those */
  weld: Uint32Array; IW: Uint32Array;
  joints: string[];
}

export async function loadJbw(file = JBW_SRC): Promise<JbwMesh> {
  const doc = await new NodeIO().read(file);
  const root = doc.getRoot();
  const nodes = root.listNodes().filter((n) => n.getMesh());
  const joints = nodes[0].getSkin()!.listJoints().map((j) => j.getName());
  let nv = 0, ni = 0;
  for (const n of nodes) for (const p of n.getMesh()!.listPrimitives()) { nv += p.getAttribute("POSITION")!.getCount(); ni += p.getIndices()!.getCount(); }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), J = new Uint16Array(nv * 4), W = new Float32Array(nv * 4), I = new Uint32Array(ni);
  let vo = 0, io = 0;
  const v = [0, 0, 0, 0];
  for (const n of nodes) {
    if (n.getSkin()!.listJoints().map((j) => j.getName()).join() !== joints.join()) throw new Error("skins differ");
    for (const p of n.getMesh()!.listPrimitives()) {
      const a = p.getAttribute("POSITION")!, nn = p.getAttribute("NORMAL")!, ja = p.getAttribute("JOINTS_0")!, wa = p.getAttribute("WEIGHTS_0")!, c = a.getCount();
      for (let i = 0; i < c; i++) {
        a.getElement(i, v); P.set(v.slice(0, 3), (vo + i) * 3);
        nn.getElement(i, v); N.set(v.slice(0, 3), (vo + i) * 3);
        ja.getElement(i, v); J.set(v, (vo + i) * 4);
        wa.getElement(i, v); W.set(v, (vo + i) * 4);
      }
      const idx = p.getIndices()!.getArray()!;
      for (let k = 0; k < idx.length; k++) I[io + k] = idx[k] + vo;
      vo += c; io += idx.length;
    }
  }
  // weld: one vertex per position (the pieces repeat their shared border)
  const key = new Map<string, number>(), weld = new Uint32Array(nv);
  for (let i = 0; i < nv; i++) {
    const k = `${Math.round(P[i * 3] * 1e6)},${Math.round(P[i * 3 + 1] * 1e6)},${Math.round(P[i * 3 + 2] * 1e6)}`;
    const w = key.get(k);
    if (w === undefined) { key.set(k, i); weld[i] = i; } else weld[i] = w;
  }
  const IW = I.map((x) => weld[x]);
  return { P, N, J, W, I, weld, IW, joints };
}

/** Connected pieces over the welded mesh: a label per vertex (welded), sizes. */
export function pieces(nv: number, IW: Uint32Array): { comp: Int32Array; size: Map<number, number> } {
  const par = Int32Array.from({ length: nv }, (_, i) => i);
  const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < IW.length; t += 3) { const a = find(IW[t]), b = find(IW[t + 1]), c = find(IW[t + 2]); par[b] = a; par[find(c)] = a; }
  const comp = new Int32Array(nv), size = new Map<number, number>();
  for (let i = 0; i < nv; i++) comp[i] = find(i);
  for (let t = 0; t < IW.length; t += 3) size.set(comp[IW[t]], (size.get(comp[IW[t]]) ?? 0) + 1);
  return { comp, size };
}

if (process.argv[1]?.endsWith("jbw-load.ts")) {
  const m = await loadJbw();
  const nv = m.P.length / 3;
  console.log(`verts ${nv}, welded ${new Set(m.weld).size}, tris ${m.I.length / 3}, joints ${m.joints.length}`);
  const { comp, size } = pieces(nv, m.IW);
  const box = new Map<number, number[]>();
  for (let i = 0; i < nv; i++) {
    if (m.weld[i] !== i) continue;
    const c = comp[i], b = box.get(c) ?? [9, 9, 9, -9, -9, -9];
    for (let k = 0; k < 3; k++) { const x = m.P[i * 3 + k] - (k === 1 ? GROUND : 0); b[k] = Math.min(b[k], x); b[k + 3] = Math.max(b[k + 3], x); }
    box.set(c, b);
  }
  const list = [...size].sort((a, b) => b[1] - a[1]);
  console.log(`pieces ${list.length}`);
  for (const [c, n] of list.slice(0, 60)) console.log(`${String(n).padStart(7)} tris  x ${box.get(c)![0].toFixed(2)}..${box.get(c)![3].toFixed(2)}  y ${box.get(c)![1].toFixed(2)}..${box.get(c)![4].toFixed(2)}  z ${box.get(c)![2].toFixed(2)}..${box.get(c)![5].toFixed(2)}`);
}
