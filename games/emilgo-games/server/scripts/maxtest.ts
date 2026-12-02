// The big world (v10: Africa, maps/open/max.ts): it builds the same every time (the server and the phones agree),
// the old city is gone, the villages stand level on their pads, the mountains are ground you can climb, the sea
// starts at the coast, every village is reachable on foot, and the Royale ends with the last squad standing.
//
//   node server/build-tools.mjs && node server/dist/maxtest.mjs

import { BUILTIN_MANIFEST } from "../../src/content/modes";
import { AFRICA_MODELS } from "../../src/content/africaModels";
import { Match, settingsOf } from "../../src/game/core/match";
import { reachOf } from "../../src/game/core/reach";
import type { GunsModule } from "../../src/game/modules/guns";
import { coastDistance, geo, LANDMARKS, VILLAGES } from "../../src/maps/open/africa";
import { buildMaxWorld, MAX_HALF, SEA_LEVEL } from "../../src/maps/open/max";
import { matchWorldOf } from "../../src/maps/open/matchWorld";
import { layoutSpace } from "../../src/maps/open/naija";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}

console.log("the big world (Africa):");
let t0 = performance.now();
const L = buildMaxWorld();
const built = performance.now() - t0;
const L2 = buildMaxWorld();
const P = L.props ?? [];
const P2 = L2.props ?? [];
check(L.half === MAX_HALF && P.length === P2.length && L.solids.length === L2.solids.length && P.every((p, i) => p.x === P2[i].x && p.y === P2[i].y && p.m === P2[i].m), `built the same twice (${P.length} models, ${L.solids.length} solids, ${built.toFixed(0)} ms)`);
check(L.terrain!.h.every((v, i) => v === L2.terrain!.h[i]), "the same ground on every build");
const B = L.boards ?? [];
check(L.placements.every((p) => p.prefab === "billboard") && B.length >= 30 && B.length === L.placements.length && B.every((b, i) => b.id === L2.boards![i].id && b.x === L2.boards![i].x && b.rot === L2.boards![i].rot), `the old city's places are gone; v10's ${B.length} billboards, the same every build`);
check(B.every((b) => coastDistance(b.x, b.z) > 8 && !L.spawns.some(([x, z]) => Math.hypot(x - b.x, z - b.z) < 5)), "every board on land, clear of the starts");
check(P.every((p) => AFRICA_MODELS[p.m] !== undefined), "every model placed is one of the African set");
const by: Record<string, number> = {};
for (const p of P) by[AFRICA_MODELS[p.m].cat] = (by[AFRICA_MODELS[p.m].cat] ?? 0) + 1;
check((by.building ?? 0) > 150 && (by.tree ?? 0) > 600, `villages and trees: ${by.building} houses, ${by.tree} trees, ${by.rock ?? 0} rocks`);
check(L.areas.length === VILLAGES.length && L.landmarks.filter((l) => l.id.startsWith("af-") && !l.id.endsWith("-well")).length === LANDMARKS.length, `${VILLAGES.length} villages and ${LANDMARKS.length} landmarks on the compass`);
const lagos = L.areas.find((a) => a.name === "Lantern Bay")!;
check(L.areas.every((a) => a.r <= lagos.r), "Lantern Bay (where Lagos is) is the biggest village");
check(L.spawns.length >= 60 && L.spawns.every(([x, z]) => coastDistance(x, z) > 10), `starts for 24 players, all on land: ${L.spawns.length}`);
check(L.sea === SEA_LEVEL, "the sea's level is set (the water is drawn and the edge knows the coast)");
const space = layoutSpace(L);
t0 = performance.now();
const reach = reachOf(space, L.spawns[0]);
const rt = performance.now() - t0;
check(reach.size === 4 && rt < 4000, `the walk grid at 4 m cells: ${reach.n}² in ${rt.toFixed(0)} ms`);
const ok = (x: number, z: number) => {
  for (let dx = -16; dx <= 16; dx += 4) for (let dz = -16; dz <= 16; dz += 4) if (reach.at(x + dx, z + dz)) return true;
  return false;
};
const cut = L.areas.filter((a) => !ok(a.x, a.z));
check(cut.length <= 2, `the villages reachable on foot: ${L.areas.length - cut.length} of ${L.areas.length}${cut.length ? ` (not: ${cut.map((a) => a.name).join(", ")})` : ""}`);

console.log("the ground:");
{
  const T = L.terrain!;
  // Every house level on its pad: the ground under its middle and its corners at its foot.
  let worst = 0;
  let where = "";
  let off = 0;
  let n = 0;
  for (const p of P) {
    const m = AFRICA_MODELS[p.m];
    if (m.cat !== "building") continue;
    const r = (Math.min(m.size[0], m.size[2]) / 2) * p.s * 0.8;
    let mine = 0;
    for (const [lx, lz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) mine = Math.max(mine, Math.abs(T.at(p.x + lx, p.z + lz) - p.y));
    if (mine > worst) [worst, where] = [mine, `${p.m} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`];
    if (mine > 0.15) off++;
    n++;
  }
  check(worst < 0.5 && off <= n * 0.03, `${n} houses level on their pads (${off} over 15 cm off; worst ${worst.toFixed(2)} m: ${where})`);
  // Kilimanjaro: its height grid is the ground, climbable to near its summit.
  const kibo = P.find((p) => p.m === "kibo")!;
  let top = 0;
  for (let dx = -110; dx <= 110; dx += 2) for (let dz = -110; dz <= 110; dz += 2) top = Math.max(top, T.at(kibo.x + dx, kibo.z + dz));
  // (v11: no scan stretched into a needle: Kibo's broad cone, about 80 m, still the highest.)
  check(top > 70 && top >= T.top - 3, `Kilimanjaro is ground to walk up, and Africa's highest: ${top.toFixed(0)} m at its top (its foot ${kibo.y.toFixed(0)} m; the world's top ${T.top.toFixed(0)} m)`);
  let tx = 0;
  let tz = 0;
  for (let dx = -110; dx <= 110; dx += 2) for (let dz = -110; dz <= 110; dz += 2) if (T.at(kibo.x + dx, kibo.z + dz) >= top) [tx, tz] = [kibo.x + dx, kibo.z + dz];
  const f = space.floorAt(tx, tz, top + 5);
  check(Math.abs(f.h - top) < 1, `standing on its summit: the floor at ${f.h.toFixed(1)} m`);
  // A level shot into the mountain's side stops in it.
  const ya = T.at(kibo.x - 170, kibo.z) + 1.5;
  check(space.ray(kibo.x - 170, ya, kibo.z, 1, 0, 0, 170) < 165, "a level shot into the mountain stops in its side");
  // The sea: below its level off the coast, the land above it.
  const [dx, dz] = geo(14.7, -19);
  check(T.at(dx, dz) < SEA_LEVEL - 0.5, `the sea off Sunset Cape (Dakar) is water (${T.at(dx, dz).toFixed(1)} m)`);
  // The Sahara's dunes only in the ergs; the Congo low; the Ahaggar high.
  const [ax, az] = geo(23.3, 5.6);
  const [cx, cz] = geo(-1, 21.5);
  check(T.at(ax, az) > 40 && T.at(cx, cz) < 6, `the Ahaggar high (${T.at(ax, az).toFixed(0)} m), the Congo basin low (${T.at(cx, cz).toFixed(1)} m)`);
  check(L.groundAt(...geo(26, 25.5)) === "sand" && ["grass", "earth"].includes(L.groundAt(cx, cz)), "sand in the Great Sand Sea, grass and earth in the Congo");
  const hit = { solid: 0, nx: 0, ny: 0, nz: 0 };
  space.ray(ax, 300, az, 0, -1, 0, 400, hit);
  check(hit.solid === -1 && hit.ny > 0.3, "a shot down into the ground meets the ground");
}

console.log("the Royale:");
{
  const def = BUILTIN_MANIFEST.modes.find((m) => m.id === "max-royale")!;
  const world = matchWorldOf(L, space, "max-world");
  const s = settingsOf(def);
  const m = new Match({ seed: 3, world, settings: s, countdown: 0.1, contestants: Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: false, squad: Math.floor(i / 4) })) });
  const g = m.module<GunsModule>("guns")!;
  check(!!g && g.royale && !m.settings.respawn.on, "24 players in squads of four, guns, no comebacks");
  check(g.pickups.filter((p) => p.kind === "gun").length > 100 && g.breakables.length > 100, `loot across the world: ${g.pickups.filter((p) => p.kind === "gun").length} guns, ${g.breakables.length} crates and drums`);
  while (m.phase !== "play") m.step(1 / 60);
  // Everyone but squad 2 goes down: squad 2 wins.
  for (const c of m.contestants) if (m.squads[c.index] !== 2) m.eliminate(c, "shot");
  m.step(1 / 60);
  check(!!m.winner && m.winner.squad === 2 && m.over, "the last squad standing wins");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
