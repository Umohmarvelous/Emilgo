// HUD A, "Field Kit" (v4 Phase 3, the owner's pick), for Free For All and
// Dead Streets. Diegetic first: what an operator would carry.
//
//   top left      the wrist watch: the zone's clock (Free For All) or the
//                 run's (Dead Streets) in amber, an arc of how much is left,
//                 and a line under it (zone · players left, bleed in …);
//                 beside it the plate carrier: armour as plates (25 each,
//                 a part-plate cracked) and a line (armour, the torch)
//   right         the radio: the feed, left of the minimap (the old game's,
//                 kept as it was)
//   the edges     from HUD C: red when hurt (a flash on each hit, a steady
//                 pulse under 30 health), orange heat outside the zone
//   in the world  a zombie's health over its head while it's being shot
//
// The centre (health and armour round the crosshair) and the weapon are the
// gun HUD's (combat.ts). Transforms and opacity only.

import { el } from "./dom";
import { t } from "./i18n";
import { icon } from "./icons";

export interface FieldKitState {
  /** The watch: its big number, the line under it, how much is left (0 … 1), urgent. */
  watch: { big: string; line: string; arc: number; urgent: boolean };
  /** Armour points and the most (a plate is 25). */
  armour: number;
  armourMax: number;
  /** The line under the plates ("ARMOUR 75", "TORCH 48%"). */
  tag: string;
  /** Health 0 … 1 (the red edge), outside the zone 0 … 1 (the orange). */
  health: number;
  heat: number;
  doomed: boolean;
}

/** A bar over a zombie: where on screen (px), its life (0 … 1), shown or not. */
export interface ZombieBar {
  x: number;
  y: number;
  v: number;
  on: boolean;
  /** Masked: only a head shot puts it down. */
  masked: boolean;
}

const PLATE = 25;
const BARS = 10;

export class FieldKit {
  readonly root = el("div", "fieldkit-layer");
  /**
   * v9 (the owner: "the timer ... replaced with the user's profile, just like cod-mobile"): the watch is now a
   * profile plate: your picture, name and rank, kills, with the zone's clock and its bar kept inside it.
   */
  private readonly watch = el("div", "fk-pro");
  private readonly av = el("div", "fk-pro-av");
  private readonly nameEl = el("b", "fk-pro-n");
  private readonly rankEl = el("span", "fk-pro-r");
  private readonly killsEl = el("span", "fk-pro-k");
  private readonly arc = el("div", "fk-pro-bar");
  private readonly big = el("span", "fk-pro-t");
  private readonly line = el("span", "fk-pro-l");
  private kills = -1;
  /** D12: the score lines (kills, alive) and their bars. */
  private readonly scK = el("b", "fk-sc-n");
  private readonly scKBar = el("s");
  private readonly scA = el("b", "fk-sc-n");
  private readonly scABar = el("s");
  private scoreKey = "";
  private readonly rig = el("div", "fk-rig");
  private readonly plates = el("div", "fk-plates");
  private readonly tag = el("div", "fk-tag");
  private readonly hurtEl = el("div", "fk-hurt");
  private readonly flashEl = el("div", "fk-flash");
  private readonly heatEl = el("div", "fk-heat");
  private readonly bars: HTMLElement[] = [];
  private last = "";
  private platesKey = "";

  constructor() {
    // v11 (row 17, the owner: "re-work the profile hud at the top left"): one sci-fi plate, nothing loose beside it.
    //   ┌[pic]┐ NAME                      ⌖ 3
    //   │ ◆   │ ROOKIE I
    //   └─────┘ ⏱ 1:57  ZONE CLOSING
    //           ▮▮▮▮▮▮▯▯▯▯ (the zone's time left, in ten cells)
    //           ARMOUR ▮▮▯▯▯▯ 30
    const head = el("div", "fk-pro-head");
    const kills = el("span", "fk-pro-kw");
    kills.innerHTML = icon("target", "", 10);
    kills.append(this.killsEl);
    head.append(this.nameEl, kills);
    const zone = el("div", "fk-pro-z");
    const zi = el("span", "fk-pro-zi");
    zi.innerHTML = icon("timer", "", 10);
    zone.append(zi, this.big, this.line);
    const main = el("div", "fk-pro-main");
    main.append(head, this.rankEl, zone, this.arc, this.rig);
    for (let k = 0; k < 10; k++) this.arc.append(el("i"));
    const frame = el("div", "fk-pro-frame");
    frame.append(this.av, el("i", "fk-pro-gem"));
    // 8 Dec 2026 (D12, the owner: "the profile section ... should look like the the reference style ... copy the design but not
    // exactly, removing the YOU, rookie I and more irrelevant information"): the reference's corner. The emblem (your
    // picture in a round badge) with the clock under it; beside it two score lines (your kills in blue, who's still
    // in in red, each with its bar) and the zone's line under them. The name, rank and armour aren't drawn here (the
    // armour is round the crosshair and over the health bar).
    const emb = el("div", "fk-emb");
    const clock = el("div", "fk-emb-t");
    clock.append(this.big);
    emb.append(frame, clock);
    const sc = el("div", "fk-sc");
    const row = (cls: string, n: HTMLElement, bar: HTMLElement) => {
      const r = el("div", `fk-sc-row ${cls}`);
      const b = el("i", "fk-sc-bar");
      b.append(bar);
      r.append(n, b);
      return r;
    };
    sc.append(row("mine", this.scK, this.scKBar), row("them", this.scA, this.scABar), this.line);
    this.watch.classList.add("prohud");
    this.watch.append(emb, sc, main, el("i", "fk-pro-scan"));
    this.rig.append(this.tag, this.plates);
    this.root.append(this.heatEl, this.hurtEl, this.flashEl, this.watch);
    for (let k = 0; k < BARS; k++) {
      const b = el("div", "fk-zbar");
      b.append(el("i"));
      this.bars.push(b);
      this.root.append(b);
    }
    this.root.hidden = true;
  }

  /** Who you are (once a match): the avatar box's inner HTML (a preset's SVG or an <img>), or null for an initial. */
  setProfile(name: string, rank: string, avatar: string | null): void {
    this.nameEl.textContent = name;
    this.rankEl.textContent = rank.toUpperCase();
    if (avatar) this.av.innerHTML = avatar;
    else this.av.textContent = (name.trim()[0] ?? "?").toUpperCase();
  }

  /** Your kills this match, on the plate. */
  setKills(n: number): void {
    if (n === this.kills) return;
    this.kills = n;
    this.killsEl.textContent = `${n}`;
    this.killsEl.classList.toggle("on", n > 0);
  }

  /** D12: your kills and who's still in (of how many), on the score lines. */
  setScore(kills: number, alive: number, total: number): void {
    const key = `${kills}|${alive}|${total}`;
    if (key === this.scoreKey) return;
    this.scoreKey = key;
    this.scK.textContent = `${kills}`;
    this.scA.textContent = `${alive}`;
    const n = Math.max(1, total);
    this.scKBar.style.transform = `scaleX(${Math.min(1, kills / Math.max(1, n - 1)).toFixed(3)})`;
    this.scABar.style.transform = `scaleX(${Math.min(1, alive / n).toFixed(3)})`;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  update(s: FieldKitState): void {
    const key = `${s.watch.big}|${s.watch.line}|${s.watch.urgent}`;
    if (key !== this.last) {
      this.last = key;
      this.big.textContent = s.watch.big;
      this.line.textContent = s.watch.line.toUpperCase();
      this.watch.classList.toggle("urgent", s.watch.urgent);
    }
    // The zone's time left in ten cells (the last one lit dims as it drains).
    const a = Math.max(0, Math.min(1, s.watch.arc)) * 10;
    const cells = this.arc.children;
    for (let k = 0; k < cells.length; k++) {
      const v = Math.max(0, Math.min(1, a - k));
      const st = (cells[k] as HTMLElement).style;
      const o = v >= 1 ? "1" : v > 0 ? (0.25 + 0.75 * v).toFixed(2) : "";
      if (st.opacity !== o) st.opacity = o;
      (cells[k] as HTMLElement).classList.toggle("on", v > 0);
    }
    // Plates: whole, cracked (part), gone.
    const n = Math.ceil(s.armourMax / PLATE);
    let pk = "";
    for (let k = 0; k < n; k++) {
      const v = Math.max(0, Math.min(1, (s.armour - k * PLATE) / PLATE));
      pk += v >= 0.999 ? "f" : v > 0.01 ? "c" : "o";
    }
    if (pk !== this.platesKey) {
      this.platesKey = pk;
      this.plates.innerHTML = [...pk].map((c) => `<i class="${c === "f" ? "" : c === "c" ? "cracked" : "off"}"></i>`).join("");
    }
    this.tag.textContent = s.tag;
    // Hurt: a steady red below 60 health, pulsing below 30.
    const low = s.health < 0.6 ? (0.6 - s.health) / 0.6 : 0;
    this.hurtEl.style.opacity = (low * 0.85).toFixed(2);
    this.hurtEl.classList.toggle("pulse", s.health < 0.3 && s.health > 0);
    this.heatEl.style.opacity = Math.min(1, s.heat).toFixed(2);
    this.heatEl.classList.toggle("doomed", s.doomed);
  }

  /** A hit on you: the edge flashes red. */
  hurt(): void {
    const f = this.flashEl;
    f.classList.remove("on");
    void f.offsetWidth;
    f.classList.add("on");
  }

  /** The zombies' bars this frame (the nearest few being shot). */
  zombies(list: readonly ZombieBar[]): void {
    for (let k = 0; k < BARS; k++) {
      const b = this.bars[k];
      const z = list[k];
      if (!z || !z.on) {
        if (!b.classList.contains("hide")) b.classList.add("hide");
        continue;
      }
      b.classList.remove("hide");
      b.style.transform = `translate(${z.x.toFixed(1)}px, ${z.y.toFixed(1)}px)`;
      (b.firstElementChild as HTMLElement).style.transform = `scaleX(${Math.max(0, Math.min(1, z.v)).toFixed(3)})`;
      b.classList.toggle("low", z.v < 0.3);
      b.classList.toggle("masked", z.masked);
    }
  }

  dispose(): void {
    this.root.remove();
  }
}

/** "Players left" in the watch's line. */
export function leftLine(n: number): string {
  return `${n} ${t("left")}`;
}
