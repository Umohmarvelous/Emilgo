// Dev only: the warrior's default hair (owner, 1 Dec): one woven dread from the crown, gathered close
// to the scalp by a round metal cuff (silver with a warm yellow cast), lying over the dome and hanging
// down her back. Both from downloaded models (CC BY 4.0, credits in tools/assets/in/CREDITS.md):
//   braid: "Hair braid piece [seamless]" by pervertex (sketchfab 9a5c3f73…): a woven three-strand
//          tile, repeated along the strand's curve, tapering to the tip;
//   cuff:  "Old Ring" by keyt283d (sketchfab 3f68bf10…): its grooved band, stretched into a cuff.
// Appended to her body (labels "dread" and "cuff") so the bake's chains swing it and the game hides it
// with one switch when another hair is worn. Ground frame, like the rest of the bake.
import { NodeIO, type Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import type { Body } from "./jbw-edit";

const BRAID = "tools/assets/in/9a5c3f73935048efb88a6ac1e2f181a6/9a5c3f73935048efb88a6ac1e2f181a6.glb";
const RING = "tools/assets/in/3f68bf10f97d4414a32227f1300577f3/3f68bf10f97d4414a32227f1300577f3.glb";
type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

async function piece(file: string) {
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file);
  const p: Primitive = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const P = p.getAttribute("POSITION")!.getArray() as Float32Array, N = p.getAttribute("NORMAL")!.getArray() as Float32Array;
  return { P: Float32Array.from(P), N: Float32Array.from(N), I: Uint32Array.from(p.getIndices()!.getArray()!) };
}

export interface Skull { c: V3; r: V3 }

/** Her default hair, appended to the body. `head` is the head joint's index. */
export async function addHair(b: Body, labels: string[], head: number, skull: Skull): Promise<Body> {
  for (const n of ["dread", "cuff"]) if (!labels.includes(n)) labels.push(n);
  const DREAD = labels.indexOf("dread"), CUFF = labels.indexOf("cuff");
  const NV = b.P.length / 3;
  // ---- the strand's path: out of the crown, back over the dome 1.3 cm off it, then down her back,
  // clear of her own back profile (the hindmost skin near the middle, at each height)
  const { c, r } = skull, R = 0.013, gap = 0.004;
  const backZ = (y: number) => {
    let z = Infinity;
    for (let v = 0; v < NV; v++) { const vy = b.P[v * 3 + 1]; if (Math.abs(vy - y) < 0.02 && Math.abs(b.P[v * 3]) < 0.03) z = Math.min(z, b.P[v * 3 + 2]); }
    return z;
  };
  const onSkull = (a: number, off: number): V3 => { // a: angle back from the top, in the midline
    const u: V3 = [0, Math.cos(a), -Math.sin(a)];
    const p: V3 = [c[0], c[1] + u[1] * r[1], c[2] + u[2] * r[2]];
    const n = norm([0, u[1] / r[1], u[2] / r[2]]);
    return [p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off];
  };
  const pts: V3[] = [];
  const a0 = 0.55; // the root: a little behind the top
  pts.push(onSkull(a0, -0.008), onSkull(a0, R + gap));
  for (let a = a0 + 0.12; a < 2.0; a += 0.1) { const p = onSkull(a, R + gap + 0.004); if (p[1] < 1.66) break; pts.push(p); }
  let last = pts[pts.length - 1];
  for (let y = last[1] - 0.04; y > 1.4; y -= 0.04) {
    const z = Math.min(last[2], backZ(y) - R - gap);
    last = [0, y, z]; pts.push(last);
  }
  // resample: an even polyline (Catmull-Rom through the points)
  const cr = (p0: V3, p1: V3, p2: V3, p3: V3, t: number): V3 => [0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t)) as V3;
  const dense: V3[] = [];
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < 10; k++) dense.push(cr(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)], k / 10));
  dense.push(pts[pts.length - 1]);
  const S = [0];
  for (let i = 1; i < dense.length; i++) S.push(S[i - 1] + Math.hypot(...sub(dense[i], dense[i - 1])));
  const L = S[S.length - 1];
  // the frame along it: tangent, and "out" (away from her) by parallel transport
  const at = (s: number) => {
    let i = 1; while (i < S.length - 1 && S[i] < s) i++;
    const f = Math.min(1, Math.max(0, (s - S[i - 1]) / (S[i] - S[i - 1] || 1)));
    return { p: [0, 1, 2].map((k) => dense[i - 1][k] + (dense[i][k] - dense[i - 1][k]) * f) as V3, t: norm(sub(dense[i], dense[i - 1])) };
  };
  const side: V3 = [1, 0, 0];
  const frame = (s: number) => { const { p, t } = at(s); const out = norm(cross(side, t)); return { p, t, x: norm(cross(t, out)), y: out }; };

  const P = Array.from(b.P), N = Array.from(b.N), J = Array.from(b.J), W = Array.from(b.W), lab = Array.from(b.lab), I = Array.from(b.I);
  const put = (p: V3, n: V3, l: number) => { P.push(...p); N.push(...n); J.push(head, 0, 0, 0); W.push(1, 0, 0, 0); lab.push(l); return lab.length - 1; };

  // ---- the braid: tiles of the woven piece (its length along −z, 9.55 units; 3.3 wide, 2 thick)
  const br = await piece(BRAID);
  const TL = 9.553, width = 3.27, sc = (2 * R) / width;
  const tiles = Math.max(1, Math.round(L / (TL * sc)));
  const tileLen = L / tiles;
  for (let k = 0; k < tiles; k++) {
    const base = lab.length, nv = br.P.length / 3;
    for (let v = 0; v < nv; v++) {
      const x = br.P[v * 3], y = br.P[v * 3 + 1] + 0.345, z = br.P[v * 3 + 2];
      const s = (k + -z / TL) * tileLen, taper = 1 - 0.35 * smooth(0.55 * L, L, s);
      const f = frame(Math.min(L, s)), q = sc * taper;
      const p: V3 = [0, 1, 2].map((i) => f.p[i] + f.x[i] * x * q + f.y[i] * y * q) as V3;
      const nn = norm([0, 1, 2].map((i) => f.x[i] * br.N[v * 3] + f.y[i] * br.N[v * 3 + 1] - f.t[i] * br.N[v * 3 + 2]) as V3);
      put(p, nn, DREAD);
    }
    for (let i = 0; i < br.I.length; i++) I.push(base + br.I[i]);
  }
  // ---- the cuff: the ring's band (axis z, ±50 units; outer radius ~222) round the strand near the root
  const rg = await piece(RING);
  let rin = Infinity, rout = 0;
  for (let v = 0; v < rg.P.length / 3; v++) { const rr = Math.hypot(rg.P[v * 3], rg.P[v * 3 + 1]); rin = Math.min(rin, rr); rout = Math.max(rout, rr); }
  const sxy = (R * 1.12) / rin, sz = 0.032 / 100, f = frame(0.03);
  const base = lab.length;
  for (let v = 0; v < rg.P.length / 3; v++) {
    const x = rg.P[v * 3] * sxy, y = rg.P[v * 3 + 1] * sxy, z = rg.P[v * 3 + 2] * sz;
    const p: V3 = [0, 1, 2].map((i) => f.p[i] + f.x[i] * x + f.y[i] * y + f.t[i] * z) as V3;
    const nl = norm([rg.N[v * 3] / sxy, rg.N[v * 3 + 1] / sxy, rg.N[v * 3 + 2] / sz]);
    put(p, norm([0, 1, 2].map((i) => f.x[i] * nl[0] + f.y[i] * nl[1] + f.t[i] * nl[2]) as V3), CUFF);
  }
  for (let i = 0; i < rg.I.length; i += 3) I.push(base + rg.I[i], base + rg.I[i + 2], base + rg.I[i + 1]); // the band's frame is mirrored
  console.log(`hair: a dread ${L.toFixed(2)} m in ${tiles} woven tiles, the cuff ${(2 * rout * sxy * 100).toFixed(1)} cm across, ${(I.length - b.I.length) / 3} triangles`);
  return { P: Float32Array.from(P), N: Float32Array.from(N), J: Uint16Array.from(J), W: Float32Array.from(W), lab: Uint8Array.from(lab), I: Uint32Array.from(I) };
}
