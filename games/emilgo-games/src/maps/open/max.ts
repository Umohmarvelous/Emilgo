// v10: the big world is Africa (the owner: "re-design the entire terrain world with some notable african real-life
// map"). The old city and its eleven places are gone. What's here instead, all from africa.ts's real geography in
// the same 1.6 km square:
//
//   the ground     the continent's relief (ergs, plateaus, the Rift, basins, rivers cut in, lakes), the sea round it
//   mountains      the downloaded mountains, cliffs, arch and boulders at their real places, their height grids
//                  stamped into the ground so you walk up what you see
//   villages       where 30 real cities are (v11: by names of their own), built only from the three African houses (the round thatched hut, the mud
//                  house, the old mud house), each house on its own levelled pad; the biggest at Lantern Bay (Lagos)
//   tracks         laterite between neighbouring villages
//   trees          by biome: palms through the forest belt, acacias and baobabs on the savanna, candelabra and
//                  thorn in the Sahel, date palms along the desert's rivers, pines on the high ground
//
// Pure and seeded: the server and every phone build the same world (no Math.sin; integer hashing).

import { Rng } from "../../core/rng";
import type { Solid } from "../../game/core/space";
import { AFRICA_MODELS, type AfricaModel } from "../../content/africaModels";
import { AFRICA_HALF, africaHeight, biomeAt, coastDistance, dcos, dsin, geo, LANDMARKS, lineDist, RISES, VILLAGES, W_RIVERS, type Biome } from "./africa";
import { inPatch } from "./patches";
import { hash, Terrain, TERRAIN_STEP } from "./terrain";
import type { Area, GroundKind, Landmark, OpenLayout, Prop, Road } from "./naija";
import { placeBoards, type BoardWish } from "./billboards";
import type { Placement } from "./prefabs";

export const MAX_HALF = AFRICA_HALF;
/** The sea's level: below it, water. */
export const SEA_LEVEL = -0.15;

const BIOMES: Biome[] = ["sea", "beach", "erg", "desert", "sahel", "savanna", "forest", "highland", "karoo", "snow"];

/** A model's numbers, or a stand-in while the bake hasn't written it (a box the size the tool was asked for). */
function model(id: string): AfricaModel | null {
  return AFRICA_MODELS[id] ?? null;
}

/** Base64 (the height grids) on every engine alike. */
function unb64(s: string): Uint8Array {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const map = new Int8Array(128).fill(-1);
  for (let i = 0; i < A.length; i++) map[A.charCodeAt(i)] = i;
  const clean = s.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = map[clean.charCodeAt(i)];
    const b = map[clean.charCodeAt(i + 1)];
    const c = i + 2 < clean.length ? map[clean.charCodeAt(i + 2)] : 0;
    const d = i + 3 < clean.length ? map[clean.charCodeAt(i + 3)] : 0;
    const v = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (v >> 16) & 255;
    if (o < out.length) out[o++] = (v >> 8) & 255;
    if (o < out.length) out[o++] = v & 255;
  }
  return out;
}

/** A mountain's tile is drawn inside this much of its half-size (a rounded cut), the stamp easing out beyond it. */
export const MOUNTAIN_CUT = 0.72;
/** v11: a scan is raised at most this many times its width's scale (more is a needle). */
const MOUNTAIN_RISE = 1.3;
/**
 * v11: how far each model's foot reaches from its middle (m at scale 1: the furthest of its points within 0.6 m of
 * the ground, measured from the baked models). acacia7 and palm2 are clusters of trunks; a date palm's dead fronds
 * lie on the ground round it (counted to 1.5 m, its trunk's ring).
 */
const CONTACT: Record<string, number> = {
  acacia1: 0.6, acacia5: 0.3, acacia7: 16.4, acacia8: 1.9, baobab1: 3.3, baobab2: 3.6, datepalm: 1.5, candelabra: 1.4,
  palm2: 17, palm5: 0.4, palm8: 2.7, pine: 0.4, rocks: 6.9,
};
/** A cluster's one-trunk stand-in where the ground under it isn't level. */
const SINGLE: Record<string, string> = { palm2: "palm5", acacia7: "acacia5" };
const smooth01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

export function buildMaxWorld(seed = 1957): OpenLayout {
  const H = MAX_HALF;
  const S = TERRAIN_STEP;
  const n = Math.round((H * 2) / S) + 1;
  const rng = new Rng((seed ^ 0xaf41ca) >>> 0);
  const xOf = (q: number) => q * S - H;
  const qOf = (x: number) => Math.round((x + H) / S);

  // ── The ground: the continent's relief, sampled on the terrain's grid ──
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) h[r * n + q] = africaHeight(xOf(q), xOf(r));
  const at = (x: number, z: number) => {
    const fx = Math.max(0, Math.min(n - 1.000001, (x + H) / S));
    const fz = Math.max(0, Math.min(n - 1.000001, (z + H) / S));
    const q = Math.floor(fx);
    const r = Math.floor(fz);
    const u = fx - q;
    const v = fz - r;
    const i = r * n + q;
    return h[i] * (1 - u) * (1 - v) + h[i + 1] * u * (1 - v) + h[i + n] * (1 - u) * v + h[i + n + 1] * u * v;
  };
  const slopeAt = (x: number, z: number) => Math.hypot(at(x + 2, z) - at(x - 2, z), at(x, z + 2) - at(x, z - 2)) / 4;

  const props: Prop[] = [];
  const solids: Solid[] = [];
  const landmarks: Landmark[] = [];
  const areas: Area[] = [];

  // ── Mountains, cliffs, the arch, the boulders: placed, and their height grids stamped into the ground ──
  /**
   * Places a scan at (x, z) at scale s (its summit at `top` if given, stretched up at most `rise` times s; never above
   * `cap`), and stamps its grid.
   */
  const scan = (id: string, x: number, z: number, s: number, top?: number, rotIn?: number, rise = MOUNTAIN_RISE, cap = Infinity) => {
    const m = model(id);
    if (!m) return;
    const rot = rotIn ?? (hash(Math.round(x), Math.round(z), seed) % 628) / 100;
    // Its foot: the ground round its rim, on the land (the model's skirt meets it there; the sea's floor doesn't count).
    const rad = (Math.max(m.size[0], m.size[2]) * s) / 2;
    let sum = 0;
    let cnt = 0;
    for (let k = 0; k < 24; k++) {
      const gx = x + dcos(k * 0.2618) * rad * MOUNTAIN_CUT;
      const gz = z + dsin(k * 0.2618) * rad * MOUNTAIN_CUT;
      const y = at(gx, gz);
      if (y > 0.5) (sum += y), cnt++;
    }
    const base = Math.max(0.4, cnt ? sum / cnt : at(x, z)) - 1;
    // Raised (or lowered) to its summit's height in the game, its width kept; v11: never stretched up more than
    // MOUNTAIN_RISE times its width (a stretched scan is a needle with walls for slopes).
    let sy = top && m.hm ? Math.min(s * rise, Math.max(0.3 * s, (top - base) / m.hm.top)) : s;
    if (m.hm && base + m.hm.top * sy > cap) sy = Math.max(0.3 * s, (cap - base) / m.hm.top);
    props.push({ m: id, x, y: base, z, rot, s, ...(sy !== s ? { sy } : {}) });
    const g = m.hm;
    if (!g) return;
    const data = unb64(g.data);
    const c = dcos(rot);
    const sn = dsin(rot);
    const q0 = Math.max(0, qOf(x - rad * 1.5));
    const q1 = Math.min(n - 1, qOf(x + rad * 1.5));
    const r0 = Math.max(0, qOf(z - rad * 1.5));
    const r1 = Math.min(n - 1, qOf(z + rad * 1.5));
    for (let r = r0; r <= r1; r++) {
      for (let q = q0; q <= q1; q++) {
        const dx = xOf(q) - x;
        const dz = xOf(r) - z;
        // Into the model's own axes (three's rotateY by rot, undone), then its grid.
        const lx = (dx * c - dz * sn) / s;
        const lz = (dx * sn + dz * c) / s;
        const gx = (lx - g.x0) / g.res;
        const gz = (lz - g.z0) / g.res;
        if (gx < 0 || gz < 0 || gx >= g.nx - 1 || gz >= g.nz - 1) continue;
        const ix = Math.floor(gx);
        const iz = Math.floor(gz);
        const u = gx - ix;
        const v = gz - iz;
        const k = iz * g.nx + ix;
        const hv = (data[k] * (1 - u) * (1 - v) + data[k + 1] * u * (1 - v) + data[k + g.nx] * (1 - u) * v + data[k + g.nx + 1] * u * v) * (g.top / 255);
        if (hv <= 0.05) continue;
        // The tile drawn is cut round (CUT, world/africaProps.ts); out to its edge the stamp eases down into the land
        // (the scans are squares of terrain with cut walls: those never become ground).
        const nd = Math.hypot(lx / (m.size[0] / 2), lz / (m.size[2] / 2));
        if (nd >= 1) continue;
        const w = nd <= MOUNTAIN_CUT ? 1 : 1 - smooth01((nd - MOUNTAIN_CUT) / (1 - MOUNTAIN_CUT));
        // A hair under the model's own surface, so the mesh is what you see (v11: it's drawn close up too).
        const i = r * n + q;
        const top = h[i] + (base + hv * sy - 0.1 - h[i]) * w;
        if (top > h[i]) h[i] = top;
      }
    }
  };
  for (const L of LANDMARKS) {
    const [x, z] = geo(L.at[0], L.at[1]);
    landmarks.push({ id: `af-${L.id}`, name: L.name, x, z });
    scan(L.model, x, z, L.scale ?? 1, L.top, undefined, L.rise);
  }
  // v11 (the owner: "it should be everywhere that there is mountains"): every range (a rough rise) carries one to
  // three scans of its own on its higher ground, clear of the landmarks; seeded, so every phone has the same.
  const marks = LANDMARKS.map((L) => {
    const [x, z] = geo(L.at[0], L.at[1]);
    const m = AFRICA_MODELS[L.model];
    return { x, z, r: m ? (Math.max(m.size[0], m.size[2]) * (L.scale ?? 1)) / 2 : 20 };
  });
  const RANGE_SCANS: [string, number, number][] = [
    ["massif", 0.22, 0.32],
    ["peak", 0.32, 0.5],
    ["inselberg", 0.5, 0.85],
    ["cliff", 0.6, 0.9],
    ["boulders", 0.9, 1.4],
  ];
  RISES.forEach((R, ri) => {
    if (R.rough < 0.5) return;
    const [cx, cz] = geo(R.at[0], R.at[1]);
    const want = R.h >= 45 ? 3 : R.h >= 28 ? 2 : 1;
    const b = ((R.bear ?? 0) * Math.PI) / 180;
    const ux = dsin(b);
    const uz = -dcos(b);
    let placed = 0;
    for (let t = 0; t < 12 && placed < want; t++) {
      const hr = hash(ri * 31 + 7, t * 17 + 3, seed);
      // Along the range's long axis (and a little across it), inside its higher half.
      const along = (((hr % 1000) / 1000) * 2 - 1) * R.r * 0.55 * (R.long ?? 1);
      const across = ((((hr >>> 10) % 1000) / 1000) * 2 - 1) * R.r * 0.3;
      const x = cx + ux * along - uz * across;
      const z = cz + uz * along + ux * across;
      if (Math.abs(x) > H - 60 || Math.abs(z) > H - 60 || coastDistance(x, z) < 30) continue;
      const [id, s0, s1] = RANGE_SCANS[(hr >>> 20) % RANGE_SCANS.length];
      const sc = s0 + (s1 - s0) * (((hr >>> 4) % 100) / 100);
      const m = AFRICA_MODELS[id];
      if (!m) continue;
      const r = (Math.max(m.size[0], m.size[2]) * sc) / 2;
      if (marks.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + r * 0.8)) continue;
      // (Below Kilimanjaro, Africa's highest.)
      scan(id, x, z, sc, undefined, ((hr >>> 7) % 628) / 100, MOUNTAIN_RISE, 66);
      marks.push({ x, z, r });
      placed++;
    }
  });

  // ── Villages: at the real cities, houses round an open middle, each on a pad ──
  type House = { x: number; z: number; r: number; y: number };
  const houses: House[] = [];
  const villages: { name: string; x: number; z: number; r: number }[] = [];
  /** A house's level: the mean of the ground under its footprint (before any pad is cut). */
  const levelAt = (x: number, z: number, r: number) => {
    let sum = 0;
    let cnt = 0;
    for (let dz = -r; dz <= r; dz += S) for (let dx = -r; dx <= r; dx += S) if (dx * dx + dz * dz <= r * r) (sum += at(x + dx, z + dz)), cnt++;
    return Math.max(0.5, cnt ? sum / cnt : at(x, z));
  };
  for (const V of VILLAGES) {
    let [vx, vz] = geo(V.at[0], V.at[1]);
    // A coastal city a little inland (out of the surf), along the way the land rises from the sea.
    for (let k = 0; k < 20 && coastDistance(vx, vz) < 16; k++) {
      const gx = coastDistance(vx + 4, vz) - coastDistance(vx - 4, vz);
      const gz = coastDistance(vx, vz + 4) - coastDistance(vx, vz - 4);
      const l = Math.hypot(gx, gz) || 1;
      vx += (gx / l) * 3;
      vz += (gz / l) * 3;
    }
    const N = Math.round(V.n * 1.5);
    const R = 7 * Math.sqrt(N) + 10;
    villages.push({ name: V.name, x: vx, z: vz, r: R });
    const id = `af-${slug(V.name)}`;
    areas.push({ id, name: V.name, x: vx, z: vz, r: R });
    landmarks.push({ id: `${id}-well`, name: V.name, x: vx, z: vz });
    let put = 0;
    for (let k = 0; k < N * 12 && put < N; k++) {
      const mud = rng.next() < V.mud;
      // The Sahel's flat-roofed earth houses (four of them), the old mud house with its tin roof, the thatched hut.
      const u = rng.next();
      const m0 = mud ? (u < 0.22 ? "mudA" : u < 0.44 ? "mudB" : u < 0.62 ? "mudC" : u < 0.75 ? "mudD" : "oldmud") : "hut";
      // v11 (row 14): the owner's two huts, HM3 ("hut") and HM2 ("hut2", wide: drawn smaller), a quarter of them HM2
      // (by a hash: the villages' draws from the rng stay as they were).
      const m = m0 === "hut" && (hash(k, Math.round(vx * 3 + vz), seed + 55) & 3) === 0 ? "hut2" : m0;
      const mm = model(m);
      const s = (0.9 + rng.next() * 0.2) * (m === "hut2" ? 0.78 : 1);
      const size = mm ? mm.size : m === "hut" ? [3.6, 3.2, 3.6] : [4.4, 3.2, 4.4];
      const hr = (Math.hypot(size[0], size[2]) / 2) * s;
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(9, R);
      const x = vx + dcos(a) * d;
      const z = vz + dsin(a) * d;
      if (coastDistance(x, z) < 8 || at(x, z) < 0.4 || slopeAt(x, z) > 0.25) continue;
      if (houses.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + hr + 2.5)) continue;
      if (W_RIVERS.some((rv) => lineDist(rv.pts, x, z) < rv.w * 3 + hr)) continue;
      const y = levelAt(x, z, hr + 1);
      houses.push({ x, z, r: hr, y });
      // Facing the village's middle (its door: the model's +z).
      const rot = Math.atan2(vx - x, vz - z) + rng.range(-0.3, 0.3);
      props.push({ m, x, y, z, rot, s });
      put++;
    }
  }

  // Every house on its pad: the ground under it at its level, eased back into the land round it. Where two pads'
  // edges meet, the nearer house wins (one pass over the grid, so a later pad never undercuts an earlier house).
  {
    const EASE = 6;
    const wBest = new Float32Array(n * n);
    const yBest = new Float32Array(n * n);
    for (const o of houses) {
      const R = o.r + 1 + EASE;
      for (let rr = Math.max(0, qOf(o.z - R)); rr <= Math.min(n - 1, qOf(o.z + R)); rr++) {
        for (let qq = Math.max(0, qOf(o.x - R)); qq <= Math.min(n - 1, qOf(o.x + R)); qq++) {
          const d = Math.hypot(xOf(qq) - o.x, xOf(rr) - o.z);
          if (d > R) continue;
          const t = d <= o.r + 1 ? 1 : 1 - (d - o.r - 1) / EASE;
          const w = t * t * (3 - 2 * t);
          const i = rr * n + qq;
          if (w > wBest[i]) (wBest[i] = w), (yBest[i] = o.y);
        }
      }
    }
    for (let i = 0; i < n * n; i++) if (wBest[i] > 0) h[i] = h[i] * (1 - wBest[i]) + yBest[i] * wBest[i];
  }

  // ── Tracks: laterite between each village and its nearest two (none over the sea) ──
  const roads: Road[] = [];
  const linked = new Set<string>();
  for (let i = 0; i < villages.length; i++) {
    const a = villages[i];
    const near = villages.map((b, j) => ({ j, d: Math.hypot(b.x - a.x, b.z - a.z) })).filter((e) => e.j !== i && e.d < 300).sort((p, q) => p.d - q.d).slice(0, 2);
    for (const { j, d } of near) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (linked.has(key)) continue;
      const b = villages[j];
      let wet = false;
      for (let t = 0; t <= 1 && !wet; t += 4 / d) if (coastDistance(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) < 3) wet = true;
      if (wet) continue;
      linked.add(key);
      roads.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, w: 5, kind: "laterite", gutters: false });
    }
  }
  const roadBoxes = roads.map((r) => [Math.min(r.x0, r.x1) - r.w, Math.max(r.x0, r.x1) + r.w, Math.min(r.z0, r.z1) - r.w, Math.max(r.z0, r.z1) + r.w]);
  const onRoad = (x: number, z: number, margin: number) => {
    for (let k = 0; k < roads.length; k++) {
      const b = roadBoxes[k];
      if (x < b[0] - margin || x > b[1] + margin || z < b[2] - margin || z > b[3] + margin) continue;
      const r = roads[k];
      const dx = r.x1 - r.x0;
      const dz = r.z1 - r.z0;
      const t = Math.max(0, Math.min(1, ((x - r.x0) * dx + (z - r.z0) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(r.x0 + dx * t - x, r.z0 + dz * t - z) <= r.w / 2 + margin) return true;
    }
    return false;
  };

  const terrain = new Terrain(H, h);
  /** The lowest and highest ground round (x, z) out to r (its middle and eight points round it). */
  const footGround = (x: number, z: number, r: number): [number, number] => {
    let lo = terrain.at(x, z);
    let hi = lo;
    if (r > 0.05) {
      for (let q = 0; q < 8; q++) {
        const g = terrain.at(x + dcos(q * 0.7854) * r, z + dsin(q * 0.7854) * r);
        if (g < lo) lo = g;
        if (g > hi) hi = g;
      }
    }
    return [lo, hi];
  };

  // ── What grows where: a jittered 8 m lattice, each point its own hash ──
  const inVillage = (x: number, z: number, m: number) => villages.some((v) => Math.hypot(v.x - x, v.z - z) < v.r + m);
  const pick = (u: number, list: readonly string[]) => list[Math.min(list.length - 1, Math.floor(u * list.length))];
  const G = 8;
  for (let gz = -H + G / 2; gz < H; gz += G) {
    for (let gx = -H + G / 2; gx < H; gx += G) {
      const k = hash(Math.round(gx), Math.round(gz), seed + 77);
      const u1 = (k & 0xffff) / 65536;
      const u2 = ((k >>> 16) & 0xffff) / 65536;
      const k2 = hash(Math.round(gz), Math.round(gx), seed + 78);
      const u3 = (k2 & 0xffff) / 65536;
      const u4 = ((k2 >>> 16) & 0xffff) / 65536;
      const x = gx + (u3 - 0.5) * G * 0.9;
      const z = gz + (u4 - 0.5) * G * 0.9;
      const y = terrain.at(x, z);
      if (y < 0.5) continue;
      const b = biomeAt(x, z, y);
      let p = 0;
      let list: readonly string[] = [];
      const river = W_RIVERS.some((rv) => lineDist(rv.pts, x, z) < rv.w * 3 + 10);
      switch (b) {
        case "forest": p = 0.2; list = ["palm2", "palm5", "palm8", "palm5", "acacia8", "acacia7"]; break;
        case "savanna": p = 0.055; list = ["acacia1", "acacia5", "acacia7", "acacia8", "acacia1", "acacia5", "baobab1", "baobab2", "candelabra"]; break;
        case "sahel": p = 0.025; list = ["acacia5", "acacia1", "acacia5", "candelabra", "baobab1"]; break;
        case "highland": p = 0.07; list = y > 55 ? ["pine"] : ["acacia7", "pine", "acacia5"]; break;
        case "karoo": p = 0.012; list = ["candelabra", "acacia5"]; break;
        case "beach": p = 0.04; list = ["palm2", "palm5", "datepalm"]; break;
        case "desert": p = river ? 0.3 : 0.0015; list = ["datepalm"]; break;
        default: p = 0;
      }
      const rock = b === "desert" || b === "karoo" || b === "highland" || b === "sahel" ? (b === "sahel" ? 0.006 : 0.018) : 0;
      if (u1 >= p + rock) continue;
      if (onRoad(x, z, 3) || inVillage(x, z, 4) || slopeAt(x, z) > 0.45) continue;
      if (W_RIVERS.some((rv) => lineDist(rv.pts, x, z) < rv.w * 1.6)) continue;
      const tree = u1 < p;
      let m = tree ? pick(u2, list) : "rocks";
      const s = tree ? 0.8 + u3 * 0.45 : 0.5 + u2 * 1.3;
      // v11 (the owner: "Why are there grasses, trees, rocks and other things floating on air?"): seated on the
      // lowest ground its foot touches (a cluster's trunks, a rock's rim), not its middle's height. On a slope a
      // cluster of trunks 30 m across gives way to one tree, and a rock that would sink more than its own height on
      // the uphill side isn't put there.
      let [lo, hi] = footGround(x, z, (CONTACT[m] ?? 0.5) * s);
      if (hi - lo > 1 && SINGLE[m]) {
        m = SINGLE[m];
        [lo, hi] = footGround(x, z, (CONTACT[m] ?? 0.5) * s);
      }
      if (!tree && hi - lo > 1.1 * s) continue;
      props.push({ m, x, y: Math.min(y, lo) - 0.08, z, rot: u4 * 6.283, s });
    }
  }

  // ── Solids: the trunks, the houses' walls, the rocks ──
  for (const p of props) {
    const m = model(p.m);
    if (!m) continue;
    const c = dcos(p.rot);
    const sn = dsin(p.rot);
    const [w, ht, d] = m.size;
    switch (m.cat) {
      case "tree": {
        const t = m.trunk ?? { x: 0, z: 0, r: 0.25 };
        const lx = t.x * p.s;
        const lz = t.z * p.s;
        const rr = Math.max(0.18, t.r * p.s);
        solids.push({ x: p.x + lx * c + lz * sn, z: p.z - lx * sn + lz * c, hx: rr, hz: rr, rot: p.rot, y0: p.y - 0.5, y1: p.y + ht * p.s * 0.45, kind: "box", surface: "wood" });
        break;
      }
      case "building":
        solids.push({ x: p.x, z: p.z, hx: w * p.s * 0.42, hz: d * p.s * 0.42, rot: p.rot, y0: p.y - 0.5, y1: p.y + ht * p.s * 0.7, kind: "box", surface: "sand" });
        break;
      case "rock": {
        const rr = Math.min(w, d) * p.s * 0.34;
        if (rr > 0.3) solids.push({ x: p.x, z: p.z, hx: rr, hz: rr, rot: p.rot, y0: p.y - 0.5, y1: p.y + ht * p.s * 0.8, kind: "box", surface: "concrete" });
        break;
      }
      default:
        // Mountains, cliffs, the arch, the boulders: their height grid is the ground now.
        break;
    }
  }
  // The world's last metre: an invisible limit (the edge's dust is all that's drawn of it).
  const T = 0.4;
  for (const [x, z, hx, hz] of [[0, -H + T / 2, H, T / 2], [0, H - T / 2, H, T / 2], [-H + T / 2, 0, T / 2, H], [H - T / 2, 0, T / 2, H]]) {
    solids.push({ x, z, hx, hz, rot: 0, y0: -20, y1: terrain.top + 20, kind: "box", surface: "concrete" });
  }

  // ── Starts: by every village, then spread over the land (40 m apart at least) ──
  const spawns: [number, number][] = [];
  const free = (x: number, z: number) =>
    coastDistance(x, z) > 18 && terrain.at(x, z) > 0.5 && slopeAt(x, z) < 0.3 && !houses.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 3) && spawns.every(([sx, sz]) => Math.hypot(sx - x, sz - z) >= 40);
  for (const v of villages) {
    for (let k = 0, got = 0; k < 30 && got < 2; k++) {
      const a = rng.range(0, Math.PI * 2);
      const x = v.x + dcos(a) * (v.r + 6);
      const z = v.z + dsin(a) * (v.r + 6);
      if (free(x, z)) (spawns.push([x, z]), got++);
    }
  }
  for (let k = 0; k < 4000 && spawns.length < 90; k++) {
    const x = rng.range(-H + 60, H - 60);
    const z = rng.range(-H + 60, H - 60);
    if (free(x, z)) spawns.push([x, z]);
  }

  // ── v10 (row 14): the billboards (none since the city went): beside the tracks, at each village's edge, and LED
  // towers in the five biggest towns. Wishes in a fixed order (their ids are booked by advertisers): the tracks in
  // the order built, then the villages in VILLAGES order, then the towers. On land only, clear of houses, trees,
  // rivers, the starts and each other. Their solids go on the end of the list. Rural ones (variant bit 8) stand on
  // timber legs with a tin back (art.ts); the towers keep their LED case. ──
  const placements: Placement[] = [];
  const boardRects: { x: number; z: number; r: number }[] = [];
  const boardGround = {
    free: (t: { x: number; z: number; hx: number; hz: number }) => {
      const r = Math.hypot(t.hx, t.hz);
      if (coastDistance(t.x, t.z) < 8 || terrain.at(t.x, t.z) < 0.5 || slopeAt(t.x, t.z) > 0.22) return false;
      if (W_RIVERS.some((rv) => lineDist(rv.pts, t.x, t.z) < rv.w * 2 + r)) return false;
      if (onRoad(t.x, t.z, r * 0.6)) return false;
      if (houses.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < o.r + r + 1)) return false;
      return boardRects.every((o) => Math.hypot(o.x - t.x, o.z - t.z) >= o.r + r);
    },
    add: (t: { x: number; z: number; hx: number; hz: number }) => void boardRects.push({ x: t.x, z: t.z, r: Math.hypot(t.hx, t.hz) }),
  };
  const wishes: BoardWish[] = [];
  for (const rd of roads) {
    const dx = rd.x1 - rd.x0;
    const dz = rd.z1 - rd.z0;
    const len = Math.hypot(dx, dz);
    if (len < 40) continue;
    // Beside the track, a third of the way along, set back from it, facing the track (seen both ways).
    for (const [t, side] of len > 150 ? [[0.3, 1], [0.7, -1]] : [[0.5, 1]]) {
      const mx = rd.x0 + dx * t;
      const mz = rd.z0 + dz * t;
      wishes.push({ x: mx + (-dz / len) * 9 * side, z: mz + (dx / len) * 9 * side, fx: mx, fz: mz, kind: "road", r: 10, rural: true });
    }
  }
  for (const v of villages) {
    // At the village's edge, facing its well (the middle): the way in.
    const a = hash(Math.round(v.x), Math.round(v.z), seed + 91) / 4294967296 * Math.PI * 2;
    wishes.push({ x: v.x + dcos(a) * (v.r + 4), z: v.z + dsin(a) * (v.r + 4), fx: v.x, fz: v.z, kind: "landmark", r: 14, premium: v.name === "Lantern Bay", rural: true });
  }
  for (const name of ["Lantern Bay", "Palmdelta", "Rapidsend", "Coldspring", "Deepgold"]) {
    const v = villages.find((q) => q.name === name);
    if (v) wishes.push({ x: v.x, z: v.z + v.r * 0.3, fx: v.x, fz: v.z + v.r, kind: "plaza", portrait: true, r: v.r * 0.6, premium: name === "Lantern Bay" });
  }
  // v11 (P10, the owner: "add more billboards"): after the first ones (their ids stay): a second local board at
  // every village, on its far side, and LED towers at five more of the big villages.
  for (const v of villages) {
    const a = hash(Math.round(v.x), Math.round(v.z), seed + 91) / 4294967296 * Math.PI * 2 + Math.PI;
    wishes.push({ x: v.x + dcos(a) * (v.r + 4), z: v.z + dsin(a) * (v.r + 4), fx: v.x, fz: v.z, kind: "landmark", r: 14, rural: true });
  }
  for (const name of ["Crownstone", "Indigo Gate", "Goldshore", "Highbloom", "Stormcape"]) {
    const v = villages.find((q) => q.name === name);
    if (v) wishes.push({ x: v.x, z: v.z + v.r * 0.3, fx: v.x, fz: v.z + v.r, kind: "plaza", portrait: true, r: v.r * 0.6 });
  }
  const boards = placeBoards("af", wishes, 1, H, boardGround, placements, solids, spawns, (x, z) => terrain.at(x, z), { sin: dsin, cos: dcos });

  // ── The ground underfoot: by biome, tracks in laterite, the villages' beaten earth ──
  const GN = H;
  const memo = new Uint8Array(GN * GN).fill(255);
  const KINDS: GroundKind[] = ["asphalt", "laterite", "paving", "grass", "earth", "sand", "snow"];
  const groundOf = (x: number, z: number): GroundKind => {
    if (onRoad(x, z, 0)) return "laterite";
    for (const v of villages) if (Math.hypot(v.x - x, v.z - z) < v.r * 0.55) return inPatch(x, z, 9, 0.5, 41) ? "laterite" : "earth";
    const y = terrain.at(x, z);
    const b = BIOMES[Math.max(0, BIOMES.indexOf(biomeAt(x, z, y)))];
    switch (b) {
      case "sea":
      case "beach":
      case "erg":
        return "sand";
      case "desert":
        return inPatch(x, z, 30, 0.4, 42) ? "earth" : "sand";
      case "sahel":
        return inPatch(x, z, 22, 0.45, 43) ? "earth" : "grass";
      case "savanna":
        return inPatch(x, z, 30, 0.25, 44) ? "earth" : "grass";
      case "forest":
        return inPatch(x, z, 26, 0.15, 45) ? "earth" : "grass";
      case "highland":
        return inPatch(x, z, 20, 0.35, 46) ? "earth" : "grass";
      case "karoo":
        return inPatch(x, z, 18, 0.55, 47) ? "earth" : "sand";
      case "snow":
        return "snow";
    }
  };
  const groundAt = (x: number, z: number): GroundKind => {
    const q = Math.floor((x + H) / 2);
    const r = Math.floor((z + H) / 2);
    if (q < 0 || r < 0 || q >= GN || r >= GN) return groundOf(x, z);
    const i = r * GN + q;
    if (memo[i] === 255) memo[i] = KINDS.indexOf(groundOf(q * 2 + 1 - H, r * 2 + 1 - H));
    return KINDS[memo[i]];
  };

  return {
    id: "max-world",
    half: H,
    roads,
    rivers: [],
    landmarks,
    areas,
    placements,
    gutters: [],
    slabs: [],
    solids,
    spawns,
    boards,
    groundAt,
    terrain,
    props,
    sea: SEA_LEVEL,
  };
}
