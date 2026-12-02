// Dev only (v11 P9, the owner: "design our own map instead of using the african map … only the edge not the content
// (those are great i love them)"): the world's own coastline. Everything inland stays where it was (the villages,
// the ranges and scans, the rivers and lakes, the ergs: africa.ts places them by latitude and longitude as before);
// only the edge is new: Africa's outline blurred out of recognition, then reshaped by hand (the lobes and bays
// below), roughened by noise, with every place's ground kept as land. Written as the same run-length rows the
// server and the phones share (src/maps/open/africaMask.ts), plus each river's new way out to the sea.
//
//   node tools/africa/coast.mjs [out.ts] [preview.png]      (default out: src/maps/open/africaMask.ts)
//
// Needs the map module bundled first (for the places): npx esbuild src/maps/open/africa.ts --bundle --format=esm
// --platform=node --outfile=<tmp>/africa.mjs, then AFRICA=<tmp>/africa.mjs node tools/africa/coast.mjs.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const HALF = 800, STEP = 4, N = (HALF * 2) / STEP + 1;
const A = await import(process.env.AFRICA ?? new URL("./.africa.mjs", import.meta.url).href);
const OUT = process.argv[2] ?? new URL("../../src/maps/open/africaMask.ts", import.meta.url).pathname;
const PNG = process.argv[3];

// ── 1. Africa's land (as mask.mjs rasterises it), then its signed distance (m; + inland). ──
const path = readFileSync(new URL("./africa.path", import.meta.url), "utf8").trim();
const rings = path.split("M").filter(Boolean).map((r) => r.replace(/Z/g, "").split("L").map((p) => p.trim().split(/\s+/).map(Number)).map(([x, y]) => [x - HALF, y - HALF]));
const africa = new Uint8Array(N * N);
for (let r = 0; r < N; r++) {
  const z = -HALF + r * STEP;
  for (const ring of rings) {
    const xs = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, z1] = ring[i], [x2, z2] = ring[j];
      if (z1 > z !== z2 > z) xs.push(x1 + ((z - z1) * (x2 - x1)) / (z2 - z1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const q0 = Math.max(0, Math.ceil((xs[k] + HALF) / STEP)), q1 = Math.min(N - 1, Math.floor((xs[k + 1] + HALF) / STEP));
      for (let q = q0; q <= q1; q++) africa[r * N + q] = 1;
    }
  }
}
function signed(land) {
  const INF = 1e9, dIn = new Float32Array(N * N), dOut = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) (dIn[i] = land[i] ? INF : 0), (dOut[i] = land[i] ? 0 : INF);
  for (const d of [dIn, dOut]) {
    for (let r = 0; r < N; r++)
      for (let q = 0; q < N; q++) {
        const i = r * N + q;
        if (q > 0) d[i] = Math.min(d[i], d[i - 1] + 4);
        if (r > 0) d[i] = Math.min(d[i], d[i - N] + 4);
        if (q > 0 && r > 0) d[i] = Math.min(d[i], d[i - N - 1] + 5.657);
        if (q < N - 1 && r > 0) d[i] = Math.min(d[i], d[i - N + 1] + 5.657);
      }
    for (let r = N - 1; r >= 0; r--)
      for (let q = N - 1; q >= 0; q--) {
        const i = r * N + q;
        if (q < N - 1) d[i] = Math.min(d[i], d[i + 1] + 4);
        if (r < N - 1) d[i] = Math.min(d[i], d[i + N] + 4);
        if (q < N - 1 && r < N - 1) d[i] = Math.min(d[i], d[i + N + 1] + 5.657);
        if (q > 0 && r < N - 1) d[i] = Math.min(d[i], d[i + N - 1] + 5.657);
      }
  }
  const s = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) s[i] = land[i] ? dIn[i] : -dOut[i];
  return s;
}
const base = signed(africa);

// ── 2. Blurred out of recognition (a wide Gaussian on the distance: the Horn, the Gulf's corner, the tip and the
// bulge's edges melt into one rounded mass). ──
function blur(src, sigma) {
  const rad = Math.ceil(sigma * 2.5 / STEP), w = [];
  let ws = 0;
  for (let k = -rad; k <= rad; k++) ws += w[k + rad] = Math.exp(-((k * STEP) ** 2) / (2 * sigma * sigma));
  const tmp = new Float32Array(N * N), out = new Float32Array(N * N);
  for (let r = 0; r < N; r++)
    for (let q = 0; q < N; q++) {
      let s = 0;
      for (let k = -rad; k <= rad; k++) s += src[r * N + Math.min(N - 1, Math.max(0, q + k))] * w[k + rad];
      tmp[r * N + q] = s / ws;
    }
  for (let r = 0; r < N; r++)
    for (let q = 0; q < N; q++) {
      let s = 0;
      for (let k = -rad; k <= rad; k++) s += tmp[Math.min(N - 1, Math.max(0, r + k)) * N + q] * w[k + rad];
      out[r * N + q] = s / ws;
    }
  return out;
}
const F = blur(base, 56);

// ── 3. Reshaped by hand (world metres: x east, z south). A lobe is land along a line (its radius each end); a bay
// is sea along one. Smooth joins (k m). ──
const LOBES = [
  // The Bight arm: a broad cape south-east from the west coast, closing a bay round the old Gulf's shore.
  { pts: [[-560, -60], [-500, 40], [-420, 110], [-330, 130]], r: [80, 70, 58, 40] },
  // The Skeleton Reach: a long peninsula west from the south-west coast, its tip hooked south.
  { pts: [[-40, 330], [-180, 360], [-320, 390], [-430, 450], [-470, 540]], r: [90, 80, 68, 56, 40] },
  // The south grows broad (no taper to a tip), and a land bridge to the eastern island.
  { pts: [[120, 640], [300, 620], [470, 560], [600, 500]], r: [90, 96, 80, 70] },
  // The north-east: a shoulder where the Red Sea was.
  { pts: [[380, -640], [470, -560], [540, -440]], r: [70, 80, 60] },
];
const BAYS = [
  // The Horn is gone: the east coast runs down from the highlands.
  { pts: [[560, -230], [700, -150], [760, -40]], r: [60, 110, 120] },
  // A deep northern gulf where the Sirte coast was.
  { pts: [[30, -800], [10, -680], [-20, -610]], r: [110, 90, 48] },
  // A wide bay into the western desert, north of the old bulge's tip.
  { pts: [[-800, -430], [-680, -420], [-590, -390]], r: [110, 70, 30] },
  // The eastern gulf between the coast and the island, open to the north-east.
  { pts: [[800, 150], [640, 230], [560, 330]], r: [90, 80, 46] },
  // The west's bulge broken: a wide bay under it and a sound into the north-west coast.
  { pts: [[-800, -90], [-700, -130], [-620, -120]], r: [160, 90, 40] },
  { pts: [[-330, -800], [-310, -710], [-290, -640]], r: [100, 60, 30] },
  // A sound in the south, under the Skeleton Reach.
  { pts: [[-300, 800], [-200, 640], [-120, 560]], r: [120, 70, 40] },
];
const ISLES = [
  { x: 690, z: -60, r: 52 },
  { x: 735, z: 40, r: 28 },
  { x: -740, z: -60, r: 34 },
  { x: -690, z: 20, r: 22 },
  { x: 190, z: -760, r: 26 },
  { x: -580, z: 640, r: 40 },
  { x: 720, z: 300, r: 30 },
];

function segDist(pts, rs, x, z) {
  // Distance to the polyline minus the radius there (negative inside).
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const d = Math.hypot(x - ax - vx * t, z - az - vz * t) - (rs[i] + (rs[i + 1] - rs[i]) * t);
    if (d < best) best = d;
  }
  return best;
}
const smax = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k)); return a * (1 - h) + b * h + k * h * (1 - h); };
const smin = (a, b, k) => -smax(-a, -b, k);

// Value noise (dev only: no need for the game's integer hash).
function hash(i, j, s) { let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, z, s) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, fu = u * u * (3 - 2 * u), fv = v * v * (3 - 2 * v);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
  return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv - 0.5;
}
const rough = (x, z) => vnoise(x / 90, z / 90, 1) * 46 + vnoise(x / 34, z / 34, 2) * 20 + vnoise(x / 13, z / 13, 3) * 8;

// ── 4. Every place's ground stays land (its radius: what it needs to stand whole). ──
const G = (p) => A.geo(p[0], p[1]);
const KEEP = [];
// A village only its middle: a coastal one stays coastal (max.ts moves it in from the surf, as before).
for (const v of A.VILLAGES) KEEP.push({ at: G(v.at), r: 20 });
const SIZE = { kibo: 360, massif: 320, peak: 200, inselberg: 120, arch: 88, cliff: 66, boulders: 40 };
for (const l of A.LANDMARKS) KEEP.push({ at: G(l.at), r: ((SIZE[l.model] ?? 60) * (l.scale ?? 1)) / 2 * 0.55 + 10 });
for (const r of A.RISES) KEEP.push({ at: G(r.at), r: r.r * 0.5 });
for (const l of A.LAKES) KEEP.push({ at: G(l.at), r: Math.max(l.rx, l.rz) + 14 });
// The rivers as africa.ts draws them before their new mouths (the bundle's W_RIVERS already has the last run's).
const RIV = A.RIVERS.map((r) => ({ name: r.name, w: r.w, pts: r.pts.map(G) }));
function keepField(x, z) {
  let f = -Infinity;
  for (const k of KEEP) f = Math.max(f, k.r - Math.hypot(x - k.at[0], z - k.at[1]));
  for (const r of RIV) f = Math.max(f, r.w * 3 + 8 - A.lineDist(r.pts, x, z));
  return f;
}

// Places the coast ran past (the blur took their cape away; the guard alone would leave them on an islet): each
// gets a cape of its own, from the nearest solid land out past it.
{
  const pre = (x, z) => {
    const q = Math.max(0, Math.min(N - 1, Math.round((x + HALF) / STEP))), r = Math.max(0, Math.min(N - 1, Math.round((z + HALF) / STEP)));
    let f = F[r * N + q] - 6;
    for (const l of LOBES) f = smax(f, -segDist(l.pts, l.r, x, z), 40);
    for (const b of BAYS) f = smin(f, segDist(b.pts, b.r, x, z), 40);
    return f + rough(x, z) * Math.max(0, 1 - Math.abs(f) / 140);
  };
  const cut = [...A.VILLAGES.map((v) => [v.name, G(v.at)]), ...A.LANDMARKS.map((l) => [l.name, G(l.at)])].filter(([, [x, z]]) => pre(x, z) < 12);
  for (const [name, [sx, sz]] of cut) {
    let best = null;
    for (let d = 8; d <= 240 && !best; d += 6)
      for (let k = 0; k < 48; k++) {
        const t = (k / 48) * Math.PI * 2, x = sx + Math.cos(t) * d, z = sz + Math.sin(t) * d;
        if (pre(x, z) > 40 && (!best || pre(x, z) > pre(best[0], best[1]))) best = [x, z];
      }
    if (!best) continue;
    const l = Math.hypot(sx - best[0], sz - best[1]) || 1, ux = (sx - best[0]) / l, uz = (sz - best[1]) / l;
    LOBES.push({ pts: [best, [sx + ux * 14, sz + uz * 14]], r: [48, 34] });
    console.log(`a cape for ${name}: ${Math.round(l)} m out`);
  }
}
const field = new Float32Array(N * N);
for (let r = 0; r < N; r++)
  for (let q = 0; q < N; q++) {
    const x = -HALF + q * STEP, z = -HALF + r * STEP, i = r * N + q;
    let f = F[i] - 6;
    for (const l of LOBES) f = smax(f, -segDist(l.pts, l.r, x, z), 40);
    for (const b of BAYS) f = smin(f, segDist(b.pts, b.r, x, z), 40);
    for (const s of ISLES) f = smax(f, s.r - Math.hypot(x - s.x, z - s.z), 20);
    f += rough(x, z) * Math.max(0, 1 - Math.abs(f) / 140);
    // The world's edge is open sea (40 m of it at least).
    const edge = HALF - Math.max(Math.abs(x), Math.abs(z));
    f = Math.min(f, edge - 40);
    f = Math.max(f, Math.min(keepField(x, z), edge - 40));
    field[i] = f;
  }

const land = new Uint8Array(N * N);
for (let i = 0; i < N * N; i++) land[i] = field[i] > 0 ? 1 : 0;
// Pockets of sea cut off inside the land are land (the lakes are africa.ts's own).
const open = new Uint8Array(N * N), stack = [];
for (let i = 0; i < N; i++) for (const k of [i, (N - 1) * N + i, i * N, i * N + N - 1]) if (!land[k] && !open[k]) (open[k] = 1), stack.push(k);
while (stack.length) {
  const k = stack.pop(), r = (k / N) | 0, q = k % N;
  for (const [dr, dq] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const rr = r + dr, qq = q + dq;
    if (rr < 0 || qq < 0 || rr >= N || qq >= N) continue;
    const j = rr * N + qq;
    if (!land[j] && !open[j]) (open[j] = 1), stack.push(j);
  }
}
for (let k = 0; k < N * N; k++) if (!land[k] && !open[k]) land[k] = 1;
// Specks of land under 3 samples across go.
for (let r = 1; r < N - 1; r++)
  for (let q = 1; q < N - 1; q++) {
    const i = r * N + q;
    if (land[i] && land[i - 1] + land[i + 1] + land[i - N] + land[i + N] <= 1) land[i] = 0;
  }
const coast = signed(land);
const at = (x, z) => {
  const q = Math.max(0, Math.min(N - 1, Math.round((x + HALF) / STEP))), r = Math.max(0, Math.min(N - 1, Math.round((z + HALF) / STEP)));
  return coast[r * N + q];
};

// ── 5. Each river's way out: from its mouth, down the new coast's slope until it's 10 m out to sea. ──
// Which end is the mouth (the rivers that join another river have none).
const MOUTH_FIRST = { Longwater: true, Deepriver: true, Thunderriver: true, Sandriver: true, Westriver: true, Damriver: true, Bendriver: false };
const mouths = {};
for (const r of RIV) {
  if (!(r.name in MOUTH_FIRST)) continue;
  const first = MOUTH_FIRST[r.name];
  let [x, z] = first ? r.pts[0] : r.pts[r.pts.length - 1];
  const [px, pz] = first ? r.pts[1] : r.pts[r.pts.length - 2];
  const ext = [];
  // Out along the river's own last reach while that leads seaward, else down the slope.
  let dx = x - px, dz = z - pz, dl = Math.hypot(dx, dz) || 1;
  dx /= dl; dz /= dl;
  for (let k = 0; k < 120 && at(x, z) > -10; k++) {
    const gx = at(x + 6, z) - at(x - 6, z), gz = at(x, z + 6) - at(x, z - 6), gl = Math.hypot(gx, gz) || 1;
    // Seaward is down the distance; blend in the way it was flowing so it bends, not kinks.
    let nx = -gx / gl * 0.6 + dx * 0.4, nz = -gz / gl * 0.6 + dz * 0.4;
    const nl = Math.hypot(nx, nz) || 1;
    dx = nx / nl; dz = nz / nl;
    x += dx * 8; z += dz * 8;
    if (k % 3 === 2) ext.push([Math.round(x), Math.round(z)]);
  }
  if (ext.length) ext.push([Math.round(x), Math.round(z)]);
  if (ext.length) mouths[r.name] = { at: first ? "start" : "end", pts: ext };
}

// ── Written out. ──
const rows = [];
let total = 0;
for (let r = 0; r < N; r++) {
  const runs = [];
  let q = 0;
  while (q < N) {
    while (q < N && !land[r * N + q]) q++;
    if (q >= N) break;
    const s = q;
    while (q < N && land[r * N + q]) q++;
    runs.push(s, q - s);
    total += q - s;
  }
  rows.push(runs.join(","));
}
writeFileSync(
  OUT,
  `// Generated by tools/africa/coast.mjs: do not edit. The world's land on the 4 m grid (${N} × ${N}, row r at z = −800 + 4r,
// north up): per row, runs of land as "start,length,…" (sample q at x = −800 + 4q). v11 (P9): the world's own coast
// (Africa's outline blurred, reshaped by hand, roughened), every place inland kept.
export const AFRICA_N = ${N};
export const AFRICA_ROWS: readonly string[] = ${JSON.stringify(rows)};
/** Each river's new reach out to the sea from its old mouth (world x, z; from the mouth outward), at its start or end. */
export const RIVER_MOUTHS: Readonly<Record<string, { at: "start" | "end"; pts: readonly (readonly [number, number])[] }>> = ${JSON.stringify(mouths)};
`,
);
console.log(`land ${((total / (N * N)) * 100).toFixed(1)}% of the square (Africa's: ${((africa.reduce((a, b) => a + b, 0) / (N * N)) * 100).toFixed(1)}%)`);
const lost = KEEP.filter((k) => at(k.at[0], k.at[1]) <= 0);
console.log(`places at sea: ${lost.length}`);
for (const [n, e] of Object.entries(mouths)) console.log(`  ${n}: ${e.pts.length} points out`);

// ── A picture to check it by: the new land (green), Africa's old coast (red), the places (white). ──
if (PNG) {
  const W = N, img = Buffer.alloc((W * 3 + 1) * W);
  for (let r = 0; r < W; r++) {
    img[r * (W * 3 + 1)] = 0;
    for (let q = 0; q < W; q++) {
      const i = r * N + q, o = r * (W * 3 + 1) + 1 + q * 3;
      let c = land[i] ? [96, 128, 70] : [30, 60, 100];
      const edgeA = africa[i] && (!africa[i - 1] || !africa[i + 1] || !africa[i - N] || !africa[i + N]);
      if (edgeA) c = [220, 60, 60];
      img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
    }
  }
  const dot = (x, z, c, s = 2) => {
    const q0 = Math.round((x + HALF) / STEP), r0 = Math.round((z + HALF) / STEP);
    for (let a = -s; a <= s; a++) for (let b = -s; b <= s; b++) {
      const q = q0 + a, r = r0 + b;
      if (q < 0 || r < 0 || q >= W || r >= W) continue;
      const o = r * (W * 3 + 1) + 1 + q * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
    }
  };
  for (const r of RIV) for (let i = 0; i + 1 < r.pts.length; i++) for (let t = 0; t <= 1; t += 0.05) dot(r.pts[i][0] + (r.pts[i + 1][0] - r.pts[i][0]) * t, r.pts[i][1] + (r.pts[i + 1][1] - r.pts[i][1]) * t, [80, 160, 230], 0);
  for (const e of Object.values(mouths)) for (const [x, z] of e.pts) dot(x, z, [255, 220, 0], 1);
  for (const k of KEEP) dot(k.at[0], k.at[1], [255, 255, 255], 1);
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(PNG, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(img)), chunk("IEND", Buffer.alloc(0))]));
}
