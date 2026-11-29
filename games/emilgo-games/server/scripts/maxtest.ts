// Naija Max (v4 Phase 7): the big world builds the same every time, its walk
// grid is quick, its places are reachable, the city in it is Naija World's
// own, and the Royale ends with the last squad standing.
//
//   node server/build-tools.mjs && node server/dist/maxtest.mjs

import { BUILTIN_MANIFEST } from "../../src/content/modes";
import { Match, settingsOf } from "../../src/game/core/match";
import { reachOf } from "../../src/game/core/reach";
import type { GunsModule } from "../../src/game/modules/guns";
import { buildMaxWorld, MAX_HALF } from "../../src/maps/open/max";
import { matchWorldOf } from "../../src/maps/open/matchWorld";
import { buildNaijaWorld, layoutSpace } from "../../src/maps/open/naija";
import { footprint } from "../../src/maps/open/prefabs";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}

console.log("the big world:");
let t0 = performance.now();
const L = buildMaxWorld();
const built = performance.now() - t0;
const L2 = buildMaxWorld();
check(L.half === MAX_HALF && L.placements.length === L2.placements.length && L.solids.length === L2.solids.length && L.placements.every((p, i) => p.x === L2.placements[i].x && p.prefab === L2.placements[i].prefab), `built the same twice (${L.placements.length} placements, ${L.solids.length} solids, ${built.toFixed(0)} ms)`);
const city = buildNaijaWorld();
check(city.placements.every((p, i) => p.x === L.placements[i].x && p.z === L.placements[i].z && p.prefab === L.placements[i].prefab), "Naija World's city is in the middle exactly as it is");
const kinds = new Set(L.placements.map((p) => p.prefab));
for (const k of ["pine", "turbine", "containers", "crane", "tank", "flarestack", "dune", "hangar", "ctower", "mangrove", "stilt", "club", "stand", "glasstower"] as const) check(kinds.has(k), `has ${k}`);
check(L.landmarks.filter((l) => l.id.startsWith("mx-")).length === 11, "eleven new places on the compass");
check((L.boards ?? []).length > (city.boards ?? []).length + 8 && (city.boards ?? []).every((b, i) => L.boards![i].id === b.id), `more billboards: ${(L.boards ?? []).length} (the city's ${(city.boards ?? []).length} kept first, ids unchanged)`);
check(L.spawns.length >= 40, `starts spread for 24 players: ${L.spawns.length}`);
const space = layoutSpace(L);
t0 = performance.now();
const reach = reachOf(space, L.spawns[0]);
const rt = performance.now() - t0;
check(reach.size === 4 && rt < 4000, `the walk grid at 4 m cells: ${reach.n}² in ${rt.toFixed(0)} ms`);
const ok = (x: number, z: number) => {
  for (let dx = -12; dx <= 12; dx += 4) for (let dz = -12; dz <= 12; dz += 4) if (reach.at(x + dx, z + dz)) return true;
  return false;
};
for (const l of L.landmarks.filter((l) => l.id.startsWith("mx-"))) check(ok(l.x, l.z), `${l.name} is reachable on foot from the city`);
let open = 0;
for (const v of reach.ground) open += v;
check(open > 100000, `open ground to place things on: ${open} cells`);

console.log("the ground's shape (v9, row 17):");
{
  const T = L.terrain!;
  const T2 = L2.terrain!;
  check(!!T && T.h.length === T2.h.length && T.h.every((v, i) => v === T2.h[i]), "the same hills on every build (server and phones agree)");
  check(T.at(0, 0) === 0 && T.at(150, -120) === 0 && T.at(-180, 170) === 0, "the city is level");
  let hills = 0;
  for (let i = 0; i < T.h.length; i++) if (T.h[i] > 8) hills++;
  check(hills > T.h.length * 0.08 && T.top > 20, `hills and peaks: ${((hills / T.h.length) * 100).toFixed(0)}% of the world over 8 m, the top ${T.top.toFixed(0)} m`);
  // Every building level on its pad: the ground under its middle and its corners at its height.
  const NAT = new Set(["tree", "palm", "bush", "baobab", "pine", "snowpine", "rock", "deadtree", "mangrove", "billboard"]);
  let worst = 0;
  let where = "";
  let n = 0;
  let off10 = 0;
  for (const p of L.placements) {
    if (NAT.has(p.prefab) || (p.y ?? 0) <= 0.01) continue;
    const [w, d] = footprint(p.prefab, p.v);
    const c = Math.cos(p.rot);
    const sn = Math.sin(p.rot);
    let mine = 0;
    for (const [lx, lz] of [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]]) {
      const off = Math.abs(T.at(p.x + lx * c + lz * sn, p.z - lx * sn + lz * c) - (p.y ?? 0));
      mine = Math.max(mine, off);
      if (off > worst) {
        worst = off;
        where = `${p.prefab} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`;
      }
    }
    if (mine > 0.1) off10++;
    n++;
  }
  // Where two pads' margins meet at different heights, a small thing between them may sit a hand off at a corner.
  check(n > 50 && worst < 0.45 && off10 <= n * 0.02, `${n} buildings on the hills, each level on its pad (${off10} a corner over 10 cm off; worst ${worst.toFixed(2)} m: ${where})`);
  // Up a hill on foot: the body's floor follows the ground.
  let hx = 0;
  let hz = 0;
  let best = 0;
  for (let x = -560; x <= -300; x += 8) for (let z = -460; z <= -260; z += 8) if (T.at(x, z) > best && !space.floorAt(x, z, 0).deep) [hx, hz, best] = [x, z, T.at(x, z)];
  check(best > 6, `a savanna hill ${best.toFixed(1)} m high at ${hx}, ${hz}`);
  const f = space.floorAt(hx, hz, best);
  check(Math.abs(f.h - best) < 0.05 || f.h > best, `standing on its top: the floor at ${f.h.toFixed(2)} m`);
  // A shot across the hill from low ground either side meets the hill.
  const lowA = [hx - 60, hz] as const;
  const ya = T.at(lowA[0], lowA[1]) + 1.5;
  const tb = space.ray(lowA[0], ya, lowA[1], 1, 0, 0, 120);
  check(tb < 60, `a level shot into the hillside stops in it (${tb.toFixed(1)} m of 60)`);
  const hit = { solid: 0, nx: 0, ny: 0, nz: 0 };
  space.ray(hx, best + 30, hz, 0, -1, 0, 100, hit);
  check(hit.solid === -1 && hit.ny > 0.5, "a shot down into the ground meets the ground, its face up the slope");
}

console.log("the Royale:");
{
  const def = BUILTIN_MANIFEST.modes.find((m) => m.id === "max-royale")!;
  const world = matchWorldOf(L, space, "max-world");
  const s = settingsOf(def);
  const m = new Match({ seed: 3, world, settings: s, countdown: 0.1, contestants: Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: false, squad: Math.floor(i / 4) })) });
  const g = m.module<GunsModule>("guns")!;
  check(!!g && g.royale && !m.settings.respawn.on, "24 players in squads of four, guns, no comebacks");
  check(g.pickups.filter((p) => p.kind === "gun").length > 200 && g.breakables.length > 300, `loot across the world: ${g.pickups.filter((p) => p.kind === "gun").length} guns, ${g.breakables.length} crates and drums`);
  while (m.phase !== "play") m.step(1 / 60);
  // Everyone but squad 2 goes down: squad 2 wins.
  for (const c of m.contestants) if (m.squads[c.index] !== 2) m.eliminate(c, "shot");
  m.step(1 / 60);
  check(!!m.winner && m.winner.squad === 2 && m.over, "the last squad standing wins");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
