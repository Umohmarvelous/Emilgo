// v10 (row 8, "satellite map"): the Africa world's map as a satellite picture, painted once while the world builds.
//
// Per pixel (1024 a side: 1.6 m a pixel): the ground's colour as it looks from orbit (Sahara sand and its ergs'
// ripples, Sahel straw, savanna olive, Congo's deep green canopy, highland grass, the Karoo's ochre, snow), the
// relief lit from the north-west with soft shadow on the far slopes, the water by its depth (turquoise shallows to
// deep blue sea, silty rivers), a little grain. Then, over it: the laterite tracks, the trees' crowns (dark dots),
// the houses (pale roofs with a shadow), the mountains' rock. Nothing streams: it's the layout's own numbers.

import { AFRICA_MODELS } from "../../content/africaModels";
import { biomeAt, type Biome } from "./africa";
import type { OpenLayout } from "./naija";

const PX = 1024;

/** Sun-lit colours (sRGB 0–255) of each biome from orbit, and a second for its patches. */
const COL: Record<Biome, [number, number, number, number, number, number]> = {
  sea: [22, 58, 92, 22, 58, 92],
  beach: [222, 204, 164, 210, 190, 150],
  erg: [226, 178, 116, 206, 152, 92],
  desert: [212, 176, 128, 186, 150, 104],
  sahel: [184, 162, 112, 160, 140, 92],
  savanna: [138, 136, 82, 118, 112, 64],
  forest: [52, 82, 44, 40, 66, 36],
  highland: [112, 122, 78, 96, 100, 66],
  karoo: [176, 138, 96, 150, 118, 82],
  snow: [238, 240, 244, 220, 226, 234],
};

function hash(x: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz);
  const b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function* paintSatellite(L: OpenLayout): Generator<void, HTMLCanvasElement> {
  const T = L.terrain!;
  const sea = L.sea ?? 0;
  const H = L.half;
  const m = (H * 2) / PX;
  const c = document.createElement("canvas");
  c.width = c.height = PX;
  const g = c.getContext("2d")!;
  const img = g.createImageData(PX, PX);
  const d = img.data;
  // The light: from the north-west, fairly low (relief reads from orbit).
  const lx = -0.6;
  const lz = -0.55;
  const ly = 0.58;
  // The biome (the costly part) every second pixel each way: 2 × 2 share one (3.2 m; the colours blend anyway).
  const bioRow: Biome[] = new Array(PX / 2);
  // Heights once a pixel (the slopes from the neighbours), a pixel's border round the edge.
  const N = PX + 2;
  const hs = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const z = -H + (y - 0.5) * m;
    for (let x = 0; x < N; x++) hs[y * N + x] = T.at(-H + (x - 0.5) * m, z);
    if (y % 128 === 127) yield;
  }
  for (let y = 0; y < PX; y++) {
    const z = -H + (y + 0.5) * m;
    if ((y & 1) === 0) for (let q = 0; q < PX / 2; q++) {
      const bx = -H + (q * 2 + 1) * m;
      const bz = z + m * 0.5;
      bioRow[q] = biomeAt(bx, bz, T.at(bx, bz));
    }
    for (let x = 0; x < PX; x++) {
      const wx = -H + (x + 0.5) * m;
      const hi = (y + 1) * N + x + 1;
      const h = hs[hi];
      const o = (y * PX + x) * 4;
      let r: number;
      let gg: number;
      let b: number;
      if (h < sea - 0.05) {
        // Water: its depth (turquoise over sand, deep out at sea; rivers and lakes silty).
        const dep = sea - h;
        const inland = L.groundAt(wx, z) !== "sand" || dep < 2.2;
        const k = Math.min(1, dep / 6);
        if (inland && dep < 2.2) {
          r = 70 - 30 * k;
          gg = 92 - 30 * k;
          b = 84 - 18 * k;
        } else {
          r = 60 + (14 - 60) * k;
          gg = 150 + (48 - 150) * k;
          b = 160 + (92 - 160) * k;
        }
        const ripple = (noise(wx * 0.15, z * 0.15) - 0.5) * 10;
        r += ripple;
        gg += ripple;
        b += ripple;
      } else {
        const bio = bioRow[x >> 1];
        const col = COL[bio];
        const p = noise(wx / 26, z / 26) * 0.65 + noise(wx / 7, z / 7) * 0.35;
        const t = Math.min(1, Math.max(0, (p - 0.35) * 2));
        r = col[0] + (col[3] - col[0]) * t;
        gg = col[1] + (col[4] - col[1]) * t;
        b = col[2] + (col[5] - col[2]) * t;
        // The ground's own kind over the biome: bare earth browner, laterite red.
        const kind = L.groundAt(wx, z);
        if (kind === "earth") {
          r = r * 0.7 + 136 * 0.3;
          gg = gg * 0.7 + 108 * 0.3;
          b = b * 0.7 + 76 * 0.3;
        } else if (kind === "laterite") {
          r = r * 0.35 + 166 * 0.65;
          gg = gg * 0.35 + 92 * 0.65;
          b = b * 0.35 + 58 * 0.65;
        }
        // The ergs: dune ripples.
        if (bio === "erg") {
          const s = Math.sin((wx * 0.6 + z * 0.35) * 0.7 + noise(wx / 12, z / 12) * 5) * 0.5 + 0.5;
          r *= 0.9 + 0.14 * s;
          gg *= 0.88 + 0.14 * s;
          b *= 0.86 + 0.14 * s;
        }
        // Steep ground: rock.
        const sx = (hs[hi + 1] - hs[hi - 1]) / (2 * m);
        const sz = (hs[hi + N] - hs[hi - N]) / (2 * m);
        const steep = Math.min(1, Math.max(0, (Math.hypot(sx, sz) - 0.35) * 2));
        if (bio !== "snow") {
          r = r * (1 - steep) + 120 * steep;
          gg = gg * (1 - steep) + 108 * steep;
          b = b * (1 - steep) + 96 * steep;
        }
        // The relief, lit: Lambert on the slope's normal, softened.
        const nl = Math.hypot(sx, 1, sz);
        const lit = Math.max(0, (-sx * lx + 1 * ly - sz * lz) / nl / Math.hypot(lx, ly, lz));
        const k = 0.55 + 0.62 * lit;
        r *= k;
        gg *= k;
        b *= k;
        // The shore: a pale wet line.
        if (h < sea + 0.35) {
          r = r * 0.6 + 214 * 0.4;
          gg = gg * 0.6 + 200 * 0.4;
          b = b * 0.6 + 170 * 0.4;
        }
      }
      const grain = (hash(x, y) - 0.5) * 9;
      d[o] = Math.max(0, Math.min(255, r + grain));
      d[o + 1] = Math.max(0, Math.min(255, gg + grain));
      d[o + 2] = Math.max(0, Math.min(255, b + grain));
      d[o + 3] = 255;
    }
    if (y % 32 === 31) yield;
  }
  g.putImageData(img, 0, 0);
  yield;
  // Over it, in world metres.
  const k = PX / (H * 2);
  g.setTransform(k, 0, 0, k, H * k, H * k);
  // The tracks: red-brown laterite, a little worn at the edges.
  g.lineCap = "round";
  for (const rd of L.roads) {
    g.strokeStyle = "rgba(150, 84, 52, 0.85)";
    g.lineWidth = Math.max(rd.w, 2.4);
    g.beginPath();
    g.moveTo(rd.x0, rd.z0);
    g.lineTo(rd.x1, rd.z1);
    g.stroke();
  }
  yield;
  // The trees' crowns (dark, a shade to the south-east), the houses (pale roofs, a shadow), mountains' rock.
  for (const p of L.props ?? []) {
    const am = AFRICA_MODELS[p.m];
    if (!am) continue;
    const w = Math.max(am.size[0], am.size[2]) * p.s;
    if (am.cat === "tree") {
      const rr = Math.max(1.6, w * 0.38);
      g.fillStyle = "rgba(0, 0, 0, 0.28)";
      g.beginPath();
      g.arc(p.x + rr * 0.35, p.z + rr * 0.35, rr, 0, Math.PI * 2);
      g.fill();
      const dry = p.m.startsWith("acacia") || p.m.startsWith("baobab") || p.m === "candelabra";
      g.fillStyle = dry ? "#4e5a2e" : "#2c4a24";
      g.beginPath();
      g.arc(p.x, p.z, rr, 0, Math.PI * 2);
      g.fill();
    } else if (am.cat === "building") {
      const hx = (am.size[0] * p.s) / 2;
      const hz = (am.size[2] * p.s) / 2;
      g.save();
      g.translate(p.x, p.z);
      g.rotate(-p.rot);
      g.fillStyle = "rgba(0, 0, 0, 0.35)";
      g.fillRect(-hx + 0.8, -hz + 0.8, hx * 2, hz * 2);
      g.fillStyle = p.m === "hut" || p.m === "hut2" ? "#a88a5a" : p.m === "oldmud" ? "#8a8a86" : "#c49a6a";
      g.fillRect(-hx, -hz, hx * 2, hz * 2);
      g.restore();
    } else if (am.cat === "rock" || am.cat === "cliff") {
      g.fillStyle = "rgba(110, 100, 90, 0.75)";
      g.beginPath();
      g.arc(p.x, p.z, Math.max(1.2, w * 0.3), 0, Math.PI * 2);
      g.fill();
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}
