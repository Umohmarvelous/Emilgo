// Horde Dash's rules (v6 max, 3.1; endless since v8 B9), offline: the road
// always leaves a way through (an autopilot runs kilometres of it on many
// seeds), the moves do what they say, the horde catches the careless, tyres
// and swerving danfos do what they should, the power-ups work, the pay adds up.
//
//   npx tsx server/scripts/dashtest.ts

import { Rng } from "../../src/core/rng";
import { buildCourse, DASH, dashCp, dashScore, dashXp, laneX, newDash, stepDash, swerveLane, tyreZ, type Coin, type Course, type Dash, type DashInput, type Ob, type Pow } from "../../src/game/runner/dash";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}
const DT = 1 / 60;
const none: DashInput = { left: false, right: false, jump: false, slide: false };
/** A hand-built stretch of road that never grows. */
const road = (obs: Ob[], coins: Coin[] = [], pows: Pow[] = [], length = 500): Course => ({ seed: 0, length, obs, coins, pows, gen: { r: new Rng(1), z: 1e9, powAt: 1e9 } });

/** A careful runner: looks 10 m ahead, goes round buses, jumps barriers, slides under gantries. */
function autopilot(d: Dash, c: Course): DashInput {
  const inp = { ...none };
  // A swerving danfo counts in both its lanes; a tyre where it has rolled to.
  const inLane = (o: Ob, lane: number) => o.lane === lane || (o.from !== undefined && o.from === lane);
  const zOf = (o: Ob) => tyreZ(o, d.z);
  const ahead = (lane: number, from: number, to: number) => c.obs.filter((o) => !o.gone && inLane(o, lane) && zOf(o) + o.len > d.z + from && zOf(o) < d.z + to);
  const mine = ahead(d.lane, -0.5, 16);
  const bus = mine.find((o) => o.kind === "bus" && Math.round(swerveLane(o, d.z)) === d.lane) ?? mine.find((o) => o.kind === "bus" && o.lane === d.lane);
  if (bus && d.laneT >= 1) {
    // The nearest lane with no bus coming (two lanes over if need be: one change at a time).
    const free = [0, 1, 2].filter((l) => l !== d.lane && !ahead(l, -10, 18).some((o) => o.kind === "bus")).sort((a, b) => Math.abs(a - d.lane) - Math.abs(b - d.lane));
    if (free.length) (free[0] < d.lane ? (inp.left = true) : (inp.right = true));
  }
  const near = mine.find((o) => o.kind !== "bus" && o.lane === d.lane && zOf(o) - d.z < d.speed * (o.kind === "tyre" ? 0.3 : 0.2) + 0.6 && zOf(o) - d.z > 0);
  if (near?.kind === "gantry" && d.slideT <= 0.05) inp.slide = true;
  if ((near?.kind === "barrier" || near?.kind === "cones" || near?.kind === "tyre") && d.y <= 0.001) inp.jump = true;
  return inp;
}

console.log("the road:");
{
  const KM = 2000;
  let far = 0;
  let worst = Infinity;
  let shut = false;
  for (let s = 1; s <= 40; s++) {
    const c = buildCourse(s * 7919);
    const d = newDash();
    for (let k = 0; k < 60 * 400 && !d.done && d.z < KM; k++) stepDash(d, c, DT, autopilot(d, c));
    // Every row leaves a way through: never a bus (or a danfo's two lanes) over all three at once.
    for (const o of c.obs) {
      if (o.kind !== "bus") continue;
      const lanes = new Set(c.obs.filter((p) => p.kind === "bus" && Math.abs(p.z - o.z) < 1).flatMap((p) => (p.from !== undefined ? [p.lane, p.from] : [p.lane])));
      if (lanes.size >= 3) shut = true;
    }
    if (d.z >= KM) far++;
    worst = Math.min(worst, d.z);
  }
  check(!shut, "no row closes all three lanes with buses");
  check(far >= 34, `a careful runner gets ${KM / 1000} km on ${far} of 40 roads (the shortest ${worst.toFixed(0)} m)`);
  const c = buildCourse(1234);
  check(c.length >= DASH.ahead && c.coins.length > 30 && c.obs.length > 8, `the first stretch: ${c.length.toFixed(0)} m, ${c.coins.length} Owo, ${c.obs.length} obstacles`);
  check(JSON.stringify(buildCourse(1234)) === JSON.stringify(c), "the same seed, the same road");
  const d = newDash();
  for (let k = 0; k < 60 * 60 && !d.done; k++) stepDash(d, c, DT, autopilot(d, c));
  check(c.length >= d.z + DASH.ahead, `the road builds on ahead (${c.length.toFixed(0)} m built at ${d.z.toFixed(0)} m)`);
  check(c.obs.some((o) => o.kind === "tyre") && c.obs.some((o) => o.from !== undefined) && c.pows.length >= 1, "tyres, swerving danfos and power-ups on it");
}

console.log("\nmoves:");
{
  const c = road([]);
  const d = newDash();
  stepDash(d, c, DT, { ...none, left: true });
  for (let k = 0; k < 20; k++) stepDash(d, c, DT, none);
  check(d.lane === 0 && Math.abs(d.x - laneX(0)) < 1e-6, "left: one lane over, in a fifth of a second");
  stepDash(d, c, DT, { ...none, jump: true });
  let top = 0;
  for (let k = 0; k < 60 && (d.y > 0 || k < 2); k++) {
    stepDash(d, c, DT, none);
    top = Math.max(top, d.y);
  }
  check(top > 1.7 && top < 2.0 && d.y === 0, `a jump: ${top.toFixed(2)} m up and down again`);
  stepDash(d, c, DT, { ...none, slide: true });
  check(d.slideT > 0, "down: a slide");
  const s0 = d.speed;
  for (let k = 0; k < 600; k++) stepDash(d, c, DT, none);
  check(d.speed > s0 && d.speed <= DASH.speedMax, `faster and faster (${s0.toFixed(1)} → ${d.speed.toFixed(1)} m/s)`);
}

console.log("\nthe horde and the obstacles:");
{
  const bus = road([{ kind: "bus", lane: 1, z: 20, len: 9 }]);
  const d = newDash();
  for (let k = 0; k < 600 && !d.done; k++) stepDash(d, bus, DT, none);
  check(d.done === "caught" && d.events.some((e) => e.type === "caught" && e.how === "bus"), "into a bus's front: the horde has you");
  const bars = road([20, 60, 100].map((z) => ({ kind: "barrier" as const, lane: 1, z, len: 0.5 })));
  const e = newDash();
  for (let k = 0; k < 60 * 30 && !e.done; k++) stepDash(e, bars, DT, none);
  check(e.done === "caught" && e.events.filter((x) => x.type === "stumble").length >= 2, `stumbling over barriers: the horde catches up (${e.events.filter((x) => x.type === "stumble").length} stumbles)`);
  const g = road([{ kind: "gantry", lane: 1, z: 20, len: 0.6 }]);
  const f = newDash();
  for (let k = 0; k < 60 * 6 && !f.done; k++) stepDash(f, g, DT, { ...none, slide: f.z > 15 && f.z < 15.3 });
  check(!f.events.some((x) => x.type === "stumble") && !f.done && f.z > 30, "under a gantry on a slide: clean, and on");
  const side = road([{ kind: "bus", lane: 0, z: 10, len: 30 }]);
  const s = newDash();
  for (let k = 0; k < 60; k++) stepDash(s, side, DT, none);
  stepDash(s, side, DT, { ...none, left: true });
  for (let k = 0; k < 30; k++) stepDash(s, side, DT, none);
  check(s.lane === 1 && s.events.some((x) => x.type === "stumble" && x.kind === "side"), "into a bus's side: bounced back, a stumble");
  // v8 (B9): a tyre rolls at you: stand still and it hits; jump it and it's gone under you.
  const ty = road([{ kind: "tyre", lane: 1, z: 80, len: 0.8 }]);
  const t1 = newDash();
  let met = 0;
  for (let k = 0; k < 60 * 10 && !t1.events.some((x) => x.type === "stumble"); k++) {
    stepDash(t1, ty, DT, none);
    met = t1.z;
  }
  check(t1.events.some((x) => x.type === "stumble" && x.kind === "tyre") && met < 80 - 2, `a tyre rolls down at you: met at ${met.toFixed(0)} m, short of where it lay (80 m)`);
  const ty2 = road([{ kind: "tyre", lane: 1, z: 80, len: 0.8 }]);
  const t2 = newDash();
  for (let k = 0; k < 60 * 10; k++) stepDash(t2, ty2, DT, { ...none, jump: tyreZ(ty2.obs[0], t2.z) - t2.z < t2.speed * 0.3 + 0.6 && t2.y <= 0.001 });
  check(!t2.events.some((x) => x.type === "stumble"), "jumped: the tyre rolls on under you");
  // v8 (B9): a danfo pulls out of lane 0 into yours as you close: stay and it's a crash; move over and you're past.
  const sw = road([{ kind: "bus", lane: 1, from: 0, z: 60, len: 9 }]);
  check(swerveLane(sw.obs[0], 0) === 0 && swerveLane(sw.obs[0], 60) === 1, "a swerving danfo: in its own lane far off, in yours up close");
  const w1 = newDash();
  for (let k = 0; k < 60 * 10 && !w1.done; k++) stepDash(w1, sw, DT, none);
  check(w1.done === "caught", "stay in its way: the horde has you");
  const sw2 = road([{ kind: "bus", lane: 1, from: 0, z: 60, len: 9 }]);
  const w2 = newDash();
  for (let k = 0; k < 60 * 10 && !w2.done; k++) stepDash(w2, sw2, DT, { ...none, right: w2.z > 30 && w2.lane === 1 });
  check(!w2.done && w2.z > 70, "move over: past it");
}

console.log("\npower-ups:");
{
  const c = road([{ kind: "bus", lane: 1, z: 30, len: 9 }], [], [{ kind: "shield", lane: 1, z: 10, taken: false }]);
  const d = newDash();
  for (let k = 0; k < 60 * 8 && !d.done; k++) stepDash(d, c, DT, none);
  check(!d.done && d.z > 50 && d.events.some((e) => e.type === "shield" && e.kind === "bus"), "a shield shoves a bus aside (once)");
  const j = road([{ kind: "bus", lane: 1, z: 40, len: 9 }, { kind: "gantry", lane: 1, z: 60, len: 0.6 }], [], [{ kind: "jet", lane: 1, z: 10, taken: false }]);
  const e = newDash();
  let high = 0;
  for (let k = 0; k < 60 * 8 && !e.done; k++) {
    stepDash(e, j, DT, none);
    high = Math.max(high, e.y);
  }
  const sky = j.coins.filter((k) => k.y > 5 && k.taken).length;
  check(!e.done && e.z > 70 && high > DASH.jetH - 0.3 && sky > 10, `the jet pack: ${high.toFixed(1)} m up, over the bus and the gantry, ${sky} sky coins`);
  const m = road([], [0, 2].map((lane) => ({ lane, z: 40, y: 0.9, taken: false })), [{ kind: "magnet", lane: 1, z: 10, taken: false }]);
  const g = newDash();
  for (let k = 0; k < 60 * 6; k++) stepDash(g, m, DT, none);
  check(g.coins === 2, "the magnet pulls in the coins in the other lanes");
}

console.log("\nscore, CP and XP:");
{
  check(dashScore({ z: 1234.7, coins: 40 }) === 1234 + 200, "the score: the metres, and 5 an Owo");
  const p = dashCp({ z: 2300, coins: 230 });
  check(p.cp === 23 + 23, `2.3 km 23, 230 Owo 23: ${p.cp} CP`);
  check(dashCp({ z: 60, coins: 5 }).cp === 0, "caught early with nothing: nothing");
  check(dashCp({ z: 1e6, coins: 1e5 }).cp === 60 + 50, "capped (60 for distance, 50 for Owo)");
  check(dashXp({ z: 500, coins: 50 }) === 20 + 10 && dashXp({ z: 1e6, coins: 0 }) === 400, "XP: 1 a 25 m, 1 a 5 Owo, at most 400");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
