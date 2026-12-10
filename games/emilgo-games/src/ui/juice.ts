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
//   kills (10 Dec 2026, the owner: "the numbers that add up when I kill these mannequins should have more appealing and
//   cinematic effects like CODM"):
//                    a kill marker at the crosshair (a skull in a ring that snaps in, a red slash, the streak's count),
//                    "+100" bursting gold off the body and rising, and a tally beside the crosshair, the kill's points
//                    line by line (KILL, HEADSHOT, STREAK) and their total counting up as a chain goes on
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
const XPS = 5;
const XP_LIFE = 1.15;
/** A chain of kills: each within this long of the last (s) adds to the tally. */
const CHAIN = 3.2;
const TALLY_ROWS = 4;
/** Points: a kill, a headshot on top, each kill more in a chain. */
export const KILL_PTS = { kill: 100, head: 50, streak: 25 } as const;
const SKULL = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle class="rg" cx="32" cy="32" r="27"/><path class="sk" d="M32 13c-10.5 0-18 7.4-18 17.2 0 6 2.8 10.2 6.8 12.6V49c0 1.6 1.3 2.9 2.9 2.9h2.2v-4.4h3v4.4h6.2v-4.4h3v4.4h2.2c1.6 0 2.9-1.3 2.9-2.9v-6.2c4-2.4 6.8-6.6 6.8-12.6C50 20.4 42.5 13 32 13zm-7.6 25.2a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm15.2 0a5 5 0 1 1 0-10 5 5 0 0 1 0 10zM32 44l-3-5h6z"/><path class="x" d="M14 14L50 50M50 14L14 50"/></svg>`;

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

/** `kit`: the run's and the swarm's lines, drawn as the HUD's own plates (Field Kit: the mono type, the ink, the amber). */
const BADGES: Record<BadgeId, { label: string; sub?: string; tier: number; kit?: boolean }> = {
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
  wave: { label: "Swarm incoming", tier: 2, kit: true },
  cleared: { label: "Wave cleared", tier: 3, kit: true },
  // 8 Dec 2026 (C14): the terminal run (Play Solo).
  gate: { label: "Enemies ahead", tier: 2, kit: true },
  rounds: { label: "Rounds loaded", tier: 2, kit: true },
  checkpoint: { label: "Checkpoint", tier: 1, kit: true },
  heat: { label: "Final stretch", tier: 3, kit: true },
  terminal: { label: "Terminal reached", tier: 3, kit: true },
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
  private readonly xps: { el: HTMLElement; x: number; y: number; z: number; at: number; live: boolean }[] = [];
  private readonly mark = el("div", "jc-kmark");
  private readonly markN = el("b", "jc-kn");
  private readonly tally = el("div", "jc-tally");
  private readonly tallyTotal = el("b", "jc-tt");
  private readonly tallyRows: HTMLElement[] = [];
  private chainAt = -Infinity;
  private chainN = 0;
  private total = 0;
  private shown = 0;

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
    for (let k = 0; k < XPS; k++) {
      const e = el("div", "jc-xp");
      this.root.append(e);
      this.xps.push({ el: e, x: 0, y: 0, z: 0, at: 0, live: false });
    }
    this.mark.innerHTML = SKULL;
    this.mark.append(this.markN);
    this.root.append(this.mark);
    for (let k = 0; k < TALLY_ROWS; k++) {
      const r = el("div", "jc-tr");
      this.tallyRows.push(r);
      this.tally.append(r);
    }
    this.tally.prepend(this.tallyTotal);
    this.root.append(this.tally);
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

  /**
   * You killed someone standing at (x, y, z): the kill marker, the points bursting off them, the tally. Returns the
   * chain's count so far (1 a lone kill).
   */
  kill(now: number, x: number, y: number, z: number, head = false): number {
    this.chainN = now - this.chainAt <= CHAIN ? this.chainN + 1 : 1;
    this.chainAt = now;
    if (this.chainN === 1) {
      this.total = 0;
      this.shown = 0;
      for (const r of this.tallyRows) r.className = "jc-tr";
    }
    const rows: [string, number][] = [[t("Kill"), KILL_PTS.kill]];
    if (head) rows.push([t("Headshot"), KILL_PTS.head]);
    if (this.chainN >= 2) rows.push([`${t("Streak")} ×${this.chainN}`, KILL_PTS.streak * (this.chainN - 1)]);
    const pts = rows.reduce((a, [, p]) => a + p, 0);
    this.total += pts;
    // the tally: the newest lines in at the top, the oldest out
    for (const [label, p] of rows.reverse()) {
      const r = this.tallyRows.pop()!;
      r.innerHTML = `<span>${label}</span><i>+${p}</i>`;
      r.className = "jc-tr";
      void r.offsetWidth;
      r.className = "jc-tr on";
      this.tallyRows.unshift(r);
      this.tally.insertBefore(r, this.tallyTotal.nextSibling);
    }
    this.tally.classList.remove("on", "bump");
    void this.tally.offsetWidth;
    this.tally.classList.add("on", "bump");
    // the points off the body
    const xp = this.xps.find((q) => !q.live) ?? this.xps.reduce((a, b) => (a.at < b.at ? a : b));
    xp.x = x;
    xp.y = y;
    xp.z = z;
    xp.at = now;
    xp.live = true;
    xp.el.textContent = `+${pts}`;
    xp.el.className = `jc-xp${head ? " head" : ""}${this.chainN >= 3 ? " big" : ""}`;
    void xp.el.offsetWidth;
    xp.el.classList.add("on");
    // the marker
    this.markN.textContent = this.chainN >= 2 ? String(this.chainN) : "";
    this.mark.className = `jc-kmark${head ? " head" : ""}${this.chainN >= 2 ? " chain" : ""}`;
    void this.mark.offsetWidth;
    this.mark.classList.add("on");
    return this.chainN;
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
    for (const q of this.xps) {
      if (!q.live) continue;
      const age = now - q.at;
      if (age > XP_LIFE) {
        q.live = false;
        q.el.classList.remove("on");
        continue;
      }
      const p = project(q.x, q.y, q.z);
      if (!p) {
        q.el.style.opacity = "0";
        continue;
      }
      q.el.style.opacity = "";
      q.el.style.left = `${p.x.toFixed(1)}px`;
      q.el.style.top = `${(p.y - age * 38).toFixed(1)}px`;
    }
    // the tally counts up to its total, then goes once the chain is cold
    if (this.shown < this.total) {
      this.shown = Math.min(this.total, this.shown + Math.max(4, (this.total - this.shown) * 0.18));
      this.tallyTotal.textContent = String(Math.round(this.shown));
    }
    if (this.tally.classList.contains("on") && now - this.chainAt > CHAIN) this.tally.classList.remove("on", "bump");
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
      this.badge.className = `jc-badge t${def.tier}${def.kit ? " fk" : ""}`;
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
    for (const q of this.xps) {
      q.live = false;
      q.el.classList.remove("on");
    }
    this.tally.classList.remove("on", "bump");
    this.mark.classList.remove("on");
    this.chainN = 0;
    this.chainAt = -Infinity;
  }

  dispose(): void {
    this.root.remove();
  }
}
