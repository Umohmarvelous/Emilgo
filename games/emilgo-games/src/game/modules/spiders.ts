// v10 (row 6, the owner): spiders in place of v9's stalkers. "One species, a 1.4 m leg span, lower than knee height;
// melee only; varying speed; they multiply if ignored; near treasure only; they vanish when killed; they punish
// players who stand idle. Killing one drops a random item." (And an arachnophobia toggle: the view's business.)
//
//   nests      a share of the treasure boxes (Treasure Hunt), else of the world's stash spots (a village's doors),
//              seeded: the server and every phone know where they are. v10 (row 16, F11 approved): a player coming
//              within `wake` m raises the nest's egg sac (knee-high silk, beside the box): it hatches `hatchN` at
//              once and again every `hatch` s while someone is near (a brood mother now and then); nobody near for
//              `stay` s and it sinks away (to rise again); shot to nothing (`sacHp`) it bursts, and no more come
//   the chase  each spider runs at its quarry in legs (`leg` s each, a zig-zag, its own speed): the server decides a
//              leg and sends where it ends and when; every phone moves it along the same straight line on the same
//              clock (and the server rewinds along them to referee a shot), so nothing is sent per frame
//   the bite   within `bite.r` m at a leg's end it bites (through armour, a little)
//   ignored    one left unhurt `breed` s lays another beside it (capped)
//   idle       a player who hasn't moved, turned or fired for `idle` s gets a few crawling at them from wherever they
//              are, nest or none
//   killed     it vanishes (no body), and leaves a random pickup (the brood mother two)
//
// Only players are hunted, never bots. The server decides everything; phones mirror the events.

import type { Contestant } from "../core/body";
import type { Match } from "../core/match";
import type { MatchEvent, RuleModule } from "../core/module";
import type { Rng } from "../../core/rng";
import { DOME } from "../../content/items";
import type { GunsModule } from "./guns";
import type { ItemsModule } from "./items";
import type { TreasureModule } from "./treasure";

// 8 Dec 2026 (C1, C14): "mann", the owner's mannequin, the terminal run's creatures (Play Solo): man-high, running
// upright at you, a blow when it reaches you. (Last, so the older kinds keep their numbers on the wire.)
export type SpiderKind = "spider" | "runner" | "brood" | "mann";
export const SPIDER_KINDS: readonly SpiderKind[] = ["spider", "runner", "brood", "mann"];

export const SPIDERS = {
  /** Nests: this share of the boxes (or stash spots), at most `most`. */
  nestShare: 0.35,
  nests: 12,
  wake: 17,
  rest: 35,
  /** v10 (row 16): the egg sac: hatching this many every `hatch` s; its health; how long it stays with nobody near. */
  hatch: 20,
  hatchN: 2,
  sacHp: 60,
  stay: 25,
  /** The sac: this far beside its box (m), its hit sphere (centre height, radius). */
  sacOff: 1.4,
  sacY: 0.36,
  sacR: 0.5,
  /** Crawling out of a woken nest: this many (and a brood mother one time in `broodOdds`). */
  wave: [2, 4] as const,
  broodOdds: 4,
  /** Most alive at once in the match, and per quarry. */
  most: 24,
  perTarget: 6,
  /** A leg of its run (s, with jitter); how far it swerves off the line (m). */
  leg: 0.7,
  legJitter: 0.25,
  swerve: 1.4,
  /** The kinds: health, speed (m/s, from–to: each spider its own), its body's hit sphere (centre height, radius). */
  kind: {
    // 8 Dec 2026 (D1, the owner: "my operator life span is reduced too fast when he is being attacked by the
    // creatures"): every bite about half what it was (7, 5, 13, 9), a creature bites every 1.3 s (0.9), and however
    // many crowd round you, you're bitten at most once every `bite.anyEvery` s: a ring of mannequins takes 100
    // health in about 16 s (no armour), not 2.
    spider: { hp: 45, speed: [3.4, 5.6], y: 0.3, r: 0.42, bite: 4 },
    runner: { hp: 25, speed: [6.2, 7.6], y: 0.18, r: 0.32, bite: 3 },
    brood: { hp: 120, speed: [2.2, 3.0], y: 0.45, r: 0.7, bite: 7 },
    // F26 (9 Dec 2026): slower than a running operator. (F7's bigger body undone at the owner's word: their old size.)
    // (10 Dec 2026, the owner: "the mannequins are not dying, few shots should have strong effect": 70 → 40, two
    // rifle or pistol rounds, three from the SMG; hit from shin to crown: MANN_HIT)
    mann: { hp: 40, speed: [3.0, 4.2], y: 1.05, r: 0.6, bite: 5 },
  } as const,
  bite: { r: 1.35, every: 1.3, anyEvery: 0.8 },
  /** Unhurt this long: it lays another beside it. */
  breed: 18,
  /** Idle (no move, turn or shot) this long: they come for you; and again every `idleAgain` s you stay so. */
  idle: 28,
  idleAgain: 20,
  /** Its quarry this far from it (or out, or seated): it stops and burrows away. */
  leash: 48,
} as const;

/** What a dead spider leaves: pickups from the guns (rounds, plates) or the items (a med kit, a booster, a shield). */
export const SPIDER_LOOT: readonly { what: "ammo" | "plate" | "med-kit" | "speed-booster" | "glyph-shield" | "glyph-portal"; w: number }[] = [
  { what: "ammo", w: 40 },
  { what: "plate", w: 18 },
  { what: "med-kit", w: 22 },
  { what: "speed-booster", w: 8 },
  { what: "glyph-shield", w: 12 },
  // v10 (row 15, the owner: "rarely a portal item").
  { what: "glyph-portal", w: 3 },
];

export interface Spider {
  readonly index: number;
  readonly kind: SpiderKind;
  /** Its quarry (contestant index). */
  tg: number;
  /** The leg it's on: from (x0, z0) at t0 to (x1, z1) at t1 (seconds of play). */
  x0: number;
  z0: number;
  t0: number;
  x1: number;
  z1: number;
  t1: number;
  /** The leg before (the server rewinds into it to referee a shot). */
  px: number;
  pz: number;
  pt: number;
  speed: number;
  alive: boolean;
  hp: number;
  /** Server: when it last bit, was last hurt, last bred (seconds of play). */
  bitAt: number;
  hurtAt: number;
  goneAt: number;
  /** F3: this leg is a leap (the view arcs it), and when the last began (seconds of play). */
  leap: number;
  leapAt: number;
  /** F4: flung by a surge: lying still till then (seconds of play). */
  still: number;
}

export interface Nest {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly h: number;
  /** Asleep until (seconds of play). */
  wakes: number;
  /** v10 (row 16): its egg sac: where it stands (beside the box), up or not, burst for good, its health. */
  readonly sx: number;
  readonly sz: number;
  readonly sh: number;
  open: boolean;
  dead: boolean;
  hp: number;
  /** Server: the next hatching, and when someone was last near (seconds of play). */
  next: number;
  nearAt: number;
}

/** Where spider s is at time t (seconds of play), on the ground: the same on the server and every phone. */
export function spiderAt(s: Spider, t: number, out: { x: number; z: number }): { x: number; z: number } {
  if (t <= s.t0) {
    // Into the leg before (a shot from someone lagging behind).
    const u = s.t0 > s.pt ? Math.max(0, Math.min(1, (t - s.pt) / (s.t0 - s.pt))) : 1;
    out.x = s.px + (s.x0 - s.px) * u;
    out.z = s.pz + (s.z0 - s.pz) * u;
    return out;
  }
  const u = s.t1 > s.t0 ? Math.min(1, (t - s.t0) / (s.t1 - s.t0)) : 1;
  out.x = s.x0 + (s.x1 - s.x0) * u;
  out.z = s.z0 + (s.z1 - s.z0) * u;
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const _p = { x: 0, z: 0 };
const _q = { x: 0, z: 0 };
/** 10 Dec 2026: a mannequin steps aside (separate) at most this often (s), in a leg this long (s). */
const SEP_EVERY = 0.08;
const SEP_LEG = 0.18;
/** How far the Ancestral Ward's dome drives the creatures off (m from the operator). */
const REPEL = DOME.r + 4;

/**
 * 7 Dec 2026 (the owner: the casual horde shooter's feel "applied only to the practice gameplay only (which will be
 * changed to play solo)" — a private room can switch it on): the swarm. Waves of spiders come for each player, bigger
 * every time: wave n is `base + per·n` of them (to `top`), `first` s in, then `every` s apart, or `rest` s after the
 * last one's cleared. Clearing a wave: FRENZY (double fire rate, `frenzy` s), rounds and a plate dropped at your feet.
 */
/** 8 Dec 2026 (C14): the terminal run: most mannequins out at once; how far they follow you. */
const RUN_MOST = 36;
/** (10 Dec 2026, the owner: "like Subway Surfers … when he continues running the police slowly get lost behind": in
 *  the run they're slower than you and never catch up by leaping; one left this far behind gives up) */
const RUN_LEASH = 45;
/** F26: a run mannequin never outpaces a running operator (MOVE.run 6 m/s): its pace at most this. */
const MANN_TOP = 5.2;
/**
 * F3 (9 Dec 2026, the owner: "Mannequin are not supposed to just stand when they get too close … I want them to jump
 * on me just like in voodoo"): within `r` m (and beyond `min`) a run mannequin leaps at you: `s` s through the air,
 * landing `land` m from you, then clings (short legs of `cling` s that keep it on you; a running operator slowly pulls
 * away), again `every` s after. 9 Dec 2026 (the owner: "do not slow my operator down … only when they gather me and
 * are too many"): only past `many` on you (within `on` m) does it slow you, ×`slow` for each one more, never below
 * `floor`: you can always still run.
 */
/**
 * F4 (9 Dec 2026, the owner: the Strength Booster "will forcefully push every mannequin close to the operator far
 * away giving my operator enough room to escape … killing the ones that were closer"): used from the backpack, at the
 * rise's peak (`at` s in) every creature within `r` m is flung: inside `kill` m it dies, the rest fly `throw` m out
 * from you (more the nearer), arcing `arc` m high over `s` s, and lie stunned `still` s before they come again.
 */
export const SURGE = { at: 1.05, r: 16, kill: 5, throw: 26, s: 0.75, arc: 2.6, still: 2.2 } as const;

/** 10 Dec 2026: a mannequin's hit spheres (height above the ground, radius; m): legs, hips, chest, head. */
export const MANN_HIT: readonly [number, number][] = [[0.4, 0.34], [0.85, 0.36], [1.25, 0.34], [1.6, 0.24]];
/**
 * 10 Dec 2026 (the owner: "they can get close to each other but they cannot run into each other and they cannot also
 * run into me"): how near two mannequins' feet may come (m), and how near one may come to you.
 */
const APART = { each: 0.95, me: 0.9 };
export const LEAP = { r: 4.2, min: 1.3, s: 0.42, land: 0.9, every: 2.4, cling: 0.22, on: 1.25, many: 4, slow: 0.94, floor: 0.75, arc: 1.1 } as const;

export const SWARM = { first: 12, every: 26, rest: 5, base: 3, per: 2, top: 16, most: 44, perTarget: 18, frenzy: 8, spread: 14 } as const;

export class SpidersModule implements RuleModule {
  readonly id = "spiders" as const;
  /** 7 Dec 2026: the swarm's waves are on (Play Solo; a private room's choice). */
  readonly swarm: boolean;
  /** Per player: the wave they're on (0 none yet), when the next comes, how many of this wave are still out. */
  wave: number[] = [];
  /** D1: when each body was last bitten by any of them. */
  private bitOn: number[] = [];
  private waveAt: number[] = [];
  private waveLeft: number[] = [];
  private readonly mostNow: number;
  private readonly perNow: number;

  /**
   * 8 Dec 2026 (C14): the terminal run (modules/run.ts) brings them: mannequins only, where it says; no nests, no
   * idle punishment, no breeding; killed, they leave nothing (they fall, and the view lets them lie a moment).
   */
  readonly run: boolean;

  constructor(opts: { swarm?: boolean; run?: boolean } = {}) {
    this.run = !!opts.run;
    this.swarm = !!opts.swarm && !this.run;
    this.mostNow = this.run ? RUN_MOST : this.swarm ? SWARM.most : SPIDERS.most;
    this.perNow = this.run ? RUN_MOST : this.swarm ? SWARM.perTarget : SPIDERS.perTarget;
    if (this.run) this.nestsMade = true;
  }
  readonly list: Spider[] = [];
  readonly live: Spider[] = [];
  readonly nests: Nest[] = [];
  private rng!: Rng;
  /** Per body: last active (seconds of play), its aim then, when the idle punishment next comes. */
  private activeAt = new Float64Array(0);
  private lastYaw = new Float64Array(0);
  private idleNext = new Float64Array(0);
  private readonly scan: Spider[] = [];
  /** The spiders driven off by a dome (and still away). */
  private readonly fled = new Set<number>();
  /**
   * 10 Dec 2026 (the owner: "when my operator has reach the uploading terminal ... he remains in the circle of the
   * terminal while every mannequin stays outside the circle"): a circle none may enter (run.ts sets it at the
   * terminal): one inside runs out of it, the rest come no nearer than its edge (no bites, no leaps).
   */
  ward: { x: number; z: number; r: number } | null = null;

  init(m: Match): void {
    this.rng = m.rng("spiders");
    const n = m.contestants.length;
    this.activeAt = new Float64Array(n);
    this.lastYaw = new Float64Array(n);
    this.idleNext = new Float64Array(n).fill(Infinity);
    this.wave = new Array(n).fill(0);
    this.waveAt = new Array(n).fill(SWARM.first);
    this.waveLeft = new Array(n).fill(0);
  }

  /** 7 Dec 2026: the swarm's next wave on player c, round them (open ground only). */
  private nextWave(m: Match, c: Contestant): void {
    const i = c.index;
    const w = ++this.wave[i];
    const n = Math.min(SWARM.top, SWARM.base + SWARM.per * w);
    const before = this.onTarget(i);
    this.crawl(m, c, c.x, c.z, n, SWARM.spread);
    this.waveLeft[i] = this.onTarget(i) - before;
    this.waveAt[i] = m.elapsed + SWARM.every;
    m.emit({ type: "swarm", id: c.id, wave: w, n: this.waveLeft[i], on: 0 });
  }

  /** 7 Dec 2026: the swarm, every step: a wave due, or one cleared (FRENZY and a gift). */
  private stepSwarm(m: Match): void {
    const t = m.elapsed;
    for (const c of m.contestants) {
      const i = c.index;
      if (c.bot || c.status !== "alive" || m.seated(c)) continue;
      if (this.wave[i] > 0 && this.waveLeft[i] > 0 && this.onTarget(i) === 0) {
        this.waveLeft[i] = 0;
        m.setEffect(c, "frenzy", SWARM.frenzy);
        const g = this.guns(m);
        if (g) {
          g.gift(m, "ammo", c.x + 0.8, c.z, c.h);
          if (this.wave[i] % 2 === 0) g.gift(m, "plate", c.x - 0.8, c.z, c.h);
        }
        m.emit({ type: "swarm", id: c.id, wave: this.wave[i], n: 0, on: 1 });
        this.waveAt[i] = Math.min(this.waveAt[i], t + SWARM.rest);
      }
      if (t >= this.waveAt[i]) this.nextWave(m, c);
    }
  }

  /**
   * The nests, from the public seed (a copy builds the same ones): made at the first step of play, once the treasure
   * boxes stand where they will (the hunt gathers them round its centre as play starts).
   */
  nestsOf(m: Match): readonly Nest[] {
    if (this.nestsMade) return this.nests;
    this.nestsMade = true;
    const seedRng = m.rng("spider-nests");
    const boxes = m.module<TreasureModule>("treasure")?.boxes;
    const spots: { x: number; z: number; h: number }[] = boxes?.length ? boxes.map((b) => ({ x: b.x, z: b.z, h: b.h })) : [...(m.world.stash ?? [])];
    const want = Math.min(SPIDERS.nests, Math.ceil(spots.length * SPIDERS.nestShare));
    for (let k = 0; k < want && spots.length; k++) {
      const i = Math.floor(seedRng.next() * spots.length);
      const s = spots.splice(i, 1)[0];
      // The sac beside the box, on ground (a seeded side; the box's own spot if there's none round it).
      let sx = s.x;
      let sz = s.z;
      let sh = s.h;
      const a0 = seedRng.next() * Math.PI * 2;
      for (let q = 0; q < 8; q++) {
        const a = a0 + (q * Math.PI) / 4;
        const x = s.x + Math.cos(a) * SPIDERS.sacOff;
        const z = s.z + Math.sin(a) * SPIDERS.sacOff;
        const f = m.world.space.floorAt(x, z, s.h + 1);
        if (f.deep || f.water > 0.2 || Math.abs(f.h - s.h) > 0.6) continue;
        sx = Math.round(x * 100) / 100;
        sz = Math.round(z * 100) / 100;
        sh = f.h;
        break;
      }
      this.nests.push({ index: this.nests.length, x: s.x, z: s.z, h: s.h, wakes: 0, sx, sz, sh, open: false, dead: false, hp: SPIDERS.sacHp, next: 0, nearAt: 0 });
    }
    return this.nests;
  }
  private nestsMade = false;

  /** 8 Dec 2026 (C14): the terminal run: n mannequins round (x, z) (within `spread` m) after c, their pace × `fast`. */
  spawnMann(m: Match, c: Contestant, x: number, z: number, n: number, spread: number, fast = 1): number {
    let made = 0;
    for (let k = 0; k < n; k++) {
      if (this.live.length >= this.mostNow) break;
      for (let tries = 0; tries < 8; tries++) {
        const a = this.rng.next() * Math.PI * 2;
        const r = spread * (0.35 + this.rng.next() * 0.65);
        const sx = x + Math.cos(a) * r;
        const sz = z + Math.sin(a) * r;
        const f = m.world.space.floorAt(sx, sz, c.h + 4);
        if (f.deep || f.water > 0.4 || Math.abs(f.h - c.h) > 12) continue;
        if (m.world.space.near(sx, sz, 0.8).length) continue;
        if (this.crowded(sx, sz, m.elapsed)) continue;
        this.spawn(m, "mann", c, sx, sz, fast);
        made++;
        break;
      }
    }
    return made;
  }

  private guns(m: Match): GunsModule | null {
    return m.module<GunsModule>("guns");
  }

  private onTarget(tg: number): number {
    let k = 0;
    for (const s of this.live) if (s.tg === tg) k++;
    return k;
  }

  step(m: Match): void {
    const t = m.elapsed;
    if (this.swarm) this.stepSwarm(m);
    // Who's idle.
    for (const c of m.contestants) {
      const i = c.index;
      if (c.bot || c.status !== "alive" || m.seated(c)) {
        this.activeAt[i] = t;
        continue;
      }
      const a = m.aims[i];
      if (Math.hypot(c.inX, c.inZ) > 0.05 || a?.trigger || Math.abs((a?.yaw ?? 0) - this.lastYaw[i]) > 0.02) {
        this.activeAt[i] = t;
        this.idleNext[i] = Infinity;
      }
      this.lastYaw[i] = a?.yaw ?? 0;
      if (!this.run && t - this.activeAt[i] >= SPIDERS.idle && t >= (this.idleNext[i] === Infinity ? 0 : this.idleNext[i])) {
        this.idleNext[i] = t + SPIDERS.idleAgain;
        this.crawl(m, c, c.x, c.z, 2 + Math.floor(this.rng.next() * 2), 9);
      }
    }
    // v10 (row 16): the nests' egg sacs: up when someone comes near, hatching while they're near, sunk when not.
    for (const n of this.nestsOf(m)) {
      if (n.dead) continue;
      let near: Contestant | null = null;
      let best: number = n.open ? SPIDERS.wake * 1.6 : SPIDERS.wake;
      for (const c of m.contestants) {
        if (c.bot || c.status !== "alive" || m.seated(c)) continue;
        const d = Math.hypot(c.x - n.x, c.z - n.z);
        if (d < best) [near, best] = [c, d];
      }
      if (!n.open) {
        if (!near) continue;
        n.open = true;
        n.hp = SPIDERS.sacHp;
        n.next = t;
        m.emit({ type: "spnest", n: n.index, on: 1, by: null });
      }
      if (near) {
        n.nearAt = t;
        if (t >= n.next) {
          n.next = t + SPIDERS.hatch;
          this.crawl(m, near, n.sx, n.sz, SPIDERS.hatchN, 1.0);
        }
      } else if (t - n.nearAt > SPIDERS.stay) {
        n.open = false;
        m.emit({ type: "spnest", n: n.index, on: 0, by: null });
      }
    }
    // Each one: run, bite, breed, give up.
    const guns = this.guns(m);
    const scan = this.scan;
    scan.length = 0;
    for (const s of this.live) scan.push(s);
    // F4: surges due.
    for (let k = this.surges.length - 1; k >= 0; k--) {
      const u = this.surges[k];
      if (t < u.at) continue;
      this.surges.splice(k, 1);
      const c = m.contestants[u.c];
      if (c?.status === "alive") this.surge(m, c);
    }
    for (let k = this.dying.length - 1; k >= 0; k--) {
      const q = this.dying[k];
      if (t < q.at) continue;
      this.dying.splice(k, 1);
      if (q.s.alive) this.hurt(m, q.s, q.s.hp + 1, m.contestants[q.by]);
    }
    for (const s of scan) {
      if (!s.alive) continue;
      if (t < s.still) continue;
      const c = m.contestants[s.tg];
      spiderAt(s, t, _p);
      const d = Math.hypot(c.x - _p.x, c.z - _p.z);
      if (c.status !== "alive" || m.seated(c) || d > (this.run ? RUN_LEASH : SPIDERS.leash)) {
        this.end(m, s, null);
        continue;
      }
      // 7 Dec 2026 (the owner: "once it is activated they all move further and cannot touch my operator model until
      // that glyph expires and closes"): the Ancestral Ward's dome drives every creature off its quarry: no bites,
      // and a spider inside REPEL m turns and runs out to it at once.
      const W = this.ward;
      if (W) {
        const dw = Math.hypot(_p.x - W.x, _p.z - W.z);
        if (dw < W.r - 0.2) {
          if (t >= s.t1 || !this.fled.has(s.index)) {
            this.fled.add(s.index);
            this.flee(m, s, c, W.x, W.z, W.r + 0.6);
          }
          continue;
        }
        if (t >= s.t1) {
          this.fled.delete(s.index);
          this.leg(m, s, c);
          // (its leg stopped at the circle's edge, a little round it)
          const ex = s.x1 - W.x;
          const ez = s.z1 - W.z;
          if (Math.hypot(ex, ez) < W.r + 0.5) {
            let ux = _p.x - W.x;
            let uz = _p.z - W.z;
            const ul = Math.hypot(ux, uz) || 1;
            ux /= ul;
            uz /= ul;
            const a = (this.rng.next() - 0.5) * 0.5;
            const rx = ux * Math.cos(a) - uz * Math.sin(a);
            const rz = ux * Math.sin(a) + uz * Math.cos(a);
            const R = W.r + 0.5 + this.rng.next() * 0.8;
            s.x1 = r2(W.x + rx * R);
            s.z1 = r2(W.z + rz * R);
            s.t1 = r3(s.t0 + Math.max(0.25, Math.hypot(s.x1 - s.x0, s.z1 - s.z0) / Math.max(0.5, s.speed)));
            m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: c.id });
          }
        }
        continue;
      }
      const domed = m.effect(c, "dome") > 0;
      if (domed) {
        if (d < REPEL - 0.3 && (t >= s.t1 || !this.fled.has(s.index))) {
          this.fled.add(s.index);
          this.flee(m, s, c);
        }
        continue;
      }
      this.fled.delete(s.index);
      if (d < SPIDERS.bite.r && t - s.bitAt >= SPIDERS.bite.every && t - (this.bitOn[c.index] ?? -Infinity) >= SPIDERS.bite.anyEvery) {
        s.bitAt = t;
        this.bitOn[c.index] = t;
        m.emit({ type: "spbite", s: s.index, tg: c.id });
        if (guns) guns.hurt(m, c, SPIDERS.kind[s.kind].bite, null, false, "spider");
        if (c.status !== "alive") continue;
      }
      // F3: a run mannequin close enough leaps on you.
      // (10 Dec 2026: never onto someone running away from it faster than it runs: you can leave them behind)
      const away = (c.vx * (c.x - _p.x) + c.vz * (c.z - _p.z)) / Math.max(0.01, d);
      if (this.run && s.kind === "mann" && d < LEAP.r && d > LEAP.min && away < s.speed * 0.8 && t - s.leapAt >= LEAP.every && !(s.leap && t < s.t1)) {
        this.leapOn(m, s, c);
        continue;
      }
      if (t >= s.t1) this.leg(m, s, c);
      if (!this.run && t - s.hurtAt >= SPIDERS.breed && this.live.length < this.mostNow && this.onTarget(s.tg) < this.perNow) {
        s.hurtAt = t;
        this.spawn(m, s.kind === "brood" ? "runner" : s.kind, c, _p.x + (this.rng.next() - 0.5) * 1.6, _p.z + (this.rng.next() - 0.5) * 1.6);
      }
    }
    this.separate(m);
  }

  /** Is (x, z) within APART.each of a live mannequin now? */
  private crowded(x: number, z: number, t: number): boolean {
    for (const o of this.live) {
      if (!o.alive || o.kind !== "mann") continue;
      spiderAt(o, t, _q);
      if (Math.hypot(x - _q.x, z - _q.z) < APART.each) return true;
    }
    return false;
  }

  private readonly sepAt = new Map<number, number>();
  /**
   * 10 Dec 2026 (the owner: "do not allow one mannequin enter another … they cannot also run into me"): every tick, two
   * mannequins closer than they may be (or one inside your space), mid-leg or not: the later of them steps aside, a
   * short leg out to its own room (apart), at most every SEP_EVERY s each.
   */
  private separate(m: Match): void {
    const t = m.elapsed;
    const ms = this.sepList;
    ms.length = 0;
    for (const s of this.live) if (s.alive && s.kind === "mann" && t >= s.still && !(s.leap && t < s.t1)) ms.push(s);
    if (!ms.length) return;
    const P = this.sepPos;
    for (let i = 0; i < ms.length; i++) {
      spiderAt(ms[i], t, _q);
      P[i * 2] = _q.x;
      P[i * 2 + 1] = _q.z;
    }
    for (let i = 0; i < ms.length; i++) {
      const s = ms[i];
      if (t - (this.sepAt.get(s.index) ?? -Infinity) < SEP_EVERY) continue;
      const c = m.contestants[s.tg];
      let bad = c && c.status === "alive" && Math.hypot(P[i * 2] - c.x, P[i * 2 + 1] - c.z) < APART.me * 0.9;
      for (let j = 0; j < ms.length && !bad; j++) {
        if (j === i) continue;
        if (Math.hypot(P[i * 2] - P[j * 2], P[i * 2 + 1] - P[j * 2 + 1]) < APART.each * 0.9) bad = true;
      }
      if (!bad || !c) continue;
      this.sepAt.set(s.index, t);
      const [x, z] = this.apart(s, c, P[i * 2], P[i * 2 + 1], SEP_LEG, t);
      s.px = s.x0;
      s.pz = s.z0;
      s.pt = s.t0;
      s.x0 = r2(P[i * 2]);
      s.z0 = r2(P[i * 2 + 1]);
      s.t0 = r3(t);
      s.x1 = r2(x);
      s.z1 = r2(z);
      s.t1 = r3(t + SEP_LEG);
      s.leap = 0;
      P[i * 2] = x;
      P[i * 2 + 1] = z;
      m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: c.id });
    }
  }
  private readonly sepList: Spider[] = [];
  private readonly sepPos = new Float64Array(2 * 64);


  /** n crawl out round (x, z) (within `spread` m) after c: open ground only. */
  private crawl(m: Match, c: Contestant, x: number, z: number, n: number, spread: number): void {
    for (let k = 0; k < n; k++) {
      if (this.live.length >= this.mostNow || this.onTarget(c.index) >= this.perNow) return;
      const brood = k === 0 && Math.floor(this.rng.next() * SPIDERS.broodOdds) === 0;
      const kind: SpiderKind = brood ? "brood" : this.rng.next() < 0.3 ? "runner" : "spider";
      for (let tries = 0; tries < 6; tries++) {
        const a = this.rng.next() * Math.PI * 2;
        const r = spread * (0.5 + this.rng.next() * 0.5);
        const sx = x + Math.cos(a) * r;
        const sz = z + Math.sin(a) * r;
        const f = m.world.space.floorAt(sx, sz, c.h + 1);
        if (f.deep || f.water > 0.4 || Math.abs(f.h - c.h) > 6) continue;
        this.spawn(m, kind, c, sx, sz);
        break;
      }
    }
  }

  private spawn(m: Match, kind: SpiderKind, c: Contestant, x: number, z: number, fast = 1): void {
    const K = SPIDERS.kind[kind];
    let speed = r2((K.speed[0] + this.rng.next() * (K.speed[1] - K.speed[0])) * fast);
    if (kind === "mann" && this.run) speed = Math.min(MANN_TOP, speed);
    const t = r3(m.elapsed);
    const s = this.add(this.list.length, kind, c.index, r2(x), r2(z), t, speed);
    m.emit({ type: "sp", s: s.index, sk: SPIDER_KINDS.indexOf(kind), tg: c.id, x: s.x0, z: s.z0, at: t, v: speed });
    this.leg(m, s, c);
  }

  private add(index: number, kind: SpiderKind, tg: number, x: number, z: number, t: number, speed: number): Spider {
    const s: Spider = { index, kind, tg, x0: x, z0: z, t0: t, x1: x, z1: z, t1: t, px: x, pz: z, pt: t, speed, alive: true, hp: SPIDERS.kind[kind].hp, bitAt: -Infinity, hurtAt: t, goneAt: -1, leap: 0, leapAt: -Infinity, still: -Infinity };
    this.list[index] = s;
    this.live.push(s);
    return s;
  }

  /** A leg straight away from c, out to REPEL m from it (the dome's push). */
  private flee(m: Match, s: Spider, c: Contestant, cx = c.x, cz = c.z, out = REPEL): void {
    const t = m.elapsed;
    spiderAt(s, t, _p);
    let dx = _p.x - cx;
    let dz = _p.z - cz;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) {
      dx = 1;
      dz = 0;
    } else {
      dx /= d;
      dz /= d;
    }
    const go = Math.max(0.5, out - d);
    const dur = Math.max(0.25, go / (s.speed * 1.3));
    s.px = s.x0;
    s.pz = s.z0;
    s.pt = s.t0;
    s.x0 = r2(_p.x);
    s.z0 = r2(_p.z);
    s.t0 = r3(t);
    s.x1 = r2(_p.x + dx * go);
    s.z1 = r2(_p.z + dz * go);
    s.t1 = r3(t + dur);
    m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: c.id });
  }

  private readonly surges: { c: number; at: number }[] = [];

  /** F4: the surge round c: the nearest die, the rest fly far out and lie still a while. */
  private surge(m: Match, c: Contestant): void {
    const t = m.elapsed;
    const space = m.world.space;
    for (const s of [...this.live]) {
      spiderAt(s, t, _p);
      let dx = _p.x - c.x;
      let dz = _p.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d > SURGE.r) continue;
      if (d < 1e-3) {
        dx = Math.cos(s.index);
        dz = Math.sin(s.index);
      } else {
        dx /= d;
        dz /= d;
      }
      let go = SURGE.throw * (1 - (0.55 * d) / SURGE.r);
      // Not through walls: stop short of one.
      const f = space.floorAt(_p.x, _p.z, c.h + 1);
      const wall = space.ray(_p.x, f.h + 0.5, _p.z, dx, 0, dz, go);
      if (wall < go) go = Math.max(0, wall - 0.6);
      const kill = d < SURGE.kill;
      s.px = s.x0;
      s.pz = s.z0;
      s.pt = s.t0;
      s.x0 = r2(_p.x);
      s.z0 = r2(_p.z);
      s.t0 = r3(t);
      s.x1 = r2(_p.x + dx * go);
      s.z1 = r2(_p.z + dz * go);
      s.t1 = r3(t + SURGE.s);
      s.leap = 2;
      s.leapAt = t;
      s.still = t + SURGE.s + SURGE.still;
      m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: m.contestants[s.tg]?.id ?? c.id, j: 2 });
      // The nearest die as they land (the view lets them fly first).
      if (kill) this.dying.push({ s, at: t + SURGE.s * 0.9, by: c.index });
    }
  }
  private readonly dying: { s: Spider; at: number; by: number }[] = [];

  /** F3: every mannequin on you slows you (the leap's pile). */
  pre(m: Match): void {
    if (!this.run) return;
    const t = m.elapsed;
    const on = this.onCount;
    on.length = m.contestants.length;
    on.fill(0);
    for (const s of this.live) {
      if (s.kind !== "mann") continue;
      const c = m.contestants[s.tg];
      if (!c || c.status !== "alive") continue;
      spiderAt(s, t, _p);
      if (Math.hypot(c.x - _p.x, c.z - _p.z) <= LEAP.on) on[s.tg]++;
    }
    for (let i = 0; i < on.length; i++) if (on[i] > LEAP.many) m.slow(m.contestants[i], Math.max(LEAP.floor, Math.pow(LEAP.slow, on[i] - LEAP.many)));
  }
  private readonly onCount: number[] = [];

  /** F3: a leap through the air onto c (where c will be), landing LEAP.land m short. */
  private leapOn(m: Match, s: Spider, c: Contestant): void {
    const t = m.elapsed;
    spiderAt(s, t, _p);
    const [x, z] = this.apart(s, c, ...this.ringSpot(s, c, _p.x, _p.z, LEAP.s), LEAP.s);
    s.px = s.x0;
    s.pz = s.z0;
    s.pt = s.t0;
    s.x0 = r2(_p.x);
    s.z0 = r2(_p.z);
    s.t0 = r3(t);
    s.x1 = r2(x);
    s.z1 = r2(z);
    s.t1 = r3(t + LEAP.s);
    s.leap = 1;
    s.leapAt = t;
    s.tg = c.index;
    m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: c.id, j: 1 });
  }

  /**
   * 10 Dec 2026: where a mannequin's leg ends, moved off the others' (where theirs end: they're on their way there) and
   * off you (where you'll be in `lead` s), so they crowd round without running into one another or into you.
   */
  private apart(s: Spider, c: Contestant, x: number, z: number, lead: number, now: number | null = null): [number, number] {
    // (where the others will be when this leg ends: at their leg's end, or, for a quick sidestep, where they are now)
    const at = (o: Spider): { x: number; z: number } => {
      if (now !== null) return spiderAt(o, now, _q);
      _q.x = o.x1;
      _q.z = o.z1;
      return _q;
    };
    const tx = c.x + c.vx * lead;
    const tz = c.z + c.vz * lead;
    const clash = (x: number, z: number): Spider | null => {
      for (const o of this.live) {
        if (o === s || !o.alive || o.kind !== "mann") continue;
        const oq = at(o);
        if (Math.hypot(x - oq.x, z - oq.z) < APART.each) return o;
      }
      return null;
    };
    // Rings round you, the nearest first (APART.me out, then a body further each), round each ring from the side it
    // comes from both ways: the first free place.
    const from = Math.atan2(z - tz, x - tx);
    const r0 = Math.max(APART.me, Math.hypot(x - tx, z - tz));
    if (!clash(x, z) && Math.hypot(x - tx, z - tz) >= APART.me) return [x, z];
    for (let ring = 0; ring < 5; ring++) {
      const r = r0 + ring * APART.each;
      const step = APART.each / r;
      const n = Math.ceil(Math.PI / step);
      for (let k = 0; k <= n; k++) {
        for (const sgn of k ? [1, -1] : [1]) {
          const a = from + sgn * k * step;
          const px = tx + Math.cos(a) * r;
          const pz = tz + Math.sin(a) * r;
          if (!clash(px, pz)) return [px, pz];
        }
      }
    }
    return [tx + Math.cos(from) * (r0 + 5 * APART.each), tz + Math.sin(from) * (r0 + 5 * APART.each)];
  }

  /**
   * F3: its own place round c (where c will be in `lead` s): on the side it comes from, spread by its number, so a
   * pile of them surrounds you instead of standing in one another.
   */
  private ringSpot(s: Spider, c: Contestant, fx: number, fz: number, lead: number): [number, number] {
    const tx = c.x + c.vx * lead;
    const tz = c.z + c.vz * lead;
    const from = Math.atan2(fz - tz, fx - tx);
    const a = from + (((s.index * 2.399) % (Math.PI * 2)) - Math.PI) * 0.55;
    const r = LEAP.land + 0.12 * (s.index % 3);
    return [tx + Math.cos(a) * r, tz + Math.sin(a) * r];
  }

  /** The next leg: at its quarry (where they'll be), swerving, stopping short of them; open ground only. */
  private leg(m: Match, s: Spider, c: Contestant): void {
    const t = m.elapsed;
    spiderAt(s, t, _p);
    const close = this.run && s.kind === "mann" ? Math.hypot(c.x - _p.x, c.z - _p.z) : Infinity;
    if (close < LEAP.r) {
      // F3: on you: straight to its place round you, at your pace if it has to.
      const [x, z] = this.apart(s, c, ...this.ringSpot(s, c, _p.x, _p.z, LEAP.cling), LEAP.cling);
      const span = Math.hypot(x - _p.x, z - _p.z);
      // (at its own pace, never yours: keep running and it falls behind, 10 Dec 2026)
      const most = s.speed * LEAP.cling;
      const k = span > most ? most / span : 1;
      s.px = s.x0;
      s.pz = s.z0;
      s.pt = s.t0;
      s.x0 = r2(_p.x);
      s.z0 = r2(_p.z);
      s.t0 = r3(t);
      s.x1 = r2(_p.x + (x - _p.x) * k);
      s.z1 = r2(_p.z + (z - _p.z) * k);
      s.t1 = r3(t + LEAP.cling);
      s.tg = c.index;
      s.leap = 0;
      m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: c.id });
      return;
    }
    // F3: a mannequin on you clings: short legs that keep it at you, stopping a hand away (not 0.9 m off).
    const dur = SPIDERS.leg + (this.rng.next() - 0.5) * 2 * SPIDERS.legJitter;
    const lead = Math.min(0.5, dur);
    const tx = c.x + c.vx * lead;
    const tz = c.z + c.vz * lead;
    let dx = tx - _p.x;
    let dz = tz - _p.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const go = Math.min(s.speed * dur, Math.max(0, d - (close < Infinity ? LEAP.land : 0.9)));
    const sw = d > 4 ? (this.rng.next() - 0.5) * 2 * SPIDERS.swerve : 0;
    let x = _p.x + dx * go - dz * sw;
    let z = _p.z + dz * go + dx * sw;
    // A wall in the way: straight at them instead (or stay).
    const space = m.world.space;
    const f = space.floorAt(_p.x, _p.z, c.h + 1);
    const span = Math.hypot(x - _p.x, z - _p.z);
    if (span > 0.05 && space.ray(_p.x, f.h + 0.35, _p.z, (x - _p.x) / span, 0, (z - _p.z) / span, span) < span - 0.05) {
      x = _p.x + dx * go;
      z = _p.z + dz * go;
      if (space.ray(_p.x, f.h + 0.35, _p.z, dx, 0, dz, go) < go - 0.05) {
        x = _p.x;
        z = _p.z;
      }
    }
    if (s.kind === "mann") [x, z] = this.apart(s, c, x, z, dur);
    s.px = s.x0;
    s.pz = s.z0;
    s.pt = s.t0;
    s.x0 = r2(_p.x);
    s.z0 = r2(_p.z);
    s.t0 = r3(t);
    s.x1 = r2(x);
    s.z1 = r2(z);
    s.t1 = r3(t + dur);
    s.tg = c.index;
    s.leap = 0;
    m.emit({ type: "spleg", s: s.index, x0: s.x0, z0: s.z0, t0: s.t0, x: s.x1, z: s.z1, t: s.t1, tg: c.id });
  }

  /** v10 (row 16): a shot on nest n's egg sac: at 0 it bursts, for good. */
  hurtNest(m: Match, n: Nest, amount: number, by: Contestant): void {
    if (!n.open || n.dead || amount <= 0) return;
    n.hp -= amount;
    if (n.hp > 0) return;
    n.dead = true;
    n.open = false;
    m.emit({ type: "spnest", n: n.index, on: 2, by: by.id });
  }

  /** A shot on spider s (GunsModule.fire): gone at 0, its loot left where it was. */
  hurt(m: Match, s: Spider, amount: number, by: Contestant): void {
    if (!s.alive || amount <= 0) return;
    s.hp -= amount;
    s.hurtAt = m.elapsed;
    if (s.hp > 0) return;
    spiderAt(s, m.elapsed, _p);
    this.end(m, s, by);
    // 8 Dec 2026 (C14, the owner: "they will not bring no reward in form of any items"): the run's mannequins leave nothing.
    if (this.run) return;
    const h = m.world.space.floorAt(_p.x, _p.z, m.contestants[s.tg].h + 1).h;
    for (let k = 0; k < (s.kind === "brood" ? 2 : 1); k++) this.loot(m, _p.x + k * 0.8, _p.z, h);
  }

  private loot(m: Match, x: number, z: number, h: number): void {
    let total = 0;
    for (const l of SPIDER_LOOT) total += l.w;
    let r = this.rng.next() * total;
    let what: (typeof SPIDER_LOOT)[number]["what"] = "ammo";
    for (const l of SPIDER_LOOT) {
      r -= l.w;
      if (r < 0) {
        what = l.what;
        break;
      }
    }
    if (what === "ammo" || what === "plate") this.guns(m)?.gift(m, what, x, z, h);
    else m.module<ItemsModule>("items")?.add(m, what, x, z, h, null) ?? this.guns(m)?.gift(m, "ammo", x, z, h);
  }

  private end(m: Match, s: Spider, by: Contestant | null): void {
    this.remove(s, m.elapsed);
    m.emit({ type: "spdie", s: s.index, by: by?.id ?? null });
  }

  private remove(s: Spider, t: number): void {
    s.alive = false;
    s.goneAt = t;
    const k = this.live.indexOf(s);
    if (k >= 0) this.live.splice(k, 1);
  }

  onEvent(m: Match, e: MatchEvent): void {
    if (e.type === "use" && e.kind === "strength-booster") {
      const c = m.get(e.id);
      if (c) this.surges.push({ c: c.index, at: m.elapsed + SURGE.at });
      return;
    }
    // Its quarry out: every one on them burrows away.
    if (e.type !== "eliminated") return;
    const c = m.get(e.id);
    if (!c) return;
    for (let k = this.live.length - 1; k >= 0; k--) if (this.live[k].tg === c.index) this.end(m, this.live[k], null);
  }

  // ── The online client's copy ──

  apply(m: Match, e: MatchEvent): void {
    switch (e.type) {
      case "sp": {
        const c = m.get(e.tg);
        if (c && !this.list[e.s]) this.add(e.s, SPIDER_KINDS[e.sk] ?? "spider", c.index, e.x, e.z, e.at, e.v);
        break;
      }
      case "spleg": {
        const s = this.list[e.s];
        const c = m.get(e.tg);
        if (!s) break;
        s.px = s.x0;
        s.pz = s.z0;
        s.pt = s.t0;
        s.x0 = e.x0;
        s.z0 = e.z0;
        s.t0 = e.t0;
        s.x1 = e.x;
        s.z1 = e.z;
        s.t1 = e.t;
        s.leap = e.j ?? 0;
        if (s.leap) s.leapAt = e.t0;
        s.still = s.leap === 2 ? e.t + SURGE.still : -Infinity;
        if (c) s.tg = c.index;
        break;
      }
      case "spbite": {
        const s = this.list[e.s];
        if (s) s.bitAt = m.elapsed;
        break;
      }
      case "spdie": {
        const s = this.list[e.s];
        if (s?.alive) this.remove(s, m.elapsed);
        break;
      }
      case "spnest": {
        const n = this.nestsOf(m)[e.n];
        if (!n) break;
        n.open = e.on === 1;
        if (e.on === 2) n.dead = true;
        break;
      }
    }
  }
}
