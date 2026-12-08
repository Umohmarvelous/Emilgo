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

import { gameSize, toGame } from "../ui/rotate";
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
  | "ult" | "step" | "drum" | "award"
  // 8 Dec 2026 night (E3): a quick turn round, to shoot what's behind you on the run.
  | "turn";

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
  { id: "fire", name: "Fire", icon: "c-fire", round: true, w: 76, h: 76 },
  { id: "fireL", name: "Fire (left)", icon: "c-fire", round: true, w: 54, h: 54 },
  { id: "ads", name: "Aim down the sights", icon: "c-ads", round: true, w: 52, h: 52 },
  { id: "sprint", name: "Sprint", icon: "c-sprint", round: false, w: 50, h: 50 },
  { id: "crouch", name: "Crouch", icon: "c-crouch", round: true, w: 56, h: 56 },
  { id: "jump", name: "Jump", icon: "c-jump", round: true, w: 56, h: 56 },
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
  { id: "turn", name: "Turn around", icon: "refresh", round: true, w: 44, h: 44 },
  { id: "radio", name: "Radio", icon: "radio", round: false, w: BW, h: BH },
  { id: "fist", name: "Fist", icon: "fist", round: false, w: BW, h: BH },
  { id: "slap", name: "Slap", icon: "slap", round: false, w: BW, h: BH },
  { id: "push", name: "Push", icon: "push", round: false, w: BW, h: BH },
  { id: "grab", name: "Grab", icon: "grab", round: false, w: BW, h: BH },
  { id: "brace", name: "Brace", icon: "brace", round: false, w: BW, h: BH },
  { id: "emote", name: "Emotes", icon: "c-emote", round: false, w: BW, h: BH },
  { id: "quick", name: "Quick chat", icon: "c-ping", round: false, w: BW, h: BH },
  { id: "chat", name: "Chat", icon: "c-chat", round: false, w: BW, h: BH },
  { id: "interact", name: "Interact", icon: "hand", round: true, w: 56, h: 56 },
  { id: "weapon", name: "Weapon (tap: swap)", icon: "c-fire", round: false, w: 136, h: 50 },
];
export const CTL = Object.fromEntries(CTLS.map((c) => [c.id, c])) as Record<CtlId, CtlDef>;

/** v10 (row 8): the item bar's places, left to right (fixed: a slot that's empty keeps its place). */
const BAR: CtlId[] = ["ward", "portal", "quick1", "quick2", "pack"];
/** v8 (B7): emotes and chat (v11: in a row under the profile). */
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

/**
 * v11 (P4, the owner: "Why is button on the game screen all scattered? ... responsiveness on all device screen.
 * Rearrange the entire control buttons to not enter each other"): one layout for every screen, worked out here (the
 * places in styles.css no longer count: the last rule there puts every control at --cx/--cy).
 *
 *   scale    1 on a phone held sideways at 844 × 390 (upright: 390 × 844); smaller phones down to 0.82, tablets up to
 *            1.3, so the clusters keep their shape on every screen.
 *   right    CODM's thumb cluster in the bottom-right corner (inside the safe area): crouch in the corner, jump above
 *            it, FIRE beside them, aim above FIRE, the ultimate above jump, the other abilities in an arc left of aim,
 *            reload left of FIRE; the weapon panel along the bottom between the health bar and FIRE (upright: under
 *            the profile).
 *   left     the move stick in the bottom-left corner, sprint above it, the left FIRE beside; emotes and chat in a row
 *            under the profile.
 *   centre   the item bar over the health bar; the interact prompt above it (upright: under the crosshair).
 *   clear    nothing may cover the HUD (the profile, the compass and objective, the minimap, the crosshair and its
 *            ammo count, the health bar) or another control: a last pass pushes apart whatever still touches
 *            (a narrow screen, a big stick, a player's own spot, which never moves).
 */

type Box = { x0: number; y0: number; x1: number; y1: number };
type Ins = { l: number; r: number; t: number; b: number };
type Px = { x: number; y: number; s: number };

const NO_INS: Ins = { l: 0, r: 0, t: 0, b: 0 };
/** The move stick's size at the default setting (px: the stick isn't scaled with the rest). */
const STICK = 120;

/** The scale of the controls on a w × h game area. */
// 7 Dec 2026 (the owner: "Reduce the size of all the control button in the game screen on mobile phones and pushes
// them more further from the center to the edges"): on a phone (shorter side under 500 px) everything is 0.84 of
// what it was (and the clusters, measured in the same units, sit that much tighter into their corners).
export function ctlScale(w: number, h: number): number {
  const k = h > w ? Math.min(w / 390, h / 844) : Math.min(w / 844, h / 390);
  const phone = Math.min(w, h) < 500 ? 0.84 : 1;
  return Math.min(1.3, Math.max(0.7, Math.max(0.82, k) * phone));
}
/** 7 Dec 2026: the item bar's tiles against the other controls (smaller, side by side, CODM's skill row). */
const BAR_K = 0.82;

/** Where the HUD draws its own parts (estimated, for a screen not up yet): the controls keep clear of them. */
function hudBoxes(w: number, h: number, ins: Ins): Box[] {
  const vw = Math.min(340, w * 0.6);
  return [
    // the profile plate, the clock and the kit plates, top left
    { x0: ins.l + 8, y0: ins.t + 4, x1: ins.l + 284, y1: ins.t + 120 },
    // the compass and the objective line, top centre
    { x0: w / 2 - 142, y0: ins.t + 2, x1: w / 2 + 142, y1: ins.t + 82 },
    // the minimap (D15: square, its icons down its left side; ALIVE · KILLS moved into the profile), top right
    { x0: w - ins.r - 176, y0: ins.t + 8, x1: w - ins.r - 8, y1: ins.t + 140 },
    // the crosshair ring and its ammo count
    { x0: w / 2 - 52, y0: h / 2 - 52, x1: w / 2 + 106, y1: h / 2 + 52 },
    // the health bar
    { x0: w / 2 - vw / 2 - 4, y0: h - ins.b - 46, x1: w / 2 + vw / 2 + 4, y1: h - ins.b - 8 },
  ];
}

/**
 * Every control's centre (px, right-handed) and scale on a w × h game area. `keep`: the HUD's boxes (right-handed);
 * `hpTop`: the health bar's top edge; `mine`: the player's own spots (shares), which stay where they are.
 */
function layoutPx(
  w: number,
  h: number,
  on: (id: CtlId) => boolean,
  ins: Ins = NO_INS,
  keep: Box[] = hudBoxes(w, h, ins),
  hpTop = h - ins.b - 43,
  mine: Partial<Record<CtlId, CtlSpot>> = {},
): Record<CtlId, Px> {
  const k = ctlScale(w, h);
  const portrait = h > w;
  const out = {} as Record<CtlId, Px>;
  const at = (id: CtlId, x: number, y: number) => (out[id] = { x, y, s: k });
  // The item bar over the health bar (a slot keeps its place when empty), the radio after it (in a car).
  // 7 Dec 2026 (the owner: "smaller and more close together and also stay on the screen even when it not
  // activated just like CODM ... the last two buttons at the edge is slightly curve[d] diagonally"): the tiles at
  // BAR_K, 3 px apart, the two at the ends raised a little and turned in (styles.css), an arc like CODM's.
  const tile = TILE * k * BAR_K;
  const step = tile + 3 * k;
  const barY = hpTop - 6 - tile / 2;
  const barTop = barY - tile / 2 - 5 * k;
  BAR.forEach((id, i) => {
    // 8 Dec 2026 (D13): the ends are wider trapeziums now (hud-codm.css), level with the rest (not raised or turned).
    at(id, w / 2 + (i - (BAR.length - 1) / 2) * step + (i === 0 ? -6 : i === BAR.length - 1 ? 6 : 0) * k, barY);
    out[id].s = k * BAR_K;
  });
  at("radio", w / 2 + ((BAR.length + 1) / 2) * step, barY);
  out.radio.s = k * BAR_K;
  const barRight = w / 2 + ((BAR.length - 1) / 2) * step + tile / 2;
  // The move stick in the bottom-left corner (upright: above the item bar), sprint above it, the left FIRE beside.
  const sx = ins.l + 8 + STICK / 2;
  const sy = portrait ? barTop - 14 - STICK / 2 : h - ins.b - 6 - STICK / 2;
  at("move", sx, sy);
  out.move.s = 1;
  at("sprint", sx, sy - STICK / 2 - 12 - 25 * k);
  at("fireL", sx + 100 * k, sy - 95 * k);
  // The right-hand cluster, from the corner (upright: from above the item bar).
  const X = w - ins.r - 4;
  const Y = portrait ? barTop - 10 : h - ins.b - 4;
  const R = (id: CtlId, dx: number, dy: number) => at(id, X - dx * k, Y - dy * k);
  R("crouch", 32, 34);
  R("jump", 32, 102);
  R("fire", 112, 90);
  R("ads", 150, 161);
  R("ult", portrait ? 40 : 34, portrait ? 182 : 164);
  R("reload", 210, 73);
  if (portrait) {
    R("award", 112, 236);
    R("drum", 190, 226);
    R("step", 222, 156);
    R("turn", 40, 240);
  } else {
    // 8 Dec 2026 (D15, the owner: "arrange other buttons in order on the bottom right to be placed in vertical order at
    // the edge of the screen ... except the aim and shoot button where they are now"): up the right edge, crouch,
    // jump, the ultimate, then the Ancestral Ward and the Drums (a little smaller); Leopard Step just inside, over
    // FIRE (a sixth wouldn't fit under the minimap).
    R("award", 34, 222);
    R("drum", 34, 270);
    R("step", 92, 222);
    // (E3, the owner: "turn to my back easily to shoot all the creature ... while i run": over FIRE, by the thumb)
    R("turn", 94, 162);
    for (const id of ["award", "drum", "step"] as CtlId[]) out[id].s = k * 0.9;
  }
  // The contact moves (fist, slap, push, grab, brace: by default off) on a ring outside, left of FIRE and going up.
  const F = out.fire;
  ["grab", "fist", "brace", "slap", "push"].forEach((id, i) => {
    const a = ((portrait ? 150 + i * 18 : 128 + i * 17) * Math.PI) / 180;
    const r = (portrait ? 175 : 225) * k;
    at(id as CtlId, F.x + Math.cos(a) * r, F.y - Math.sin(a) * r);
  });
  // The weapon panel: along the bottom between the health bar and FIRE (upright: under the profile, on the left).
  const wpW = CTL.weapon.w * k;
  const wpH = CTL.weapon.h * k;
  const hpRight = w / 2 + Math.min(340, w * 0.6) / 2;
  if (portrait) at("weapon", ins.l + 12 + wpW / 2, ins.t + 128 + wpH / 2);
  else at("weapon", Math.min(Math.max(barRight, hpRight) + 10 + wpW / 2, X - 66 * k - wpW / 2), Y - wpH / 2 + 2 * k);
  // The interact prompt above the item bar (upright: under the crosshair, the bottom being full).
  at("interact", w / 2, portrait ? h / 2 + 84 * k : barTop - 10 - (CTL.interact.h * k) / 2);
  // Emotes, quick chat and chat in a row under the profile (upright: under the weapon panel).
  {
    const y = portrait ? ins.t + 128 + wpH + 10 + (BH * k) / 2 : ins.t + 128 + (BH * k) / 2;
    LEFT_COL.forEach((id, i) => at(id, ins.l + 12 + (BW * k) / 2 + i * (BW + GAP) * k, y));
  }

  // A player's own spots stay put (and everything else keeps clear of them).
  for (const id of Object.keys(mine) as CtlId[]) {
    const s = mine[id]!;
    out[id] = { x: s.x * w, y: s.y * h, s: s.s };
  }

  // The last pass: push apart whatever still touches (the HUD, the stick, the item bar and own spots never move).
  type It = { id: CtlId | ""; x: number; y: number; w: number; h: number; fixed: boolean };
  const G = 5 * k;
  const items: It[] = [];
  for (const d of CTLS) {
    const p = out[d.id];
    if (!p || (!on(d.id) && !ALWAYS_ON.has(d.id))) continue;
    const big = d.id === "move" ? STICK : 0;
    items.push({
      id: d.id,
      x: p.x,
      y: p.y,
      w: big || d.w * p.s,
      h: big || d.h * p.s,
      fixed: d.id === "move" || BAR.includes(d.id) || d.id === "radio" || !!mine[d.id],
    });
  }
  const walls: It[] = keep.map((b) => ({ id: "", x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0, fixed: true }));
  const all = [...items, ...walls];
  const clamp = (a: It) => {
    a.x = Math.min(w - ins.r - 6 - a.w / 2, Math.max(ins.l + 6 + a.w / 2, a.x));
    a.y = Math.min(h - ins.b - 4 - a.h / 2, Math.max(ins.t + 6 + a.h / 2, a.y));
  };
  for (let it = 0; it < 80; it++) {
    let moved = false;
    for (const a of items) {
      if (a.fixed) continue;
      for (const b of all) {
        if (b === a) continue;
        const ox = (a.w + b.w) / 2 + G - Math.abs(a.x - b.x);
        const oy = (a.h + b.h) / 2 + G - Math.abs(a.y - b.y);
        if (ox <= 0.5 || oy <= 0.5) continue;
        const share = b.fixed ? 1 : 0.5;
        // Out along the shorter way; a tie goes up (towards the open middle of the screen) or away from the edge.
        if (ox < oy) {
          const d = ox * share * (a.x < b.x || (a.x === b.x && a.x > w / 2) ? -1 : 1);
          a.x += d;
          if (!b.fixed) b.x -= d;
        } else {
          const d = oy * share * (a.y <= b.y ? -1 : 1);
          a.y += d;
          if (!b.fixed) b.y -= d;
        }
        moved = true;
      }
      clamp(a);
    }
    if (!moved) break;
  }
  for (const a of items) if (a.id) out[a.id] = { x: a.x, y: a.y, s: out[a.id].s };
  return out;
}

/** The defaults for a game area of w × h (px), right-handed, as shares; `on`: which controls show. */
function defaults(w: number, h: number, on: (id: CtlId) => boolean = (id) => !DEFAULT_OFF.has(id)): Record<CtlId, CtlSpot> {
  const px = layoutPx(w, h, on, insets());
  const out = {} as Record<CtlId, CtlSpot>;
  for (const id of Object.keys(px) as CtlId[]) out[id] = { x: px[id].x / w, y: px[id].y / h, s: px[id].s };
  return out;
}

/** The screen's safe-area insets (px: the notch, the home bar). */
function insets(): Ins {
  if (typeof document === "undefined" || !document.body) return NO_INS;
  const p = document.createElement("div");
  p.style.cssText =
    "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
    "padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
  document.body.append(p);
  const cs = getComputedStyle(p);
  const ins = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  p.remove();
  // The game turned on its side (rotate.ts): its edges are the screen's turned a quarter.
  const g = gameSize();
  return g.w !== (window.innerWidth || g.w) ? { t: ins.l, r: ins.t, b: ins.r, l: ins.b } : ins;
}

type Saved = { v?: number; land?: Partial<Record<CtlId, CtlSpot>>; port?: Partial<Record<CtlId, CtlSpot>>; vis?: Partial<Record<CtlId, boolean>> };

/**
 * v11 (P4): the layout's version. A player's spots saved before it are dropped once (the owner had every control
 * rearranged: spots kept from the old layout would sit on the new one); which controls show is kept.
 */
const LAYOUT_V = 12;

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
    return o.v === LAYOUT_V ? { v: LAYOUT_V, land: clean(o.land), port: clean(o.port), vis } : { v: LAYOUT_V, vis };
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
  o.v = LAYOUT_V;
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

/** The HUD parts the controls keep clear of, as drawn now (the profile, compass, objective, minimap, crosshair, ammo). */
const HUD_SEL = [".hud .tl", ".hud .tc", ".hud .tr", ".fk-pro", ".fk-rig", ".playhud .pobj", ".combat .c-ring", ".combat .c-small"];

/** An element's box in the game's coordinates (rotate.ts may turn the game on its side). */
function gameBox(e: Element): Box | null {
  const r = e.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const a = toGame(r.left, r.top);
  const b = toGame(r.right, r.bottom);
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/**
 * v11 (P4): place every control (layoutPx) round the HUD as it's drawn now; `lefty` mirrors the layout. A control the
 * player arranged keeps their spot. Run once the controls and the HUD are on screen.
 */
export function placeClusters(roots: readonly ParentNode[], json: string, lefty = false): void {
  const g = gameSize();
  const portrait = g.h > g.w;
  const mine = parse(json)[portrait ? "port" : "land"] ?? {};
  const ins = insets();
  const flip = (b: Box): Box => (lefty ? { x0: g.w - b.x1, y0: b.y0, x1: g.w - b.x0, y1: b.y1 } : b);
  // The HUD where it's drawn (else where it will be), turned into the right-handed layout's side.
  const keep = hudBoxes(g.w, g.h, ins).map(flip);
  for (const sel of HUD_SEL) for (const e of document.querySelectorAll(sel)) {
    const b = gameBox(e);
    if (b && b.x1 - b.x0 < g.w * 0.9 && b.y1 - b.y0 < g.h * 0.6) keep.push(flip(b));
  }
  // The item bar sits on the health bar, as drawn (combat.ts's .vitals, not the controls' container).
  let hpTop = g.h - ins.b - 43;
  const hp = document.querySelector(".vitals:not(.arranged)");
  const hb = hp ? gameBox(hp) : null;
  if (hb && hb.y0 > g.h * 0.6) {
    hpTop = hb.y0;
    keep.push(flip(hb));
  }
  const px = layoutPx(g.w, g.h, (id) => ctlOn(json, id), ins, keep, hpTop, mine);
  for (const id of Object.keys(px) as CtlId[]) {
    if (id === "move" || mine[id]) continue;
    for (const r of roots) {
      const e = r.querySelector<HTMLElement>(`[data-ctl="${id}"]`);
      if (!e) continue;
      const p = px[id];
      e.style.setProperty("--cx", `${(lefty ? g.w - p.x : p.x).toFixed(1)}px`);
      e.style.setProperty("--cy", `${p.y.toFixed(1)}px`);
      e.style.setProperty("--cs", p.s.toFixed(3));
      break;
    }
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
        // v11 (P4): and only the spots the player moved or resized, so the rest follow the layout on every screen.
        const base = defaults(g.w, g.h, (id) => vis[id] ?? !DEFAULT_OFF.has(id));
        const moved: Partial<Record<CtlId, CtlSpot>> = {};
        for (const id of Object.keys(spots) as CtlId[]) {
          const s = spots[id];
          const d = base[id];
          if (!d || Math.abs(s.x - d.x) * g.w > 2 || Math.abs(s.y - d.y) * g.h > 2 || Math.abs(s.s - d.s) > 0.02) moved[id] = s;
        }
        finish(saveSpots(json, portrait, Object.keys(moved).length ? moved : null, Object.keys(diff).length ? diff : null));
      }
    });
    place();
    host.append(wrap);
  });
}
