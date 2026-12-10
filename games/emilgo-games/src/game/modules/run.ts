// 8 Dec 2026 (C14, the owner): Play Solo's own game, the terminal run.
//
//   "players run to the machine but in order to reach the machine they have to run pass all the creatures (the
//   mannequin) ... glyph arrow directing the player where to go ... the game gets intense when they are getting very
//   close to the terminal, so land players very far from the terminal ... when they kill the mannequin creatures they
//   will not bring no reward ... 5 new items that when the players pick it changes their bullets ... there's no
//   handgun in this match, players can pick and drop any gun. on reaching the uploading terminal in this match it
//   grants you the win for that match." Multiplayer keeps its own rules.
//
//   the terminal  on open level ground near the middle of the world (the same choice as Treasure Hunt's machine)
//   the start     RUN.from m away, on the straightest open line to it found (most of the way on walkable ground)
//   gates         every RUN.gap m along the line, swerving off it: each wakes as you come within RUN.wake m and sends
//                 its mannequins (spiders.ts kind "mann") at you; more of them, and faster, the nearer the terminal.
//                 The last gate stands at the terminal itself. A gate you've passed is your checkpoint: killed, you
//                 come back there (Match.respawn asks respawnSpot)
//   the end       the last RUN.hot of the way: an ambush round you every RUN.ambush s on top of the gates
//   rounds        RUN.orbs glowing orbs along the way, walked through to take: ROUNDS[k] on your gun for RUN.roundsFor s
//                 (guns.ts fire: Voodoo Stream, Fan Fire, Piercer, Blaze, Storm Chain)
//   guns          primaries laid along the way (no pistols: guns.ts `run`), ammo and plates at the gates
//   the win       within RUN.reach m of the terminal: the run's time goes out (event "run" done) and the match is won
//
// Local only (Play Solo is refereed on the phone); seeded like every module.

import type { Contestant } from "../core/body";
import type { Match } from "../core/match";
import type { MatchEvent, RuleModule } from "../core/module";
import type { Rng } from "../../core/rng";
import { GUN_KINDS } from "../../config";
import { nearOpen } from "./flags";
import type { ItemsModule } from "./items";
import type { GunsModule } from "./guns";
import type { SpidersModule } from "./spiders";

export const RUN = {
  /** The start: this far from the terminal, in a straight line (m); never nearer than `fromMin`. */
  from: 430,
  fromMin: 260,
  /** Gates: one every `gap` m along the way (the first `firstAt` m out), up to `side` m off the line. */
  gap: 40,
  firstAt: 55,
  side: 12,
  /** A gate wakes when you come within this (m). */
  wake: 38,
  /** Its mannequins: `first` at the first gate … `last` at the terminal; their pace × 1 … `fast`. */
  first: 4,
  last: 12,
  fast: 1.5,
  /** The last `hot` share of the way: an ambush every `ambush` s, `ambushN` of them `ambushR` m round you. */
  hot: 0.3,
  ambush: 7,
  ambushN: 2,
  ambushR: 17,
  /** F26 (9 Dec 2026, the owner: "they should be everywhere"): all the way, `roamN` more every `roam` s, `roamR` m round you. */
  /** F4: Strength Boosters laid along the way. */
  surges: 4,
  roam: 6,
  roamN: 2,
  roamR: 28,
  /** Within this of the terminal: the run is won (m). */
  reach: 4.5,
  /** Orbs of rounds along the way, each this long on the gun (s). */
  orbs: 11,
  roundsFor: 18,
  /** Walked through within this (m). */
  orbReach: 1.7,
  /** Guns laid along the way. */
  guns: 9,
  /**
   * 10 Dec 2026 (the owner: "let us introduce timer to make it a little hard for the player to reach"): the run's
   * clock: `limitBase` s plus a second for every `limitPerS` m of the way (~2:15 for the usual 430 m), and
   * `bonus` s more at each checkpoint. Out of time: the run is lost.
   */
  limitBase: 35,
  limitPerS: 4.4,
  bonus: 12,
  /**
   * 10 Dec 2026 (the owner: "when my operator has reach the uploading terminal pull up a cool cinematic gameplay that
   * he remains in the circle of the terminal while every mannequin stays outside the circle ... he does shoot enemies,
   * he does the alert pose"): reached, the upload takes `hold` s: you're held in the terminal's circle, the
   * mannequins (`holdN` more come) can't cross its edge, and you hold them off; then the win.
   */
  hold: 6,
  holdN: 9,
  /** Par: the time for the third star (s), and for the second. */
  par: [95, 120],
} as const;

/** The rounds, by `rounds` effect value − 1 (guns.ts fire). */
export const ROUNDS = [
  { id: "voodoo", name: "Voodoo Stream", what: "A hose of rounds that never empties", color: 0xb35cff },
  { id: "fan", name: "Fan Fire", what: "Five rounds fanned across your aim", color: 0xffa630 },
  { id: "pierce", name: "Piercer", what: "Goes on through up to three more", color: 0x4fe3ff },
  { id: "blaze", name: "Blaze Rounds", what: "Bursts in fire where it lands", color: 0xff5230 },
  { id: "chain", name: "Storm Chain", what: "Leaps to the two nearest", color: 0xa4ff5e },
] as const;

export interface RunGate {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly h: number;
  /** Along the way, 0 (the start) … 1 (the terminal). */
  readonly at: number;
  woke: boolean;
}

export interface RunOrb {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly h: number;
  /** ROUNDS index. */
  readonly kind: number;
  taken: boolean;
}

export class RunModule implements RuleModule {
  readonly id = "run" as const;
  terminal = { x: 0, z: 0, h: 0 };
  start = { x: 0, z: 0, h: 0 };
  /** The straight way's length (m). */
  span = 1;
  readonly gates: RunGate[] = [];
  readonly orbs: RunOrb[] = [];
  /** Per body: the checkpoint gate (−1: the start), times killed, the best share of the way. */
  check: number[] = [];
  deaths: number[] = [];
  best: number[] = [];
  /** Reached the terminal at (seconds of play), or −1. */
  doneAt = -1;
  private ambushAt: number[] = [];
  private rng!: Rng;

  /** How far along the way (x, z) is, 0 … 1 (by its distance to the terminal). */
  along(x: number, z: number): number {
    return Math.max(0, Math.min(1, 1 - Math.hypot(x - this.terminal.x, z - this.terminal.z) / this.span));
  }

  /** The way's heat at c: 0 far, 1 at the terminal (the last `hot` share rises fastest). */
  heat(c: Contestant): number {
    const a = this.along(c.x, c.z);
    return a < 1 - RUN.hot ? a * 0.5 : 0.5 + ((a - (1 - RUN.hot)) / RUN.hot) * 0.5;
  }

  /** Metres to the terminal. */
  left(c: Contestant): number {
    return Math.hypot(c.x - this.terminal.x, c.z - this.terminal.z);
  }

  private spot(m: Match): { x: number; z: number; h: number } {
    const b = m.world.space.bounds;
    const half = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2;
    const rng = m.rng("run.terminal");
    const reach = m.reach;
    for (let t = 0; t < 400; t++) {
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(half * 0.05, half * 0.3);
      const cell = nearOpen(m, (b.x0 + b.x1) / 2 + Math.cos(a) * d, (b.z0 + b.z1) / 2 + Math.sin(a) * d, 3);
      if (cell < 0) continue;
      const [x, z] = reach.centre(cell);
      if (m.world.space.near(x, z, 6).length) continue;
      const h0 = reach.h[cell];
      let level = true;
      for (const [ox, oz] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) {
        const c2 = reach.cell(x + ox, z + oz);
        if (c2 < 0 || !reach.ground[c2] || Math.abs(reach.h[c2] - h0) > 1.5) level = false;
      }
      if (level) return { x, z, h: h0 };
    }
    const cell = reach.open[0];
    const [x, z] = reach.centre(cell);
    return { x, z, h: reach.h[cell] };
  }

  /** The start: the most walkable straight line in towards the terminal, as far out as the world allows. */
  private startSpot(m: Match): { x: number; z: number; h: number } {
    const T = this.terminal;
    const b = m.world.space.bounds;
    const reach = m.reach;
    const rng = m.rng("run.start");
    const a0 = rng.range(0, Math.PI * 2);
    let best: { x: number; z: number; h: number; score: number } | null = null;
    for (let k = 0; k < 36; k++) {
      const a = a0 + (k / 36) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      for (let d = RUN.from; d >= RUN.fromMin; d -= 30) {
        const x0 = T.x + dx * d;
        const z0 = T.z + dz * d;
        if (x0 < b.x0 + 25 || x0 > b.x1 - 25 || z0 < b.z0 + 25 || z0 > b.z1 - 25) continue;
        const cell = nearOpen(m, x0, z0, 4);
        if (cell < 0) continue;
        // Walkable along the way (a sample every 10 m).
        let ok = 0;
        let n = 0;
        for (let s = 10; s < d; s += 10) {
          n++;
          const c = reach.cell(T.x + dx * s, T.z + dz * s);
          if (c >= 0 && reach.ground[c]) ok++;
        }
        const share = n ? ok / n : 0;
        const score = share * 2 + d / RUN.from;
        if (share >= 0.6 && (!best || score > best.score)) {
          const [x, z] = reach.centre(cell);
          best = { x, z, h: reach.h[cell], score };
        }
        break;
      }
    }
    if (best) return best;
    const cell = nearOpen(m, T.x + RUN.fromMin, T.z, 8);
    const [x, z] = cell >= 0 ? reach.centre(cell) : [T.x + 30, T.z];
    return { x, z, h: cell >= 0 ? reach.h[cell] : T.h };
  }

  init(m: Match): void {
    this.rng = m.rng("run");
    const n = m.contestants.length;
    this.check = new Array(n).fill(-1);
    this.deaths = new Array(n).fill(0);
    this.best = new Array(n).fill(0);
    this.ambushAt = new Array(n).fill(0);
    this.terminal = this.spot(m);
    this.start = this.startSpot(m);
    const T = this.terminal;
    const S = this.start;
    this.span = Math.max(1, Math.hypot(S.x - T.x, S.z - T.z));
    m.settings.time = Math.round(RUN.limitBase + this.span / RUN.limitPerS);
    const ux = (T.x - S.x) / this.span;
    const uz = (T.z - S.z) / this.span;
    const reach = m.reach;
    const onGround = (x: number, z: number): { x: number; z: number; h: number } | null => {
      const cell = nearOpen(m, x, z, 5);
      if (cell < 0) return null;
      const [cx, cz] = reach.centre(cell);
      return { x: cx, z: cz, h: reach.h[cell] };
    };
    // The gates, then the last at the terminal.
    for (let s = RUN.firstAt; s < this.span - 25; s += RUN.gap) {
      const side = (this.rng.next() - 0.5) * 2 * RUN.side;
      const p = onGround(S.x + ux * s - uz * side, S.z + uz * s + ux * side);
      if (p) this.gates.push({ index: this.gates.length, ...p, at: s / this.span, woke: false });
    }
    this.gates.push({ index: this.gates.length, x: T.x, z: T.z, h: T.h, at: 1, woke: false });
    // The orbs and the guns, spread along the way (never right at the start or in the last stretch).
    const guns = m.module<GunsModule>("guns");
    for (let k = 0; k < RUN.orbs; k++) {
      const s = this.span * (0.08 + (0.86 * (k + 0.5)) / RUN.orbs) + (this.rng.next() - 0.5) * 14;
      const side = (this.rng.next() - 0.5) * 2 * 9;
      const p = onGround(S.x + ux * s - uz * side, S.z + uz * s + ux * side);
      if (p) this.orbs.push({ index: this.orbs.length, ...p, kind: k % ROUNDS.length, taken: false });
    }
    if (guns) {
      for (let k = 0; k < RUN.guns; k++) {
        const s = this.span * (0.04 + (0.9 * k) / RUN.guns) + this.rng.next() * 20;
        const side = (this.rng.next() < 0.5 ? -1 : 1) * (3 + this.rng.next() * 7);
        const p = onGround(S.x + ux * s - uz * side, S.z + uz * s + ux * side);
        // Better guns further in.
        const g = 1 + Math.floor(this.rng.next() * (GUN_KINDS.length - 1));
        const rarity = Math.min(5, Math.floor((s / this.span) * 4 + this.rng.next() * 2));
        if (p) guns.layGun(m, g, rarity, p.x, p.z, p.h);
      }
    }
    // F4 (9 Dec 2026): Strength Boosters, the way out of a pile of mannequins, on the way (carried, used from the pack).
    const items = m.module<ItemsModule>("items");
    if (items) {
      for (let k = 0; k < RUN.surges; k++) {
        const s = this.span * (0.1 + (0.8 * (k + 0.5)) / RUN.surges) + (this.rng.next() - 0.5) * 20;
        const side = (this.rng.next() < 0.5 ? -1 : 1) * (2 + this.rng.next() * 5);
        const p = onGround(S.x + ux * s - uz * side, S.z + uz * s + ux * side);
        if (p) items.add(m, "strength-booster", p.x, p.z, p.h, null);
      }
    }
    // Everyone (Play Solo: you) out at the start, facing the way.
    for (const c of m.contestants) this.place(m, c, S.x, S.z);
  }

  private place(m: Match, c: Contestant, x: number, z: number): void {
    c.x = x;
    c.z = z;
    c.vx = c.vz = 0;
    c.h = m.world.space.floorAt(x, z, 0).h;
    c.heading = Math.atan2(this.terminal.x - x, this.terminal.z - z);
  }

  /** Reached and uploading (the hold before the win). */
  holding(): boolean {
    return this.doneAt >= 0 && !this.won;
  }
  private won = false;

  step(m: Match): void {
    const t = m.elapsed;
    const sm = m.module<SpidersModule>("spiders");
    if (this.doneAt >= 0) {
      if (this.won) return;
      const T = this.terminal;
      const keep = RUN.reach - 0.7;
      for (const c of m.contestants) {
        if (c.bot || c.status !== "alive") continue;
        const dx = c.x - T.x;
        const dz = c.z - T.z;
        const d = Math.hypot(dx, dz);
        if (d > keep) {
          c.x = T.x + (dx / d) * keep;
          c.z = T.z + (dz / d) * keep;
          c.vx = c.vz = 0;
        }
        if (t >= this.doneAt + RUN.hold) {
          this.won = true;
          if (sm) sm.ward = null;
          m.win(c);
          return;
        }
      }
      return;
    }
    const guns = m.module<GunsModule>("guns");
    for (const c of m.contestants) {
      const i = c.index;
      if (c.bot || c.status !== "alive") continue;
      const a = this.along(c.x, c.z);
      this.best[i] = Math.max(this.best[i], a);
      // The terminal.
      if (this.left(c) <= RUN.reach) {
        this.doneAt = t;
        m.emit({ type: "run", id: c.id, k: "done", n: this.deaths[i], v: Math.round(t * 10) / 10 });
        // (the upload: the circle warded, more of them coming at it, the clock never running out meanwhile)
        if (sm) {
          sm.ward = { x: this.terminal.x, z: this.terminal.z, r: RUN.reach + 0.8 };
          sm.spawnMann(m, c, this.terminal.x, this.terminal.z, RUN.holdN, 15, 1.2);
        }
        m.settings.time = Math.max(m.settings.time, t + RUN.hold + 3);
        return;
      }
      // The gates: woken as you come near; passed (you're further along than it), your checkpoint.
      for (const g of this.gates) {
        const d = Math.hypot(c.x - g.x, c.z - g.z);
        if (!g.woke && d <= RUN.wake) {
          g.woke = true;
          const n = Math.round(RUN.first + (RUN.last - RUN.first) * g.at);
          const made = sm ? sm.spawnMann(m, c, g.x, g.z, n, 9, 1 + (RUN.fast - 1) * g.at) : 0;
          if (guns && g.at < 1) {
            guns.gift(m, "ammo", g.x + 1.2, g.z, g.h);
            if (g.index % 2 === 1) guns.gift(m, "plate", g.x - 1.2, g.z, g.h);
          }
          m.emit({ type: "run", id: c.id, k: "gate", n: g.index, v: made });
        }
        if (g.at < 1 && g.index > this.check[i] && a > g.at + 0.01 && d > 8) {
          this.check[i] = g.index;
          m.settings.time += RUN.bonus;
          m.emit({ type: "run", id: c.id, k: "check", n: g.index, v: RUN.bonus });
        }
      }
      // The orbs.
      for (const o of this.orbs) {
        if (o.taken || Math.hypot(c.x - o.x, c.z - o.z) > RUN.orbReach || Math.abs(c.h - o.h) > 2) continue;
        o.taken = true;
        m.setEffect(c, "rounds", RUN.roundsFor, o.kind + 1);
        m.emit({ type: "run", id: c.id, k: "orb", n: o.index, v: o.kind });
      }
      // F26: before the last stretch, roamers: mannequins everywhere on the way.
      if (sm && a < 1 - RUN.hot && t >= this.ambushAt[i]) {
        this.ambushAt[i] = t + RUN.roam;
        sm.spawnMann(m, c, c.x, c.z, RUN.roamN, RUN.roamR, 1);
      }
      // The last stretch: ambushes.
      if (sm && a >= 1 - RUN.hot && t >= this.ambushAt[i]) {
        this.ambushAt[i] = t + RUN.ambush * (1.2 - this.heat(c) * 0.5);
        sm.spawnMann(m, c, c.x, c.z, RUN.ambushN + (a > 0.9 ? 1 : 0), RUN.ambushR, RUN.fast);
      }
    }
  }

  onEvent(m: Match, e: MatchEvent): void {
    if (e.type === "eliminated") {
      const c = m.get(e.id);
      if (c) this.deaths[c.index]++;
    } else if (e.type === "respawn") {
      const c = m.get(e.id);
      if (c) c.heading = Math.atan2(this.terminal.x - c.x, this.terminal.z - c.z);
    }
  }

  /** The clock ran out before the terminal: the run is lost. */
  timeUp(m: Match): void {
    if (this.doneAt >= 0) return;
    for (const c of m.contestants) if (!c.bot) m.emit({ type: "run", id: c.id, k: "out", n: this.deaths[c.index], v: Math.round(this.best[c.index] * 100) });
  }

    /** Killed: back at your last checkpoint (a little before it, on the way in), or the start. */
  respawnSpot(m: Match, c: Contestant): { x: number; z: number } | null {
    const g = this.gates[this.check[c.index]];
    if (!g) return { x: this.start.x, z: this.start.z };
    const dx = this.start.x - g.x;
    const dz = this.start.z - g.z;
    const d = Math.hypot(dx, dz) || 1;
    const cell = nearOpen(m, g.x + (dx / d) * 10, g.z + (dz / d) * 10, 5);
    if (cell < 0) return { x: g.x, z: g.z };
    const [x, z] = m.reach.centre(cell);
    return { x, z };
  }

  /** Places: how far along the way (per cent). */
  objective(_m: Match, i: number): number {
    return Math.round((this.best[i] ?? 0) * 100);
  }
}
