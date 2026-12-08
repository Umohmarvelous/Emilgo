// v9 (the owner: "the screen needs to feel alive with information ... COD feel, a custom visual look"):
//
//   damage numbers   "29" rising off whoever you hit, from where they stand: white on the body, gold and bigger
//                    on the head, ice-blue with a crack when their armour breaks; hits in a burst add up on
//                    the same number (it grows) instead of stacking a column of them
//   hit direction    up to four arcs round the centre, one per shooter, each turning with you while it lasts
//                    (from the shooter's spot, not a frozen angle), brighter for a heavy hit
//   badges           a plate drops in at the top for a slick moment: HEADSHOT, DOUBLE / TRIPLE / MULTI KILL,
//                    LONGSHOT, FIRST BLOOD, POINT BLANK, REVENGE, ARMOUR BREAK; queued, one at a time
//
// Pools, transforms and opacity only: nothing is created per hit; a frame touches only what is live.

import { el } from "./dom";
import { t } from "./i18n";

const NUMS = 10;
const ARCS = 4;
const NUM_LIFE = 0.85;
const NUM_MERGE = 0.6;
const ARC_LIFE = 1.4;
const BADGE_HOLD = 1.5;

interface Num {
  el: HTMLElement;
  /** Who it's over, and where in the world (followed while it rises). */
  who: string;
  x: number;
  y: number;
  z: number;
  at: number;
  amt: number;
  kind: "body" | "head" | "break";
  live: boolean;
}

interface Arc {
  el: HTMLElement;
  who: string;
  x: number;
  z: number;
  at: number;
  live: boolean;
}

export type BadgeId = "headshot" | "double" | "triple" | "multi" | "longshot" | "first" | "blank" | "revenge" | "break" | "wave" | "cleared" | "gate" | "rounds" | "checkpoint" | "heat" | "terminal";

const BADGES: Record<BadgeId, { label: string; sub?: string; tier: number }> = {
  headshot: { label: "Headshot", tier: 1 },
  double: { label: "Double kill", tier: 2 },
  triple: { label: "Triple kill", tier: 3 },
  multi: { label: "Multi kill", tier: 3 },
  longshot: { label: "Longshot", tier: 2 },
  first: { label: "First blood", tier: 2 },
  blank: { label: "Point blank", tier: 1 },
  revenge: { label: "Revenge", tier: 2 },
  break: { label: "Armour break", tier: 1 },
  // 7 Dec 2026: the swarm (Play Solo).
  wave: { label: "Swarm incoming", tier: 2 },
  cleared: { label: "Wave cleared", tier: 3 },
  // 8 Dec 2026 (C14): the terminal run (Play Solo).
  gate: { label: "Mannequins ahead", tier: 2 },
  rounds: { label: "Rounds loaded", tier: 2 },
  checkpoint: { label: "Checkpoint", tier: 1 },
  heat: { label: "Final stretch", tier: 3 },
  terminal: { label: "Terminal reached", tier: 3 },
};

export class Juice {
  readonly root = el("div", "jc-layer");
  private readonly nums: Num[] = [];
  private readonly arcs: Arc[] = [];
  private readonly badge = el("div", "jc-badge");
  private readonly badgeLabel = el("b");
  private readonly badgeSub = el("small");
  private readonly queue: { id: BadgeId; sub: string }[] = [];
  private badgeUntil = 0;

  constructor() {
    for (let k = 0; k < NUMS; k++) {
      const e = el("div", "jc-num");
      this.root.append(e);
      this.nums.push({ el: e, who: "", x: 0, y: 0, z: 0, at: 0, amt: 0, kind: "body", live: false });
    }
    for (let k = 0; k < ARCS; k++) {
      const e = el("div", "jc-arc");
      e.append(el("i"));
      this.root.append(e);
      this.arcs.push({ el: e, who: "", x: 0, z: 0, at: 0, live: false });
    }
    const chev = el("span", "jc-chev");
    this.badge.append(chev, this.badgeLabel, this.badgeSub);
    this.root.append(this.badge);
  }

  /** You hit `who` (standing at x, y, z) for `amt`. */
  damage(now: number, who: string, x: number, y: number, z: number, amt: number, kind: "body" | "head" | "break"): void {
    if (amt <= 0) return;
    // A burst on the same body adds up on its number.
    let n = this.nums.find((q) => q.live && q.who === who && now - q.at < NUM_MERGE);
    if (n) {
      n.amt += amt;
      if (kind !== "body") n.kind = kind;
    } else {
      n = this.nums.find((q) => !q.live) ?? this.nums.reduce((a, b) => (a.at < b.at ? a : b));
      n.who = who;
      n.amt = amt;
      n.kind = kind;
      n.live = true;
      // A little sideways scatter so two bodies close together don't share a column.
      n.el.style.setProperty("--dx", `${Math.round((Math.random() - 0.5) * 28)}px`);
    }
    n.x = x;
    n.y = y;
    n.z = z;
    n.at = now;
    n.el.textContent = String(Math.round(n.amt));
    n.el.className = `jc-num on ${n.kind}`;
    n.el.style.setProperty("--k", String(Math.min(1.6, 1 + n.amt / 160)));
  }

  /** You were hit by `who` from (x, z). */
  hurtFrom(now: number, who: string, x: number, z: number, heavy: boolean): void {
    let a = this.arcs.find((q) => q.live && q.who === who);
    if (!a) a = this.arcs.find((q) => !q.live) ?? this.arcs.reduce((p, q) => (p.at < q.at ? p : q));
    a.who = who;
    a.x = x;
    a.z = z;
    a.at = now;
    a.live = true;
    a.el.classList.toggle("heavy", heavy);
    a.el.classList.remove("on");
    void a.el.offsetWidth;
    a.el.classList.add("on");
  }

  /** A badge (queued behind one on screen). `sub`: a line under it ("42 m", a name). */
  award(id: BadgeId, sub = ""): void {
    if (this.queue.length >= 3) this.queue.shift();
    // A bigger streak replaces a smaller one still waiting.
    if (id === "triple" || id === "multi") {
      for (let k = this.queue.length - 1; k >= 0; k--) if (this.queue[k].id === "double" || this.queue[k].id === "triple") this.queue.splice(k, 1);
    }
    this.queue.push({ id, sub });
  }

  /**
   * Each frame: numbers follow their body up and fade; arcs turn with you; the next badge shows.
   * `project` gives a world point's screen px (null: behind you); `yaw` your view's heading; `me` where you are.
   */
  frame(now: number, project: (x: number, y: number, z: number) => { x: number; y: number } | null, me: { x: number; z: number }, yaw: number): void {
    for (const n of this.nums) {
      if (!n.live) continue;
      const age = now - n.at;
      if (age > NUM_LIFE) {
        n.live = false;
        n.el.classList.remove("on");
        continue;
      }
      const p = project(n.x, n.y, n.z);
      if (!p) {
        n.el.style.opacity = "0";
        continue;
      }
      const rise = age * 46;
      n.el.style.opacity = age > NUM_LIFE * 0.6 ? ((NUM_LIFE - age) / (NUM_LIFE * 0.4)).toFixed(2) : "1";
      n.el.style.transform = `translate(calc(${p.x.toFixed(1)}px + var(--dx, 0px) - 50%), ${(p.y - rise).toFixed(1)}px) scale(var(--k, 1))`;
    }
    const fwd = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
    for (const a of this.arcs) {
      if (!a.live) continue;
      if (now - a.at > ARC_LIFE) {
        a.live = false;
        a.el.classList.remove("on");
        continue;
      }
      const ang = Math.atan2(a.x - me.x, a.z - me.z);
      const rel = -Math.atan2(Math.sin(ang - fwd), Math.cos(ang - fwd));
      a.el.style.transform = `rotate(${rel.toFixed(3)}rad)`;
    }
    if (now >= this.badgeUntil && this.queue.length) {
      const b = this.queue.shift()!;
      const def = BADGES[b.id];
      this.badgeLabel.textContent = t(def.label).toUpperCase();
      this.badgeSub.textContent = b.sub;
      this.badge.className = `jc-badge t${def.tier}`;
      void this.badge.offsetWidth;
      this.badge.classList.add("on");
      this.badgeUntil = now + BADGE_HOLD;
    } else if (now >= this.badgeUntil && this.badge.classList.contains("on")) {
      this.badge.classList.remove("on");
    }
  }

  clear(): void {
    for (const n of this.nums) {
      n.live = false;
      n.el.classList.remove("on");
    }
    for (const a of this.arcs) {
      a.live = false;
      a.el.classList.remove("on");
    }
    this.queue.length = 0;
    this.badge.classList.remove("on");
  }

  dispose(): void {
    this.root.remove();
  }
}
