// v10 (row 5): the world's edge, refereed headless on the big world as the server runs it. No wall drawn, but
// nobody leaves: the restricted band's countdown, the put-back at zero onto open ground, leaving the band in time,
// the invisible limit, the city keeping its walls, and the phone's copy through the wire.
//
//   node server/build-tools.mjs && node server/dist/edgetest.mjs

import { BUILTIN_MANIFEST } from "../../src/content/modes";
import { Match, settingsOf } from "../../src/game/core/match";
import type { MatchEvent } from "../../src/game/core/module";
import { EDGE_BAND, SEA_WADE, type EdgeModule } from "../../src/game/modules/edge";
import { coastDistance, geo } from "../../src/maps/open/africa";
import { buildMaxWorld, MAX_HALF } from "../../src/maps/open/max";
import { matchWorldOf } from "../../src/maps/open/matchWorld";
import { buildNaijaWorld, layoutSpace } from "../../src/maps/open/naija";
import { decodeEvent, encodeEvent } from "../../src/net/matchWire";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}
const DT = 1 / 60;
const L = buildMaxWorld();
const space = layoutSpace(L);
const africa = matchWorldOf(L, space, "max-world");
// The bounds' band on its own (the coast never comes within 40 m of the square's edge: its own band is the sea's, below).
const world = { ...africa, coast: undefined };
const def = BUILTIN_MANIFEST.modes.find((m) => m.id === "max-royale")!;
function newMatch(): Match {
  const s = settingsOf(def);
  s.time = 900;
  const m = new Match({ seed: 7, world, settings: s, countdown: 0.1, contestants: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: false, squad: i })) });
  while (m.phase !== "play") m.step(DT);
  return m;
}
function run(m: Match, s: number, out: MatchEvent[] = []): MatchEvent[] {
  const end = m.elapsed + s;
  while (m.elapsed < end - 1e-9 && !m.over) {
    m.step(DT);
    out.push(...m.drain());
  }
  return out;
}
/** Somewhere open in the band on the east edge (depth d), or null. */
function spot(m: Match, d: number): [number, number] | null {
  for (let z = -600; z <= 600; z += 8) {
    const x = MAX_HALF - d;
    if (m.reach.at(x, z)) return [x, z];
  }
  return null;
}

console.log("the band:");
{
  const m = newMatch();
  const e = m.module<EdgeModule>("edge")!;
  check(!!e && e.on, "the big world has the restricted band");
  check(L.solids.some((s) => s.kind === "box" && Math.abs(s.x - (MAX_HALF - 0.2)) < 0.5 && s.hz >= MAX_HALF - 1), "the invisible limit is still there (a solid along the edge)");
  const p = spot(m, 20);
  check(!!p, "an open spot 20 m from the east edge");
  if (p) {
    const c = m.get("p0")!;
    c.x = p[0];
    c.z = p[1];
    c.h = space.floorAt(c.x, c.z, 0).h;
    const ev = run(m, 0.2);
    const into = ev.find((x) => x.type === "edge" && x.id === "p0") as Extract<MatchEvent, { type: "edge" }> | undefined;
    check(!!into && into.until > m.elapsed && into.until - m.elapsed <= EDGE_BAND.grace, `stepping in: the countdown starts (${EDGE_BAND.grace} s)`);
    const ev2 = run(m, EDGE_BAND.grace);
    const back = ev2.find((x) => x.type === "edge" && x.id === "p0" && x.x !== undefined) as Extract<MatchEvent, { type: "edge" }> | undefined;
    check(!!back && e.depth(m, c.x, c.z) >= EDGE_BAND.band, `at zero: put back inside (${e.depth(m, c.x, c.z).toFixed(0)} m from the edge)`);
    check(m.reach.at(c.x, c.z), "…on open ground");
    check(e.until[c.index] === -1, "…and the countdown is over");
    // Into the band, then out again in time: no put-back.
    c.x = p[0];
    c.z = p[1];
    run(m, 1);
    c.x = MAX_HALF - EDGE_BAND.band - 20;
    const ev3 = run(m, EDGE_BAND.grace + 1);
    check(ev3.some((x) => x.type === "edge" && x.id === "p0" && x.until === -1 && x.x === undefined) && !ev3.some((x) => x.type === "edge" && x.x !== undefined), "out of the band in time: the ribbon goes, nobody is moved");
    // Running straight at the edge: never past it.
    const q = spot(m, 6);
    if (q) {
      c.x = q[0];
      c.z = q[1];
      let furthest = 0;
      for (let k = 0; k < 120; k++) {
        m.setInput("p0", 1, 0);
        m.step(DT);
        m.drain();
        furthest = Math.max(furthest, c.x);
      }
      check(furthest < MAX_HALF, `running at the edge: never past it (furthest ${furthest.toFixed(1)} of ${MAX_HALF})`);
    }
  }
}

console.log("the sea (v10, the Africa world):");
{
  const s0 = settingsOf(def);
  s0.time = 900;
  const m = new Match({ seed: 7, world: africa, settings: s0, countdown: 0.1, contestants: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: false, squad: i })) });
  while (m.phase !== "play") m.step(DT);
  const e = m.module<EdgeModule>("edge")!;
  const c = m.get("p0")!;
  // West from Sunset Cape (where Dakar is): the shore, then the sea.
  const [dx, dz] = geo(14.7, -17.2);
  let shore = dx;
  while (coastDistance(shore, dz) > 0 && shore > -MAX_HALF + 60) shore -= 1;
  const put = (x: number) => {
    c.x = x;
    c.z = dz;
    c.h = space.floorAt(x, dz, 5).h;
    e.until[c.index] = -1;
  };
  put(shore - SEA_WADE * 0.5);
  const ev = run(m, 0.3);
  check(!ev.some((x) => x.type === "edge" && x.id === "p0"), `wading ${(SEA_WADE * 0.5).toFixed(0)} m out: no countdown`);
  put(shore - SEA_WADE - 6);
  const ev2 = run(m, 0.3);
  check(ev2.some((x) => x.type === "edge" && x.id === "p0" && x.until > 0), `${SEA_WADE + 6} m out to sea: the countdown starts`);
  const ev3 = run(m, EDGE_BAND.grace);
  const back = ev3.find((x) => x.type === "edge" && x.id === "p0" && x.x !== undefined);
  check(!!back && coastDistance(c.x, c.z) > 0 && m.reach.at(c.x, c.z) && e.depth(m, c.x, c.z) >= EDGE_BAND.band, `at zero: put back on the land, out of the band (${coastDistance(c.x, c.z).toFixed(0)} m inland)`);
}

console.log("the city keeps its walls; the phone's copy:");
{
  const city = buildNaijaWorld();
  const cs = layoutSpace(city);
  const cw = matchWorldOf(city, cs, "naija-world");
  const ffa = BUILTIN_MANIFEST.modes.find((d) => d.id === "find-the-flag")!;
  const m = new Match({ seed: 1, world: cw, settings: settingsOf(ffa), countdown: 0.1, contestants: [{ id: "p0", name: "P0", bot: false }, { id: "p1", name: "P1", bot: false }] });
  check(!m.module<EdgeModule>("edge")?.on, "Naija World (the city): no band, its own wall");
  const m2 = newMatch();
  const e2 = m2.module<EdgeModule>("edge")!;
  const ids = m2.contestants.map((c) => c.id);
  const wire = (e: MatchEvent) => decodeEvent(encodeEvent(e, (id) => ids.indexOf(id)), (i) => ids[i] ?? null)!;
  e2.apply(m2, wire({ type: "edge", id: "p1", until: 12.5 }));
  check(e2.until[1] === 12.5, "the phone sees the countdown");
  e2.apply(m2, wire({ type: "edge", id: "p1", until: -1, x: 100, z: -50 }));
  const c = m2.get("p1")!;
  check(e2.until[1] === -1 && c.x === 100 && c.z === -50, "…and the put-back moves its own copy of the body");
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
