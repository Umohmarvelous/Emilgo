// An open world as a match needs it (game/core/match.ts MatchWorld): the
// solids, the starts, the places worth finding, Find the Flag's stash spots,
// Squad Rally's route and, for a mode on part of the world, its arena. Pure:
// the server and the phones build the same one from the same layout.

import { AFRICA_MODELS } from "../../content/africaModels";
import { coastDistance } from "./africa";
import { VEHICLES, ZIPS } from "../../config";
import type { MatchWorld, Zip } from "../../game/core/match";
import type { Space } from "../../game/core/space";
import { waterAt } from "../../game/modules/drive";
import { pondRadius, type OpenLayout } from "./naija";
import { courtyardRooms, storeyP, type PrefabId } from "./prefabs";

/** Where a flag can be hidden: inside a danfo, a water tank, under a stall, by the bell tower … */
const STASH_PREFABS: ReadonlySet<PrefabId> = new Set<PrefabId>(["danfo", "kiosk", "wreck", "generator", "busstop", "borehole", "carriage", "okada", "hut", "watertower", "church", "market", "suya", "mechanic", "carpenter", "barber"]);

/**
 * Squad Rally's route: down the middle of Naija World's main roads (the city
 * tour of the dev page): the market, the mosque, the bus park, the church,
 * then west along Market Road to the village, the baobab, the river and the
 * estate, and back. A loop.
 */
export const NAIJA_ROUTE: readonly (readonly [number, number])[] = [
  [60, -90], [0, -90], [0, -150], [120, -150], [120, 75], [60, 75], [60, 145], [120, 145], [120, 0], [-40, 0], [-135, 0],
  [-135, -120], [-135, 0], [-110, 0], [-110, 120], [-110, 0], [0, 0], [0, 75], [-60, 75], [-60, 185], [-60, 75], [60, 75], [60, 0],
];

/** How many fuel boys stand by Naija World's roads, and how far apart at least (m). */
const FUEL_BOYS = 6;
const FUEL_APART = 70;

/**
 * The fuel boys' stands (vehicles, SPEC-V3 §5): on the edge of a road, clear
 * of junctions, spread over the city. Fixed by the layout, like the stash spots.
 */
export function fuelStands(layout: OpenLayout): { x: number; z: number; rot: number }[] {
  const out: { x: number; z: number; rot: number }[] = [];
  const roads = layout.roads;
  // Near another road: a crossing, or a road ending at this one.
  const junction = (x: number, z: number, own: number) =>
    roads.some((o, j) => {
      if (j === own) return false;
      const len2 = (o.x1 - o.x0) ** 2 + (o.z1 - o.z0) ** 2;
      const s = Math.max(0, Math.min(1, ((x - o.x0) * (o.x1 - o.x0) + (z - o.z0) * (o.z1 - o.z0)) / len2));
      return Math.hypot(o.x0 + (o.x1 - o.x0) * s - x, o.z0 + (o.z1 - o.z0) * s - z) < o.w / 2 + 10;
    });
  for (const frac of [0.35, 0.65, 0.2, 0.8, 0.5]) {
    roads.forEach((r, i) => {
      if (out.length >= FUEL_BOYS) return;
      const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
      if (len < 80) return;
      const ux = (r.x1 - r.x0) / len;
      const uz = (r.z1 - r.z0) / len;
      const side = i % 2 ? 1 : -1;
      const off = r.w / 2 - 0.5;
      const x = r.x0 + ux * len * frac + uz * off * side;
      const z = r.z0 + uz * len * frac - ux * off * side;
      if (Math.abs(x) > layout.half - 8 || Math.abs(z) > layout.half - 8) return;
      if (junction(x, z, i) || out.some((f) => Math.hypot(f.x - x, f.z - z) < FUEL_APART)) return;
      // Facing across the road.
      out.push({ x, z, rot: Math.atan2(-uz * side, ux * side) });
    });
  }
  return out;
}

/**
 * The rooftop zip-lines (§10.21): from the roof of a two-storey building with
 * stairs, down to open street, over nothing taller than the cable allows.
 * The longest clear lines, ZIPS.apart from each other. Fixed by the layout.
 */
export function zipLines(layout: OpenLayout, space: Space): Zip[] {
  const top = (x: number, z: number) => space.floorAt(x, z, 1e3).h;
  const cands: (Zip & { len: number })[] = [];
  for (const p of layout.placements) {
    if (p.prefab !== "storey") continue;
    const q = storeyP(p.v);
    if (!q.stairs) continue;
    const roof = q.floors * q.fh + 0.3;
    // On the roof, the corner away from the tank (bx − w/4, −d/4), a metre in from the parapet.
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const lx = -0.8 + q.w / 2 - 1.4;
    const lz = q.d / 2 - 1.4;
    const x0 = p.x + lx * c + lz * s;
    const z0 = p.z - lx * s + lz * c;
    if (Math.abs(top(x0, z0) - roof) > 0.2) continue;
    // From the top of a frame on the roof: the rider's feet clear the parapet and the roof's far edge.
    const h0 = roof + ZIPS.hang + ZIPS.frame;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (let len = ZIPS.max; len >= ZIPS.min; len -= 4) {
        const x1 = x0 + Math.sin(a) * len;
        const z1 = z0 + Math.cos(a) * len;
        if (Math.abs(x1) > layout.half - 6 || Math.abs(z1) > layout.half - 6) continue;
        const g = top(x1, z1);
        if (g > 0.3 || layout.groundAt(x1, z1) === "grass") continue;
        const h1 = g + ZIPS.hang;
        // The body under the cable clears everything on the way (past the parapet).
        let ok = true;
        for (let u = 0.4 / len; u < 1 - 1.5 / len && ok; u += 0.4 / len) {
          const feet = h0 + (h1 - h0) * u - ZIPS.hang;
          if (space.topNear(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, 0.5) > feet - ZIPS.clear) ok = false;
        }
        if (!ok) continue;
        cands.push({ roof, x0, z0, h0, x1, z1, h1, len });
        break;
      }
    }
  }
  cands.sort((a, b) => b.len - a.len || a.x0 - b.x0 || a.z0 - b.z0);
  const out: Zip[] = [];
  for (const z of cands) {
    if (out.length >= ZIPS.count) break;
    if (out.some((o) => Math.hypot(o.x0 - z.x0, o.z0 - z.z0) < ZIPS.apart)) continue;
    out.push({ roof: z.roof, x0: z.x0, z0: z.z0, h0: z.h0, x1: z.x1, z1: z.z1, h1: z.h1 });
  }
  return out;
}

/**
 * v9 (the owner: "realistic boat that operators can enter in the water ... a speed boat that moves and they can
 * control it"): where the boats lie at the start: on each river, channel and the harbour (up to two each) and on the
 * big ponds, in the water against a bank, along it, the driver's side (the boat's left) to the land, so you step
 * aboard from the bank. Each checked: the whole hull afloat, the driver's door on dry ground nobody's building is on.
 */
export function boatDocks(layout: OpenLayout, space: Space): { x: number; z: number; hd: number }[] {
  const k = VEHICLES.kinds.boat;
  const out: { x: number; z: number; hd: number }[] = [];
  const ok = (x: number, z: number, hd: number): boolean => {
    const s = Math.sin(hd);
    const c = Math.cos(hd);
    for (const off of k.circles) for (const side of [-1, 0, 1]) {
      const px = x + s * off + c * side * (k.wid / 2);
      const pz = z + c * off - s * side * (k.wid / 2);
      if (waterAt(space, px, pz, 0.3) === null) return false;
    }
    // The driver's door (the boat's left side, by the stern seat): dry, open ground.
    const [lx, lz] = k.seats[0];
    const dx = x - c * (k.wid / 2 + 1.1) + s * lz;
    const dz = z + s * (k.wid / 2 + 1.1) + c * lz;
    void lx;
    if (space.floorAt(dx, dz, 0.3).deep || space.topNear(dx, dz, 0.4) > 0.3) return false;
    return out.every((o) => Math.hypot(o.x - x, o.z - z) > 30);
  };
  // Along a bank: the boat's left (−right) toward the land at `n`.
  const along = (ux: number, uz: number, nx: number, nz: number): number => {
    let hd = Math.atan2(ux, uz);
    // The boat's right in the world is (cos hd, −sin hd): it must point away from the land.
    if (Math.cos(hd) * nx - Math.sin(hd) * nz > 0) hd += Math.PI;
    return Math.atan2(Math.sin(hd), Math.cos(hd));
  };
  for (const rv of layout.rivers) {
    let placed = 0;
    for (let i = 0; i + 1 < rv.pts.length && placed < VEHICLES.boats.perWater; i++) {
      const [ax, az] = rv.pts[i];
      const [bx, bz] = rv.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      for (let d = 12; d < len - 12 && placed < VEHICLES.boats.perWater; d += 24) {
        for (const side of [1, -1]) {
          // The side's normal, and a spot just in from that bank.
          const nx = uz * side;
          const nz = -ux * side;
          const x = ax + ux * d + nx * (rv.w / 2 - k.wid / 2 - 0.35);
          const z = az + uz * d + nz * (rv.w / 2 - k.wid / 2 - 0.35);
          const hd = along(ux, uz, nx, nz);
          if (!ok(x, z, hd)) continue;
          out.push({ x, z, hd });
          placed++;
          break;
        }
      }
    }
  }
  // The ponds: one each on the biggest, against the shore.
  for (const pd of [...(layout.ponds ?? [])].sort((a, b) => b.r - a.r).slice(0, 3)) {
    for (let t = 0; t < 12; t++) {
      const a = t * 0.5236 + pd.seed;
      const r = pondRadius(pd, a) - k.wid / 2 - 1.6;
      const nx = Math.cos(a);
      const nz = Math.sin(a);
      const x = pd.x + nx * r;
      const z = pd.z + nz * r;
      const hd = along(-nz, nx, nx, nz);
      if (!ok(x, z, hd)) continue;
      out.push({ x, z, hd });
      break;
    }
  }
  return out.slice(0, VEHICLES.boats.max);
}

/** Parts of a world a mode can be played on ("naija-world:market"): a circle. */
const ARENAS: Record<string, { x: number; z: number; r: number }> = {
  market: { x: 30, z: -40, r: 80 },
  // Compound Wars: a small zone round the Face-me-I-face-you courtyard.
  compound: { x: 100, z: 40, r: 60 },
};

export function matchWorldOf(layout: OpenLayout, space: Space, map = layout.id): MatchWorld {
  const part = map.includes(":") ? map.slice(map.indexOf(":") + 1) : "";
  const arena = ARENAS[part];
  const inArena = (x: number, z: number, k = 1) => !arena || Math.hypot(x - arena.x, z - arena.z) <= arena.r * k;
  const places = [...layout.landmarks.map((l) => ({ x: l.x, z: l.z, r: 18 })), ...layout.areas.map((a) => ({ x: a.x, z: a.z, r: a.r }))].filter((p) => inArena(p.x, p.z));
  const stash = layout.placements.filter((p) => STASH_PREFABS.has(p.prefab) && inArena(p.x, p.z, 0.9)).map((p) => ({ x: p.x, z: p.z, h: 0 }));
  // v10: the Africa world's stash spots: at the village houses' doors (a model's front is its +z).
  for (const p of layout.props ?? []) {
    const m = AFRICA_MODELS[p.m];
    if (m?.cat !== "building" || !inArena(p.x, p.z, 0.9)) continue;
    const out = (m.size[2] / 2) * p.s + 1;
    stash.push({ x: p.x + Math.sin(p.rot) * out, z: p.z + Math.cos(p.rot) * out, h: p.y });
  }
  // The starts: the city's own, those inside the arena first (a world's first start seeds its walk grid).
  let spawns = layout.spawns.filter(([x, z]) => inArena(x, z, 0.85));
  if (arena && spawns.length < 4) spawns = [...spawns, ...layout.spawns.filter(([x, z]) => !inArena(x, z, 0.85)).sort((a, b) => Math.hypot(a[0] - arena.x, a[1] - arena.z) - Math.hypot(b[0] - arena.x, b[1] - arena.z)).slice(0, 4 - spawns.length)];
  const roads = layout.roads.map((r) => ({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, w: r.w }));
  const generators = layout.placements.filter((p) => p.prefab === "generator" && inArena(p.x, p.z)).map((p) => ({ x: p.x, z: p.z }));
  const court = layout.placements.find((p) => p.prefab === "courtyard");
  const rooms = court ? courtyardRooms(court) : [];
  const named = [...layout.landmarks.map((l) => ({ id: l.id, x: l.x, z: l.z, r: 18 })), ...layout.areas.map((a) => ({ id: a.id, x: a.x, z: a.z, r: a.r }))];
  // v10: the Africa world's coast (the edge's band runs along it, out in the shallows).
  const coast = layout.sea !== undefined ? coastDistance : undefined;
  // v10 (row 15): a Glyph Portal opens to the Africa world's villages (not on an arena's part of it).
  const regions = coast && !arena ? layout.areas.map((a) => ({ id: a.id, name: a.name, x: a.x, z: a.z, r: a.r })) : undefined;
  return { space, spawns, places, stash, route: NAIJA_ROUTE, roads, fuel: fuelStands(layout), generators, named, rooms, ...(regions ? { regions } : {}), ...(coast ? { coast } : {}), ...(arena ? { arena } : { zips: zipLines(layout, space), docks: boatDocks(layout, space) }) };
}
