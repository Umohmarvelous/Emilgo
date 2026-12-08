// v10 (row 6): the spiders (game/modules/spiders.ts), refereed headless on Naija World as the server runs them: nests
// at treasure boxes (or the stash spots), woken by a player coming near (never a bot); they run at their quarry and
// bite through the guns' health; they come for a player who stands idle, nest or none; unhurt, they breed; shot down
// (rewound along their legs) they vanish and leave a pickup; they give up on a quarry who runs far; and the phone's
// copy, from the server's events alone, sees each one where the server has it.
//
//   node server/build-tools.mjs && node server/dist/spidertest.mjs

import { GUNS } from "../../src/config";
import { BUILTIN_MANIFEST } from "../../src/content/modes";
import type { Contestant } from "../../src/game/core/body";
import { Match, settingsOf, type MatchSettings } from "../../src/game/core/match";
import type { MatchEvent } from "../../src/game/core/module";
import { Space } from "../../src/game/core/space";
import type { GunsModule } from "../../src/game/modules/guns";
import { SPIDERS, spiderAt, type SpidersModule } from "../../src/game/modules/spiders";
import type { TreasureModule } from "../../src/game/modules/treasure";
import { matchWorldOf } from "../../src/maps/open/matchWorld";
import { buildNaijaWorld, SURFACE_OF } from "../../src/maps/open/naija";
import { decodeEvent, encodeEvent } from "../../src/net/matchWire";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}

const DT = 1 / 60;
const layout = buildNaijaWorld();
const space = new Space(layout.solids, { x0: -layout.half, z0: -layout.half, x1: layout.half, z1: layout.half }, (x, z) => SURFACE_OF[layout.groundAt(x, z)]);
const world = matchWorldOf(layout, space);
const def = BUILTIN_MANIFEST.modes.find((m) => m.id === "treasure-hunt")!;
const settings = (treasure: boolean): MatchSettings => {
  const s = settingsOf(def);
  delete s.modules.zone;
  delete s.modules.airfall;
  delete s.modules.vehicles;
  if (!treasure) delete s.modules.treasure;
  s.time = 1200;
  return s;
};
function newMatch(seed: number, treasure: boolean, bots: boolean[] = [false, true], mirror = false): Match {
  const m = new Match({ seed, world, settings: settings(treasure), countdown: 0.1, contestants: bots.map((bot, i) => ({ id: `p${i}`, name: `P${i}`, bot })), ...(mirror ? { mirror: true } : {}) });
  return m;
}
function run(m: Match, s: number, out: MatchEvent[] = [], each?: () => void): MatchEvent[] {
  const end = m.elapsed + s;
  let guard = 0;
  while ((m.phase !== "play" || m.elapsed < end - 1e-9) && !m.over && guard++ < 2e6) {
    each?.();
    m.step(DT);
    out.push(...m.drain());
  }
  return out;
}
function put(m: Match, id: string, x: number, z: number): Contestant {
  const c = m.get(id)!;
  c.x = x;
  c.z = z;
  c.vx = c.vz = 0;
  c.inX = c.inZ = 0;
  c.h = space.floorAt(x, z, 0).h;
  c.y = c.vy = 0;
  return c;
}
const of = <T extends MatchEvent["type"]>(ev: MatchEvent[], type: T) => ev.filter((e) => e.type === type) as Extract<MatchEvent, { type: T }>[];
/** The quiet yard: open land with no nest near it (nor 120 m north of it), found once the nests are known. */
const YARD: [number, number] = [0, 0];

console.log("the nests:");
const m = newMatch(5, true);
run(m, 0.2);
const sm = m.module<SpidersModule>("spiders")!;
const g = m.module<GunsModule>("guns")!;
const tr = m.module<TreasureModule>("treasure")!;
check(!!sm, "every match with guns has the spiders");
sm.nestsOf(m);
check(sm.nests.length > 0 && sm.nests.every((n) => tr.boxes.some((b) => b.x === n.x && b.z === n.z)), `nests at treasure boxes only (${sm.nests.length} of ${tr.boxes.length})`);
{
  const far = (x: number, z: number) => Math.min(...sm.nests.map((n) => Math.hypot(n.x - x, n.z - z)));
  const dry = (x: number, z: number) => m.reach.at(x, z) && !space.floorAt(x, z, 0).deep;
  const yard = world.spawns.map(([x, z]) => [x, z] as [number, number]).find(([x, z]) => dry(x, z) && dry(x + 40, z) && dry(x, z + 120) && far(x, z) > 80 && far(x + 40, z) > 80 && far(x, z + 120) > 80);
  check(!!yard, "a quiet yard far from every nest");
  [YARD[0], YARD[1]] = yard!;
}
const bare = newMatch(5, false);
run(bare, 0.2);
const bsm = bare.module<SpidersModule>("spiders")!;
bsm.nestsOf(bare);
check(bsm.nests.length > 0 && bsm.nests.every((n) => (world.stash ?? []).some((s) => s.x === n.x && s.z === n.z)), `with no treasure, at the stash spots (${bsm.nests.length})`);
const twin = newMatch(5, true, [false, true], true);
const tsm = twin.module<SpidersModule>("spiders")!;
run(twin, 0.2);
tsm.nestsOf(twin);
check(tsm.nests.length === sm.nests.length && tsm.nests.every((n, i) => n.x === sm.nests[i].x && n.z === sm.nests[i].z), "the phone knows the same nests (the public seed)");

console.log("woken, they come; they bite:");
const p0 = m.get("p0")!;
const p1 = m.get("p1")!;
const nest = sm.nests[0];
// Find open ground a few metres off the nest.
let sx = nest.x + 6;
let sz = nest.z;
for (let a = 0; a < 6.28; a += 0.4) {
  const x = nest.x + Math.cos(a) * 6;
  const z = nest.z + Math.sin(a) * 6;
  if (!space.floorAt(x, z, 0).deep && space.floorAt(x, z, 0).h < 0.5) [sx, sz] = [x, z];
}
// The bot stands by the nest first: nothing wakes.
const evBot = run(m, 2, [], () => {
  put(m, "p0", YARD[0], YARD[1]);
  put(m, "p1", sx, sz);
});
check(of(evBot, "sp").length === 0, "a bot by a nest wakes nothing");
const ev: MatchEvent[] = [];
run(m, 6, ev, () => {
  put(m, "p0", sx, sz);
  put(m, "p1", YARD[0] + 40, YARD[1]);
  g.hp[p0.index] = GUNS.hp;
});
const outs = of(ev, "sp").filter((e) => e.tg === "p0");
check(outs.length >= SPIDERS.wave[0], `a player near: ${outs.length} crawl out after them`);
check(of(ev, "spleg").length > outs.length, `they run at them in legs (${of(ev, "spleg").length})`);
const bites = of(ev, "spbite").filter((e) => e.tg === "p0");
const dmg = of(ev, "dmg").filter((e) => e.tg === "p0" && e.by === null);
check(bites.length >= 1 && dmg.length >= 1, `they reach them and bite (${bites.length} bites)`);
check(of(ev, "sp").every((e) => e.tg !== "p1"), "never after a bot");
const speeds = new Set(outs.map((e) => e.v));
check(speeds.size > 1 || outs.length === 1, `each its own pace (${[...speeds].join(", ")} m/s)`);

console.log("shot down, they vanish and leave something:");
{
  const s = sm.live.find((q) => q.tg === p0.index)!;
  check(!!s, "one is on them to shoot");
  const ev3: MatchEvent[] = [];
  let shots = 0;
  const stay = () => {
    put(m, "p0", sx, sz);
    g.hp[p0.index] = GUNS.hp;
  };
  while (s?.alive && shots < 80) {
    while (g.nextAt[p0.index] > m.elapsed + 1e-9) run(m, DT, ev3, stay);
    const p = spiderAt(s, m.elapsed, { x: 0, z: 0 });
    const py = space.floorAt(p.x, p.z, 1).h + SPIDERS.kind[s.kind].y;
    const o: [number, number, number] = [0, 0, 0];
    let ay = Math.atan2(-(p.x - p0.x), -(p.z - p0.z));
    for (let k = 0; k < 6; k++) {
      m.setAim("p0", ay, 0, false, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
      g.muzzle(m, p0, o);
      ay = Math.atan2(-(p.x - o[0]), -(p.z - o[2]));
    }
    m.setAim("p0", ay, 0, false, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
    g.muzzle(m, p0, o);
    const pitch = Math.asin(-(py - o[1]) / Math.hypot(p.x - o[0], py - o[1], p.z - o[2]));
    m.setAim("p0", ay, pitch, true, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
    run(m, DT, ev3, stay);
    m.setAim("p0", ay, pitch, false, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
    g.mag[p0.index][g.slot[p0.index]] = 12;
    shots++;
  }
  const hits = of(ev3, "fire").filter((e) => e.id === "p0" && e.hit === 10).length;
  check(hits >= 1, `rounds land on it (${hits} of ${shots} shots)`);
  const died = of(ev3, "spdie").find((e) => e.s === s.index);
  check(!!died && died.by === "p0", `it falls to their gun (${shots} shots)`);
  check(!sm.live.includes(s), "and is gone (no body left)");
  const loot = of(ev3, "pick").length + of(ev3, "drop").length;
  check(loot >= 1, `it leaves a pickup (${[...of(ev3, "pick").map((e) => e.kind as string), ...of(ev3, "drop").map((e) => e.kind as string)].join(", ")})`);
}

console.log("they give up on a runner:");
{
  // (v10: two hatch at a time; if the shooting took both, wait by the nest for the next hatching.)
  for (let k = 0; k < SPIDERS.hatch * 60 + 60 && !sm.live.some((q) => q.tg === p0.index); k++) run(m, DT, [], () => {
    put(m, "p0", sx, sz);
    g.hp[p0.index] = GUNS.hp;
  });
  const ev4 = run(m, 1, [], () => put(m, "p0", YARD[0], YARD[1] + 120));
  check(sm.live.every((s) => s.tg !== p0.index) && of(ev4, "spdie").some((e) => e.by === null), `${SPIDERS.leash} m off: they burrow away`);
}

console.log("standing idle:");
{
  const mi = newMatch(9, false);
  const gi = mi.module<GunsModule>("guns")!;
  const smi = mi.module<SpidersModule>("spiders")!;
  run(mi, 0.2);
  smi.nestsOf(mi);
  // Far from every nest.
  let best: [number, number] = YARD;
  let far = 0;
  for (const sp of world.spawns) {
    const d = Math.min(...smi.nests.map((n) => Math.hypot(n.x - sp[0], n.z - sp[1])));
    if (d > far && !space.floorAt(sp[0], sp[1], 0).deep) [best, far] = [[sp[0], sp[1]], d];
  }
  const still = () => {
    put(mi, "p0", best[0], best[1]);
    gi.hp[mi.get("p0")!.index] = GUNS.hp;
  };
  const before = run(mi, SPIDERS.idle - 3, [], still);
  check(of(before, "sp").length === 0, `still for ${SPIDERS.idle - 3} s, ${far.toFixed(0)} m from any nest: nothing yet`);
  const after = run(mi, 5, [], still);
  check(of(after, "sp").filter((e) => e.tg === "p0").length >= 2, `still past ${SPIDERS.idle} s: they come anyway (${of(after, "sp").length})`);
  // Ignored (left unhurt), they breed.
  const ev5 = run(mi, SPIDERS.breed + 2, [], still);
  check(of(ev5, "sp").length >= 1, `left unhurt ${SPIDERS.breed} s, more come (${of(ev5, "sp").length})`);
  check(smi.live.length <= SPIDERS.most && smi.live.filter((s) => s.tg === 0).length <= SPIDERS.perTarget, `never more than ${SPIDERS.perTarget} on one player`);
}

console.log("the egg sacs (row 16):");
{
  const mn = newMatch(21, true);
  const gn = mn.module<GunsModule>("guns")!;
  const sn = mn.module<SpidersModule>("spiders")!;
  run(mn, 0.2);
  sn.nestsOf(mn);
  const n = sn.nests[0];
  const pn = mn.get("p0")!;
  check(sn.nests.every((q) => Math.hypot(q.sx - q.x, q.sz - q.z) <= SPIDERS.sacOff + 0.01) && !n.open, "each sac beside its box, down until someone comes");
  // Open ground 7 m off the sac, on the far side from its box (the box would stop the shots), with a clear line.
  const ba = Math.atan2(n.sz - n.z, n.sx - n.x);
  let qx = n.sx + Math.cos(ba) * 7;
  let qz = n.sz + Math.sin(ba) * 7;
  for (const da of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) {
    const x = n.sx + Math.cos(ba + da) * 7;
    const z = n.sz + Math.sin(ba + da) * 7;
    const f = space.floorAt(x, z, n.sh + 1);
    const l = Math.hypot(n.sx - x, n.sz - z);
    if (f.deep || Math.abs(f.h - n.sh) > 0.4 || space.ray(x, f.h + 1, z, (n.sx - x) / l, 0, (n.sz - z) / l, l) < l - 0.6) continue;
    [qx, qz] = [x, z];
    break;
  }
  const keep = () => {
    put(mn, "p0", qx, qz);
    put(mn, "p1", YARD[0] + 40, YARD[1]);
    gn.hp[pn.index] = GUNS.hp;
  };
  const e1 = run(mn, 2, [], keep);
  const up = of(e1, "spnest").find((e) => e.n === n.index && e.on === 1);
  check(!!up && n.open && of(e1, "sp").length === SPIDERS.hatchN, `near: it rises and ${SPIDERS.hatchN} hatch at once`);
  // Keep the spiders off (they'd bite): they burrow if killed... simply clear them each step.
  const e2 = run(mn, SPIDERS.hatch, [], () => {
    keep();
    for (const s of [...sn.live]) s.hurtAt = mn.elapsed;
  });
  check(of(e2, "sp").filter((e) => e.tg === "p0").length >= SPIDERS.hatchN, `${SPIDERS.hatch} s on: ${SPIDERS.hatchN} more`);
  // Shoot the sac.
  const e3: MatchEvent[] = [];
  let shots = 0;
  while (!n.dead && shots < 60) {
    while (gn.nextAt[pn.index] > mn.elapsed + 1e-9) run(mn, DT, e3, keep);
    const o: [number, number, number] = [0, 0, 0];
    const ty = n.sh + SPIDERS.sacY;
    let ay = Math.atan2(-(n.sx - pn.x), -(n.sz - pn.z));
    for (let k = 0; k < 6; k++) {
      mn.setAim("p0", ay, 0, false, true, mn.aims[pn.index].reload, mn.aims[pn.index].swap);
      gn.muzzle(mn, pn, o);
      ay = Math.atan2(-(n.sx - o[0]), -(n.sz - o[2]));
    }
    mn.setAim("p0", ay, 0, false, true, mn.aims[pn.index].reload, mn.aims[pn.index].swap);
    gn.muzzle(mn, pn, o);
    const pitch = Math.asin(-(ty - o[1]) / Math.hypot(n.sx - o[0], ty - o[1], n.sz - o[2]));
    mn.setAim("p0", ay, pitch, true, true, mn.aims[pn.index].reload, mn.aims[pn.index].swap);
    run(mn, DT, e3, keep);
    mn.setAim("p0", ay, pitch, false, true, mn.aims[pn.index].reload, mn.aims[pn.index].swap);
    gn.mag[pn.index][gn.slot[pn.index]] = 12;
    shots++;
  }
  const burst = of(e3, "spnest").find((e) => e.n === n.index && e.on === 2);
  check(!!burst && burst.by === "p0" && n.dead && !n.open, `shot, it bursts (${shots} shots)`);
  // (Kept busy, and the spiders about kept from breeding: only the sac could bring more here.)
  let turn = 0;
  const e4 = run(mn, SPIDERS.hatch + 2, [], () => {
    keep();
    mn.setAim("p0", (turn += 0.05), 0, false, false, mn.aims[pn.index].reload, mn.aims[pn.index].swap);
    for (const q of sn.live) q.hurtAt = mn.elapsed;
  });
  check(!of(e4, "sp").some((e) => Math.hypot(e.x - n.sx, e.z - n.sz) < 3) && !of(e4, "spnest").some((e) => e.n === n.index), "and no more come from it, ever");
  // Another sac: up, then nobody near: it sinks away.
  const n2 = sn.nests[1];
  run(mn, 1, [], () => put(mn, "p0", n2.x + 3, n2.z));
  const was = n2.open;
  const e5 = run(mn, SPIDERS.stay + 2, [], () => put(mn, "p0", YARD[0], YARD[1] + 200));
  check(was && !n2.open && of(e5, "spnest").some((e) => e.n === n2.index && e.on === 0), `nobody near ${SPIDERS.stay} s: it sinks away`);
  // The phone: the same sacs up and down.
  const twin = newMatch(21, true);
  const tw = twin.module<SpidersModule>("spiders")!;
  run(twin, 0.2);
  tw.apply(twin, { type: "spnest", n: 1, on: 1, by: null });
  tw.apply(twin, { type: "spnest", n: 0, on: 2, by: "p0" });
  check(tw.nests[1].open && tw.nests[0].dead && tw.nests.every((q, i) => q.sx === sn.nests[i].sx && q.sz === sn.nests[i].sz), "the phone: the same sacs, up and burst as told");
}

console.log("the phone's copy:");
{
  const srv = newMatch(11, false, [false, false]);
  const ph = newMatch(11, false, [false, false], true);
  const ids = srv.contestants.map((c) => c.id);
  const sst = srv.module<SpidersModule>("spiders")!;
  const pst = ph.module<SpidersModule>("spiders")!;
  const sg = srv.module<GunsModule>("guns")!;
  let worst = 0;
  let compared = 0;
  for (let guard = 0; (srv.phase !== "play" || srv.elapsed < 70) && guard < 1e5; guard++) {
    put(srv, "p0", YARD[0], YARD[1]);
    put(srv, "p1", YARD[0] + 30, YARD[1] + 20);
    sg.hp[0] = sg.hp[1] = GUNS.hp;
    srv.step(DT);
    ph.elapsed = srv.elapsed;
    ph.phase = srv.phase;
    for (const e of srv.drain()) {
      const d = decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e, (id) => ids.indexOf(id)))), (i) => ids[i] ?? null);
      if (d) ph.applyRemote(d);
    }
    for (const s of sst.live) {
      const q = pst.list[s.index];
      if (!q) continue;
      const a = spiderAt(s, srv.elapsed, { x: 0, z: 0 });
      const b = spiderAt(q, srv.elapsed, { x: 0, z: 0 });
      worst = Math.max(worst, Math.hypot(a.x - b.x, a.z - b.z));
      compared++;
    }
  }
  check(compared > 100, `spiders compared step by step (${compared})`);
  check(worst < 0.02, `the phone sees each where the server has it (worst ${(worst * 100).toFixed(1)} cm)`);
  check(pst.live.length === sst.live.length, `the same ones up (${pst.live.length} / ${sst.live.length})`);
}

console.log("the swarm (Play Solo):");
{
  const s = settings(false);
  s.modules.guns = { ...(s.modules.guns ?? {}), swarm: true };
  const w = new Match({ seed: 9, world, settings: s, countdown: 0.1, contestants: [{ id: "p0", name: "P0", bot: false }] });
  const ws = w.module<SpidersModule>("spiders")!;
  const wg = w.module<GunsModule>("guns")!;
  check(ws.swarm, "the swarm is on when the room asks");
  const ev: MatchEvent[] = [];
  run(w, 14, ev, () => {
    put(w, "p0", YARD[0], YARD[1]);
    wg.hp[0] = GUNS.hp;
  });
  const waves = of(ev, "swarm").filter((e) => e.on === 0);
  check(waves.length === 1 && waves[0].wave === 1 && waves[0].n > 0, `wave 1 comes for the player (${waves[0]?.n ?? 0} spiders)`);
  // clear it: every spider on the player shot down at once
  for (const sp of [...ws.live]) if (sp.alive) ws.hurt(w, sp, 1e4, w.get("p0")!);
  const ev2: MatchEvent[] = [];
  run(w, 0.5, ev2, () => put(w, "p0", YARD[0], YARD[1]));
  const cleared = of(ev2, "swarm").filter((e) => e.on === 1);
  check(cleared.length === 1, "wave cleared: frenzy granted");
  check(w.effect(w.get("p0")!, "frenzy") > 0, "frenzy on");
  const plain = newMatch(9, false, [false]);
  check(!plain.module<SpidersModule>("spiders")!.swarm, "no swarm without it");
}

void p1;
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
