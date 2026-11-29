// Dev only (operator bake): the baked form as one compact binary (quantised), for the viewer.
//   [u32 json length][json][buffers, 4-aligned]: position i16×3 (÷QP), normal i8×4, uv i16×2 (÷QP),
//   skinIndex u8×4, skinWeight u8×4 (÷255), zone u8, index u16|u32
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Uint32BufferAttribute, Uint8BufferAttribute } from "three";

export interface PackMeta {
  format: 2;
  groups: { start: number; count: number; mat: number }[];
  verts: number;
  indices: number;
  index32: boolean;
  tris: Record<string, number>;
  built: string;
  q: number;
}

const QP = 12000;

export function packForm(g: BufferGeometry, tris: Record<string, number>, q: number): Uint8Array {
  const pos = g.attributes.position.array as Float32Array;
  const nrm = g.attributes.normal.array as Float32Array;
  const uv = g.attributes.uv.array as Float32Array;
  const si = g.attributes.skinIndex.array as ArrayLike<number>;
  const sw = g.attributes.skinWeight.array as Float32Array;
  const idx = g.index!.array;
  const V = pos.length / 3;
  const zn = g.attributes.zone ? Uint8Array.from(g.attributes.zone.array as Float32Array) : new Uint8Array(V);
  const p16 = new Int16Array(V * 3), n8 = new Int8Array(V * 4), u16 = new Int16Array(V * 2), s8 = new Uint8Array(V * 4), w8 = new Uint8Array(V * 4);
  const clamp16 = (x: number) => Math.max(-32767, Math.min(32767, Math.round(x * QP)));
  for (let i = 0; i < V; i++) {
    for (let k = 0; k < 3; k++) {
      p16[i * 3 + k] = clamp16(pos[i * 3 + k]);
      n8[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, nrm[i * 3 + k])) * 127);
    }
    u16[i * 2] = clamp16(uv[i * 2]);
    u16[i * 2 + 1] = clamp16(uv[i * 2 + 1]);
    let rest = 255;
    for (let k = 0; k < 4; k++) s8[i * 4 + k] = si[i * 4 + k];
    for (let k = 1; k < 4; k++) {
      w8[i * 4 + k] = Math.round(sw[i * 4 + k] * 255);
      rest -= w8[i * 4 + k];
    }
    w8[i * 4] = Math.max(0, rest);
  }
  const index32 = V > 65535;
  const meta: PackMeta = {
    format: 2,
    groups: g.groups.map((x) => ({ start: x.start, count: x.count, mat: x.materialIndex ?? 0 })),
    verts: V,
    indices: idx.length,
    index32,
    tris,
    built: new Date().toISOString(),
    q,
  };
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const al = (n: number) => (n + 3) & ~3;
  const parts: ArrayBufferView[] = [p16, n8, u16, s8, w8, zn, index32 ? new Uint32Array(idx) : new Uint16Array(idx)];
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
  const p16 = take(Int16Array, V * 3, 2), n8 = take(Int8Array, V * 4, 1), u16 = take(Int16Array, V * 2, 2);
  const s8 = take(Uint8Array, V * 4, 1), w8 = take(Uint8Array, V * 4, 1), zn = take(Uint8Array, V, 1);
  const idx = meta.index32 ? take(Uint32Array, meta.indices, 4) : take(Uint16Array, meta.indices, 2);
  const pos = new Float32Array(V * 3), nr = new Float32Array(V * 3), uv = new Float32Array(V * 2);
  for (let i = 0; i < V; i++) {
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = p16[i * 3 + k] / QP;
      nr[i * 3 + k] = n8[i * 4 + k] / 127;
    }
    uv[i * 2] = u16[i * 2] / QP;
    uv[i * 2 + 1] = u16[i * 2 + 1] / QP;
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nr, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(Uint16Array.from(s8), 4));
  g.setAttribute("skinWeight", new Uint8BufferAttribute(w8, 4, true));
  g.setAttribute("zone", new Float32BufferAttribute(Float32Array.from(zn), 1));
  g.setIndex(meta.index32 ? new Uint32BufferAttribute(idx as Uint32Array, 1) : new Uint16BufferAttribute(idx as Uint16Array, 1));
  for (const x of meta.groups) g.addGroup(x.start, x.count, x.mat);
  g.computeBoundingSphere();
  return { geometry: g, meta };
}
