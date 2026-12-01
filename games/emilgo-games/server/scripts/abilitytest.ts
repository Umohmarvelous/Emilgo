// 1 Dec 2026: the mythic abilities (src/game/modules/abilities.ts), refereed headless as the server runs them:
// Leopard Step (6 m, two charges, recharging), Ancestral Ward (the ward for 3 s, then 25 s), Drums of War (rivals
// within 15 m revealed), Ògún's Judgement (only when charged; the strike's damage, stagger and slowing circle),
// Blood of the Leopard (the shell soaks 40), Ancestor's Mark (the killer revealed to all), the phone's copy.
//
//   npx tsx server/scripts/abilitytest.ts

import { FEATURES } from "../../src/config";
import { BUILTIN_MANIFEST } from "../../src/content/modes";
import type { Contestant } from "../../src/game/core/body";
import { Match, settingsOf, type MatchSettings } from "../../src/game/core/match";
import type { MatchEvent } from "../../src/game/core/module";
import { Space } from "../../src/game/core/space";
import { type GunsModule } from "../../src/game/modules/guns";
import { WARD } from "../../src/content/items";
import { ABILITY, type AbilitiesModule } from "../../src/game/modules/abilities";
import type { GadgetsModule } from "../../src/game/modules/gadgets";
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
function newMatch(seed: number, settings: MatchSettings, n = 4, squads: number[] = Array.from({ length: n }, (_, i) => i)): Match {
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
const ab = (m: Match, c: Contestant, code: number) => m.setPack(c.id, ((++packN & 511) << 5) | code);
const A = (m: Match) => m.module<AbilitiesModule>("abilities")!;

console.log("every Free For All with guns has them:");
{
  const m = newMatch(3, bare("find-the-flag"), 4);
  check(!!A(m), "the abilities module rides with the guns");
}

console.log("Leopard Step:");
{
  const m = newMatch(4, bare("find-the-flag"), 4);
  toPlay(m);
  clear(m, ["p0"]);
  const a = put(m, "p0", YX, YZ, Math.PI / 2); // facing +x
  const ev: MatchEvent[] = [];
  ab(m, a, ABILITY.step.code);
  run(m, 1.0, ev);
  const moved = Math.hypot(a.x - YX, a.z - YZ);
  check(moved > 4.5 && moved < 7.5 && a.x > YX, `a burst the way she faces (${moved.toFixed(2)} m)`);
  check(ev.some((e) => e.type === "abl" && e.ab === "step"), "the step's event goes out");
  ab(m, a, ABILITY.step.code);
  run(m, 1.0);
  const x2 = a.x;
  ab(m, a, ABILITY.step.code);
  run(m, 1.0);
  check(Math.abs(a.x - x2) < 0.5, "two charges: the third press does nothing");
  run(m, ABILITY.step.cool);
  check(A(m).charges[a.index] >= 1, "a charge back after 12 s");
}

console.log("Ancestral Ward and Drums of War:");
{
  const m = newMatch(5, bare("find-the-flag"), 4);
  toPlay(m);
  clear(m, ["p0", "p1", "p2"]);
  const a = put(m, "p0", YX, YZ);
  const near = put(m, "p1", YX + 10, YZ);
  const far = put(m, "p2", YX + 30, YZ);
  const ev: MatchEvent[] = [];
  ab(m, a, ABILITY.ward.code);
  run(m, 0.2, ev);
  check(m.effect(a, "ward") > 2.5, "the ward is up (3 s)");
  run(m, WARD.s + 0.5);
  ab(m, a, ABILITY.ward.code);
  run(m, 0.2);
  check(m.effect(a, "ward") === 0, "not again before 25 s");
  ab(m, a, ABILITY.drum.code);
  run(m, 0.2, ev);
  const rev = ev.filter((e): e is Extract<MatchEvent, { type: "reveal" }> => e.type === "reveal" && e.id === a.id);
  check(rev.some((e) => e.tg === near.id) && !rev.some((e) => e.tg === far.id), "the drum shows the rival at 10 m, not the one at 30 m");
  const gd = m.module<GadgetsModule>("gadgets");
  check(!gd || gd.reveals.some((r) => r.by === a.index && r.tg === near.index), "…on her map (the gadgets' reveals)");
}

console.log("Ògún's Judgement:");
{
  const m = newMatch(6, bare("find-the-flag"), 4);
  const g = m.module<GunsModule>("guns")!;
  toPlay(m);
  clear(m, ["p0", "p1"]);
  const a = put(m, "p0", YX, YZ);
  const b = put(m, "p1", YX + 10, YZ);
  // aim at b (+x: yaw −π/2, as 0 looks down −z and + turns left); pitch down so the spear lands 10 m off
  m.setAim(a.id, -Math.PI / 2, Math.atan(1.6 / 10), false, false, 0, 0);
  const ev: MatchEvent[] = [];
  ab(m, a, ABILITY.ult.code);
  run(m, 1.2, ev);
  check(!ev.some((e) => e.type === "abl" && e.ab === "ult"), "not charged: nothing thrown");
  A(m).ult[a.index] = ABILITY.ult.full;
  const hp0 = g.hp[b.index];
  ab(m, a, ABILITY.ult.code);
  run(m, 0.3, ev);
  const thrown = ev.find((e): e is Extract<MatchEvent, { type: "abl" }> => e.type === "abl" && e.ab === "ult");
  check(!!thrown && Math.hypot(thrown.x - b.x, thrown.z - b.z) < 1.5, `charged: thrown where she aims (${thrown ? Math.hypot(thrown.x - b.x, thrown.z - b.z).toFixed(2) : "-"} m from p1)`);
  check(A(m).ult[a.index] < 5, "the charge spent");
  run(m, 0.6, ev);
  check(ev.some((e) => e.type === "abl" && e.ab === "strike"), "the lightning strikes after 0.7 s");
  check(g.hp[b.index] < hp0 - 30, `the strike hurts (${hp0.toFixed(0)} → ${g.hp[b.index].toFixed(0)})`);
  check(b.stun > 0.5, "and staggers");
  run(m, 1.1); // the stagger over
  check(b.stun <= 0, "the stagger wears off");
  const bz = b.z;
  run(m, 0.5, ev, () => (b.inZ = 1));
  const inCircle = b.z - bz;
  run(m, 2.0); // the circle gone
  const bz2 = b.z;
  run(m, 0.5, ev, () => (b.inZ = 1));
  const free = b.z - bz2;
  check(inCircle > 0.3 && inCircle < free * 0.8, `the circle slows her (${inCircle.toFixed(2)} m in 0.5 s, ${free.toFixed(2)} m once it's gone)`);
}

console.log("charge from damage and kills; the shell; the mark:");
{
  const m = newMatch(7, bare("find-the-flag"), 4);
  const g = m.module<GunsModule>("guns")!;
  toPlay(m);
  clear(m, ["p0", "p1"]);
  const a = put(m, "p0", YX, YZ);
  const b = put(m, "p1", YX + 5, YZ);
  const u0 = A(m).ult[a.index];
  g.hurt(m, b, 30, a, false, "shot");
  run(m, DT);
  check(A(m).ult[a.index] >= u0 + 30 * ABILITY.ult.perDmg - 0.01, "damage dealt charges the ultimate");
  const ev: MatchEvent[] = [];
  g.hurt(m, b, 50, a, false, "shot"); // 100 → 20: under a quarter
  run(m, DT, ev);
  check(ev.some((e) => e.type === "abl" && e.ab === "shell" && e.id === b.id), "under a quarter: the gold shell");
  const hp1 = g.hp[b.index];
  g.hurt(m, b, 30, a, false, "shot");
  check(g.hp[b.index] === hp1, "it soaks the next 30");
  g.hurt(m, b, 15, a, false, "shot");
  check(Math.abs(g.hp[b.index] - (hp1 - 5)) < 0.01, `and 10 of the next 15 (40 in all): ${hp1} → ${g.hp[b.index]}`);
  const u1 = A(m).ult[a.index];
  g.hurt(m, b, 200, a, false, "shot");
  run(m, DT, ev);
  check(A(m).ult[a.index] >= Math.min(100, u1 + ABILITY.ult.perKill) - 0.5, "a kill charges it more");
  check(ev.some((e) => e.type === "reveal" && e.all && e.tg === a.id), "Ancestor's Mark: the killer shown to everyone");
}

console.log("the phone's copy:");
{
  const m = newMatch(8, bare("find-the-flag"), 4);
  const ids = m.contestants.map((c) => c.id);
  const wire = (e: MatchEvent) => decodeEvent(encodeEvent(e, (id) => ids.indexOf(id)), (i) => ids[i] ?? null)!;
  const phone = new Match({ seed: 8, world, settings: bare("find-the-flag"), countdown: 0.1, mirror: true, contestants: ids.map((id, i) => ({ id, name: `P${i}`, bot: false })) } as never);
  const pa = phone.module<AbilitiesModule>("abilities")!;
  const pc = phone.get("p0")!;
  pa.apply(phone, wire({ type: "abl", id: "p0", ab: "ward", x: 0, z: 0, h: 0 }));
  check(phone.effect(pc, "ward") > 0 && pa.hud(phone, pc.index).ward > 20, "a ward: up on the phone, its button cooling");
  pa.apply(phone, wire({ type: "abl", id: "p0", ab: "step", x: 0, z: 0, h: 0, dx: 1, dz: 0 }));
  check(pa.hud(phone, pc.index).step === 1, "a step: one charge left");
  pa.apply(phone, wire({ type: "dmg", tg: "p1", by: "p0", hp: 50, ar: 0, head: false, amt: 50 }));
  check(pa.hud(phone, pc.index).ult >= 30, "damage dealt charges the phone's copy too");
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
