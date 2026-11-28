// Horde Dash (v6 max, 3.1: "a runner mode: run to a finish line ... three
// lanes, swipe to change lane, jump and slide, coins, power-ups (magnet,
// jetpack, shield), something chasing you, the finish line. Our own art,
// names and courses"). The rules, pure: no DOM, no three.js, the same run from
// the same seed on every phone (and in the tests).
//
//   the course   a dusk road out of the dead city to the Safe Gate (1 km, more
//                each level), three lanes. Every 14–22 m a row: a danfo bus
//                parked in a lane (go round it; run into its front and the horde
//                has you), a road barrier or cones (jump), a gantry with a sign
//                (slide under). Never all three lanes closed to a jump or a
//                slide. Owo coins in lines along the free lanes and in arcs over
//                what you jump; now and then a power-up
//   you          run faster and faster (9 → 15 m/s); left and right change
//                lane (a bus beside you bounces you back), up jumps (1.8 m),
//                down slides (or drops you out of a jump)
//   the horde    14 m behind; a stumble (a barrier, a gantry, a side swipe)
//                and it gains 7 m and you slow for a moment; it falls back
//                slowly while you run clean. Within 1.2 m: caught
//   power-ups    Owo Magnet (10 s: coins fly to you), Jet Pack (7 s, 6 m up
//                over everything, a line of coins in the sky), Shield (one hit
//                taken for you, 20 s)
//
// v8 (B9, v7 3.5, the owner: "no levels, XP but not rank, the toughest runner
// going, competitive", "obstacles that fight back"): endless. No gate: the road
// is built a stretch at a time ahead of you (extendCourse), harder the further
// you get, and the pace keeps climbing (to 21 m/s). The score is how far you got
// plus the Owo (×5). Two obstacles fight back, both worked out from how far you
// are, so the same seed runs the same on every phone:
//   swerve   a danfo parked in the next lane pulls out into yours as you close
//            in (its indicator blinks first): change lane again, or jump it
//   tyre     a tyre rolling down a lane at you (it comes on at half your pace
//            once you're 70 m off): jump it

import { Rng } from "../../core/rng";

export const DASH = {
  /** Lane centres' spacing (m): lanes at −w, 0, +w. */
  laneW: 2.6,
  speed0: 9,
  speedMax: 21,
  /** m/s gained each second. */
  accel: 0.07,
  gravity: 34,
  jumpV: 11.2,
  slideS: 0.75,
  /** Seconds a lane change takes. */
  laneT: 0.17,
  /** v8 (B9): no gate: how far ahead the road is built (and built again as you run). */
  ahead: 260,
  /** The horde: how far behind it starts (and falls back to), what a stumble gives it, how fast it drops back. */
  gap0: 14,
  stumbleGain: 7,
  recover: 0.5,
  caught: 1.2,
  stumbleS: 0.55,
  magnetS: 10,
  magnetR: 9,
  jetS: 7,
  jetH: 6,
  shieldS: 20,
  coinR: 1.0,
  /** Heights: what a jump clears (barrier, cones), where a gantry's sign starts (slide under it). */
  barrierH: 0.95,
  conesH: 0.75,
  gantryLow: 1.15,
  busH: 3.1,
  /** The runner's height standing and sliding. */
  standH: 1.8,
  slideH: 0.85,
} as const;

export type ObKind = "bus" | "barrier" | "cones" | "gantry" | "tyre";
export type PowKind = "magnet" | "jet" | "shield";

export interface Ob {
  kind: ObKind;
  lane: number;
  /** Where it starts along the road, and how long it is (m). */
  z: number;
  len: number;
  /** Knocked aside (a shield took it). */
  gone?: boolean;
  /** v8 (B9): a swerving danfo: the lane it pulls out of (it ends in `lane`). */
  from?: number;
}
export interface Coin {
  lane: number;
  z: number;
  y: number;
  taken: boolean;
}
export interface Pow {
  kind: PowKind;
  lane: number;
  z: number;
  taken: boolean;
}
export interface Course {
  seed: number;
  /** v8 (B9): how far the road is built so far (it grows: extendCourse). */
  length: number;
  obs: Ob[];
  coins: Coin[];
  pows: Pow[];
  /** v8 (B9): the builder's state: its random stream, the next row, the next power-up. */
  gen: { r: Rng; z: number; powAt: number };
}

const LEN: Record<ObKind, number> = { bus: 9, barrier: 0.5, cones: 0.6, gantry: 0.6, tyre: 0.8 };
/** v8 (B9): a swerving danfo pulls out over these metres as you close from SWERVE_AT to SWERVE_AT − SWERVE_LEN. */
export const SWERVE_AT = 34;
export const SWERVE_LEN = 12;
/** v8 (B9): a tyre starts rolling when you're this far off, at this share of your pace. */
const TYRE_AT = 70;
const TYRE_PACE = 0.5;

/** v8 (B9): a swerving danfo's lane now (fractional), from how far you are. */
export function swerveLane(o: Ob, dz: number): number {
  if (o.from === undefined) return o.lane;
  const u = Math.max(0, Math.min(1, (SWERVE_AT - (o.z - dz)) / SWERVE_LEN));
  return o.from + (o.lane - o.from) * u * u * (3 - 2 * u);
}

/** v8 (B9): a tyre's place along the road now, from how far you are (it rolls at you). */
export function tyreZ(o: Ob, dz: number): number {
  if (o.kind !== "tyre") return o.z;
  const start = o.z - TYRE_AT;
  return dz <= start ? o.z : o.z - (dz - start) * TYRE_PACE / (1 + TYRE_PACE);
}

/** v8 (B9): the road for a seed, built its first stretch (no levels: `level` is ignored, kept for old callers). */
export function buildCourse(seed: number, _level = 1): Course {
  const r = new Rng(seed ^ 0x0da5);
  const c: Course = { seed, length: 0, obs: [], coins: [], pows: [], gen: { r, z: 40, powAt: 140 + r.range(0, 80) } };
  extendCourse(c, DASH.ahead);
  return c;
}

/** v8 (B9): build the road on to `to` (the same rows for the same seed, however it's called). */
export function extendCourse(c: Course, to: number): void {
  const g = c.gen;
  const r = g.r;
  const obs: Ob[] = [];
  const coins: Coin[] = [];
  const pows: Pow[] = [];
  const line = (lane: number, from: number, n: number, gap = 2.4) => {
    for (let k = 0; k < n; k++) coins.push({ lane, z: from + k * gap, y: 0.9, taken: false });
  };
  while (g.z < to) {
    const z = g.z;
    // Harder the further you get: full by 3 km.
    const hard = Math.min(1, z / 3000);
    const pick = r.next();
    const lanes = [0, 1, 2];
    let step = 0;
    if (pick < 0.28) {
      // A bus (or two, side by side, later on): go round.
      const n = hard > 0.35 && r.next() < 0.5 ? 2 : 1;
      const shut = shuffle(lanes, r).slice(0, n);
      for (const l of shut) obs.push({ kind: "bus", lane: l, z, len: LEN.bus });
      const open = lanes.filter((l) => !shut.includes(l));
      line(open[r.int(0, open.length - 1)], z - 4, 6);
      step = LEN.bus;
    } else if (pick < 0.28 + 0.1 + hard * 0.1) {
      // v8 (B9): a danfo that swerves into the lane next to it, as you close in (one lane always stays open).
      const from = r.int(0, 2);
      const into = from === 1 ? (r.next() < 0.5 ? 0 : 2) : 1;
      obs.push({ kind: "bus", lane: into, from, z, len: LEN.bus });
      const open = lanes.filter((l) => l !== into && l !== from);
      line(open[0] ?? from, z - 4, 6);
      step = LEN.bus;
    } else if (pick < 0.5 + hard * 0.1) {
      // Barriers or cones across some lanes: jump (an arc of coins over one).
      const n = r.next() < 0.25 + hard * 0.5 ? 3 : r.int(1, 2);
      const shut = shuffle(lanes, r).slice(0, n);
      for (const l of shut) obs.push({ kind: r.next() < 0.6 ? "barrier" : "cones", lane: l, z, len: LEN.barrier });
      const arc = shut[0];
      for (let k = 0; k < 5; k++) coins.push({ lane: arc, z: z - 4 + k * 2, y: 0.9 + Math.sin((k / 4) * Math.PI) * 1.4, taken: false });
    } else if (pick < 0.6 + hard * 0.12) {
      // v8 (B9): tyres rolling at you down one or two lanes: jump them.
      const n = hard > 0.5 && r.next() < 0.45 ? 2 : 1;
      for (const l of shuffle(lanes, r).slice(0, n)) obs.push({ kind: "tyre", lane: l, z: z + 30, len: LEN.tyre });
    } else if (pick < 0.82) {
      // A gantry: slide under (across one lane, two, or the whole road).
      const n = r.next() < 0.3 + hard * 0.4 ? 3 : r.int(1, 2);
      const shut = shuffle(lanes, r).slice(0, n);
      for (const l of shut) obs.push({ kind: "gantry", lane: l, z, len: LEN.gantry });
      const free = lanes.filter((l) => !shut.includes(l));
      if (free.length) line(free[0], z - 3, 4);
    } else {
      // A breather: a long line of coins, maybe a lane change.
      const a = r.int(0, 2);
      line(a, z, 5);
      const b = Math.max(0, Math.min(2, a + (r.next() < 0.5 ? -1 : 1)));
      line(b, z + 14, 5);
      step = 10;
    }
    // A power-up in a lane this row left open.
    if (z >= g.powAt) {
      const busy = new Set([...c.obs, ...obs].filter((o) => Math.abs(o.z - z) < 12).flatMap((o) => (o.from !== undefined ? [o.lane, o.from] : [o.lane])));
      const free = lanes.filter((l) => !busy.has(l));
      if (free.length) pows.push({ kind: (["magnet", "jet", "shield"] as const)[r.int(0, 2)], lane: free[r.int(0, free.length - 1)], z: z + 6, taken: false });
      g.powAt = z + 200 + r.range(0, 120);
    }
    // Rows come closer together the further you get.
    g.z = z + step + 14 + r.range(0, 8) * (1 - hard * 0.5);
  }
  // Nothing on a coin, nothing on a power-up (a swerving danfo covers both its lanes).
  const all = [...c.obs, ...obs];
  const blocked = (lane: number, at: number, y: number) =>
    all.some((o) => (o.lane === lane || o.from === lane) && o.kind !== "tyre" && at > o.z - 1.2 && at < o.z + o.len + 1.2 && (o.kind === "bus" || (o.kind === "gantry" ? y > DASH.gantryLow - 0.2 : y < 0.6)));
  c.obs.push(...obs);
  c.coins.push(...coins.filter((k) => !blocked(k.lane, k.z, k.y)));
  c.pows.push(...pows.filter((p) => !blocked(p.lane, p.z, 0.9)));
  c.length = g.z;
}

function shuffle<T>(a: T[], r: Rng): T[] {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface DashInput {
  left: boolean;
  right: boolean;
  jump: boolean;
  slide: boolean;
}

export type DashEvent =
  | { type: "lane"; lane: number }
  | { type: "jump" }
  | { type: "slide" }
  | { type: "coin"; n: number }
  | { type: "pow"; kind: PowKind }
  | { type: "stumble"; kind: ObKind | "side" }
  | { type: "shield"; kind: ObKind }
  | { type: "land" }
  | { type: "caught"; how: "bus" | "horde" };

export interface Dash {
  t: number;
  z: number;
  x: number;
  lane: number;
  /** The lane it came from (a bounce goes back there). */
  from: number;
  laneT: number;
  y: number;
  vy: number;
  slideT: number;
  speed: number;
  stumbleT: number;
  gap: number;
  coins: number;
  magnetT: number;
  jetT: number;
  shieldT: number;
  /** v8 (B9): endless: only the horde (or a danfo's front) ends it. */
  done: null | "caught";
  events: DashEvent[];
}

export function newDash(): Dash {
  return { t: 0, z: 0, x: 0, lane: 1, from: 1, laneT: 1, y: 0, vy: 0, slideT: 0, speed: DASH.speed0, stumbleT: 0, gap: DASH.gap0, coins: 0, magnetT: 0, jetT: 0, shieldT: 0, done: null, events: [] };
}

export const laneX = (lane: number): number => (lane - 1) * DASH.laneW;

/** One step (dt ≤ 1/30 s). Inputs are edges (a swipe, a key press). */
export function stepDash(d: Dash, c: Course, dt: number, input: DashInput): void {
  if (d.done) return;
  d.t += dt;
  // Lanes.
  if (input.left && d.lane > 0) changeLane(d, d.lane - 1);
  if (input.right && d.lane < 2) changeLane(d, d.lane + 1);
  d.laneT = Math.min(1, d.laneT + dt / DASH.laneT);
  const u = d.laneT * d.laneT * (3 - 2 * d.laneT);
  d.x = laneX(d.from) + (laneX(d.lane) - laneX(d.from)) * u;
  // Jump and slide (a slide in the air drops you).
  const flying = d.jetT > 0;
  if (input.jump && !flying && d.y <= 0.001) {
    d.vy = DASH.jumpV;
    d.slideT = 0;
    d.events.push({ type: "jump" });
  }
  if (input.slide && !flying) {
    if (d.y > 0.001) d.vy = Math.min(d.vy, -DASH.jumpV * 1.2);
    d.slideT = DASH.slideS;
    d.events.push({ type: "slide" });
  }
  d.slideT = Math.max(0, d.slideT - dt);
  // The jet pack: up to its height, held there; then down.
  if (flying) {
    d.jetT -= dt;
    d.y += (DASH.jetH - d.y) * Math.min(1, dt * 4);
    d.vy = 0;
    if (d.jetT <= 0) d.jetT = 0;
  } else if (d.y > 0 || d.vy > 0) {
    d.vy -= DASH.gravity * dt;
    d.y += d.vy * dt;
    if (d.y <= 0) {
      d.y = 0;
      d.vy = 0;
      d.events.push({ type: "land" });
    }
  }
  // Pace: faster and faster; a stumble slows you for a moment.
  d.speed = Math.min(DASH.speedMax, d.speed + DASH.accel * dt);
  d.stumbleT = Math.max(0, d.stumbleT - dt);
  const pace = d.speed * (d.stumbleT > 0 ? 0.55 : 1);
  const z0 = d.z;
  d.z += pace * dt;
  // The horde: back off while you run clean.
  if (d.stumbleT <= 0) d.gap = Math.min(DASH.gap0, d.gap + DASH.recover * dt);
  d.magnetT = Math.max(0, d.magnetT - dt);
  d.shieldT = Math.max(0, d.shieldT - dt);
  // v8 (B9): the road built on ahead of you.
  if (c.length < d.z + DASH.ahead) extendCourse(c, d.z + DASH.ahead + 120);
  hits(d, c, z0);
  collect(d, c);
  if (!d.done && d.gap <= DASH.caught) {
    d.done = "caught";
    d.events.push({ type: "caught", how: "horde" });
  }
}

/** v8 (B9): the score: metres run and the Owo (×5). */
export function dashScore(d: Pick<Dash, "z" | "coins">): number {
  return Math.floor(d.z) + d.coins * 5;
}

function changeLane(d: Dash, to: number): void {
  d.from = laneOf(d.x);
  d.lane = to;
  d.laneT = 0;
  d.events.push({ type: "lane", lane: to });
}

const laneOf = (x: number): number => Math.max(0, Math.min(2, Math.round(x / DASH.laneW + 1)));

function stumble(d: Dash, kind: ObKind | "side"): void {
  // (A tyre rolling at you: a shield takes it too.)
  if (d.shieldT > 0 && kind !== "side") {
    d.shieldT = 0;
    d.events.push({ type: "shield", kind });
    return;
  }
  d.stumbleT = DASH.stumbleS;
  d.gap -= DASH.stumbleGain;
  d.events.push({ type: "stumble", kind });
}

/** What the body runs into between z0 and now. */
function hits(d: Dash, c: Course, z0: number): void {
  const tall = d.slideT > 0 ? DASH.slideH : DASH.standH;
  for (const o of c.obs) {
    if (o.gone) continue;
    // v8 (B9): a tyre rolls at you: where it is now (and where it was a step ago, so a fast pace can't step through).
    if (o.kind === "tyre") {
      const tz = tyreZ(o, d.z);
      if (tz > d.z + 0.6 || tz < z0 - 0.6 || Math.abs(d.x - laneX(o.lane)) > 1.0) continue;
      if (d.y >= DASH.jetH - 0.5 || d.y >= DASH.conesH - 0.05) continue;
      o.gone = true;
      stumble(d, "tyre");
      continue;
    }
    if (o.z > d.z + 0.4 || o.z + o.len < z0 - 0.4) continue;
    // v8 (B9): a swerving danfo is where it has pulled out to.
    const ox = (swerveLane(o, d.z) - 1) * DASH.laneW;
    const dx = Math.abs(d.x - ox);
    if (dx > 1.0) continue;
    // Above it on the jet pack: nothing touches you.
    if (d.y >= DASH.jetH - 0.5) continue;
    const front = z0 <= o.z + 0.2;
    if (o.kind === "bus") {
      if (d.y >= DASH.busH) continue;
      if (front && dx < 0.7) {
        // Into its front: a shield takes it (the bus is shoved aside), else the horde has you.
        if (d.shieldT > 0) {
          d.shieldT = 0;
          o.gone = true;
          d.events.push({ type: "shield", kind: "bus" });
          continue;
        }
        d.done = "caught";
        d.events.push({ type: "caught", how: "bus" });
        return;
      }
      // A danfo pulling across you from the side: it shoves you back where you were.
      if (o.from !== undefined && dx < 1.0 && !front) {
        stumble(d, "side");
        o.gone = true;
        continue;
      }
      // Along its side, half into the lane: bounced back where you came from.
      if (d.laneT < 1 && d.lane === o.lane) {
        const back = d.from;
        d.from = laneOf(d.x);
        d.lane = back;
        d.laneT = 0;
        stumble(d, "side");
      }
      continue;
    }
    if (!front || o.z + o.len < z0) continue;
    const clear = o.kind === "gantry" ? tall <= DASH.gantryLow + d.y && d.y < 0.2 : d.y >= (o.kind === "barrier" ? DASH.barrierH : DASH.conesH) - 0.05;
    if (clear) continue;
    o.gone = true;
    stumble(d, o.kind);
  }
}

/** Coins and power-ups within reach (a magnet's from far off). */
function collect(d: Dash, c: Course): void {
  const reach = d.magnetT > 0 ? DASH.magnetR : DASH.coinR;
  let n = 0;
  for (const k of c.coins) {
    if (k.taken || k.z < d.z - 1 || k.z > d.z + reach) continue;
    const dx = laneX(k.lane) - d.x;
    const dy = k.y - (d.y + 0.9);
    if (d.magnetT > 0 ? Math.hypot(dx, k.z - d.z) < reach : Math.abs(dx) < 1.1 && Math.abs(dy) < 1.1 && Math.abs(k.z - d.z) < reach) {
      k.taken = true;
      n++;
    }
  }
  if (n) {
    d.coins += n;
    d.events.push({ type: "coin", n });
  }
  for (const p of c.pows) {
    if (p.taken || Math.abs(p.z - d.z) > 1.2 || Math.abs(laneX(p.lane) - d.x) > 1.1 || d.y > 2.5) continue;
    p.taken = true;
    if (p.kind === "magnet") d.magnetT = DASH.magnetS;
    if (p.kind === "shield") d.shieldT = DASH.shieldS;
    if (p.kind === "jet") {
      d.jetT = DASH.jetS;
      d.slideT = 0;
      // A line of coins in the sky ahead, while it lasts.
      for (let k = 0; k < 24; k++) c.coins.push({ lane: d.lane, z: d.z + 12 + k * 3.2, y: DASH.jetH + 0.9, taken: false });
    }
    d.events.push({ type: "pow", kind: p.kind });
  }
}

/** CP for a dash (earned by playing, as always): v8 (B9): the distance (10 a km) and the Owo. */
export function dashCp(d: Pick<Dash, "z" | "coins">): { cp: number; parts: { label: string; cp: number }[] } {
  const parts: { label: string; cp: number }[] = [];
  const km = Math.min(60, Math.floor(d.z / 100));
  if (km) parts.push({ label: `${(d.z / 1000).toFixed(1)} km`, cp: km });
  const coins = Math.min(50, Math.floor(d.coins / 10));
  if (coins) parts.push({ label: `Owo ×${d.coins}`, cp: coins });
  return { cp: parts.reduce((a, p) => a + p.cp, 0), parts };
}

/** v8 (B9): the device XP a dash earns (the level's, never the rank's): 1 a 25 m, 1 a 5 Owo, at most 400. */
export function dashXp(d: Pick<Dash, "z" | "coins">): number {
  return Math.min(400, Math.floor(d.z / 25) + Math.floor(d.coins / 5));
}
