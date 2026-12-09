// The open worlds' HUD (SPEC-V3 §3.3, §7, Phase 3), over the shared one
// (hud.ts): what the zone, items and Airfall need on screen. Same language as
// the rest: small type, white with a dark outline, glass only on buttons.
//
//   top right, under the map   the zone: when it closes, or that it's closing
//   top centre, under the feed the exposure meter (outside the zone only)
//   centre right               interact: pick up / take from the bag / hold to
//                              open, with the hold's ring
//   top right                  the backpack button; it opens a radial of the
//                              slots round the middle of the screen (the game
//                              goes on: it never pauses). Tap a slot, then Use
//                              or Drop.
//   bottom centre              what's working on you now (Kola Rush 7 s …)
//   the whole screen           a warm tint outside the zone, a heat flash when
//                              the laser hits near you; out: when you're back

import { ITEM_DEFS, type ItemId, PORTAL_SLOT, WARD_SLOT } from "../content/items";
import { ABILITY, ABILITY_CODES, type AbilityHud } from "../game/modules/abilities";
import { el, fmtTime } from "./dom";
import { getLang, t } from "./i18n";
import { hudIcon, icon } from "./icons";
import { VEHICLES } from "../config";

export interface PlayHudState {
  /** The zone: seconds until the next circle starts closing (−1: none coming), closing now. */
  zone: { closesIn: number; closing: boolean; final: boolean } | null;
  /** 0 … 1; outside the circle; the laser coming down. */
  exposure: number;
  outside: boolean;
  doomed: boolean;
  /** The open world's zone: seconds left before it starts to hurt. */
  graceLeft?: number;
  pack: readonly (ItemId | null)[];
  /** v10 (row 3): Glyph Shields on the counter. */
  wards?: number;
  /** 1 Dec 2026: the mythic abilities' state (game/modules/abilities.ts hud); absent: no abilities in this mode. */
  abl?: AbilityHud;
  /** v10 (row 15): Glyph Portals on the counter, and whether one is opening. */
  portals?: number;
  /** v10 (row 5): in the edge's restricted band: seconds left, and how much "signal" is left (1 at the band's
   * inner line, 0 at the world's end). null: not in it. */
  edge?: { left: number; signal: number } | null;
  /** What interact would do now (Free For All adds: search a stash spot, pick up a street prop, named in `label`). */
  target: { kind: "item" | "bag" | "crate" | "stash" | "prop" | "car" | "job"; item?: ItemId; left?: number; label?: string; progress: number; /** v7: the icon a job shows (it shows no words): "chest", "upload", "hand"… */ ico?: string } | null;
  effects: readonly { key: string; left: number }[];
  /** Out: seconds until back (−1: not coming back); alive: −2. */
  respawn: number;
  /** 0 … 1: a laser just hit close by. */
  heat: number;
  /** Free For All: the mode's objective in a line ("Hold it: 6 s"), or "". */
  objective?: string;
  /**
   * In a car (vehicles): its tank (0 … 1), how bad it is (0 clean … 3 on
   * fire), seconds until it blows (−1: it isn't burning), someone pulling
   * the driver out, the radio's station.
   */
  car?: { fuel: number; state: number; blowIn: number; hijack: boolean; radio: string } | null;
  /** Inside a Smoke Pot's cloud: the screen greys (Phase 6). */
  smoke?: boolean;
}

/** An item's icon. */
export const ITEM_ICON: Record<ItemId, string> = {
  kola: "kola", zobo: "zobo", "big-bag": "bigbag", "zone-shield": "umbrella", "pepper-soup": "bundle", "iron-wrapper": "bundle",
  "smoke-pot": "fog", "banana-peel": "trip", "pepper-powder": "fire", megaphone: "horn", slipper: "bundle", "decoy-flag": "flag",
  "talking-drum": "signal", "aso-ebi": "outfit", "golden-slipper": "bundle", jerrycan: "fuel", "danfo-key": "car",
  zanku: "dance", shaku: "fire", odogwu: "crown", breakdance: "dance",
  "titan-serum": "serum", "map-print": "map", "strength-booster": "fist", "speed-booster": "bolt", "med-kit": "heal",
  "fools-gold": "fool", "glyph-shield": "glyph", "glyph-portal": "portal",
};

export function itemName(k: ItemId): string {
  const n = ITEM_DEFS[k].name;
  return getLang() === "pcm" && n.pcm ? n.pcm : n.en;
}

function itemWhat(k: ItemId): string {
  const w = ITEM_DEFS[k].what;
  return getLang() === "pcm" && w.pcm ? w.pcm : w.en;
}

const EFFECT_NAME: Record<string, { item: ItemId; label: string }> = {
  // v6 max: the boosters (the Adrenaline Shot is out of every table, so "speed" is the Speed Booster's now).
  speed: { item: "speed-booster", label: "Speed" },
  heal: { item: "med-kit", label: "Med Kit" },
  ward: { item: "glyph-shield", label: "Glyph Shield" },
  portal: { item: "glyph-portal", label: "Glyph Portal" },
  strength: { item: "strength-booster", label: "Strength" },
  shield: { item: "zone-shield", label: "Zone Shield" },
  bait: { item: "zanku", label: "Wobble Bait" },
  shaku: { item: "shaku", label: "Shuffle Shield" },
  pose: { item: "odogwu", label: "Hero Pose" },
  print: { item: "map-print", label: "Map Print" },
};

export class PlayHud {
  readonly root = el("div", "playhud");
  /** What the last update showed (HUD A's watch and heat edge read it). */
  state: PlayHudState | null = null;
  /** Interact pressed (true) and released (false). */
  onInteract: (down: boolean) => void = () => {};
  onUse: (slot: number) => void = () => {};
  /** 1 Dec 2026: a mythic ability pressed (its code: game/modules/abilities.ts ABILITY). */
  onAbility: (code: number) => void = () => {};
  onDrop: (slot: number) => void = () => {};
  /** The backpack opened or closed (the page stops steering while it's open, if it likes). */
  onPack: (open: boolean) => void = () => {};

  private readonly zoneLine = el("div", "pzone");
  private readonly obj = el("div", "pobj");
  private readonly expo = el("div", "pexpo");
  private readonly expoFill = el("i");
  private readonly expoText = el("span");
  readonly act = el("button", "pint glass");
  private readonly actRing = el("i", "ring");
  readonly packBtn = el("button", "ppack ibtn glass");
  private readonly packCount = el("b", "dot-badge");
  /** v10 (row 3): the Glyph Shield button and its counter (row 8 moves it into the bottom item bar). */
  readonly wardBtn = el("button", "pward ibtn glass");
  private readonly wardCount = el("b", "dot-badge");
  private lastWards = -1;
  /**
   * 1 Dec 2026: the mythic abilities' buttons (game/modules/abilities.ts), every operator's: Ògún's Judgement (the big
   * one, its charge filling round it), Leopard Step (two pips), Drums of War and Ancestral Ward (a cooldown sweep).
   */
  readonly ablBtns = {
    ult: el("button", "pabl ult ibtn glass"),
    step: el("button", "pabl ibtn glass"),
    drum: el("button", "pabl ibtn glass"),
    award: el("button", "pabl ibtn glass"),
  };
  private readonly ablCt = { ult: el("b", "ct"), step: el("b", "ct"), drum: el("b", "ct"), award: el("b", "ct") };
  private ablOn = false;
  /** v10 (row 15): the Glyph Portal button and its counter: pressed, the full map opens to pick where (onPortal). */
  readonly portalBtn = el("button", "pportal ibtn glass ibar it");
  private readonly portalCount = el("b", "dot-badge");
  private lastPortals = -1;
  onPortal: () => void = () => {};
  /** v10 (row 8): the item bar's two quick slots: your best heal and your best boost from the pack, with counts. */
  readonly quickBtns = [el("button", "pquick ibtn glass ibar"), el("button", "pquick ibtn glass ibar")] as const;
  private readonly quickCount = [el("b", "ct"), el("b", "ct")] as const;
  private readonly quickSlot = [-1, -1];
  /** v10 (row 5): the the reference-style warning ribbon at the world's edge, and the red glow round the screen. */
  private readonly ribbon = el("div", "pribbon");
  private readonly ribbonCode = el("span", "pcode");
  private readonly ribbonCount = el("em");
  private readonly edgeGlow = el("div", "pedge");
  private lastEdge = "";
  private readonly radial = el("div", "pradial");
  private readonly wheel = el("div", "pwheel");
  private readonly centre = el("div", "centre");
  private readonly fx = el("div", "pfx");
  private readonly tint = el("div", "ptint");
  private readonly smoke = el("div", "psmoke");
  private readonly heat = el("div", "pheat");
  private readonly dead = el("div", "pdead");
  /** In a car: the tank, its state, the warnings. */
  private readonly car = el("div", "pcar");
  private readonly carFuel = el("i");
  private readonly carText = el("span");
  private readonly carWarn = el("div", "pwarn");
  private lastCar = "";
  private slots: HTMLButtonElement[] = [];
  private picked = -1;
  private lastPack = "";
  private lastZone = "";
  private lastTarget = "";
  private lastFx = "";
  private lastDead = "";
  private lastObj = "";
  private holding = false;
  private pack: readonly (ItemId | null)[] = [];

  constructor() {
    this.root.dataset.ui = "1";
    this.zoneLine.innerHTML = "";
    this.expo.append(this.expoFill, this.expoText);
    this.act.append(this.actRing);
    this.act.dataset.ui = "1";
    this.packBtn.innerHTML = hudIcon("pack", 30);
    this.packBtn.classList.add("ibar");
    this.packBtn.dataset.ctl = "pack";
    this.act.dataset.ctl = "interact";
    this.packBtn.append(this.packCount);
    this.packBtn.dataset.ui = "1";
    this.packBtn.setAttribute("aria-label", "Backpack");
    this.radial.append(this.wheel, this.centre);
    this.radial.dataset.ui = "1";
    this.radial.setAttribute("role", "dialog");
    this.radial.setAttribute("aria-label", "Backpack");
    this.car.innerHTML = `${icon("fuel", "", 14)}<b class="tank"></b>`;
    this.car.querySelector(".tank")!.append(this.carFuel);
    this.car.append(this.carText);
    this.wardBtn.innerHTML = hudIcon("shield", 32);
    this.wardBtn.classList.add("ibar", "it");
    this.wardBtn.append(this.wardCount);
    this.wardBtn.dataset.ui = "1";
    this.wardBtn.dataset.ctl = "ward";
    this.wardBtn.setAttribute("aria-label", "Glyph Shield");
    this.wardBtn.classList.add("empty");
    // Pressed: raised at once (no menu), as the owner asked.
    this.wardBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.lastWards > 0) this.onUse(WARD_SLOT);
    });
    this.portalBtn.innerHTML = hudIcon("portal", 32);
    this.portalBtn.append(this.portalCount);
    this.portalBtn.dataset.ui = "1";
    this.portalBtn.dataset.ctl = "portal";
    this.portalBtn.setAttribute("aria-label", "Glyph Portal");
    this.portalBtn.classList.add("empty");
    this.portalBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.lastPortals > 0) this.onPortal();
    });
    this.ribbon.innerHTML = `<i class="haz"></i><div class="rb"><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M12 2 1 21h22z" fill="#ffd23a"/><path d="M12 8v6" stroke="#1a0a06" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17.4" r="1.4" fill="#1a0a06"/></svg><div><b>${t("RETURN TO THE COMBAT AREA")}</b></div></div><i class="haz r"></i>`;
    this.ribbon.querySelector(".rb > div")!.append(this.ribbonCode);
    this.ribbon.querySelector(".rb")!.append(this.ribbonCount);
    this.ribbon.setAttribute("role", "alert");
    this.ribbon.hidden = true;
    this.edgeGlow.hidden = true;
    this.root.append(this.edgeGlow, this.ribbon);
    this.quickBtns.forEach((b, i) => {
      b.dataset.ui = "1";
      b.dataset.ctl = i === 0 ? "quick1" : "quick2";
      b.setAttribute("aria-label", i === 0 ? "Quick heal" : "Quick boost");
      b.classList.add("empty");
      b.innerHTML = hudIcon(i === 0 ? "medkit" : "boost", 30);
      b.append(this.quickCount[i]);
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (this.quickSlot[i] >= 0) this.onUse(this.quickSlot[i]);
      });
    });
    // The mythic abilities.
    const ABL: [keyof typeof this.ablBtns, string, string, number][] = [
      ["ult", "spear", "Ògún's Judgement", ABILITY.ult.code],
      ["step", "paw", "Leopard Step", ABILITY.step.code],
      ["drum", "drum", "Drums of War", ABILITY.drum.code],
      ["award", "shield", "Ancestral Ward", ABILITY.ward.code],
    ];
    for (const [id, ic, name, code] of ABL) {
      const b = this.ablBtns[id];
      b.innerHTML = `<i class="sweep"></i>${hudIcon(ic, id === "ult" ? 34 : 26)}`;
      b.append(this.ablCt[id]);
      b.dataset.ui = "1";
      b.dataset.ctl = id;
      b.setAttribute("aria-label", name);
      b.title = name;
      b.hidden = true;
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (!b.classList.contains("wait")) this.onAbility(code);
      });
    }
    this.root.append(this.smoke, this.tint, this.heat, this.zoneLine, this.obj, this.expo, this.car, this.carWarn, this.act, this.wardBtn, this.portalBtn, ...this.quickBtns, this.packBtn, ...Object.values(this.ablBtns), this.fx, this.dead, this.radial);

    // Interact: a tap picks up; holding opens a crate.
    const down = (e: Event) => {
      e.preventDefault();
      if (this.holding) return;
      this.holding = true;
      this.act.classList.add("down");
      this.onInteract(true);
    };
    const up = () => {
      if (!this.holding) return;
      this.holding = false;
      this.act.classList.remove("down");
      this.onInteract(false);
    };
    this.act.addEventListener("pointerdown", down);
    this.act.addEventListener("pointerup", up);
    this.act.addEventListener("pointercancel", up);
    this.act.addEventListener("pointerleave", up);
    this.packBtn.addEventListener("click", () => this.openPack(!this.radial.classList.contains("visible")));
    this.radial.addEventListener("click", (e) => {
      if (e.target === this.radial) this.openPack(false);
    });
  }

  get packOpen(): boolean {
    return this.radial.classList.contains("visible");
  }

  openPack(on: boolean): void {
    if (on === this.packOpen) return;
    this.radial.classList.toggle("visible", on);
    if (on) {
      this.picked = this.pack.findIndex((k) => k !== null);
      this.lastPack = "";
      this.drawPack();
    }
    this.onPack(on);
  }

  /** Keyboard: slot n (0-based) picked in the open backpack; or straight used when closed. */
  key(slot: number, drop: boolean): void {
    if (ABILITY_CODES.has(slot)) {
      if (!drop && this.ablOn) this.onAbility(slot);
      return;
    }
    if (slot === WARD_SLOT) {
      if (!drop && this.lastWards > 0) this.onUse(WARD_SLOT);
      return;
    }
    if (slot === PORTAL_SLOT) {
      if (!drop && this.lastPortals > 0) this.onPortal();
      return;
    }
    if (slot < 0 || slot >= this.pack.length || !this.pack[slot]) return;
    if (drop) this.onDrop(slot);
    else this.onUse(slot);
  }

  update(s: PlayHudState): void {
    this.state = s;
    this.smoke.classList.toggle("visible", !!s.smoke);
    // ── Your car ──
    const c = s.respawn === -2 ? (s.car ?? null) : null;
    this.car.classList.toggle("visible", !!c);
    if (c) {
      this.carFuel.style.transform = `scaleX(${Math.max(0, Math.min(1, c.fuel)).toFixed(3)})`;
      this.car.classList.toggle("low", c.fuel <= 0.2);
    }
    const state = c ? ["", t("Scratched"), t("Smoking"), t("On fire")][Math.min(3, c.state)] : "";
    const words = c ? [state, c.radio].filter(Boolean).join(" · ") : "";
    const warn = !c ? "" : c.blowIn >= 0 && c.blowIn <= VEHICLES.damage.warn ? t("GET OUT") : c.hijack ? t("They're pulling you out: slap!") : "";
    const carSig = `${words}|${warn}`;
    if (carSig !== this.lastCar) {
      this.lastCar = carSig;
      this.carText.textContent = words;
      this.carWarn.textContent = warn;
      this.carWarn.classList.toggle("visible", !!warn);
    }

    // ── The zone ──
    let zl = "";
    if (s.zone) {
      if (s.zone.closing) zl = `${t("Zone closing")}`;
      else if (s.zone.closesIn >= 0) zl = `${t("Zone closes in")} ${fmtTime(s.zone.closesIn)}`;
      else if (s.zone.final) zl = t("Final circle");
    }
    if (zl !== this.lastZone) {
      this.lastZone = zl;
      this.zoneLine.innerHTML = zl ? `${icon("zone", "", 12)}<span>${zl}</span>` : "";
      this.zoneLine.classList.toggle("closing", !!s.zone?.closing);
    }

    // ── The objective ──
    const ob = s.respawn === -2 || s.objective ? (s.objective ?? "") : "";
    if (ob !== this.lastObj) {
      this.lastObj = ob;
      this.obj.textContent = ob;
    }

    // ── Exposure ──
    const showExpo = s.outside || s.exposure > 0.01 || s.doomed;
    this.expo.classList.toggle("visible", showExpo && s.respawn === -2);
    this.expo.classList.toggle("hot", s.exposure > 0.7 || s.doomed);
    this.expoFill.style.transform = `scaleX(${Math.min(1, s.exposure).toFixed(3)})`;
    const et = s.doomed ? t("The sky has seen you") : !s.outside ? t("Back in the zone") : s.graceLeft === undefined ? t("Outside the zone") : s.graceLeft > 0 ? `${t("Outside the zone")} · ${fmtTime(s.graceLeft)}` : t("Outside the zone: losing health");
    if (this.expoText.textContent !== et) this.expoText.textContent = et;
    this.tint.style.opacity = s.respawn !== -2 ? "0" : s.outside ? (0.35 + 0.55 * s.exposure).toFixed(2) : (0.5 * s.exposure).toFixed(2);
    this.heat.style.opacity = s.heat.toFixed(2);

    // ── Interact ──
    let tl = "";
    if (s.target && s.respawn === -2) {
      if (s.target.kind === "crate") tl = `crate:${t("Hold to open")}`;
      else if (s.target.kind === "stash") tl = `stash:${t("Search")}`;
      else if (s.target.kind === "prop") tl = `prop:${t("Pick up")} · ${s.target.label ?? ""}`;
      else if (s.target.kind === "bag") tl = `bag:${t("Take from the bag")}`;
      else if (s.target.kind === "car") tl = `car:${s.target.label ?? ""}`;
      else if (s.target.kind === "job") tl = `job:${s.target.label ?? ""}:${s.target.ico ?? "hand"}`;
      else tl = `item:${t("Pick up")} · ${itemName(s.target.item!)}:${s.target.item}`;
    }
    if (tl !== this.lastTarget) {
      this.lastTarget = tl;
      this.act.classList.toggle("visible", !!tl);
      if (tl) {
        // kind:label (a label may hold a colon), or item:label:id.
        const cut = tl.indexOf(":");
        const kind = tl.slice(0, cut);
        const rest = tl.slice(cut + 1);
        const last = kind === "item" || kind === "job" ? rest.lastIndexOf(":") : -1;
        const label = last >= 0 ? rest.slice(0, last) : rest;
        const item = last >= 0 ? rest.slice(last + 1) : "";
        const ico = kind === "crate" ? "crate" : kind === "bag" || kind === "prop" ? "bundle" : kind === "stash" ? "search" : kind === "car" ? "car" : kind === "job" ? item || "hand" : ITEM_ICON[item as ItemId];
        this.act.querySelector("svg")?.remove();
        // v7 (the owner: "I do not want the labels showing just the icon"): the icon alone; the words stay for screen readers.
        this.act.insertAdjacentHTML("afterbegin", icon(ico, "", 24));
        this.act.setAttribute("aria-label", label);
        this.act.title = label;
      }
    }
    const p = s.target?.progress ?? 0;
    this.actRing.style.setProperty("--p", `${Math.round(p * 360)}deg`);
    this.actRing.style.opacity = p > 0 ? "1" : "0";

    // ── v10 (row 5): the edge's ribbon ──
    const ed = s.edge ?? null;
    const edSig = ed ? `${Math.ceil(ed.left)}:${Math.round(ed.signal * 100)}` : "";
    if (edSig !== this.lastEdge) {
      const was = this.lastEdge !== "";
      this.lastEdge = edSig;
      this.ribbon.hidden = this.edgeGlow.hidden = !ed;
      if (ed) {
        this.ribbonCount.textContent = String(Math.ceil(ed.left));
        this.ribbonCode.textContent = `> perimeter_breach // signal ${Math.round(ed.signal * 100)}% // return_to_zone()`;
        // (The slide-down plays each time it appears.)
        if (!was) {
          this.ribbon.classList.remove("in");
          void this.ribbon.offsetWidth;
          this.ribbon.classList.add("in");
        }
      }
    }

    // ── 1 Dec 2026: the mythic abilities ──
    const ab = s.abl;
    this.ablOn = !!ab;
    for (const b of Object.values(this.ablBtns)) b.hidden = !ab;
    if (ab) {
      const set = (id: keyof typeof this.ablBtns, left: number, cool: number, text: string) => {
        const b = this.ablBtns[id];
        b.style.setProperty("--p", cool > 0 ? (1 - left / cool).toFixed(3) : "1");
        b.classList.toggle("wait", left > 0);
        if (this.ablCt[id].textContent !== text) this.ablCt[id].textContent = text;
      };
      const full = ab.ult >= ABILITY.ult.full;
      const ub = this.ablBtns.ult;
      ub.style.setProperty("--p", (ab.ult / ABILITY.ult.full).toFixed(3));
      ub.classList.toggle("wait", !full);
      ub.classList.toggle("ready", full);
      const ut = full ? "" : `${Math.floor(ab.ult)}%`;
      if (this.ablCt.ult.textContent !== ut) this.ablCt.ult.textContent = ut;
      set("step", ab.step >= 1 ? 0 : ab.stepIn, ABILITY.step.cool, ab.step >= 1 ? "•".repeat(ab.step) : `${Math.ceil(ab.stepIn)}`);
      set("drum", ab.drum, ABILITY.drum.cool, ab.drum > 0 ? `${Math.ceil(ab.drum)}` : "");
      set("award", ab.ward, ABILITY.ward.cool, ab.ward > 0 ? `${Math.ceil(ab.ward)}` : "");
    }

    // ── v10: the Glyph Shields ──
    const w = s.wards ?? 0;
    if (w !== this.lastWards) {
      this.lastWards = w;
      this.wardBtn.classList.toggle("empty", w <= 0);
      this.wardCount.textContent = w > 1 ? String(w) : "";
      this.wardCount.hidden = w <= 1;
    }
    this.wardBtn.classList.toggle("up", s.effects.some((e) => e.key === "ward"));
    const pn = s.portals ?? 0;
    if (pn !== this.lastPortals) {
      this.lastPortals = pn;
      this.portalBtn.classList.toggle("empty", pn <= 0);
      this.portalCount.textContent = pn > 1 ? String(pn) : "";
      this.portalCount.hidden = pn <= 1;
    }
    this.portalBtn.classList.toggle("up", s.effects.some((e) => e.key === "portal"));

    // ── The backpack ──
    this.pack = s.pack;
    const n = s.pack.filter((k) => k).length;
    const sig = s.pack.join(",");
    if (sig !== this.lastPack) {
      this.lastPack = sig;
      // v10 (row 8): the quick slots: the first heal (health, or the gas held off) and the first boost in the pack.
      for (let q = 0; q < 2; q++) {
        const want = q === 0 ? ["heal", "exposure"] : ["speed", "power"];
        let first = -1;
        let count = 0;
        let kind = "";
        s.pack.forEach((k, i) => {
          const e = k ? ITEM_DEFS[k]?.effect : null;
          if (!e || !want.includes(e.kind)) return;
          count++;
          if (first < 0) {
            first = i;
            kind = e.kind;
          }
        });
        this.quickSlot[q] = first;
        this.quickBtns[q].classList.toggle("empty", first < 0);
        this.quickCount[q].textContent = count > 1 ? String(count) : "";
        if (first >= 0) {
          const ic = kind === "exposure" ? "flask" : q === 0 ? "medkit" : "boost";
          if (this.quickBtns[q].dataset.ic !== ic) {
            this.quickBtns[q].dataset.ic = ic;
            this.quickBtns[q].innerHTML = hudIcon(ic, 30);
            this.quickBtns[q].append(this.quickCount[q]);
          }
          this.quickBtns[q].setAttribute("aria-label", itemName(s.pack[first]!));
        }
      }
      this.packCount.textContent = n ? String(n) : "";
      this.packCount.hidden = !n;
      if (this.packOpen) {
        if (this.picked < 0 || !s.pack[this.picked]) this.picked = s.pack.findIndex((k) => k !== null);
        this.drawPack();
      }
    }

    // ── Effects ──
    const fx = s.effects.filter((e) => EFFECT_NAME[e.key]).map((e) => `${e.key}:${Math.ceil(e.left)}`).join(",");
    if (fx !== this.lastFx) {
      this.lastFx = fx;
      this.fx.replaceChildren(
        ...s.effects
          .filter((e) => EFFECT_NAME[e.key])
          .map((e) => {
            const chip = el("span", "chip");
            // v7: the item's icon and its seconds, no name.
            chip.innerHTML = `${icon(ITEM_ICON[EFFECT_NAME[e.key].item], "", 14)}<b>${Math.ceil(e.left)}</b>`;
            chip.setAttribute("aria-label", t(EFFECT_NAME[e.key].label));
            return chip;
          }),
      );
    }

    // ── Out, and coming back ──
    const dl = s.respawn === -2 ? "" : s.respawn < 0 ? t("Out") : `${t("Back in")} ${Math.ceil(s.respawn)}`;
    if (dl !== this.lastDead) {
      this.lastDead = dl;
      this.dead.textContent = dl;
      this.dead.classList.toggle("visible", !!dl);
      if (dl) this.openPack(false);
    }
  }

  private drawPack(): void {
    const pack = this.pack;
    const n = pack.length;
    if (this.slots.length !== n) {
      this.wheel.replaceChildren();
      this.slots = [];
      for (let i = 0; i < n; i++) {
        const b = el("button", "slot") as HTMLButtonElement;
        b.dataset.ui = "1";
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        b.style.setProperty("--x", Math.cos(a).toFixed(3));
        b.style.setProperty("--y", Math.sin(a).toFixed(3));
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!this.pack[i]) return;
          this.picked = i;
          this.drawPack();
        });
        this.wheel.append(b);
        this.slots.push(b);
      }
    }
    pack.forEach((k, i) => {
      const b = this.slots[i];
      b.classList.toggle("empty", !k);
      b.classList.toggle("on", i === this.picked && !!k);
      b.innerHTML = k ? `${icon(ITEM_ICON[k], "", 20)}<i>${i < 9 ? i + 1 : i === 9 ? 0 : ""}</i>` : "";
      b.setAttribute("aria-label", k ? itemName(k) : t("Empty"));
    });
    const k = this.picked >= 0 ? pack[this.picked] : null;
    this.centre.replaceChildren();
    // v7 (the owner: icons, no labels): the picked item's icon, big, and two icon buttons (use, drop).
    if (!k) {
      const none = el("span", "big off");
      none.innerHTML = icon("c-pack", "", 40);
      none.setAttribute("aria-label", t(pack.some((x) => x) ? "Pick an item" : "Your backpack is empty"));
      this.centre.append(none);
      return;
    }
    const use = el("button", "btn primary ib") as HTMLButtonElement;
    use.innerHTML = icon("check", "", 20);
    use.setAttribute("aria-label", t("Use"));
    const drop = el("button", "btn secondary ib") as HTMLButtonElement;
    drop.innerHTML = icon("throw", "", 20);
    drop.setAttribute("aria-label", t("Drop"));
    use.disabled = !ITEM_DEFS[k].effect;
    use.addEventListener("click", (e) => {
      e.stopPropagation();
      this.onUse(this.picked);
    });
    drop.addEventListener("click", (e) => {
      e.stopPropagation();
      this.onDrop(this.picked);
    });
    const row = el("div", "row");
    row.append(use, drop);
    const big = el("span", "big");
    big.innerHTML = icon(ITEM_ICON[k], "", 40);
    big.setAttribute("aria-label", `${itemName(k)}: ${itemWhat(k)}`);
    this.centre.append(big, row);
  }
}
