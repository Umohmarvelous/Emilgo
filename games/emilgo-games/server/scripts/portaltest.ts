// v10 (row 15): the Glyph Portal, refereed headless as the server runs it. Picked up onto a counter (not a slot),
// capped; opens only to a village inside the safe circle and not the one you stand in; rooted and unable to fire
// while it opens; through after PORTAL.open s onto open ground by that village; the phone's copy kept true by the
// events; portals go in the loot bag; the Naija city (no regions) never scatters one.
//
//   node server/build-tools.mjs && node server/dist/portaltest.mjs

import { BUILTIN_MANIFEST } from "../../src/content/modes";
import { PORTAL, portalAct, LOOT_TABLES } from "../../src/content/items";
import type { Contestant } from "../../src/game/core/body";
import { Match, settingsOf, type MatchSettings } from "../../src/game/core/match";
import type { MatchEvent } from "../../src/game/core/module";
import type { GunsModule } from "../../src/game/modules/guns";
import type { ItemsModule } from "../../src/game/modules/items";
import type { ZoneModule } from "../../src/game/modules/zone";
import { buildMaxWorld } from "../../src/maps/open/max";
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
const world = matchWorldOf(L, layoutSpace(L), "max-world");
const def = (id: string) => BUILTIN_MANIFEST.modes.find((m) => m.id === id)!;
const bare = (id: string, extra: (s: MatchSettings) => void = () => {}): MatchSettings => {
  const s = settingsOf(def(id));
  delete s.modules.zone;
  delete s.modules.airfall;
  delete s.modules.vehicles;
  s.time = 900;
  extra(s);
  return s;
};
function newMatch(seed: number, settings: MatchSettings, n = 4): Match {
  return new Match({ seed, world, settings, countdown: 0.1, contestants: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: false })) });
}
function run(m: Match, s: number, out: MatchEvent[] = [], each?: () => void): MatchEvent[] {
  const end = m.elapsed + s;
  let guard = 0;
  while (m.elapsed < end - 1e-9 && !m.over && guard++ < 2e6) {
    each?.();
    m.step(DT);
    out.push(...m.drain());
  }
  return out;
}
function toPlay(m: Match): void {
  let guard = 0;
  while (m.phase !== "play" && guard++ < 1e5) {
    m.step(DT);
    m.drain();
  }
}
const regions = world.regions!;
const ri = (name: string) => regions.findIndex((r) => r.name === name);
/** Stand c on open ground near region r's middle. */
function putAt(m: Match, c: Contestant, r: number): void {
  const g = regions[r];
  for (let k = 0; k < 200; k++) {
    const x = g.x + (k % 20) * 2 - 20;
    const z = g.z + Math.floor(k / 20) * 2 - 10;
    if (!m.reach.at(x, z)) continue;
    c.x = x;
    c.z = z;
    c.vx = c.vz = c.inX = c.inZ = 0;
    c.h = m.world.space.floorAt(x, z, 400).h;
    c.y = c.vy = 0;
    return;
  }
}
let packN = 0;
const open = (m: Match, c: Contestant, r: number) => m.setPack(c.id, portalAct(++packN, r));
function give(m: Match, c: Contestant, n: number): void {
  const it = m.module<ItemsModule>("items")!;
  for (let k = 0; k < n; k++) it.add(m, "glyph-portal", c.x + 0.3, c.z, c.h, null);
}
const kano = ri("Indigo Gate");
const cairo = ri("Palmdelta");
check(regions.length >= 20 && kano >= 0 && cairo >= 0, `regions: the ${regions.length} villages`);

console.log("picked up onto the counter:");
{
  const m = newMatch(3, bare("find-the-flag"));
  const it = m.module<ItemsModule>("items")!;
  toPlay(m);
  const a = m.get("p0")!;
  putAt(m, a, kano);
  give(m, a, 1);
  const ev = run(m, 0.5);
  check(it.portals[a.index] === 1 && it.packs[a.index].every((k) => k === null), "one Glyph Portal: on the counter, no backpack slot used");
  check(ev.some((e) => e.type === "take" && e.kind === "glyph-portal" && e.slot === -1), "its take says slot −1");
  give(m, a, PORTAL.max + 2);
  run(m, 0.6);
  check(it.portals[a.index] === PORTAL.max, `capped at ${PORTAL.max}`);
}

console.log("opens to a village you pick:");
{
  const m = newMatch(4, bare("find-the-flag"));
  const it = m.module<ItemsModule>("items")!;
  const g = m.module<GunsModule>("guns");
  toPlay(m);
  const a = m.get("p0")!;
  putAt(m, a, kano);
  give(m, a, 2);
  run(m, 0.5);
  const ev: MatchEvent[] = [];
  open(m, a, kano);
  run(m, 0.2, ev);
  check(!ev.some((e) => e.type === "portal") && it.portals[a.index] === 2, "not to the village you stand in (none used)");
  open(m, a, 9999 % 127);
  run(m, 0.2, ev);
  check(!ev.some((e) => e.type === "portal"), "not to a region that isn't there");
  const x0 = a.x;
  const z0 = a.z;
  open(m, a, cairo);
  run(m, 0.1, ev);
  const o = ev.find((e) => e.type === "portal" && e.at >= 0) as Extract<MatchEvent, { type: "portal" }> | undefined;
  check(!!o && it.portals[a.index] === 1 && Math.abs(o.at - m.elapsed - (PORTAL.open - 0.1)) < 0.05, `to Palmdelta (was Cairo): one off the counter, opening for ${PORTAL.open} s`);
  check(!!o && Math.hypot(o.x - regions[cairo].x, o.z - regions[cairo].z) <= PORTAL.ring[1] + 1 && m.reach.at(o.x, o.z), "its far end on open ground by Palmdelta");
  // Rooted and no firing while it opens.
  a.inX = 1;
  m.setInput("p0", 1, 0);
  if (g) m.setAim("p0", 0, 0, true, false, 0, 0);
  const mag = g ? g.mag[a.index][0] : 0;
  run(m, 0.8);
  check(Math.hypot(a.x - x0, a.z - z0) < 0.3, "rooted while it opens");
  check(!g || g.mag[a.index][0] === mag, "no firing while it opens");
  m.setInput("p0", 0, 0);
  if (g) m.setAim("p0", 0, 0, false, false, 0, 0);
  open(m, a, cairo);
  run(m, 0.1, ev);
  check(ev.filter((e) => e.type === "portal" && e.at >= 0).length === 1 && it.portals[a.index] === 1, "a second press while one opens does nothing");
  // (v11: open PORTAL.open s, 2.4 since the Strange gate's walk-in; 0.9 of it gone above.)
  run(m, PORTAL.open - 0.8, ev);
  const th = ev.find((e) => e.type === "portal" && e.at === -1) as Extract<MatchEvent, { type: "portal" }> | undefined;
  check(!!th && a.x === th.x && a.z === th.z && Math.hypot(a.x - regions[cairo].x, a.z - regions[cairo].z) < PORTAL.ring[1] + 1, "through: standing by Palmdelta");
  check(m.effect(a, "portal") === 0 && it.opening[a.index] < 0, "done: free to move and fire");

  // The phone's copy, through the wire.
  const ids = m.contestants.map((c) => c.id);
  const phone = newMatch(4, bare("find-the-flag"));
  const pit = phone.module<ItemsModule>("items")!;
  const wire = (e: MatchEvent) => decodeEvent(encodeEvent(e, (id) => ids.indexOf(id)), (i) => ids[i] ?? null)!;
  const pc = phone.get("p0")!;
  pit.apply(phone, wire({ type: "take", id: "p0", item: -1, kind: "glyph-portal", slot: -1 }));
  pit.apply(phone, wire({ type: "take", id: "p0", item: -1, kind: "glyph-portal", slot: -1 }));
  check(pit.portals[pc.index] === 2, "the phone counts two");
  pit.apply(phone, wire(o!));
  check(pit.portals[pc.index] === 1 && pit.opening[pc.index] >= 0, "opening: one off, the phone roots you too");
  pit.apply(phone, wire(th!));
  check(Math.hypot(pc.x - th!.x, pc.z - th!.z) < 0.01 && pit.opening[pc.index] < 0, "through: the phone's body there too");
}

console.log("the zone, and out:");
{
  const m = newMatch(5, settingsOf(def("find-the-flag")));
  const it = m.module<ItemsModule>("items")!;
  const zone = m.module<ZoneModule>("zone");
  toPlay(m);
  const a = m.get("p0")!;
  putAt(m, a, kano);
  give(m, a, 3);
  run(m, 0.5);
  if (zone) {
    // Squeeze the zone round Indigo Gate: Palmdelta is outside it.
    Object.assign(zone.now, { x: regions[kano].x, z: regions[kano].z, r: 200 });
    check(!it.portalOk(m, a, cairo), "not to a village outside the safe circle");
    zone.now.r = 1e9;
  }
  const ev: MatchEvent[] = [];
  open(m, a, cairo);
  run(m, 0.3, ev);
  m.eliminate(a, "shot");
  run(m, 3, ev);
  const bag = ev.find((e) => e.type === "bag") as Extract<MatchEvent, { type: "bag" }> | undefined;
  check(ev.some((e) => e.type === "portal" && e.at === -2) && !ev.some((e) => e.type === "portal" && e.at === -1), "out while it opens: it closes, nobody goes through");
  check(!!bag && bag.kinds.filter((k) => k === "glyph-portal").length === 2 && it.portals[a.index] === 0, "the two left go in the bag");
}

console.log("only where there are regions:");
{
  const NL = buildNaijaWorld();
  const nw = matchWorldOf(NL, layoutSpace(NL));
  check(!nw.regions, "the Naija city has none");
  const m = new Match({ seed: 6, world: nw, settings: bare("find-the-flag"), countdown: 0.1, contestants: [{ id: "p0", name: "P0", bot: false }] });
  const it = m.module<ItemsModule>("items")!;
  check(it.items.length > 0 && !it.items.some((g) => g.kind === "glyph-portal") && LOOT_TABLES["ffa-core"].some(([k]) => k === "glyph-portal"), "it scatters none there (the table has it)");
  const m2 = newMatch(7, settingsOf(def("find-the-flag")));
  check(m2.module<ItemsModule>("items")!.items.some((g) => g.kind === "glyph-portal"), "the Africa world scatters some");
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
