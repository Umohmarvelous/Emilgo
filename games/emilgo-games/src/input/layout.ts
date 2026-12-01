// Where every game-screen control sits (v4 rework R6; the owner: "placed at
// the bottom center of the screen like cod-style using boxes and rectangular
// shape. Allow players to arrange the game play controls as they want. No
// circles except the aim, fire and the joysticks").
//
// Each control has a default spot (its centre, as a share of the game area's
// width and height, and a size) for landscape and for portrait; left-handed
// mirrors them. A player's own arrangement (Settings → Controls → Arrange
// buttons: drag, resize, reset) is kept per orientation in settings.ctlLayout
// and wins over the defaults. Controls are tagged data-ctl="<id>" and placed
// through three CSS variables (--cx, --cy, --cs), so a press can still scale.
//
// The boxes, by default: two rows along the bottom centre.
//   upper row  fist · slap · push · grab · brace · emote · quick chat · chat
//   lower row  sprint · crouch · jump · reload · backpack · radio (in a car)
//   above them the interact prompt; the weapon panel bottom right (tap: swap)
// The circles: the move stick bottom left, FIRE right, aim (ADS) by it, a
// second FIRE on the left above the stick.
//
// v6 (the owner: "remove every control button by default except the jump,
// sprint, bend, backpack, aim, walk, speed walk, shoot ... allow players to
// remove any control buttons or add any"): only the stick, FIRE, aim, jump,
// sprint, crouch and the backpack show at first (DEFAULT_OFF are hidden; a
// magazine reloads itself when it runs dry). In Arrange buttons each control
// has a switch; the choice is kept in the same settings string (`vis`), for
// both orientations. The stick, the interact prompt and the weapon panel
// always show (they're how you move and what you're holding).

import { gameSize } from "../ui/rotate";
import { icon } from "../ui/icons";

export type CtlId =
  | "move" | "fire" | "fireL" | "ads"
  | "sprint" | "crouch" | "jump" | "reload" | "pack" | "radio"
  | "fist" | "slap" | "push" | "grab" | "brace" | "emote" | "quick" | "chat"
  | "interact" | "weapon"
  // v10 (row 8): the item bar's Glyph Shield and two quick slots (your best heal, your best boost).
  | "ward" | "portal" | "quick1" | "quick2"
  // 1 Dec 2026: the mythic abilities (game/modules/abilities.ts): Ògún's Judgement, Leopard Step, Drums of War,
  // Ancestral Ward.
  | "ult" | "step" | "drum" | "award";

export interface CtlSpot {
  /** Centre, share of the game area (0..1). */
  x: number;
  y: number;
  /** Size, × the default. */
  s: number;
}

export interface CtlDef {
  id: CtlId;
  name: string;
  icon: string;
  round: boolean;
  /** The size at 1× (px). */
  w: number;
  h: number;
}

/** Box size and the gaps (px at 1×). */
const BW = 46;
const BH = 36;
const GAP = 6;
/** v10 (row 8): the item bar's tiles (px at 1×). */
const TILE = 52;

export const CTLS: readonly CtlDef[] = [
  { id: "move", name: "Move stick", icon: "", round: true, w: 120, h: 120 },
  { id: "fire", name: "Fire", icon: "c-fire", round: true, w: 74, h: 74 },
  { id: "fireL", name: "Fire (left)", icon: "c-fire", round: true, w: 52, h: 52 },
  { id: "ads", name: "Aim down the sights", icon: "c-ads", round: true, w: 50, h: 50 },
  { id: "sprint", name: "Sprint", icon: "c-sprint", round: false, w: BW, h: BH },
  { id: "crouch", name: "Crouch", icon: "c-crouch", round: true, w: 54, h: 54 },
  { id: "jump", name: "Jump", icon: "c-jump", round: true, w: 54, h: 54 },
  { id: "reload", name: "Reload", icon: "c-reload", round: false, w: BW, h: BH },
  { id: "pack", name: "Backpack", icon: "c-pack", round: false, w: TILE, h: TILE },
  { id: "ward", name: "Glyph Shield", icon: "glyph", round: false, w: TILE, h: TILE },
  { id: "portal", name: "Glyph Portal", icon: "portal", round: false, w: TILE, h: TILE },
  { id: "quick1", name: "Quick slot: heal", icon: "c-pack", round: false, w: TILE, h: TILE },
  { id: "quick2", name: "Quick slot: boost", icon: "c-pack", round: false, w: TILE, h: TILE },
  { id: "ult", name: "Ògún's Judgement (ultimate)", icon: "bolt", round: true, w: 62, h: 62 },
  { id: "step", name: "Leopard Step", icon: "sprint", round: true, w: 48, h: 48 },
  { id: "drum", name: "Drums of War", icon: "sound", round: true, w: 48, h: 48 },
  { id: "award", name: "Ancestral Ward", icon: "shield", round: true, w: 48, h: 48 },
  { id: "radio", name: "Radio", icon: "radio", round: false, w: BW, h: BH },
  { id: "fist", name: "Fist", icon: "fist", round: false, w: BW, h: BH },
  { id: "slap", name: "Slap", icon: "slap", round: false, w: BW, h: BH },
  { id: "push", name: "Push", icon: "push", round: false, w: BW, h: BH },
  { id: "grab", name: "Grab", icon: "grab", round: false, w: BW, h: BH },
  { id: "brace", name: "Brace", icon: "brace", round: false, w: BW, h: BH },
  { id: "emote", name: "Emotes", icon: "c-emote", round: false, w: BW, h: BH },
  { id: "quick", name: "Quick chat", icon: "c-ping", round: false, w: BW, h: BH },
  { id: "chat", name: "Chat", icon: "c-chat", round: false, w: BW, h: BH },
  { id: "interact", name: "Interact", icon: "hand", round: false, w: 150, h: 38 },
  { id: "weapon", name: "Weapon (tap: swap)", icon: "c-fire", round: false, w: 150, h: 54 },
];
export const CTL = Object.fromEntries(CTLS.map((c) => [c.id, c])) as Record<CtlId, CtlDef>;

/**
 * The bottom-centre row. v10 (row 8, the owner's pick U2, CODM's layout): the item bar: Glyph Shield, two quick
 * slots (best heal, best boost), the backpack (the radio in a car). Jump and crouch went round FIRE, sprint above
 * the move stick (placeClusters).
 */
const LOWER: CtlId[] = ["ward", "portal", "quick1", "quick2", "pack", "radio"];
/** v10 (row 8): the item bar's places, left to right (fixed: a slot that's empty keeps its place). */
const BAR: CtlId[] = ["ward", "portal", "quick1", "quick2", "pack"];
/** v8 (B7): the right-hand cluster, COD-style: two arcs round FIRE (inner first, from its left going up). */
const RIGHT_ARC: CtlId[] = ["reload", "grab", "fist", "brace", "slap", "push"];
/** v8 (B7): the left-hand cluster: a column up the left edge above the stick. */
const LEFT_COL: CtlId[] = ["emote", "quick", "chat"];

/** v6: hidden until the player adds them in Arrange buttons. */
export const DEFAULT_OFF: ReadonlySet<CtlId> = new Set<CtlId>(["fireL", "reload", "radio", "fist", "slap", "push", "grab", "brace", "emote", "quick", "chat"]);
/** v6: always shown: no switch. */
export const ALWAYS_ON: ReadonlySet<CtlId> = new Set<CtlId>(["move", "interact", "weapon"]);

/** Is this control shown, by the player's choice or the default. */
export function ctlOn(json: string, id: CtlId): boolean {
  if (ALWAYS_ON.has(id)) return true;
  const v = parse(json).vis?.[id];
  return v === undefined ? !DEFAULT_OFF.has(id) : v;
}

/** The defaults for a game area of w × h (px), right-handed; `on`: which controls show (the rows close up round them). */
function defaults(w: number, h: number, on: (id: CtlId) => boolean = (id) => !DEFAULT_OFF.has(id)): Record<CtlId, CtlSpot> {
  const portrait = h > w;
  const out = {} as Record<CtlId, CtlSpot>;
  const at = (id: CtlId, px: number, py: number) => (out[id] = { x: px / w, y: py / h, s: 1 });
  // v8 (A11, the owner: "every in-match control pushed to the far edges and corners, portrait most of all"): the two
  // rows of boxes hug the bottom edge; the stick sits in the bottom-left corner; FIRE, aim and the weapon panel stack
  // up the right edge. A player's own arrangement still wins (spotsFor).
  const E = portrait ? 8 : 10;
  const rowY = [h - E - BH / 2, h - E - BH - GAP - BH / 2];
  // A row narrower than the screen: the boxes shrink to fit (a portrait phone).
  const row = (ids: CtlId[], y: number) => {
    const step = Math.min(BW + GAP, (w - 12) / ids.length);
    ids.forEach((id, i) => {
      at(id, w / 2 + (i - (ids.length - 1) / 2) * step, y);
      out[id].s = Math.min(1, step / (BW + GAP));
    });
  };
  // v6: the shown boxes close up into the row; hidden ones keep a spot for when they're added. v8 (B7): one row now
  // (the movement boxes); the rest went to the side clusters below.
  const lower = LOWER.filter(on);
  row([...lower, ...LOWER.filter((id) => !on(id))], rowY[0]);
  // v10 (row 8): sprint above the stick; jump and crouch round FIRE (placeClusters puts them where FIRE really is).
  at("sprint", E + 60, h - E - 120 - 16 - BH / 2);
  if (portrait) {
    const top = rowY[1] - BH / 2;
    const weaponY = top - E - 27;
    const fireY = weaponY - 27 - 14 - 37;
    at("weapon", w - E - 75, weaponY);
    at("fire", w - E - 37, fireY);
    at("ads", w - E - 25, fireY - 37 - 14 - 25);
    at("move", E + 60, top - 14 - 60);
    at("fireL", E + 26, top - 14 - 120 - 16 - 26);
    at("interact", w / 2, top - 150);
    at("jump", w - E - 37 - 10, fireY - 37 - 14 - 27);
    at("crouch", w - E - 27, fireY + 37 + 14);
  } else {
    const fireY = h - E - 54 - 14 - 37;
    at("weapon", w - E - 75, h - E - 27);
    at("fire", w - E - 37, fireY);
    at("ads", w - E - 25, fireY - 37 - 14 - 25);
    at("move", E + 60, h - E - 60);
    at("fireL", E + 26, h - E - 120 - 16 - 26);
    at("interact", w / 2, rowY[1] - BH / 2 - 34);
    at("jump", w - E - 37 - 10, fireY - 37 - 14 - 27);
    at("crouch", w - E - 37 - 37 - 14 - 27, fireY + 18);
  }
  // 1 Dec 2026: the abilities, near FIRE until placeClusters finds their places round it.
  {
    const fx = out.fire.x * w, fy = out.fire.y * h;
    at("ult", fx - 100, fy - 70);
    at("step", fx - 150, fy - 10);
    at("drum", fx - 160, fy - 70);
    at("award", fx - 130, fy - 125);
  }
  // v8 (B7, the owner: "place new control elements neatly on the sides of the screen without cluttering the view",
  // COD Mobile's): the action boxes in two arcs round FIRE, from its left going up (aim sits above it, so the arcs
  // stop short of it); the shown ones take the inner places first.
  {
    const f = out.fire;
    const fx = f.x * w;
    const fy = f.y * h;
    const ids = [...RIGHT_ARC.filter(on), ...RIGHT_ARC.filter((id) => !on(id))];
    const places: [number, number][] = [
      [86, 180], [86, 153], [86, 128],
      [140, 172], [140, 151], [140, 131],
    ];
    ids.forEach((id, i) => {
      const [r, deg] = places[i];
      const a = (deg * Math.PI) / 180;
      at(id, Math.max(BW / 2 + E, fx + Math.cos(a) * r), Math.max(BH / 2 + E, fy - Math.sin(a) * r));
    });
    // The left: emotes and chat in a column up the edge, above the stick (and the left FIRE when it shows).
    const m = out.move;
    let y = m.y * h - 60 - 16 - BH / 2 - (on("fireL") ? 52 + 16 : 0);
    for (const id of [...LEFT_COL.filter(on), ...LEFT_COL.filter((x) => !on(x))]) {
      at(id, E + BW / 2 + 4, y);
      y -= BH + GAP;
    }
  }
  return out;
}

type Saved = { land?: Partial<Record<CtlId, CtlSpot>>; port?: Partial<Record<CtlId, CtlSpot>>; vis?: Partial<Record<CtlId, boolean>> };

function parse(json: string): Saved {
  try {
    const o = JSON.parse(json || "{}") as Saved;
    const clean = (m: unknown) => {
      const r: Partial<Record<CtlId, CtlSpot>> = {};
      if (!m || typeof m !== "object") return r;
      for (const [k, v] of Object.entries(m as Record<string, CtlSpot>)) {
        if (!(k in CTL) || !v) continue;
        const x = Number(v.x);
        const y = Number(v.y);
        const s = Number(v.s);
        if ([x, y, s].every(Number.isFinite)) r[k as CtlId] = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), s: Math.min(1.8, Math.max(0.6, s)) };
      }
      return r;
    };
    const vis: Partial<Record<CtlId, boolean>> = {};
    if (o.vis && typeof o.vis === "object") for (const [k, v] of Object.entries(o.vis)) if (k in CTL && typeof v === "boolean" && !ALWAYS_ON.has(k as CtlId)) vis[k as CtlId] = v;
    return { land: clean(o.land), port: clean(o.port), vis };
  } catch {
    return {};
  }
}

/** Every control's spot now (the player's, else the default), right-handed as saved. */
export function spotsFor(json: string, w: number, h: number): Record<CtlId, CtlSpot> {
  const d = defaults(w, h, (id) => ctlOn(json, id));
  const own = parse(json)[h > w ? "port" : "land"] ?? {};
  for (const id of Object.keys(own) as CtlId[]) d[id] = own[id]!;
  return d;
}

/** Save one orientation's arrangement (null: back to the defaults), and which controls show (null: the defaults). */
export function saveSpots(json: string, portrait: boolean, spots: Partial<Record<CtlId, CtlSpot>> | null, vis?: Partial<Record<CtlId, boolean>> | null): string {
  const o = parse(json);
  if (spots) o[portrait ? "port" : "land"] = spots;
  else delete o[portrait ? "port" : "land"];
  if (vis === null) delete o.vis;
  else if (vis) o.vis = vis;
  return JSON.stringify(o);
}

/** Place every element tagged data-ctl under `root`. */
export function applySpots(root: ParentNode, json: string, lefty: boolean): Record<CtlId, CtlSpot> {
  const g = gameSize();
  const spots = spotsFor(json, g.w, g.h);
  // v9: only what the player moved leaves the owner's designed spot (styles.css); see `.ctl.own`.
  const own = parse(json)[g.h > g.w ? "port" : "land"] ?? {};
  for (const el of root.querySelectorAll<HTMLElement>("[data-ctl]")) {
    const id = el.dataset.ctl as CtlId;
    const s = spots[id];
    el.classList.toggle("own", !!own[id]);
    // v6: a control the player took off (or one off by default) isn't drawn and can't be pressed.
    el.classList.toggle("ctl-off", !ctlOn(json, id));
    if (!s || id === "move") continue;
    el.style.setProperty("--cx", `${((lefty ? 1 - s.x : s.x) * g.w).toFixed(1)}px`);
    el.style.setProperty("--cy", `${(s.y * g.h).toFixed(1)}px`);
    el.style.setProperty("--cs", String(s.s));
    el.classList.add("ctl", CTL[id].round ? "round" : "box");
  }
  return spots;
}

/**
 * v8 (B7): the side clusters, round where FIRE, aim and the bottom row really are on screen (their CSS places them,
 * 6e4da2d): the action boxes in two arcs off FIRE towards the middle and up, stepping round aim; emotes and chat in
 * a column up an edge (landscape: the side away from FIRE, above the stick; portrait: FIRE's side, above aim). A
 * control the player arranged keeps their spot. Run once the controls are on screen (hidden ones measure nothing).
 */
export function placeClusters(roots: readonly ParentNode[], json: string): void {
  const g = gameSize();
  const portrait = g.h > g.w;
  const mine = parse(json)[portrait ? "port" : "land"] ?? {};
  const find = (id: CtlId): HTMLElement | null => {
    for (const r of roots) {
      const e = r.querySelector<HTMLElement>(`[data-ctl="${id}"]`);
      if (e) return e;
    }
    return null;
  };
  const box = (e: HTMLElement | null) => {
    if (!e || e.classList.contains("ctl-off")) return null;
    const r = e.getBoundingClientRect();
    return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null;
  };
  const fire = box(find("fire"));
  if (!fire) return;
  const ads = box(find("ads"));
  const E = 10;
  // v10 (row 8): the item bar along the bottom centre, a fixed place a slot (an empty one keeps its place, hidden).
  // (Above the health bar when it's along the bottom: combat.ts's .vitals.)
  const hp = document.querySelector<HTMLElement>(".vitals:not(.arranged)")?.getBoundingClientRect();
  const barY = hp && hp.width > 0 && hp.top > g.h * 0.6 ? hp.top - 6 - TILE / 2 : g.h - E - TILE / 2;
  const rowTop = barY - TILE / 2;
  const set = (id: CtlId, x: number, y: number) => {
    if (mine[id]) return;
    const e = find(id);
    if (!e) return;
    e.style.setProperty("--cx", `${x.toFixed(1)}px`);
    e.style.setProperty("--cy", `${y.toFixed(1)}px`);
  };
  BAR.forEach((id, i) => set(id, g.w / 2 + (i - (BAR.length - 1) / 2) * (TILE + 8), barY));
  set("radio", g.w / 2 + ((BAR.length + 1) / 2) * (TILE + 8), barY);
  // Jump and crouch round FIRE (CODM's thumb arc): on a ring round it, from straight up sweeping over towards the
  // screen's edge and down; jump takes the first place clear of aim, crouch the next clear of both.
  const sx0 = fire.x > g.w / 2 ? -1 : 1;
  const fr0 = fire.w / 2;
  const R0 = fr0 + 10 + 27;
  const ring: { x: number; y: number }[] = [];
  for (let deg = 90; deg >= -60; deg -= 8) {
    const a = (deg * Math.PI) / 180;
    ring.push({ x: fire.x - sx0 * Math.cos(a) * R0, y: fire.y - Math.sin(a) * R0 });
  }
  // (No room towards the edge (portrait: FIRE against it): the inner side too, from up towards the middle.)
  for (let deg = 98; deg <= 200; deg += 8) {
    const a = (deg * Math.PI) / 180;
    ring.push({ x: fire.x - sx0 * Math.cos(a) * R0, y: fire.y - Math.sin(a) * R0 });
  }
  const clear = (p: { x: number; y: number }, others: { x: number; y: number }[]) =>
    p.x - 27 - E >= 0 && p.x + 27 + E <= g.w && p.y - 27 >= E + 40 && p.y + 27 <= rowTop - GAP &&
    (!ads || Math.hypot(p.x - ads.x, p.y - ads.y) > ads.w / 2 + 27 + 6) && others.every((o) => Math.hypot(p.x - o.x, p.y - o.y) > 54 + 6);
  const jump = ring.find((p) => clear(p, [])) ?? { x: fire.x, y: fire.y - R0 };
  const crouch = ring.find((p) => clear(p, [jump])) ?? { x: fire.x - sx0 * R0, y: fire.y };
  set("jump", jump.x, jump.y);
  set("crouch", crouch.x, crouch.y);
  // 1 Dec 2026: the abilities (CODM's operator skill by FIRE): the ultimate on the same ring, the next place clear of
  // jump and crouch; Leopard Step, Drums of War and the Ward on a ring outside it, from up over towards the middle.
  const abl: { x: number; y: number }[] = [jump, crouch];
  {
    const free = (p: { x: number; y: number }, r: number) =>
      p.x - r - E >= 0 && p.x + r + E <= g.w && p.y - r >= E + 40 && p.y + r <= rowTop - GAP &&
      (!ads || Math.hypot(p.x - ads.x, p.y - ads.y) > ads.w / 2 + r + 6) &&
      Math.hypot(p.x - fire.x, p.y - fire.y) > fr0 + r + 6 &&
      !(Math.abs(p.x - g.w / 2) < 112 + r && Math.abs(p.y - g.h / 2) < 46 + r) &&
      abl.every((o) => Math.hypot(p.x - o.x, p.y - o.y) > 27 + r + 6);
    const ult = ring.find((p) => free(p, 31)) ?? null;
    if (ult) {
      set("ult", ult.x, ult.y);
      abl.push(ult);
    }
    const R1 = R0 + 62;
    const outer: { x: number; y: number }[] = [];
    for (let deg = 100; deg <= 220; deg += 6) {
      const a = (deg * Math.PI) / 180;
      outer.push({ x: fire.x - sx0 * Math.cos(a) * R1, y: fire.y - Math.sin(a) * R1 });
    }
    for (const id of ["step", "drum", "award"] as const) {
      const p = outer.find((q) => free(q, 24));
      if (!p) break;
      set(id, p.x, p.y);
      abl.push(p);
    }
  }
  // Sprint: above the move stick (its home: the stick's own box if it's drawn, else the corner).
  {
    const se = document.querySelector<HTMLElement>(".stick:not(.pad)");
    const st = se && se.getBoundingClientRect().width > 0 ? (() => { const r = se.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })() : null;
    const mx = st ? st.x : sx0 > 0 ? g.w - E - 60 : E + 60;
    const my = st ? st.y - st.h / 2 - 16 - BH / 2 : g.h - E - 120 - 16 - BH / 2;
    set("sprint", mx, my);
  }
  const put = (id: CtlId, x: number, y: number) => {
    if (mine[id]) return;
    const e = find(id);
    if (!e) return;
    e.style.setProperty("--cx", `${Math.min(g.w - BW / 2 - E, Math.max(BW / 2 + E, x)).toFixed(1)}px`);
    e.style.setProperty("--cy", `${Math.min(rowTop - BH / 2 - GAP, Math.max(BH / 2 + E + 40, y)).toFixed(1)}px`);
  };
  // The arcs: towards the middle of the screen from FIRE, from level going up; a place too close to aim steps on.
  const sx = fire.x > g.w / 2 ? -1 : 1;
  const fr = fire.w / 2;
  const ids = [...RIGHT_ARC.filter((id) => !find(id)?.classList.contains("ctl-off")), ...RIGHT_ARC.filter((id) => find(id)?.classList.contains("ctl-off"))];
  // Every place on two rings, level first, going up and over FIRE; each control takes the first one clear of aim,
  // of the others, of the bottom row and of the screen's edges (so the crosshair's ammo count stays clear).
  const cands: [number, number][] = [];
  for (const R of [fr + 44, fr + 94]) for (let deg = 0; deg <= 150; deg += 6) {
    const a = (deg * Math.PI) / 180;
    cands.push([fire.x + sx * Math.cos(a) * R, fire.y - Math.sin(a) * R]);
  }
  const taken: { x: number; y: number }[] = [...abl];
  const ok = (x: number, y: number) =>
    x - BW / 2 >= E && x + BW / 2 <= g.w - E && y - BH / 2 >= E + 40 && y + BH / 2 <= rowTop - GAP &&
    (!ads || Math.hypot(x - ads.x, y - ads.y) > ads.w / 2 + 32) &&
    Math.hypot(x - fire.x, y - fire.y) > fire.w / 2 + 26 &&
    // the crosshair and its ammo count, mid-screen
    !(Math.abs(x - g.w / 2) < 112 + BW / 2 && Math.abs(y - g.h / 2) < 46 + BH / 2) &&
    taken.every((t) => Math.abs(x - t.x) > BW + 2 || Math.abs(y - t.y) > BH + 4);
  for (const id of ids) {
    const c = cands.find(([x, y]) => ok(x, y));
    if (!c) break;
    taken.push({ x: c[0], y: c[1] });
    put(id, c[0], c[1]);
  }
  // The column.
  let cx: number;
  let y: number;
  if (portrait) {
    cx = sx > 0 ? E + BW / 2 + 4 : g.w - E - BW / 2 - 4;
    const top = Math.min(fire.y - fire.h / 2, ads ? ads.y - ads.h / 2 : Infinity);
    y = top - 16 - BH / 2;
  } else {
    cx = sx < 0 ? E + BW / 2 + 4 : g.w - E - BW / 2 - 4;
    y = g.h - E - 120 - 16 - BH / 2;
  }
  for (const id of [...LEFT_COL.filter((x) => !find(x)?.classList.contains("ctl-off")), ...LEFT_COL.filter((x) => find(x)?.classList.contains("ctl-off"))]) {
    put(id, cx, y);
    y -= BH + GAP;
  }
}

// ── The editor ─────────────────────────────────────────────────────────────────

/**
 * Arrange the buttons: every control drawn where it is; drag one to move it,
 * tap to pick it, − / + to resize it, its corner switch to add or remove it
 * (v6; removed ones show faded); Reset puts the defaults back; Save keeps
 * the places for this orientation and the switches for both. Resolves with
 * the new settings string (or null: cancelled).
 */
export function editSpots(host: HTMLElement, json: string, lefty: boolean): Promise<string | null> {
  return new Promise((done) => {
    const g = gameSize();
    const portrait = g.h > g.w;
    let spots = spotsFor(json, g.w, g.h);
    const vis: Partial<Record<CtlId, boolean>> = {};
    for (const d of CTLS) if (!ALWAYS_ON.has(d.id)) vis[d.id] = ctlOn(json, d.id);
    const wrap = document.createElement("div");
    wrap.className = "ctl-editor";
    wrap.innerHTML = `<div class="ce-bar">
        <b>Arrange the buttons</b><small>${portrait ? "Portrait" : "Landscape"} · drag to move, tap then − / + to resize, the corner to add or remove</small>
        <span class="grow"></span>
        <button class="ce-b" data-ce="smaller" aria-label="Smaller">−</button><button class="ce-b" data-ce="bigger" aria-label="Bigger">+</button>
        <button class="ce-b" data-ce="reset">Reset</button><button class="ce-b" data-ce="cancel">Cancel</button><button class="ce-b ce-save" data-ce="save">Save</button>
      </div>`;
    const els = new Map<CtlId, HTMLElement>();
    let picked: CtlId | null = null;
    const place = () => {
      for (const [id, el] of els) {
        const s = spots[id];
        const d = CTL[id];
        el.style.left = `${(lefty ? 1 - s.x : s.x) * g.w}px`;
        el.style.top = `${s.y * g.h}px`;
        el.style.width = `${d.w * s.s}px`;
        el.style.height = `${d.h * s.s}px`;
        el.classList.toggle("picked", id === picked);
        el.classList.toggle("off", vis[id] === false);
        const x = el.querySelector<HTMLElement>(".ce-x");
        if (x) {
          x.textContent = vis[id] === false ? "+" : "×";
          x.setAttribute("aria-label", `${vis[id] === false ? "Add" : "Remove"} ${CTL[id].name}`);
        }
      }
    };
    for (const d of CTLS) {
      const el = document.createElement("div");
      el.className = `ce-ctl ${d.round ? "round" : "box"}`;
      el.innerHTML = `${d.icon ? icon(d.icon, "", d.round ? 24 : 20) : `<i class="ce-dot"></i>`}<span>${d.name}</span>`;
      if (!ALWAYS_ON.has(d.id)) {
        // v6: the switch: × takes the control off the screen, + puts it back.
        const x = document.createElement("button");
        x.className = "ce-x";
        x.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          vis[d.id] = vis[d.id] === false;
          picked = d.id;
          place();
        });
        el.append(x);
      }
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        picked = d.id;
        el.setPointerCapture(e.pointerId);
        const sx = e.clientX;
        const sy = e.clientY;
        const s0 = { ...spots[d.id] };
        const move = (ev: PointerEvent) => {
          const dx = (ev.clientX - sx) / g.w;
          const dy = (ev.clientY - sy) / g.h;
          spots[d.id] = { ...s0, x: Math.min(0.99, Math.max(0.01, s0.x + (lefty ? -dx : dx))), y: Math.min(0.99, Math.max(0.01, s0.y + dy)) };
          place();
        };
        const up = () => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", up);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
        place();
      });
      els.set(d.id, el);
      wrap.append(el);
    }
    const finish = (out: string | null) => {
      wrap.remove();
      done(out);
    };
    wrap.querySelector(".ce-bar")!.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ce]");
      if (!b) return;
      const a = b.dataset.ce;
      if (a === "smaller" || a === "bigger") {
        if (!picked) return;
        const s = spots[picked];
        spots[picked] = { ...s, s: Math.min(1.8, Math.max(0.6, s.s + (a === "bigger" ? 0.1 : -0.1))) };
        place();
      } else if (a === "reset") {
        for (const d of CTLS) if (!ALWAYS_ON.has(d.id)) vis[d.id] = !DEFAULT_OFF.has(d.id);
        spots = defaults(g.w, g.h);
        picked = null;
        place();
      } else if (a === "cancel") finish(null);
      else if (a === "save") {
        // Only what differs from the defaults is kept, so a later change to the defaults still reaches this player.
        const diff: Partial<Record<CtlId, boolean>> = {};
        for (const [id, v] of Object.entries(vis) as [CtlId, boolean][]) if (v === DEFAULT_OFF.has(id)) diff[id] = v;
        finish(saveSpots(json, portrait, spots, Object.keys(diff).length ? diff : null));
      }
    });
    place();
    host.append(wrap);
  });
}
