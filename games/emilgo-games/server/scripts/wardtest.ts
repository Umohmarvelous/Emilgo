// v10 (row 3): the Glyph Shield, refereed headless as the server runs it. Picked up onto a counter (not a slot),
// capped; used a press; stops shots from the front for 3 s, not from behind or the side; no firing or sprinting
// while it's up; its shields go in the loot bag when you're out; the phone's copy kept true by the events.
//
//   node server/build-tools.mjs && node server/dist/wardtest.mjs

import { FEATURES, GUN_KINDS, GUNS } from "../../src/config";
import { BUILTIN_MANIFEST } from "../../src/content/modes";
import type { Contestant } from "../../src/game/core/body";
import { Match, settingsOf, type MatchSettings } from "../../src/game/core/match";
import type { MatchEvent } from "../../src/game/core/module";
import { Space } from "../../src/game/core/space";
import { type GunsModule } from "../../src/game/modules/guns";
import type { ItemsModule } from "../../src/game/modules/items";
import { WARD, WARD_SLOT } from "../../src/content/items";
import { matchWorldOf } from "../../src/maps/open/matchWorld";
import { buildNaijaWorld, SURFACE_OF } from "../../src/maps/open/naija";
import { decodeEvent, encodeEvent } from "../../src/net/matchWire";

// v6: vehicles are off in every mode (FEATURES.vehicles); this test keeps their code working for when they return.
FEATURES.vehicles = true;

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}

const DT = 1 / 60;
const layout = buildNaijaWorld();
const space = new Space(layout.solids, { x0: -layout.half, z0: -layout.half, x1: layout.half, z1: layout.half }, (x, z) => SURFACE_OF[layout.groundAt(x, z)]);
const world = matchWorldOf(layout, space);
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
function newMatch(seed: number, settings: MatchSettings, n = 4, squads?: number[]): Match {
  return new Match({ seed, world, settings, countdown: 0.1, contestants: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: false, ...(squads ? { squad: squads[i] } : {}) })) });
}
function toPlay(m: Match, out: MatchEvent[] = []): MatchEvent[] {
  let guard = 0;
  while (m.phase !== "play" && guard++ < 1e5) {
    m.step(DT);
    out.push(...m.drain());
  }
  return out;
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
/** A quiet, open, flat spot. */
const YARD: [number, number] = [-168, -176];
function put(m: Match, id: string, x: number, z: number, heading = 0): Contestant {
  const c = m.get(id)!;
  c.x = x;
  c.z = z;
  c.vx = c.vz = 0;
  c.inX = c.inZ = 0;
  c.h = space.floorAt(x, z, 0).h;
  c.y = c.vy = 0;
  c.heading = heading;
  return c;
}
function clear(m: Match, keep: string[]): void {
  let k = 0;
  for (const c of m.contestants) if (!keep.includes(c.id)) put(m, c.id, 60 + (k % 6) * 8, 160 + Math.floor(k++ / 6) * 8);
}
/** Aim c's shot (from the shoulder the camera looks over) through a point: yaw and pitch, worked out as the rules' muzzle has it. */
function aimAt(m: Match, c: Contestant, x: number, y: number, z: number, trigger = true, ads = true): void {
  const g = m.module<GunsModule>("guns")!;
  let yaw = Math.atan2(-(x - c.x), -(z - c.z));
  const o: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 6; k++) {
    m.setAim(c.id, yaw, 0, false, ads, m.aims[c.index].reload, m.aims[c.index].swap);
    g.muzzle(m, c, o);
    yaw = Math.atan2(-(x - o[0]), -(z - o[2]));
  }
  m.setAim(c.id, yaw, 0, false, ads, m.aims[c.index].reload, m.aims[c.index].swap);
  g.muzzle(m, c, o);
  const d = Math.hypot(x - o[0], y - o[1], z - o[2]);
  const pitch = Math.asin(-(y - o[1]) / d);
  m.setAim(c.id, yaw, pitch, trigger, ads, m.aims[c.index].reload, m.aims[c.index].swap);
}
const stop = (m: Match, c: Contestant) => m.setAim(c.id, m.aims[c.index].yaw, m.aims[c.index].pitch, false, false, m.aims[c.index].reload, m.aims[c.index].swap);
/** One shot exactly: the trigger for one step, then off until the gun is ready again. */
function shoot(m: Match, c: Contestant, x: number, y: number, z: number, out: MatchEvent[] = []): MatchEvent[] {
  const g = m.module<GunsModule>("guns")!;
  while (g.nextAt[c.index] > m.elapsed + 1e-9) run(m, DT, out);
  aimAt(m, c, x, y, z);
  run(m, DT, out);
  stop(m, c);
  return out;
}
const [YX, YZ] = YARD;
let packN = 0;
const use = (m: Match, c: Contestant) => m.setPack(c.id, (++packN << 5) | WARD_SLOT);
function give(m: Match, c: Contestant, n: number): void {
  const it = m.module<ItemsModule>("items")!;
  for (let k = 0; k < n; k++) it.add(m, "glyph-shield", c.x + 0.3, c.z, c.h, null);
}

console.log("picked up onto the counter:");
{
  const m = newMatch(3, bare("find-the-flag"), 4);
  const it = m.module<ItemsModule>("items")!;
  toPlay(m);
  clear(m, ["p0"]);
  const a = put(m, "p0", YX, YZ);
  const ev: MatchEvent[] = [];
  give(m, a, 1);
  run(m, 0.5, ev);
  check(it.wards[a.index] === 1 && it.packs[a.index].every((k) => k === null), "one Glyph Shield: on the counter, no backpack slot used");
  check(ev.some((e) => e.type === "take" && e.kind === "glyph-shield" && e.slot === -1), "its take says slot −1");
  give(m, a, WARD.max + 2);
  run(m, 0.6, ev);
  check(it.wards[a.index] === WARD.max, `capped at ${WARD.max} (the rest stay on the ground)`);
  check(it.items.filter((g) => g.kind === "glyph-shield" && !g.taken && Math.hypot(g.x - a.x, g.z - a.z) < 2).length === 3, "the other three left lying");
}

console.log("used a press; front only; no fire while it's up:");
{
  const m = newMatch(4, bare("find-the-flag"), 4);
  const it = m.module<ItemsModule>("items")!;
  const g = m.module<GunsModule>("guns")!;
  toPlay(m);
  clear(m, ["p0", "p1"]);
  // p1 faces +x (heading π/2: forward is (sin, cos) = (1, 0)), p0 stands 8 m in front of it.
  const b = put(m, "p1", YX, YZ, Math.PI / 2);
  const a = put(m, "p0", YX + 8, YZ, -Math.PI / 2);
  give(m, b, 2);
  run(m, 0.5);
  const ev: MatchEvent[] = [];
  use(m, b);
  run(m, 2 * DT, ev);
  check(it.wards[b.index] === 1 && m.effect(b, "ward") > WARD.s - 0.1, "pressed: one off the counter, up for 3 s");
  check(ev.some((e) => e.type === "use" && e.kind === "glyph-shield" && e.id === "p1"), "every phone hears the use");
  use(m, b);
  run(m, 2 * DT);
  check(it.wards[b.index] === 1, "a second press while it's up does nothing");
  b.heading = Math.PI / 2;
  const hp = g.hp[b.index];
  const shot = shoot(m, a, b.x, b.h + 1.0, b.z);
  check(g.hp[b.index] === hp, "a shot from the front: no damage");
  check(shot.some((e) => e.type === "warded" && e.tg === "p1" && e.by === "p0"), "…and a warded event (the sparks off the disc)");
  // From behind: p0 walks round.
  put(m, "p0", YX - 8, YZ, Math.PI / 2);
  b.heading = Math.PI / 2;
  const hp2 = g.hp[b.index];
  shoot(m, a, b.x, b.h + 1.0, b.z);
  check(g.hp[b.index] < hp2, "from behind: it hurts");
  // From the side (90°): outside the 70° cone.
  put(m, "p0", YX, YZ - 8, 0);
  b.heading = Math.PI / 2;
  const hp3 = g.hp[b.index];
  shoot(m, a, b.x, b.h + 1.0, b.z);
  check(g.hp[b.index] < hp3, "from the side: it hurts");
  // The warded body can't fire.
  const mag = g.mag[b.index][0];
  b.heading = Math.PI / 2;
  aimAt(m, b, a.x, a.h + 1, a.z);
  run(m, 0.2);
  stop(m, b);
  check(g.mag[b.index][0] === mag, "behind the shield you can't fire");
  b.heading = Math.PI / 2;
  run(m, WARD.s);
  check(m.effect(b, "ward") === 0, "down after 3 s");
  put(m, "p0", YX + 8, YZ, -Math.PI / 2);
  b.heading = Math.PI / 2;
  const hp4 = g.hp[b.index];
  shoot(m, a, b.x, b.h + 1.0, b.z);
  check(g.hp[b.index] < hp4, "down: the front hurts again");
}

console.log("out: the shields go in the bag; the phone's copy:");
{
  const m = newMatch(5, bare("find-the-flag"), 4);
  const it = m.module<ItemsModule>("items")!;
  toPlay(m);
  clear(m, ["p0"]);
  const a = put(m, "p0", YX, YZ);
  give(m, a, 3);
  run(m, 0.5);
  const ev: MatchEvent[] = [];
  m.eliminate(a, "shot");
  run(m, DT, ev);
  const bag = ev.find((e) => e.type === "bag") as Extract<MatchEvent, { type: "bag" }> | undefined;
  check(!!bag && bag.kinds.filter((k) => k === "glyph-shield").length === 3 && it.wards[a.index] === 0, "three shields in the bag, the counter empty");
  // The phone: take and use events applied on a copy, through the wire.
  const ids = m.contestants.map((c) => c.id);
  const phone = newMatch(5, bare("find-the-flag"), 4);
  const pit = phone.module<ItemsModule>("items")!;
  const wire = (e: MatchEvent) => decodeEvent(encodeEvent(e, (id) => ids.indexOf(id)), (i) => ids[i] ?? null)!;
  const pc = phone.get("p0")!;
  pit.apply(phone, wire({ type: "take", id: "p0", item: -1, kind: "glyph-shield", slot: -1 }));
  pit.apply(phone, wire({ type: "take", id: "p0", item: -1, kind: "glyph-shield", slot: -1 }));
  check(pit.wards[pc.index] === 2, "the phone counts two");
  pit.apply(phone, wire({ type: "use", id: "p0", kind: "glyph-shield", slot: -1 }));
  check(pit.wards[pc.index] === 1 && phone.effect(pc, "ward") > 0, "a use: one off, and the phone sees it up (the pose and the disc)");
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
