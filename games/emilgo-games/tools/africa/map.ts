// Dev only (v10): the Africa world's design map, drawn from the generator itself (src/maps/open/africa.ts): shaded
// relief in each biome's colour, the rivers and lakes, the landmarks (with the model each uses), the villages, the
// regions' names and the restricted edge band. For the owner's picture book.
//
//   npx esbuild tools/africa/map.ts --bundle --platform=node --format=esm --outfile=/tmp/map.mjs --packages=external && node /tmp/map.mjs <out.png>
import sharp from "sharp";

import { africaHeight, AFRICA_HALF, biomeAt, geo, LAKES, LANDMARKS, VILLAGES, W_RIVERS, type Biome } from "../../src/maps/open/africa";

const out = process.argv[2] ?? "africa-map.png";
const PX = 1400;
const S = (AFRICA_HALF * 2) / PX;
const H = new Float32Array(PX * PX);
const B: Biome[] = new Array(PX * PX);
for (let r = 0; r < PX; r++)
  for (let q = 0; q < PX; q++) {
    const x = -AFRICA_HALF + (q + 0.5) * S;
    const z = -AFRICA_HALF + (r + 0.5) * S;
    const h = africaHeight(x, z);
    H[r * PX + q] = h;
    B[r * PX + q] = biomeAt(x, z, h);
  }
const COL: Record<Biome, [number, number, number]> = {
  sea: [44, 92, 122], beach: [228, 210, 165], erg: [226, 178, 108], desert: [205, 166, 118], sahel: [186, 166, 112],
  savanna: [150, 150, 84], forest: [58, 98, 50], highland: [118, 112, 86], karoo: [182, 152, 106], snow: [244, 246, 248],
};
const img = Buffer.alloc(PX * PX * 3);
for (let r = 0; r < PX; r++)
  for (let q = 0; q < PX; q++) {
    const i = r * PX + q;
    const h = H[i];
    // Hillshade from the north-west, a little light from height.
    const hx = H[r * PX + Math.min(PX - 1, q + 1)] - H[r * PX + Math.max(0, q - 1)];
    const hz = H[Math.min(PX - 1, r + 1) * PX + q] - H[Math.max(0, r - 1) * PX + q];
    const shade = Math.max(0.45, Math.min(1.35, 1 + (-hx - hz) * 0.12));
    let c = COL[B[i]];
    if (B[i] === "sea") {
      const deep = Math.min(1, -h / 9);
      c = [Math.round(70 - 34 * deep), Math.round(128 - 52 * deep), Math.round(150 - 30 * deep)];
    }
    const lift = B[i] === "sea" ? 1 : 0.9 + Math.min(0.25, h / 400);
    for (let k = 0; k < 3; k++) img[i * 3 + k] = Math.max(0, Math.min(255, Math.round(c[k] * (B[i] === "sea" ? 1 : shade) * lift)));
  }
const P = (x: number, z: number) => [((x + AFRICA_HALF) / S).toFixed(1), ((z + AFRICA_HALF) / S).toFixed(1)];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}" font-family="Helvetica, Arial, sans-serif">`;
// The restricted band at the edge (45 m).
const band = 45 / S;
svg += `<rect x="${band / 2}" y="${band / 2}" width="${PX - band}" height="${PX - band}" fill="none" stroke="#d4241a" stroke-width="${band}" stroke-opacity="0.18"/>`;
for (const rv of W_RIVERS) svg += `<polyline points="${rv.pts.map(([x, z]) => P(x, z).join(",")).join(" ")}" fill="none" stroke="#3f86b8" stroke-width="${Math.max(2, rv.w / S)}" stroke-linejoin="round" stroke-linecap="round" opacity="0.95"/>`;
for (const l of LAKES) {
  const [x, z] = geo(l.at[0], l.at[1]);
  const [cx, cz] = P(x, z);
  svg += `<ellipse cx="${cx}" cy="${cz}" rx="${l.rx / S}" ry="${l.rz / S}" transform="rotate(${(-l.rot * 180) / Math.PI} ${cx} ${cz})" fill="#3f86b8" stroke="#2c6690"/>`;
}
const label = (x: string, y: string, t: string, size: number, fill: string, weight = 600, anchor = "start", dx = 7, dy = 4) =>
  `<text x="${(+x + dx).toFixed(1)}" y="${(+y + dy).toFixed(1)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" stroke="rgba(0,0,0,0.65)" stroke-width="3" paint-order="stroke">${esc(t)}</text>`;
for (const v of VILLAGES) {
  const [x, z] = geo(v.at[0], v.at[1]);
  const [cx, cz] = P(x, z);
  const r = 3 + v.n * 0.35;
  svg += `<circle cx="${cx}" cy="${cz}" r="${r}" fill="#e2412f" stroke="#fff" stroke-width="1.5"/>` + label(cx, cz, v.name + (v.name === "Lagos" ? " (biggest village)" : ""), v.name === "Lagos" ? 15 : 12, "#fff", v.name === "Lagos" ? 800 : 600);
}
for (const m of LANDMARKS) {
  const [x, z] = geo(m.at[0], m.at[1]);
  const [cx, cz] = P(x, z);
  svg += `<path d="M${cx} ${+cz - 9} l8 14 h-16z" fill="#ffd23a" stroke="#1a0a06" stroke-width="1.5"/>` + label(cx, cz, `${m.name} [${m.model}]`, 12, "#ffe9a8", 700, "start", 10, 6);
}
const region = (lat: number, lon: number, t: string, size = 22) => {
  const [x, z] = geo(lat, lon);
  const [cx, cz] = P(x, z);
  return `<text x="${cx}" y="${cz}" font-size="${size}" font-weight="800" font-style="italic" letter-spacing="4" fill="rgba(255,255,255,0.8)" text-anchor="middle" stroke="rgba(0,0,0,0.4)" stroke-width="3" paint-order="stroke">${t}</text>`;
};
svg += region(20.5, 10, "SAHARA", 34) + region(13.5, 8, "SAHEL") + region(-1, 22, "CONGO BASIN") + region(-21.5, 24, "KALAHARI") + region(6.5, 40, "ETHIOPIAN HIGHLANDS", 15) + region(32.5, -3, "ATLAS", 16) + region(-3, 33, "GREAT LAKES", 14) + region(-9, 24, "SAVANNA", 18) + region(5, -12, "ATLANTIC", 26) + region(-12, 46, "INDIAN OCEAN", 22) + region(35.5, 20, "MEDITERRANEAN", 20);
// Scale bar: 100 m in the game ≈ 540 km.
const sb = 100 / S;
svg += `<rect x="40" y="${PX - 60}" width="${sb}" height="8" fill="#fff"/><text x="40" y="${PX - 68}" font-size="14" fill="#fff" stroke="rgba(0,0,0,0.6)" stroke-width="3" paint-order="stroke">100 m in the game ≈ 540 km</text>`;
svg += `</svg>`;
await sharp(img, { raw: { width: PX, height: PX, channels: 3 } }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 86 }).toFile(out);
let top = 0;
for (const h of H) top = Math.max(top, h);
const counts: Record<string, number> = {};
for (const b of B) counts[b] = (counts[b] ?? 0) + 1;
console.log("top", top.toFixed(1), "m;", Object.entries(counts).map(([k, v]) => `${k} ${((v / B.length) * 100).toFixed(1)}%`).join(", "));
