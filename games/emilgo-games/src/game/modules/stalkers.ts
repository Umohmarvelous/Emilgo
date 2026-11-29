// v9 (the owner: "Stalker Creatures: scary, small creatures spawn randomly directly in front of the player. They
// shoot at the player. If the player doesn't kill them quickly, they slowly drain the player's health, creating a
// tense, cinematic combat moment."): a PvE threat riding with the guns (never named by a mode).
//
// A stalker rises out of the ground a few metres in front of the player it hunts (its anchor) and hovers there,
// weaving round that spot on a path that is a function of its seed and the clock: the server and every phone see it
// in the same place without a position ever being sent. It spits a bolt at its quarry every couple of seconds; after
// STALKERS.latch seconds alive it latches on and drains their health (through armour) until it is shot down, or its
// quarry gets far from it, boards a boat or goes down (then it fades, and rises again in front of them later). Only
// players are hunted, never bots. The server decides everything; phones mirror the events.

import type { Contestant } from "../core/body";
import type { Match } from "../core/match";
import type { MatchEvent, RuleModule } from "../core/module";
import type { Rng } from "../../core/rng";
import type { GunsModule } from "./guns";

export const STALKERS = {
  /** The first wave for each player (seconds of play), plus up to `firstJitter`. */
  first: 45,
  firstJitter: 30,
  /** Between waves on one player (seconds). */
  every: [55, 95] as const,
  /** Most on one player at once, and in the whole match. */
  perTarget: 3,
  most: 16,
  /** A wave's size grows: one, two after `two` s of play, three after `three`. */
  two: 240,
  three: 480,
  /** How far in front they rise (m), and how far apart. */
  ahead: [9, 7, 5.5] as const,
  apart: 3.2,
  /** Its body's centre over the ground (m), how far it weaves round its anchor, its hit sphere. */
  hover: 1.35,
  weave: 1.5,
  r: 0.4,
  /** Rising out of the ground (s): no bolts until it's up. */
  rise: 1.1,
  hp: 40,
  /** A bolt every `rate` s (± jitter); its damage; the chance it lands (less on someone running, or far). */
  rate: 2.1,
  rateJitter: 0.5,
  dmg: 6,
  aim: 0.55,
  aimRunning: 0.35,
  far: 15,
  /** Latched after this long alive: health drained (hp a second, through armour), told every `tick` s. */
  latch: 6,
  drain: 1.5,
  tick: 0.5,
  /** Its quarry this far from it: it lets go and fades. */
  leash: 40,
  /** Shot down: the chance it leaves a box of rounds. */
  ammo: 0.6,
} as const;

export interface Stalker {
  readonly index: number;
  /** The body it hunts (contestant index). */
  readonly tg: number;
  /** Where it rose (the ground under its weave), and when (seconds of play). */
  readonly ax: number;
  readonly az: number;
  readonly ah: number;
  readonly born: number;
  /** 0–1: its path's phase. */
  readonly seed: number;
  alive: boolean;
  hp: number;
  latched: boolean;
  /** Server: the next bolt (seconds of play), the drain owed. */
  shotAt: number;
  owed: number;
  /** Seconds of play it died or faded (−1: alive). */
  goneAt: number;
}

/** Where stalker s is at time t (seconds of play): its body's centre. The one path, on the server and every phone. */
export function stalkerAt(s: Stalker, t: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const u = Math.max(0, t - s.born);
  const p = s.seed * Math.PI * 2;
  const w = STALKERS.weave * Math.min(1, u / 1.4);
  out.x = s.ax + Math.sin(u * 0.9 + p) * w + Math.sin(u * 2.3 + p * 2) * 0.22;
  out.z = s.az + Math.sin(u * 1.3 + p * 1.7) * w * 0.8 + Math.cos(u * 2.9 + p) * 0.22;
  const up = Math.min(1, u / STALKERS.rise);
  out.y = s.ah + (STALKERS.hover + Math.sin(u * 1.7 + p) * 0.16) * (1 - (1 - up) * (1 - up));
  return out;
}

const _p = { x: 0, y: 0, z: 0 };
const DIRS = 8;

export class StalkersModule implements RuleModule {
  readonly id = "stalkers" as const;
  /** Every stalker this match (an event's `s` is its index); `live` those still up. */
  readonly list: Stalker[] = [];
  readonly live: Stalker[] = [];
  /** Per body: the next wave (seconds of play; Infinity: never, a bot). */
  private nextAt: number[] = [];
  private readonly scan: Stalker[] = [];
  private rng!: Rng;

  init(m: Match): void {
    this.rng = m.rng("stalkers");
    for (const c of m.contestants) this.nextAt.push(c.bot ? Infinity : STALKERS.first + this.rng.next() * STALKERS.firstJitter);
  }

  private guns(m: Match): GunsModule | null {
    return m.module<GunsModule>("guns");
  }

  step(m: Match, dt: number): void {
    const t = m.elapsed;
    // Waves.
    for (const c of m.contestants) {
      if (t < this.nextAt[c.index]) continue;
      if (c.status !== "alive" || m.seated(c)) {
        this.nextAt[c.index] = t + 5;
        continue;
      }
      const on = this.live.reduce((n, s) => n + (s.tg === c.index ? 1 : 0), 0);
      const want = Math.min(1 + (t > STALKERS.two ? 1 : 0) + (t > STALKERS.three ? 1 : 0), STALKERS.perTarget - on, STALKERS.most - this.live.length);
      const made = want > 0 ? this.wave(m, c, want) : 0;
      this.nextAt[c.index] = made > 0 || want <= 0 ? t + STALKERS.every[0] + this.rng.next() * (STALKERS.every[1] - STALKERS.every[0]) : t + 4;
    }
    // Each one: let go, spit, drain.
    const guns = this.guns(m);
    // Over a copy: a drain that ends its quarry fades the rest on them (onEvent) as we go.
    const scan = this.scan;
    scan.length = 0;
    for (const s of this.live) scan.push(s);
    for (const s of scan) {
      if (!s.alive) continue;
      const c = m.contestants[s.tg];
      stalkerAt(s, t, _p);
      const d = Math.hypot(c.x - _p.x, c.z - _p.z);
      if (c.status !== "alive" || m.seated(c) || d > STALKERS.leash) {
        this.end(m, s, "gone", null);
        // Back in front of them before long.
        this.nextAt[s.tg] = Math.min(this.nextAt[s.tg], t + 8 + this.rng.next() * 6);
        continue;
      }
      const age = t - s.born;
      if (age < STALKERS.rise) continue;
      if (!s.latched && age >= STALKERS.latch) {
        s.latched = true;
        m.emit({ type: "stklatch", s: s.index });
      }
      if (s.latched && guns) {
        s.owed += STALKERS.drain * dt;
        if (s.owed >= STALKERS.drain * STALKERS.tick) {
          const hp = guns.drain(m, c, s.owed);
          s.owed = 0;
          if (hp > 0) m.emit({ type: "stkdrain", s: s.index, tg: c.id, hp: Math.round(hp * 10) / 10 });
          if (c.status !== "alive") continue;
        }
      }
      if (t >= s.shotAt) this.spit(m, s, c, d, guns);
    }
  }

  /** A wave of n in front of c: rising where there's room to weave and they can be seen. Returns how many rose. */
  private wave(m: Match, c: Contestant, n: number): number {
    const space = m.world.space;
    const yaw = m.aims[c.index]?.yaw ?? c.heading + Math.PI;
    const eye = c.h + c.y + 1.6;
    let made = 0;
    for (let k = 0; k < n; k++) {
      const lat = (k - (n - 1) / 2) * STALKERS.apart + (this.rng.next() - 0.5) * 1.2;
      let done = false;
      for (const turn of [0, 0.35, -0.35, 0.7, -0.7]) {
        for (const ahead of STALKERS.ahead) {
          const a = yaw + turn;
          const fx = -Math.sin(a);
          const fz = -Math.cos(a);
          const x = c.x + fx * ahead + Math.cos(a) * lat;
          const z = c.z + fz * ahead - Math.sin(a) * lat;
          const f = space.floorAt(x, z, c.h + 0.6);
          if (f.deep || f.water > 0.3 || Math.abs(f.h - c.h) > 3) continue;
          const cy = f.h + STALKERS.hover;
          // Room to weave: nothing within its weave (and a little) round the spot, nothing over it.
          let room = true;
          const reach = STALKERS.weave + 0.7;
          for (let i = 0; i < DIRS && room; i++) {
            const b = (i / DIRS) * Math.PI * 2;
            if (space.ray(x, cy, z, Math.sin(b), 0, Math.cos(b), reach) < reach) room = false;
          }
          if (!room || space.ray(x, f.h + 0.3, z, 0, 1, 0, STALKERS.hover + 0.8) < STALKERS.hover + 0.8) continue;
          // In sight of the one it hunts.
          const dx = x - c.x;
          const dy = cy - eye;
          const dz = z - c.z;
          const dist = Math.hypot(dx, dy, dz);
          if (space.ray(c.x, eye, c.z, dx / dist, dy / dist, dz / dist, dist) < dist - 0.3) continue;
          this.rise(m, c, x, z, f.h);
          made++;
          done = true;
          break;
        }
        if (done) break;
      }
    }
    return made;
  }

  private rise(m: Match, c: Contestant, x: number, z: number, h: number): void {
    // Rounded as the wire carries them, so the server's stalker and the phones' are the same to the millimetre.
    const r = (v: number, k: number) => Math.round(v * k) / k;
    const seed = r(this.rng.next(), 1000);
    const at = r(m.elapsed, 1000);
    const s = this.add(this.list.length, c.index, r(x, 100), r(z, 100), r(h, 100), at, seed);
    s.shotAt = m.elapsed + STALKERS.rise + 0.3 + this.rng.next() * 0.6;
    m.emit({ type: "stk", s: s.index, tg: c.id, x: s.ax, z: s.az, h: s.ah, at, seed });
  }

  private add(index: number, tg: number, x: number, z: number, h: number, born: number, seed: number): Stalker {
    const s: Stalker = { index, tg, ax: x, az: z, ah: h, born, seed, alive: true, hp: STALKERS.hp, latched: false, shotAt: Infinity, owed: 0, goneAt: -1 };
    this.list[index] = s;
    this.live.push(s);
    return s;
  }

  /** A bolt at its quarry: it must see them; it lands by chance (less on a runner, or far). */
  private spit(m: Match, s: Stalker, c: Contestant, d: number, guns: GunsModule | null): void {
    const t = m.elapsed;
    const cy = c.h + c.y + 1.3;
    const dx = c.x - _p.x;
    const dy = cy - _p.y;
    const dz = c.z - _p.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    if (m.world.space.ray(_p.x, _p.y, _p.z, dx / dist, dy / dist, dz / dist, dist) < dist - 0.4) {
      s.shotAt = t + 0.5;
      return;
    }
    s.shotAt = t + STALKERS.rate + (this.rng.next() - 0.5) * 2 * STALKERS.rateJitter;
    const running = Math.hypot(c.vx, c.vz) > 3;
    const odds = (running ? STALKERS.aimRunning : STALKERS.aim) * (d > STALKERS.far ? 0.6 : 1);
    const hit = this.rng.next() < odds;
    m.emit({ type: "stkfire", s: s.index, tg: c.id, hit });
    if (hit && guns) guns.hurt(m, c, STALKERS.dmg, null, false, "stalker");
  }

  /** A shot on stalker s (from GunsModule.fire): down at 0. */
  hurt(m: Match, s: Stalker, amount: number, by: Contestant): void {
    if (!s.alive || amount <= 0) return;
    s.hp -= amount;
    if (s.hp > 0) return;
    stalkerAt(s, m.elapsed, _p);
    this.end(m, s, "die", by);
    if (this.rng.next() < STALKERS.ammo) this.guns(m)?.gift(m, "ammo", _p.x, _p.z, m.world.space.floorAt(_p.x, _p.z, s.ah + 0.6).h);
  }

  private end(m: Match, s: Stalker, how: "die" | "gone", by: Contestant | null): void {
    this.remove(s, m.elapsed);
    if (how === "die") m.emit({ type: "stkdie", s: s.index, by: by?.id ?? null });
    else m.emit({ type: "stkgone", s: s.index });
  }

  private remove(s: Stalker, t: number): void {
    s.alive = false;
    s.goneAt = t;
    const k = this.live.indexOf(s);
    if (k >= 0) this.live.splice(k, 1);
  }

  onEvent(m: Match, e: MatchEvent): void {
    // Its quarry out: every one on them fades at once.
    if (e.type !== "eliminated") return;
    const c = m.get(e.id);
    if (!c) return;
    for (let k = this.live.length - 1; k >= 0; k--) if (this.live[k].tg === c.index) this.end(m, this.live[k], "gone", null);
  }

  // ── The online client's copy ──

  apply(m: Match, e: MatchEvent): void {
    switch (e.type) {
      case "stk": {
        const c = m.get(e.tg);
        if (c && !this.list[e.s]) this.add(e.s, c.index, e.x, e.z, e.h, e.at, e.seed);
        break;
      }
      case "stklatch": {
        const s = this.list[e.s];
        if (s) s.latched = true;
        break;
      }
      case "stkdrain": {
        const c = m.get(e.tg);
        const g = this.guns(m);
        if (c && g) {
          g.hp[c.index] = e.hp;
          g.hurtAt[c.index] = m.elapsed;
        }
        break;
      }
      case "stkdie":
      case "stkgone": {
        const s = this.list[e.s];
        if (s?.alive) this.remove(s, m.elapsed);
        break;
      }
    }
  }
}
