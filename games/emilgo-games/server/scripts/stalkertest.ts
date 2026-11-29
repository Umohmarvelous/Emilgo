// v9: the stalkers (game/modules/stalkers.ts), refereed headless on Naija World as the server runs them: they rise in
// front of a player (never a bot), in sight and with room; spit bolts that hurt; latch on and drain through armour;
// fall to gunfire (rewound along their path) and sometimes leave rounds; fade when their quarry runs, boards or goes
// down; and the phone's copy, from the server's events alone, sees each one where the server has it.
//
//   node server/build-tools.mjs && node server/dist/stalkertest.mjs

import { GUNS } from "../../src/config";
import { BUILTIN_MANIFEST } from "../../src/content/modes";
import type { Contestant } from "../../src/game/core/body";
import { Match, settingsOf, type MatchSettings } from "../../src/game/core/match";
import type { MatchEvent } from "../../src/game/core/module";
import { Space } from "../../src/game/core/space";
import type { GunsModule } from "../../src/game/modules/guns";
import { STALKERS, stalkerAt, type StalkersModule } from "../../src/game/modules/stalkers";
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
const bare = (): MatchSettings => {
  const s = settingsOf(def);
  delete s.modules.zone;
  delete s.modules.airfall;
  delete s.modules.vehicles;
  delete s.modules.treasure;
  s.time = 1200;
  return s;
};
function newMatch(seed: number, bots: boolean[] = [false, true], mirror = false): Match {
  return new Match({ seed, world, settings: bare(), countdown: 0.1, contestants: bots.map((bot, i) => ({ id: `p${i}`, name: `P${i}`, bot })), ...(mirror ? { mirror: true } : {}) });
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
/** A quiet, open, flat spot (the guns' yard). */
const YARD: [number, number] = [-168, -176];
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
/** Hold c still in the yard facing yaw (the camera's: forward is (−sin, −cos)), its health topped up. */
function hold(m: Match, c: Contestant, yaw: number, x = YARD[0], z = YARD[1]): () => void {
  const g = m.module<GunsModule>("guns")!;
  return () => {
    put(m, c.id, x, z);
    m.setAim(c.id, yaw, 0, false, false, m.aims[c.index].reload, m.aims[c.index].swap);
    g.hp[c.index] = GUNS.hp;
  };
}
const of = <T extends MatchEvent["type"]>(ev: MatchEvent[], type: T) => ev.filter((e) => e.type === type) as Extract<MatchEvent, { type: T }>[];

console.log("they rise in front of a player, never a bot:");
const m = newMatch(3);
const st = m.module<StalkersModule>("stalkers")!;
const g = m.module<GunsModule>("guns")!;
check(!!st, "every match with guns has the stalkers");
const p0 = m.get("p0")!;
const yaw = 0.6;
const keep = hold(m, p0, yaw);
const botKeep = () => put(m, "p1", YARD[0] + 60, YARD[1] + 40);
const ev = run(m, STALKERS.first + STALKERS.firstJitter + 1, [], () => {
  keep();
  botKeep();
});
const rose = of(ev, "stk");
check(rose.length >= 1, `a wave rose by ${STALKERS.first + STALKERS.firstJitter} s of play (${rose.length})`);
check(rose.every((e) => e.tg === "p0"), "only the player is hunted (the bot never)");
const first = rose[0];
check(first ? first.at >= STALKERS.first && first.at <= STALKERS.first + STALKERS.firstJitter : false, `the first wave between ${STALKERS.first} and ${STALKERS.first + STALKERS.firstJitter} s (${first?.at.toFixed(1)})`);
if (first) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const dx = first.x - p0.x;
  const dz = first.z - p0.z;
  const d = Math.hypot(dx, dz);
  check(d >= 4 && d <= 11 && (dx * fx + dz * fz) / d > 0.6, `in front of them, ${d.toFixed(1)} m ahead (cos ${((dx * fx + dz * fz) / d).toFixed(2)})`);
  check(!space.floorAt(first.x, first.z, first.h + 0.5).deep, "on dry ground");
}

console.log("bolts and the drain:");
{
  const before = of(ev, "stkfire").length;
  g.armour[p0.index] = 50;
  let hpMin: number = GUNS.hp;
  const ev2 = run(m, STALKERS.latch + 3, [], () => {
    put(m, "p0", YARD[0], YARD[1]);
    m.setAim("p0", yaw, 0, false, false, m.aims[p0.index].reload, m.aims[p0.index].swap);
    botKeep();
    hpMin = Math.min(hpMin, g.hp[p0.index]);
  });
  const fires = of(ev, "stkfire").length - before + of(ev2, "stkfire").length;
  check(fires >= 2, `it spits bolts at them (${fires})`);
  const hurt = of(ev2, "dmg").filter((e) => e.tg === "p0" && e.by === null && Math.abs(e.amt - STALKERS.dmg) < 0.01);
  const landed = of(ev2, "stkfire").filter((e) => e.hit && e.tg === "p0").length;
  check(landed >= 1 && landed === hurt.length, `each bolt that lands hurts ${STALKERS.dmg} (${landed} landed, ${hurt.length} hurts)`);
  const latch = [...of(ev, "stklatch"), ...of(ev2, "stklatch")][0];
  const was = latch ? st.list[latch.s] : null;
  check(!!was && was.tg === p0.index, `latched on after ${STALKERS.latch} s alive`);
  const drains = of(ev2, "stkdrain").filter((e) => e.tg === "p0");
  check(drains.length >= 3, `drains in ticks (${drains.length})`);
  const steps = drains.slice(1).map((e, i) => drains[i].hp - e.hp);
  check(steps.some((s) => s > 0.5 && s < 1.6), `health falls a little each tick (${steps.slice(0, 4).map((s) => s.toFixed(2)).join(", ")})`);
  check(hpMin < GUNS.hp, `their health dropped (${hpMin.toFixed(1)})`);
}

console.log("shot down:");
{
  const live = st.live.filter((s) => s.tg === p0.index);
  check(live.length >= 1, `one is up to shoot (${live.length})`);
  const s = live[0];
  const ev3: MatchEvent[] = [];
  let shots = 0;
  // Aim at where it is (its path is the clock's) and fire until it falls.
  while (s.alive && shots < 60) {
    const stay = () => {
      put(m, "p0", YARD[0], YARD[1]);
      g.hp[p0.index] = GUNS.hp;
    };
    while (g.nextAt[p0.index] > m.elapsed + 1e-9) run(m, DT, ev3, stay);
    const p = stalkerAt(s, m.elapsed, { x: 0, y: 0, z: 0 });
    const o: [number, number, number] = [0, 0, 0];
    let ay = Math.atan2(-(p.x - p0.x), -(p.z - p0.z));
    for (let k = 0; k < 6; k++) {
      m.setAim("p0", ay, 0, false, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
      g.muzzle(m, p0, o);
      ay = Math.atan2(-(p.x - o[0]), -(p.z - o[2]));
    }
    m.setAim("p0", ay, 0, false, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
    g.muzzle(m, p0, o);
    const pitch = Math.asin(-(p.y - o[1]) / Math.hypot(p.x - o[0], p.y - o[1], p.z - o[2]));
    m.setAim("p0", ay, pitch, true, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
    run(m, DT, ev3, stay);
    m.setAim("p0", ay, pitch, false, true, m.aims[p0.index].reload, m.aims[p0.index].swap);
    g.mag[p0.index][g.slot[p0.index]] = 12;
    shots++;
  }
  const hits = of(ev3, "fire").filter((e) => e.id === "p0" && e.hit === 10).length;
  check(hits >= 1, `rounds land on it (${hits} of ${shots} shots)`);
  const died = of(ev3, "stkdie").find((e) => e.s === s.index);
  check(!!died && died.by === "p0", `it falls to their gun (${shots} shots)`);
  check(!st.live.includes(s), "and is gone from the live list");
}

console.log("it lets go:");
{
  // Wait for the next one on them, then run far: every one on them fades.
  run(m, 120, [], () => {
    if (!st.live.some((s) => s.tg === p0.index)) hold(m, p0, yaw)();
  });
  check(st.live.some((s) => s.tg === p0.index), "the next wave is up");
  const ev4 = run(m, 1, [], () => put(m, "p0", YARD[0] + 90, YARD[1]));
  check(of(ev4, "stkgone").length >= 1 && st.live.every((s) => s.tg !== p0.index), `run ${STALKERS.leash} m off and they fade (${of(ev4, "stkgone").length})`);
  // Back in the open: a new wave rises in front of them before long; then they go down: every one on them fades.
  const ev5: MatchEvent[] = [];
  run(m, 16, ev5, () => {
    if (!st.live.some((s) => s.tg === p0.index)) hold(m, p0, yaw)();
  });
  check(of(ev5, "stk").length >= 1, `a new wave rises in front of them within 16 s (${of(ev5, "stk").length})`);
  if (st.live.some((s) => s.tg === p0.index)) {
    m.eliminate(p0, "shot");
    const ev6 = m.drain();
    check(st.live.every((s) => s.tg !== p0.index) && of(ev6, "stkgone").length >= 1, "their quarry down: they fade at once");
  }
}

console.log("the phone's copy:");
{
  const srv = newMatch(11, [false, false]);
  const ph = newMatch(11, [false, false], true);
  const ids = srv.contestants.map((c) => c.id);
  const sst = srv.module<StalkersModule>("stalkers")!;
  const pst = ph.module<StalkersModule>("stalkers")!;
  let worst = 0;
  let compared = 0;
  const pg = ph.module<GunsModule>("guns")!;
  const sg = srv.module<GunsModule>("guns")!;
  let hpOff = 0;
  for (let guard = 0; (srv.phase !== "play" || srv.elapsed < 100) && guard < 1e5; guard++) {
    put(srv, "p0", YARD[0], YARD[1]);
    put(srv, "p1", YARD[0] + 30, YARD[1] + 20);
    srv.setAim("p0", yaw, 0, false, false, 0, 0);
    srv.setAim("p1", -yaw, 0, false, false, 0, 0);
    srv.step(DT);
    // The phone: the same clock, the server's events through the wire.
    ph.elapsed = srv.elapsed;
    ph.phase = srv.phase;
    for (const e of srv.drain()) {
      const d = decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e, (id) => ids.indexOf(id)))), (i) => ids[i] ?? null);
      if (d) ph.applyRemote(d);
    }
    for (const s of sst.live) {
      const q = pst.list[s.index];
      if (!q) continue;
      const a = stalkerAt(s, srv.elapsed, { x: 0, y: 0, z: 0 });
      const b = stalkerAt(q, srv.elapsed, { x: 0, y: 0, z: 0 });
      worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      compared++;
    }
    for (const c of srv.contestants) if (pst.live.some((q) => q.latched && q.tg === c.index)) hpOff = Math.max(hpOff, Math.abs(sg.hp[c.index] - pg.hp[c.index]));
  }
  check(compared > 100, `stalkers compared step by step (${compared})`);
  check(worst < 0.02, `the phone sees each where the server has it (worst ${(worst * 100).toFixed(1)} cm)`);
  check(pst.live.length === sst.live.length, `the same ones up (${pst.live.length} / ${sst.live.length})`);
  check(hpOff < 1, `drained health the same on the phone (worst ${hpOff.toFixed(2)} off)`);
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
