// The mythic abilities (1 Dec 2026, the owner: "the mythic abilities … I think we should wire it in the game"; the
// ÀṢẸ doc's kit). EVERY operator has them alike, as the doc asks ("in Free For All keep ability strength equal for
// every operator; sell only looks"): ÀṢẸ's purchase changes how they look (her evolution), never what they do.
//
//   Leopard Step (tactical)     a 6 m burst the way you're going, spear first. 2 charges, 12 s each.
//   Ancestral Ward (defence)    a glyph dome round you for 4 s (content/items.ts DOME): rounds fired from outside
//                               it break on it from every side; you shoot out of it. 25 s. (Built 2 Dec 2026 as the
//                               doc designs it; until then it was the Glyph Shield's front disc.)
//   Drums of War (recon)        the talking drum: every rival within 15 m on your map for 2 s. 30 s.
//   Ògún's Judgement (ultimate) charged by damage you deal and kills (a little with time); thrown where you aim (up
//                               to 22 m, short of a wall): 0.7 s later lightning strikes the spear: 70 damage at the
//                               heart falling to nothing at 4 m, a 1.2 s stagger, and a glyph circle that slows anyone
//                               crossing it for 3 s.
//   Blood of the Leopard        (passive) once a life, falling under a quarter of your health: a gold shell soaks the
//                               next 40 damage for 1.5 s.
//   Ancestor's Mark             (passive) whoever kills you is shown to everyone for 3 s.
//
// The requests ride the backpack's action word (Match.setPack) on codes no backpack slot uses (10–13), so the wire
// is unchanged. Pure and seeded like every module: the server and an offline phone decide; an online phone mirrors
// the events (for its buttons' cooldowns and the visuals: world/abilityFx.ts).

import { MOVE } from "../../config";
import { DOME } from "../../content/items";
import type { Contestant } from "../core/body";
import type { Match } from "../core/match";
import type { MatchEvent, RuleModule } from "../core/module";
import type { GadgetsModule } from "./gadgets";
import type { GunsModule } from "./guns";

export type AbilityKind = "step" | "ward" | "drum" | "ult" | "strike" | "shell" | "mark";

export const ABILITY = {
  ward: { code: 10, cool: 25 },
  drum: { code: 11, cool: 30, range: 15, s: 2 },
  step: { code: 12, charges: 2, cool: 12, dist: 6 },
  ult: { code: 13, full: 100, perDmg: 0.6, perKill: 25, perSecond: 0.4, range: 22, min: 4, delay: 0.7, r: 4, dmg: 70, stun: 1.2, slowS: 3, slow: 0.6 },
  shell: { below: 25, soak: 40, s: 1.5 },
  mark: { s: 3 },
} as const;
/** The backpack-word codes the abilities use (Match.setPack sends them here, not to the backpack). */
export const ABILITY_CODES: ReadonlySet<number> = new Set([ABILITY.ward.code, ABILITY.drum.code, ABILITY.step.code, ABILITY.ult.code]);

/** What the buttons show (the HUD): charges and seconds to wait, and the ultimate's charge (0–100). */
export interface AbilityHud {
  step: number;
  stepIn: number;
  ward: number;
  drum: number;
  ult: number;
}

export class AbilitiesModule implements RuleModule {
  readonly id = "abilities" as const;
  private n = 0;
  /** Leopard Step charges (fractional: recharging). */
  charges: number[] = [];
  /** When the Ward and the Drum are ready again (seconds of play). */
  wardAt: number[] = [];
  drumAt: number[] = [];
  /** The ultimate's charge, 0–100. */
  ult: number[] = [];
  private shellUsed: boolean[] = [];
  private shell: number[] = [];
  private shellUntil: number[] = [];
  /** Spears in flight (they strike at `at`), and the glyph circles burning where they struck. */
  private readonly strikes: { by: number; x: number; z: number; h: number; at: number }[] = [];
  private readonly circles: { by: number; x: number; z: number; until: number }[] = [];
  private botAt: number[] = [];

  init(m: Match): void {
    this.n = m.contestants.length;
    this.charges = new Array(this.n).fill(ABILITY.step.charges);
    this.wardAt = new Array(this.n).fill(0);
    this.drumAt = new Array(this.n).fill(0);
    this.ult = new Array(this.n).fill(0);
    this.shellUsed = new Array(this.n).fill(false);
    this.shell = new Array(this.n).fill(0);
    this.shellUntil = new Array(this.n).fill(0);
    this.botAt = new Array(this.n).fill(0);
  }

  /** The glyph circles slow whoever crosses them (before the bodies move). */
  pre(m: Match, _dt: number): void {
    const t = m.elapsed;
    for (let k = this.circles.length - 1; k >= 0; k--) if (this.circles[k].until <= t) this.circles.splice(k, 1);
    if (!this.circles.length) return;
    for (const c of m.contestants) {
      if (c.status !== "alive") continue;
      for (const g of this.circles) {
        const by = m.contestants[g.by];
        if (c.index === g.by || (by && m.sameSquad(by, c))) continue;
        if (Math.hypot(c.x - g.x, c.z - g.z) < ABILITY.ult.r) {
          m.slow(c, ABILITY.ult.slow);
          break;
        }
      }
    }
  }

  step(m: Match, dt: number): void {
    const t = m.elapsed;
    for (const c of m.contestants) {
      const i = c.index;
      this.charges[i] = Math.min(ABILITY.step.charges, this.charges[i] + dt / ABILITY.step.cool);
      if (c.status === "alive") this.ult[i] = Math.min(ABILITY.ult.full, this.ult[i] + ABILITY.ult.perSecond * dt);
      if (this.shell[i] > 0 && t >= this.shellUntil[i]) this.shell[i] = 0;
      if (m.mirror) continue;
      const code = m.takeAbility(c);
      if (code >= 0 && c.status === "alive" && !m.seated(c) && c.stun <= 0) this.use(m, c, code);
      if (c.bot && c.status === "alive") this.bot(m, c);
    }
    if (m.mirror) return;
    // the spears land
    for (let k = this.strikes.length - 1; k >= 0; k--) {
      const s = this.strikes[k];
      if (s.at > t) continue;
      this.strikes.splice(k, 1);
      const by = m.contestants[s.by] ?? null;
      m.emit({ type: "abl", id: by?.id ?? "", ab: "strike", x: s.x, z: s.z, h: s.h });
      this.circles.push({ by: s.by, x: s.x, z: s.z, until: t + ABILITY.ult.slowS });
      const guns = m.module<GunsModule>("guns");
      for (const o of m.contestants) {
        if (o.status !== "alive" || o === by || (by && m.sameSquad(by, o))) continue;
        const d = Math.hypot(o.x - s.x, o.z - s.z);
        if (d >= ABILITY.ult.r || !m.world.space.lineClear(s.x, s.z, o.x, o.z, s.h + 1)) continue;
        o.stun = Math.max(o.stun, ABILITY.ult.stun);
        o.sprinting = false;
      }
      guns?.blast(m, s.x, s.h + 1, s.z, ABILITY.ult.r, ABILITY.ult.dmg, by);
    }
  }

  private use(m: Match, c: Contestant, code: number): void {
    const i = c.index, t = m.elapsed;
    if (code === ABILITY.step.code) {
      if (this.charges[i] < 1) return;
      this.charges[i] -= 1;
      // the way you're going (the stick), else the way you face
      let dx = c.inX, dz = c.inZ;
      const l = Math.hypot(dx, dz);
      if (l < 0.2) { dx = Math.sin(c.heading); dz = Math.cos(c.heading); } else { dx /= l; dz /= l; }
      const v0 = Math.sqrt(2 * MOVE.decel * ABILITY.step.dist);
      c.vx = dx * v0;
      c.vz = dz * v0;
      c.sprinting = false;
      c.stun = Math.max(c.stun, v0 / MOVE.decel);
      m.emit({ type: "abl", id: c.id, ab: "step", x: c.x, z: c.z, h: c.h, dx, dz });
    } else if (code === ABILITY.ward.code) {
      if (t < this.wardAt[i] || m.effect(c, "dome") > 0) return;
      this.wardAt[i] = t + ABILITY.ward.cool;
      m.setEffect(c, "dome", DOME.s);
      m.emit({ type: "abl", id: c.id, ab: "ward", x: c.x, z: c.z, h: c.h });
    } else if (code === ABILITY.drum.code) {
      if (t < this.drumAt[i]) return;
      this.drumAt[i] = t + ABILITY.drum.cool;
      m.emit({ type: "abl", id: c.id, ab: "drum", x: c.x, z: c.z, h: c.h });
      const gd = m.module<GadgetsModule>("gadgets");
      const until = t + ABILITY.drum.s;
      for (const o of m.contestants) {
        if (o === c || o.status !== "alive" || m.sameSquad(c, o)) continue;
        if (gd?.camo(o.index)) continue;
        if (Math.hypot(o.x - c.x, o.z - c.z) > ABILITY.drum.range) continue;
        gd?.reveals.push({ by: c.index, tg: o.index, until });
        m.emit({ type: "reveal", id: c.id, tg: o.id, until });
      }
    } else if (code === ABILITY.ult.code) {
      if (this.ult[i] < ABILITY.ult.full) return;
      this.ult[i] = 0;
      const p = this.landing(m, c);
      this.strikes.push({ by: i, x: p.x, z: p.z, h: p.h, at: t + ABILITY.ult.delay });
      m.emit({ type: "abl", id: c.id, ab: "ult", x: p.x, z: p.z, h: p.h, at: t + ABILITY.ult.delay });
    }
  }

  /** Where the spear lands: along the aim, as far as the pitch says (level or up: the most), short of a wall. */
  private landing(m: Match, c: Contestant, at?: { x: number; z: number }): { x: number; z: number; h: number } {
    let dist: number = ABILITY.ult.range;
    let dx: number, dz: number;
    if (at) {
      dx = at.x - c.x;
      dz = at.z - c.z;
      dist = Math.min(ABILITY.ult.range, Math.hypot(dx, dz));
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
    } else {
      const a = m.aims[c.index];
      // (the aim's yaw: 0 looks down −z, + turns left)
      dx = -Math.sin(a.yaw);
      dz = -Math.cos(a.yaw);
      if (a.pitch > 0.05) dist = Math.min(dist, 1.6 / Math.tan(a.pitch));
      dist = Math.max(ABILITY.ult.min, dist);
    }
    let x = c.x, z = c.z;
    for (let s = 1; s <= dist; s += 1) {
      const nx = c.x + dx * s, nz = c.z + dz * s;
      if (!m.world.space.lineClear(c.x, c.z, nx, nz, c.h + 1.2)) break;
      x = nx;
      z = nz;
    }
    return { x, z, h: m.world.space.floorAt(x, z, c.h + 1).h };
  }

  /** Bots: the ultimate at a rival in range, a Leopard Step away when hurt. */
  private bot(m: Match, c: Contestant): void {
    const i = c.index, t = m.elapsed;
    if (t < this.botAt[i]) return;
    this.botAt[i] = t + 0.5 + (i % 5) * 0.1;
    if (this.ult[i] >= ABILITY.ult.full) {
      let best: Contestant | null = null, bd: number = ABILITY.ult.range;
      for (const o of m.contestants) {
        if (o === c || o.status !== "alive" || m.sameSquad(c, o)) continue;
        const d = Math.hypot(o.x - c.x, o.z - c.z);
        if (d >= 6 && d < bd && m.world.space.lineClear(c.x, c.z, o.x, o.z, c.h + 1.2)) { bd = d; best = o; }
      }
      if (best) {
        this.ult[i] = 0;
        const p = this.landing(m, c, best);
        this.strikes.push({ by: i, x: p.x, z: p.z, h: p.h, at: t + ABILITY.ult.delay });
        m.emit({ type: "abl", id: c.id, ab: "ult", x: p.x, z: p.z, h: p.h, at: t + ABILITY.ult.delay });
        return;
      }
    }
    const g = m.module<GunsModule>("guns");
    if (g && this.charges[i] >= 1 && g.hp[i] < 40 && t - (g.hurtAt[i] ?? -9) < 0.6) this.use(m, c, ABILITY.step.code);
  }

  /** guns.ts hurt: how much of a hit gets through the gold shell (Blood of the Leopard). */
  soak(m: Match, c: Contestant, amount: number): number {
    const i = c.index;
    if (this.shell[i] <= 0 || m.elapsed >= this.shellUntil[i]) return amount;
    const s = Math.min(this.shell[i], amount);
    this.shell[i] -= s;
    return amount - s;
  }

  onEvent(m: Match, e: MatchEvent): void {
    if (m.mirror) return;
    this.charge(m, e);
    if (e.type === "dmg") {
      const c = m.get(e.tg);
      if (!c || c.status !== "alive") return;
      const i = c.index;
      if (!this.shellUsed[i] && e.hp > 0 && e.hp < ABILITY.shell.below) {
        this.shellUsed[i] = true;
        this.shell[i] = ABILITY.shell.soak;
        this.shellUntil[i] = m.elapsed + ABILITY.shell.s;
        m.emit({ type: "abl", id: c.id, ab: "shell", x: c.x, z: c.z, h: c.h });
      }
    } else if (e.type === "kill" && e.by && e.by !== e.tg) {
      // Ancestor's Mark: everyone sees the killer for 3 s
      const by = m.get(e.by);
      if (!by || by.status !== "alive") return;
      const until = m.elapsed + ABILITY.mark.s;
      m.module<GadgetsModule>("gadgets")?.reveals.push({ by: -1, tg: by.index, until });
      m.emit({ type: "reveal", id: e.tg, tg: by.id, until, all: true });
      m.emit({ type: "abl", id: e.tg, ab: "mark", x: by.x, z: by.z, h: by.h });
    } else if (e.type === "respawn") {
      const c = m.get(e.id);
      if (c) this.shellUsed[c.index] = false;
    }
  }

  /** The ultimate's charge from damage dealt and kills (the server, and an online phone's copy alike). */
  private charge(m: Match, e: MatchEvent): void {
    if (e.type === "dmg" && e.by && e.by !== e.tg) {
      const by = m.get(e.by);
      if (by) this.ult[by.index] = Math.min(ABILITY.ult.full, this.ult[by.index] + e.amt * ABILITY.ult.perDmg);
    } else if (e.type === "kill" && e.by && e.by !== e.tg) {
      const by = m.get(e.by);
      if (by) this.ult[by.index] = Math.min(ABILITY.ult.full, this.ult[by.index] + ABILITY.ult.perKill);
    }
  }

  /** The online phone's copy: the cooldowns, the ultimate's charge, the ward (its dome follows the effect). */
  apply(m: Match, e: MatchEvent): void {
    this.charge(m, e);
    if (e.type !== "abl") return;
    const c = m.get(e.id);
    if (!c) return;
    const i = c.index, t = m.elapsed;
    if (e.ab === "step") this.charges[i] = Math.max(0, this.charges[i] - 1);
    else if (e.ab === "ward") {
      this.wardAt[i] = t + ABILITY.ward.cool;
      m.setEffect(c, "dome", DOME.s);
    } else if (e.ab === "drum") this.drumAt[i] = t + ABILITY.drum.cool;
    else if (e.ab === "ult") this.ult[i] = 0;
  }

  /** The buttons' state for body i. */
  hud(m: Match, i: number): AbilityHud {
    const t = m.elapsed, ch = this.charges[i] ?? 0;
    return {
      step: Math.floor(ch),
      stepIn: ch >= ABILITY.step.charges ? 0 : (1 - (ch % 1)) * ABILITY.step.cool,
      ward: Math.max(0, (this.wardAt[i] ?? 0) - t),
      drum: Math.max(0, (this.drumAt[i] ?? 0) - t),
      ult: this.ult[i] ?? 0,
    };
  }
}
