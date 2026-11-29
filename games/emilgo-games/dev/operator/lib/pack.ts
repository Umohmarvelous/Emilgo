// Dev only (operator bake): the baked form as one binary file, so the viewer opens instantly.
//   [u32 json length][json][buffers, 4-aligned]: position f32×3, normal i8×3 (as f32 here for
//   simplicity: f32), uv f32×2, skinIndex u16×4, skinWeight u8×4 (÷255), zone u8, index u32
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Uint32BufferAttribute, Uint8BufferAttribute } from "three";

export interface PackMeta {
  groups: { start: number; count: number; mat: number }[];
  verts: number;
  indices: number;
  tris: Record<string, number>;
  built: string;
}

export function packForm(g: BufferGeometry, tris: Record<string, number>): Uint8Array {
  const pos = g.attributes.position.array as Float32Array;
  const nrm = g.attributes.normal.array as Float32Array;
  const uv = g.attributes.uv.array as Float32Array;
  const si = g.attributes.skinIndex.array as Uint16Array;
  const sw = g.attributes.skinWeight.array as Float32Array;
  const idx = g.index!.array;
  const zn = g.attributes.zone ? Uint8Array.from(g.attributes.zone.array as Float32Array) : new Uint8Array(pos.length / 3);
  const sw8 = new Uint8Array(sw.length);
  for (let i = 0; i < sw.length; i += 4) {
    let rest = 255;
    for (let k = 1; k < 4; k++) {
      sw8[i + k] = Math.round(sw[i + k] * 255);
      rest -= sw8[i + k];
    }
    sw8[i] = Math.max(0, rest);
  }
  const meta: PackMeta = {
    groups: g.groups.map((x) => ({ start: x.start, count: x.count, mat: x.materialIndex ?? 0 })),
    verts: pos.length / 3,
    indices: idx.length,
    tris,
    built: new Date().toISOString(),
  };
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const al = (n: number) => (n + 3) & ~3;
  const parts: ArrayBufferView[] = [new Float32Array(pos), new Float32Array(nrm), new Float32Array(uv), new Uint16Array(si), sw8, zn, new Uint32Array(idx)];
  const size = al(4 + json.length) + parts.reduce((a, p) => a + al(p.byteLength), 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  let o = al(4 + json.length);
  for (const p of parts) {
    out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o);
    o += al(p.byteLength);
  }
  return out;
}

export function unpackForm(buf: ArrayBuffer): { geometry: BufferGeometry; meta: PackMeta } {
  const dv = new DataView(buf);
  const jl = dv.getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl))) as PackMeta;
  const al = (n: number) => (n + 3) & ~3;
  let o = al(4 + jl);
  const take = <T>(C: new (b: ArrayBuffer, o: number, n: number) => T, n: number, bytes: number): T => {
    const t = new C(buf, o, n);
    o += al(n * bytes);
    return t;
  };
  const V = meta.verts;
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(take(Float32Array, V * 3, 4), 3));
  g.setAttribute("normal", new Float32BufferAttribute(take(Float32Array, V * 3, 4), 3));
  g.setAttribute("uv", new Float32BufferAttribute(take(Float32Array, V * 2, 4), 2));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(take(Uint16Array, V * 4, 2), 4));
  g.setAttribute("skinWeight", new Uint8BufferAttribute(take(Uint8Array, V * 4, 1), 4, true));
  g.setAttribute("zone", new Float32BufferAttribute(Float32Array.from(take(Uint8Array, V, 1)), 1));
  g.setIndex(new Uint32BufferAttribute(take(Uint32Array, meta.indices, 4), 1));
  for (const x of meta.groups) g.addGroup(x.start, x.count, x.mat);
  g.computeBoundingSphere();
  return { geometry: g, meta };
}
