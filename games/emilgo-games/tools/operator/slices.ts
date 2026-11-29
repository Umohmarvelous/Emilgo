// Dev only: cross-sections of the archer (hero mesh, ground frame) as clusters: for a slab across an
// axis, the connected groups of triangle-plane crossing points, each with centre, size and count.
//   tsx tools/operator/slices.ts y 0.05 1.0 0.05 [xmin xmax zmin zmax]
import { readFileSync } from "node:fs";
const j = JSON.parse(readFileSync("dev/operator/out/archer-hero.json", "utf8"));
const P = new Float32Array(Uint8Array.from(Buffer.from(j.pos, "base64")).buffer);
const I = new Uint32Array(Uint8Array.from(Buffer.from(j.idx, "base64")).buffer);
const [axis, a0, a1, step, ...box] = process.argv.slice(2);
const ax = axis === "x" ? 0 : axis === "z" ? 2 : 1;
const o1 = ax === 0 ? 1 : 0, o2 = ax === 2 ? 1 : 2;
const bx = box.map(Number);
export function slice(v: number): { c: [number, number]; size: [number, number]; n: number; per: number }[] {
  // segment points where triangles cross the plane
  const pts: [number, number][] = [];
  for (let t = 0; t < I.length; t += 3) {
    const q = [I[t], I[t + 1], I[t + 2]].map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]);
    const s = q.map((p) => p[ax] - v);
    for (let e = 0; e < 3; e++) {
      const a = q[e], b = q[(e + 1) % 3], sa = s[e], sb = s[(e + 1) % 3];
      if ((sa < 0) !== (sb < 0)) {
        const f = sa / (sa - sb);
        const u = a[o1] + (b[o1] - a[o1]) * f, w = a[o2] + (b[o2] - a[o2]) * f;
        if (bx.length === 4 && (u < bx[0] || u > bx[1] || w < bx[2] || w > bx[3])) continue;
        pts.push([u, w]);
      }
    }
  }
  // cluster: 1 cm grid, 8-neighbour connectivity
  const cell = 0.01, g = new Map<string, number[]>();
  pts.forEach((p, i) => { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`; (g.get(k) ?? g.set(k, []).get(k)!).push(i); });
  const seen = new Set<string>(), out: { c: [number, number]; size: [number, number]; n: number; per: number }[] = [];
  for (const k of g.keys()) {
    if (seen.has(k)) continue;
    const stack = [k], idx: number[] = [];
    seen.add(k);
    while (stack.length) {
      const c = stack.pop()!;
      idx.push(...g.get(c)!);
      const [x, y] = c.split(",").map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const nk = `${x + dx},${y + dy}`;
        if (g.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    let lo = [9, 9], hi = [-9, -9];
    for (const i of idx) for (let d = 0; d < 2; d++) { lo[d] = Math.min(lo[d], pts[i][d]); hi[d] = Math.max(hi[d], pts[i][d]); }
    out.push({ c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], size: [hi[0] - lo[0], hi[1] - lo[1]], n: idx.length, per: g.size });
  }
  return out.sort((a, b) => b.n - a.n);
}
if (process.argv[1]?.endsWith("slices.ts")) {
  const names = ["x", "y", "z"];
  for (let v = Number(a0); v <= Number(a1) + 1e-9; v += Number(step)) {
    const cl = slice(v).filter((c) => c.n > 20 && Math.max(...c.size) > 0.03);
    console.log(`${names[ax]}=${v.toFixed(2)}: ` + cl.slice(0, 7).map((c) => `[${names[o1]} ${c.c[0].toFixed(3)} ${names[o2]} ${c.c[1].toFixed(3)} | ${(c.size[0] * 100).toFixed(0)}x${(c.size[1] * 100).toFixed(0)}cm n${c.n}]`).join(" "));
  }
}
