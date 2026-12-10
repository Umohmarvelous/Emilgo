
// Every menu, Call of Duty Mobile style: the lobby with something in each
// corner, side sheets that keep your character in view, a mode select with a
// big START, the winner's circle and the squad room.
//
// One container, one screen at a time, built from templates. Anything that
// came from outside (a player's display name) goes through esc() — never raw
// into innerHTML. Text is white or black; nothing is bigger than 16px; no emoji.

import { AVATARS, avatarInner } from "./avatars";
import { FLOW, NET, SQUAD_COLORS } from "../config";
import { CONTROLS, unusedReason } from "../input/actions";
import { KEY_ACTIONS, keyName, keyOf } from "../input/keymap";
import { CHEST_CP } from "../game/chest";
import type { ChallengeDef } from "../game/progress";
import { CATEGORIES, MAPS, SKY_LABEL, thumbSvg, type MapCategory } from "../maps/registry";
import type { GameEntry, ModeEntry } from "../content/catalog";
import { BUILTIN_MANIFEST } from "../content/modes";
import type { RoomInfo, WireCard } from "../net/protocol";
import type { RoomOpts } from "../game/core/roomOpts";

import { type AwardState, type Unlock } from "../rank/awards";
// (nothing else needed: naira, t, esc, icon, avatarInner are already imported above)

import type { DmThread } from "../social/profile";
import type { Rank } from "../rank/ladder";
import type { Host, Leaderboard, MatchView } from "../platform/types";
import { errorText } from "../platform/vatarErrors";
import { LOOK_PRESETS, type Settings } from "../settings";
import { BOOSTS, BOOST_BY_ID, BOOST_ROUNDS, BOOST_SLOTS, type Boost, type BoostId } from "../shop/boosts";
import { PRODUCTS, PRODUCT_BY_ID } from "../shop/catalog";
import type { FriendState } from "../social/friends";
import type { Look } from "../world/human/wardrobe";
import { awardTitle, awardsBody, emblem } from "./awards";
import { KIT, KIT_BY_ID, KIT_DEFAULT, KIT_SLOTS, RARITY_COLOUR, rankName, type KitItem, type KitSlot } from "../shop/kit";
import "./customize.css";
import "./hud.css";
import "./hud-pro.css";
import "./lobby-action.css";
import { ASHE_PRODUCT, MYTHIC_CORES, MYTHIC_STAGES } from "../shop/mythic";
import { boardBody, cardBody, inboxBody, profileBody, threadBody, type ProfileView } from "./profile";
import { esc, fmtTime, ordinal } from "./dom";
import { getLang, t, translateTree } from "./i18n";
import { icon } from "./icons";


import { EMOTE_BUTTONS, EMOTE_BY_ID, EMOTES, isEmoteOff, type EmoteId } from "../social/emotes";


export interface ResultInfo {
  outcome: "finished" | "moved" | "time" | "noball";
  place: number;
  time: number;
  progress: number; // 0..1
  score: number;
  best: number;
  newBest: boolean;
  survivors: number;
  total: number;
  canWatch: boolean;
  boardNote: string | null;
  online: "quick" | "private" | "match" | null;
  matchNote?: string | null;
  /** Rank XP this round earned: null while the server hasn't said (online), 0 for practice. */
  xp: number | null;
  /** A line under the XP: why there's none, or that it wasn't saved. */
  xpNote: string | null;
  /** CP earned this round (shop/boosts cpForRound). */
  cp: number;
  rank: Rank;
  rankUp: boolean;
  /** Daily challenges finished by this round. */
  completed: string[];
}

/** The Play screen with Free For All picked (SPEC-V3 §9). */
export interface FfaPlayState {
  mode: PlayMode;
  online: OnlineAvailability;
  lagosLife: boolean;
  error: string | null;
  connecting: boolean;
  games: GameEntry[];
  /** Every Free For All mode you can see, and this week's featured ones (the public queues). */
  modes: ModeEntry[];
  rotation: readonly string[];
  pick: string;
  /** Your party, if you're in one. */
  party: { code: string; members: { id: string; name: string }[]; lead: string; me: string } | null;
  /** The Ranked queue (Phase 6): picked, and whether your rank has opened it (Pro I). */
  ranked: boolean;
  rankedOpen: boolean;
  /** This week's mutator, named ("" for none). */
  mutator: string;
}

/** A Free For All match's results. */
export interface FfaResultView {
  mode: string;
  won: boolean;
  place: number;
  /** Squads (or people on their own) in the match. */
  sides: number;
  seconds: number;
  measure: string;
  rows: { id: string; place: number; name: string; me: boolean; squad: number; objective: number; won: boolean }[];
  /** Online: you've commended someone from this match already (§10.12: once a match). */
  commended?: boolean;
  online: "quick" | "private" | "match" | null;
  matchNote?: string | null;
  xp: number | null;
  xpNote: string | null;
  rank: Rank;
  rankUp: boolean;
  /** The play of the game (§10.11), and where you went (§10.22). */
  play?: string;
  trail?: readonly [number, number, number][];
  /** Today's challenges this match finished. */
  completed?: string[];
  /** The rewards, line by line (online: the XP each earned), and your kills. */
  rewards?: { label: string; xp: number; note?: string }[];
  kills?: number;
  /** v8 (A1): the end screen's grid and the killer (modes/types.ts ModeResult stats). */
  stats?: { damage: number; survived: number; armour: number; killer?: { who: string; how: string; m: number; heads: number } };
  /** v6: the CP this match paid, line by line (shop/boosts cpForMatch). */
  cp?: number;
  /** v6: today's chest, while unopened today (game/chest.ts), and whether it was opened on this screen. v7: the day streak. */
  chest?: { day: number; cp: number; opened?: boolean; run?: number; shield?: boolean };
  /** v7 (2.7): the day streak, when this match counted a new day: its run, today's reward, the shield. */
  streak?: { run: number; cp: number; shield: boolean; gotShield: boolean; saved: boolean; next: { day: number; cp: number } | null };
  cpParts?: { label: string; cp: number }[];
  /** v6 max (3.10): the awards this match reached (each paid its CP, already in `cp`). */
  awards?: Unlock[];
}

/** Honour's cosmetic title (§10.12) for this many commends, or null. */
export function honourTitle(n: number): string | null {
  return n >= 50 ? "Odogwu" : n >= 20 ? "Respected" : n >= 5 ? "Honoured" : null;
}

/** The results' XP line: what the round earned toward your rank, and where the rank stands. */
/** v6: our own drawing of the daily chest: a wooden box with gold bands, the lid its own group (it opens). */
const CHEST_SVG = `<svg viewBox="0 0 64 60" width="52" height="49" aria-hidden="true">
  <g class="ch-box">
    <rect x="8" y="27" width="48" height="27" rx="3" fill="#7a4a22" stroke="#2c1a0b" stroke-width="2"/>
    <rect x="8" y="34" width="48" height="4" fill="#d9a53c"/>
    <rect x="15" y="27" width="4" height="27" fill="#d9a53c"/><rect x="45" y="27" width="4" height="27" fill="#d9a53c"/>
    <rect x="27" y="31" width="10" height="12" rx="2" fill="#f5c542" stroke="#2c1a0b" stroke-width="1.5"/>
    <circle cx="32" cy="36" r="1.6" fill="#2c1a0b"/><rect x="31.3" y="36.5" width="1.4" height="3.5" fill="#2c1a0b"/>
  </g>
  <g class="ch-lid">
    <path d="M8 28V19Q8 8 32 8Q56 8 56 19V28Z" fill="#94592a" stroke="#2c1a0b" stroke-width="2" stroke-linejoin="round"/>
    <rect x="8" y="23" width="48" height="4" fill="#d9a53c"/>
    <path d="M15 27V12.5M49 27V12.5" stroke="#d9a53c" stroke-width="4"/>
  </g>
</svg>`;

/** v6: today's chest on the results card: the 7-day ladder, then a tap opens it. v7: the day streak's flame on it. */
function chestHtml(c: { day: number; cp: number; opened?: boolean; run?: number; shield?: boolean }): string {
  const pips = CHEST_CP.map((cp, i) => `<i class="${i + 1 < c.day ? "got" : i + 1 === c.day ? "now" : ""}${i === CHEST_CP.length - 1 ? " big" : ""}" title="${cp} CP"></i>`).join("");
  const run = c.run && c.run > 1 ? `<span class="ch-run" aria-label="${esc(`${c.run} ${t("days in a row")}`)}">${icon("fire", "", 13)}<b class="num">${c.run}</b>${c.shield ? icon("shield", "sh", 12) : ""}</span>` : "";
  return `<button class="pm-chest${c.opened ? " open" : ""}" data-act="chest" ${c.opened ? "disabled" : ""} aria-label="${esc(t("Open the daily chest"))}">
      <span class="ch-art"><i class="ch-glow"></i>${CHEST_SVG}<b class="ch-cp">+${c.cp}</b></span>
      <span class="ch-txt"><span class="k">${c.day}/${CHEST_CP.length}${run}</span><span class="pips">${pips}</span>
        <span class="ch-cta" aria-hidden="true">${icon("hand", "", 18)}</span><span class="ch-got">+${c.cp} CP</span></span>
    </button>`;
}

/**
 * v7 (2.7): the day streak on the results, when this match counted a new day: the flame and its days, today's
 * reward (a milestone day), the shield earned or spent, and the next reward to play for. Icons and numbers.
 */
function streakHtml(s: NonNullable<FfaResultView["streak"]>): string {
  const note = s.saved ? `${icon("shield", "", 13)}<span>${esc(t("Shield used: streak saved"))}</span>` : s.gotShield ? `${icon("shield", "", 13)}<span>${esc(t("Shield earned"))}</span>` : "";
  const next = s.next ? `<span class="st-next">${icon("fire", "", 11)}<b class="num">${s.next.day}</b> +${s.next.cp} CP</span>` : "";
  return `<div class="pm-streak glass${s.cp ? " big" : ""}" aria-label="${esc(`${t("Day streak")}: ${s.run}`)}">
      <span class="st-flame">${icon("fire", "", 26)}<b class="num">${s.run}</b></span>
      <span class="st-body"><span class="label">${esc(t("Day streak"))}</span>${s.cp ? `<span class="st-cp">+${s.cp} CP</span>` : ""}${note ? `<span class="st-note">${note}</span>` : ""}${next}</span>
    </div>`;
}

/** The rewards (v5, the owner: "a screen for acquiring rewards like cod"): each line comes in, its XP counts up. */
function rewardsHtml(r: FfaResultView): string {
  const rows = r.rewards ?? [];
  if (!rows.length) return r.kills ? `<div class="pm-rewards"><div class="rw" style="--i:0"><span>${esc(t("Kills"))}</span><b class="num">${r.kills}</b></div></div>` : "";
  return `<div class="pm-rewards" data-rewards>${rows
    .map((x, i) => `<div class="rw" style="--i:${i}"><span>${esc(t(x.label))}${x.note ? ` <small>${esc(x.note)}</small>` : ""}</span><b class="num" data-count="${Math.round(x.xp)}">${x.xp < 0 ? "−" : "+"}0</b></div>`)
    .join("")}</div>`;
}

const ROMAN = ["I", "II", "III", "IV", "V"];

/**
 * v8 (A1): concept A's XP block: XP +N (it rolls), where the rank stands ("LEGENDARY II → III" on the way up), the bar,
 * and a rank up's badge (hidden until the roll ends, then it pops). Practice: no XP.
 */
function xpHtml(r: FfaResultView): string {
  if (!r.online) return `<div class="lbl"><span>${esc(t("Solo: no XP. Play online to rank up.")).toUpperCase()}</span></div>`;
  const k = r.rank;
  const next = k.top ? "" : ` → ${ROMAN[k.division] ?? ""}`;
  const head = `<div class="lbl"><span>XP <b data-xpn>${r.xp === null ? "…" : "+0"}</b>${r.xpNote ? ` <small>${esc(r.xpNote)}</small>` : ""}</span><span>${esc(k.name.toUpperCase())}${r.rankUp ? "" : next}</span></div>`;
  const pct = k.top ? 1 : k.into / Math.max(1, k.need);
  const bar = `<div class="track"><i style="transform:scaleX(${r.xp === null ? pct : 0})"></i></div>`;
  const up = r.rankUp
    ? `<div class="ek-rank up"><div class="badge">${ROMAN[k.division - 1] ?? ""}</div><div><b>${esc(t("Rank up")).toUpperCase()} · ${esc(k.name.toUpperCase())}</b><small>${esc(t("A new rank on the ladder")).toUpperCase()}</small></div></div>`
    : "";
  return head + bar + up;
}

/** v8 (A1): the awards this match reached, as loot cards by rarity (Rare, Epic, Legendary, Mythic by step). */
const RARITY: [string, string][] = [["#3a9bff", "Rare"], ["#b65cff", "Epic"], ["#ffb020", "Legendary"], ["#ff3b30", "Mythic"]];
function lootHtml(list: readonly Unlock[]): string {
  const cards = list
    .slice(0, 4)
    .map((u, i) => {
      const [c, name] = RARITY[Math.max(0, Math.min(3, u.tier - 1))];
      return `<div class="ek-card${u.tier >= 3 ? " gold" : ""}" style="--c:${c};animation-delay:${2.9 + i * 0.35}s">${emblem(u.id, u.tier, 30)}<b>${esc(awardTitle(u.id, u.tier).toUpperCase())}</b><small>${esc(t(name)).toUpperCase()} · +${u.cp} CP</small></div>`;
    })
    .join("");
  return `<div class="ek-loot">${cards}${list.length > 4 ? `<span class="small">+${list.length - 4} ${esc(t("more in Awards"))}</span>` : ""}</div>`;
}

/** Stake chips (whole naira of the world's game money) and their street names. */
export const STAKES = [0, 100, 500, 1000, 5000, 20000, 50000, 100000] as const;

export function stakeTier(n: number): string {
  if (n === 0) return "Kalo Kalo · just for fun";
  if (n <= 500) return "Small Small";
  if (n <= 5000) return "Serious";
  if (n <= 50000) return "Big Boy";
  return "Odogwu";
}

export function naira(n: number): string {
  return "₦" + Math.round(n).toLocaleString("en-NG");
}

/** What the winner takes: the pot less the house's 5% (Lagos Life settles it, not us). */
export function payoutOf(stake: number, players: number): number {
  return Math.floor(stake * players * 0.95);
}

/** ready: a server is configured · offline: no network · unavailable: no server in this build. */
/** B18: what the room panel shows besides the room: the modes the leader may pick, and your own switches. */
export interface RoomPanel {
  modes: { id: string; name: string }[];
  mine: [string, string, boolean | string][];
}

export type OnlineAvailability = "ready" | "offline" | "unavailable";

/** The Play menu (SPEC-V2 §1.1): Invite Friends, Play with New People, Play Solo vs AI; and staked Lagos Life matches. */
export type PlayMode = "friends" | "new" | "solo" | "lagos";
export type LobbyTab = "lobby" | "loadout" | "store" | "friends" | "clan" | "board";

export interface LobbyState {
  host: Host;
  settings: Settings;
  online: OnlineAvailability;
  shop: boolean;
  /** Your rank on the ladder (SPEC-V3 §2), and whether it is the server's (else this phone's own count). */
  rank: Rank;
  rankSaved: boolean;
  /** The player's Lagos Life money, or null where the host can't say. */
  money: number | null;
  /** Your place on Lagos Life's board ("#12"), when there is one. */
  board: string | null;
  friends: { online: number | null; inMatch: number | null; recent: string[] };
  daily: { def: ChallengeDef; progress: number }[];
  mode: PlayMode;
  badge: boolean;
  /** Free For All's mode on the card (its name), or null for Ball Haunt. */
  ffa: string | null;
  /** v8 (A8): the owner's billboards switch is on: the Advertise button shows. */
  advertise: boolean;


  /** v4 Lobby A: the week's next drop (full-bleed behind), this week's rotation, your squad, your loadout. */
  drop?: { name: string; line: string; img?: string };
  rotation?: { name: string; url: string; on: boolean }[];
  squad?: { name: string; me: boolean; ready?: boolean; empty?: boolean }[];
  loadout?: { kit: string; armour: number; dead: string };
  /** Clean Ops: three mode families, the selected one, its tabs, and the current Fill toggle. */
  modes?: { tab: string; name: string; line: string; img: string; goal: string; map: string }[];
  selectedMode?: number;
  fill?: boolean;


  // /** Career line under the drop: [value, label] pairs. Computed by the session. */
  career?: [string, string][];


  /**
   * Clean Ops friends panel: party members first (kind "party"), then friends
   * (kind "friend") with their state, then recent players you could add
   * (kind "recent"). `canInvite` shows the INVITE / ADD button on that row.
   */
  friendsList?: { name: string; state: "on" | "busy" | "off"; kind: "party" | "friend" | "recent"; canInvite?: boolean }[];


  /** v6 max (3.10): the badge worn ("veteran.3", or ""), and awards reached but not looked at yet. */
  awards?: { wear: string; fresh: number };
  /** v6 max (3.11): unread direct messages. */
  dms?: number;
}

type Action = (name: string, el: HTMLElement, ev: Event) => void;

type RangeKey = "stickSens" | "sensH" | "sensV" | "stickOpacity" | "sens" | "master" | "musicVol" | "sfxVol" | "adsVol" | "lookAccel";

export interface StoreState {
  tab: "boosts" | "cosmetics" | "operator";
  /**
   * 1 Dec 2026: the operator's kit (shop/kit.ts): what's had, what's worn, the one tried on, the chip shown; and the
   * operators (`op`): the body shown, ÀṢẸ's evolution and core, your level, whether you own her, can buy, are paying.
   */
  kit?: {
    had: readonly string[];
    worn: Readonly<Record<KitSlot, string>>;
    trying: string;
    slot: KitSlot | "op";
    op?: { body: "m" | "f"; myth: number; core: number; level: number; ashe: boolean; canBuy: boolean; busy: string | null };
  };
  owned: ReadonlySet<string>;
  badge: boolean;
  busy: string | null;
  note: string | null;
  canBuy: boolean;
  cp: number;
  boosts: Partial<Record<BoostId, number>>;
  boostsOn: readonly BoostId[];
}

export interface FriendsState {
  online: OnlineAvailability;
  tab: "friends" | "recent" | "invite";
  code: string | null;
  counts: { online: number; inMatch: number };
  friends: { name: string; state: FriendState }[];
  requests: { name: string }[];
  invites: { name: string }[];
  recent: { name: string; at: number; seat?: string; friend: boolean }[];
}

/** Naija World's thumbnail: a market skyline at midday. */


/** The lobby's panels (they dock left, the operator in view): Customize's HUD look on all of them (customize.css). */
const HUD_PANELS: ReadonlySet<string> = new Set(["customize", "store", "emotes", "board", "friends", "clan", "profile", "awards", "week", "inbox", "thread", "loadout", "avatar"]);

export class Screens {
  readonly root: HTMLDivElement;
  private onAction: Action = () => {};
  private current = "";
  private toastEl: HTMLDivElement;
  private toastTimer = 0;
  private noticeTimer = 0;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "screens";
    const fire = (e: Event) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (!t || (t as HTMLButtonElement).disabled) return;
      // Ranges and checkboxes report on input/change; buttons on click.
      const isField = t instanceof HTMLInputElement;
      if (e.type === "click" && isField && t.type !== "checkbox") return;
      if (e.type !== "click" && !isField) return;
      this.onAction(t.dataset.act!, t, e);
    };
    this.root.addEventListener("click", fire);
    this.root.addEventListener("input", fire);
    this.toastEl = document.createElement("div");
    this.toastEl.className = "toast glass";
    this.toastEl.setAttribute("role", "status");
  }

  /**
   * The unlock ceremony (SPEC-V3 §10.15): a new rank's name rises in gold,
   * then each mode it unlocks flips in as a card. Over whatever is showing;
   * a tap, or a few seconds, ends it.
   */
  ceremony(rank: string, modes: { name: string; blurb: string }[]): void {
    document.querySelector(".ceremony")?.remove();
    const node = document.createElement("div");
    node.className = "ceremony";
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", `${t("Rank up")}: ${rank}`);
    node.innerHTML = `<div class="cer-rays"></div>
      <div class="cer-head"><span class="cer-small">${esc(t("Rank up"))}</span><span class="cer-rank">${esc(rank.toUpperCase())}</span></div>
      ${modes.length ? `<div class="cer-cards">${modes.map((m, i) => `<div class="cer-card glass" style="animation-delay:${1.1 + i * 0.35}s"><span class="cer-new">${esc(t("Unlocked"))}</span><b>${esc(t(m.name))}</b><small>${esc(t(m.blurb))}</small></div>`).join("")}</div>` : ""}
      <span class="cer-tap">${esc(t("Tap to continue"))}</span>`;
    const close = () => {
      node.classList.add("out");
      setTimeout(() => node.remove(), 400);
    };
    node.addEventListener("click", close);
    setTimeout(close, 4500 + modes.length * 600);
    document.body.append(node);
  }

  /**
   * 1 Dec 2026: a rank reward, presented the reference-style: the rarity's light bursts behind the operator (who already wears
   * it on the stage behind), the item's name rises, the rank that earned it under. Equip wears it now; Later keeps it.
   */
  reward(items: readonly KitItem[], onEquip: (id: string) => void, onDone: () => void): void {
    document.querySelector(".reward")?.remove();
    let i = 0;
    const node = document.createElement("div");
    node.className = "reward";
    node.setAttribute("role", "dialog");
    const SLOT: Record<KitSlot, string> = { hair: "Hair", face: "Mask", back: "Weapon", skin: "Operator skin", flair: "Profile frame", tone: "Skin tone", char: "Character" };
    const show = () => {
      const d = items[i];
      node.style.setProperty("--rc", RARITY_COLOUR[d.rarity]);
      node.setAttribute("aria-label", `${t("Reward unlocked")}: ${d.name}`);
      node.innerHTML = `<div class="rw-burst"></div><div class="rw-rays"></div>
        <div class="rw-card">
          <span class="rw-small">${esc(t("Rank reward unlocked"))}${items.length > 1 ? ` · ${i + 1}/${items.length}` : ""}</span>
          <span class="rw-rarity">${esc(t(d.rarity)).toUpperCase()} · ${esc(t(SLOT[d.slot])).toUpperCase()}</span>
          <span class="rw-name">${esc(t(d.name).toUpperCase())}</span>
          <span class="rw-blurb">${esc(t(d.blurb))}</span>
          <span class="rw-rank">${esc(t("Earned at"))} ${esc(rankName(d.rank ?? ""))} · ${esc(t("yours for good"))}</span>
          <div class="rw-btns"><button class="btn secondary" data-rw="later">${esc(t("Later"))}</button><button class="btn primary" data-rw="equip">${esc(t("Equip"))}</button></div>
        </div>`;
      onEquip("try:" + d.id);
    };
    const next = () => {
      i++;
      if (i < items.length) return show();
      node.classList.add("out");
      setTimeout(() => node.remove(), 400);
      onDone();
    };
    node.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-rw]");
      if (!b) return;
      if (b.dataset.rw === "equip") onEquip(items[i].id);
      next();
    });
    show();
    document.body.append(node);
  }

  /** The toast lives outside the screens (it shows over play too). */
  get toastNode(): HTMLDivElement {
    return this.toastEl;
  }

  handle(fn: Action): void {
    this.onAction = fn;
  }

  get name(): string {
    return this.current;
  }

  hide(): void {
    this.current = "";
    this.root.replaceChildren();
    this.root.classList.remove("visible");
  }

  /** v8 (A5): in a match, a toast becomes top-centre text in the HUD's feed instead (the session says where). */
  toastTo: ((text: string) => boolean) | null = null;

  toast(text: string, ms = 2400): void {
    if (this.toastTo?.(text)) return;
    this.toastEl.textContent = t(text);
    this.toastEl.classList.add("visible");
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("visible"), ms);
  }

  private mount(name: string, html: string, variant = ""): HTMLElement {
    this.current = name;
    // (8 Dec 2026: the lobby's panels all wear Customize's HUD look, customize.css .hud-panel)
    this.root.innerHTML = `<div class="screen ${variant}${HUD_PANELS.has(name) ? " hud-panel" : ""}" data-screen="${name}">${html}</div>`;
    this.root.classList.add("visible");
    // v6 (the owner: "make the settings be in front while in the game"): Settings and the pause menu sit over
    // the match's HUD (the watch, the crosshair, the ammo), not under it.
    this.root.classList.toggle("over-hud", name === "settings" || name === "pause");
    translateTree(this.root);
    const focus = this.root.querySelector<HTMLElement>("[autofocus]");
    focus?.focus({ preventScroll: true });
    return this.root.firstElementChild as HTMLElement;
  }

  // ── Lobby ──────────────────────────────────────────────────────────────────


  lobby(s: LobbyState): void {
    const { host, settings } = s;
    const rk = s.rank;
    const xpPct = rk.top ? 100 : Math.round((rk.into / rk.need) * 100);
    const lvl = Math.max(1, Math.round((s.rank.into || 1) / 100));

    
    // Util (help, emote, advertise, settings, exit).
    const util = `

      ${host.kind !== "lagoslife" && s.advertise ? `<button class="cops-ib adv" data-act="advertise" aria-label="${esc(t("Advertise on our billboards"))}">${icon("billboard")}<span>${esc(t("Advertise"))}</span></button>` : ""}
      <button class="cops-ib" data-act="settings" aria-label="${esc(t("Settings"))}">${icon("gear")}</button>
      ${host.can.exit ? `<button class="cops-ib" data-act="exit" aria-label="${esc(t("Close game"))}">${icon("close")}</button>` : ""}
    `;

    // 8 Dec 2026 (the owner: no icons along the top centre, the operator alone in the middle, nothing in front of
    // him): Customize, Emotes, the Store and the Leaderboard stay in the lobby, as HUD lenses (hud.css .cops-rail);
    // Loadout (also the loadout line), Friends, Clan, Awards and Invite moved to the Profile (ui/profile.ts).
    const rail = [
      { label: "Customize", ico: "customize", act: "customize" },
      { label: "Emotes", ico: "emote", act: "emotes" },
      { label: "Store", ico: "store", act: "tab", tab: "store" },
      { label: "Leaderboard", ico: "trophy", act: "tab", tab: "board" },
    ] as const;
    const railHtml = rail
      .map((n) => `<button class="hud-lens" ${n.act === "tab" ? `data-act="tab" data-tab="${n.tab}"` : `data-act="${n.act}"`} aria-label="${esc(t(n.label))}"><span class="ring">${icon(n.ico, "", 20)}</span>${esc(t(n.label))}</button>`)
      .join("");

    // Daily orders (up to 3).
    const orders = s.daily.slice(0, 5).map((d) => {
      const p = Math.min(d.progress, d.def.goal);
      const done = d.progress >= d.def.goal;
      return `<div class="cops-ol${done ? " done" : ""}">${icon(done ? "check" : "target", "", 16)}<span>${esc(t(d.def.label))}</span><b>${p}/${d.def.goal}</b><span class="bar"><i style="width:${(p / d.def.goal) * 100}%"></i></span></div>`;
    }).join("");
    const ordersDone = s.daily.filter((d) => d.progress >= d.def.goal).length;

    // Career line.
    const career = s.career ?? [["0", "Matches"], ["0", "Wins"], ["—", "Win rate"], ["0", "Kills"], ["0", "Days"]];
    const careerHtml = career.map(([v, l]) => `<span><b class="cops-num">${esc(v)}</b><i>${esc(t(l))}</i></span>`).join("");

    // Squad (padded to 4 with empty slots).
    const slots: { name: string; me: boolean; ready?: boolean; empty?: boolean }[] = [...(s.squad ?? [{ name: host.player.name || "You", me: true, ready: true }])];
    while (slots.length < 4) slots.push({ name: "", me: false, ready: false, empty: true });
    // Center the row on your "me" plinth by ordering: two on each side.
    const meIdx = slots.findIndex((x) => x.me);
    const me = slots.splice(meIdx < 0 ? 0 : meIdx, 1)[0];
    const lefts = slots.filter((_, i) => i % 2 === 0);
    const rights = slots.filter((_, i) => i % 2 === 1);
    const row = [...lefts, me, ...rights];
    const plinths = row.map((sq) => {
      if (!sq) return "";
      if (sq.empty) {
        return `<button class="cops-plinth empty" data-act="invite" aria-label="${esc(t("Invite"))}"><span class="base"></span><span class="cops-plate">${icon("plus", "", 14)}${esc(t("Invite")).toUpperCase()}</span></button>`;
      }
      if (sq.me) {
        return `<div class="cops-plinth me"><span class="base"></span><span class="cops-plate">${icon("check", "", 14)}${esc(sq.name)} · ${esc(rk.name.toUpperCase())}</span></div>`;
      }
      return `<div class="cops-plinth"><span class="base"></span><span class="cops-plate">${icon("check", "", 14)}${esc(sq.name)}</span></div>`;
    }).join("");

    // Mode tabs.
    const modes = s.modes ?? [
      { tab: "Free For All", name: "Free For All", line: "", img: "", goal: "", map: "" },
      { tab: "Survival", name: "Dead Streets", line: "", img: "", goal: "", map: "" },
    ];
    const sel = Math.max(0, Math.min(modes.length - 1, s.selectedMode ?? 0));
    const m = modes[sel];
    const modeTabs = modes.map((md, i) =>
      `<button class="${i === sel ? "on" : ""}" data-act="setmode" data-i="${i}">${esc(t(md.tab)).toUpperCase()}</button>`,
    ).join("");

    // Fill / Squad / Region.
    const solo = s.mode === "solo";
    const fill = s.fill !== false;

    // Loadout summary line.
    const kitLine = s.loadout?.kit ? `${s.loadout.kit} · ${esc(t("loot primary"))} · ${esc(t("melee"))}` : "Pistol · loot primary · melee";

          
    const html = `
      <div class="cops-shade"></div>
      <div class="cops-ui">
        <div class="cops-top">
          <button class="cops-prof" data-act="profile" aria-label="${esc(t("Profile"))}">
            <div class="cops-av"><span class="cops-av-in" data-avatar>${esc((host.player.name || "Y").charAt(0).toUpperCase())}</span><span class="lvl">${lvl}</span></div>
            <div class="cops-who">
              <div class="nm" data-name>${esc(host.player.name || "You")}</div>
              <div class="rk">${esc(rk.name.toUpperCase())} · ${xpPct}%</div>
              <div class="cops-xp"><i style="width:${xpPct}%"></i></div>
            </div>
          </button>

          

        

        <div class="cops-right">
          <span class="cops-cur"><i class="dot"></i>${settings.cp} CP</span>
          ${s.money === null ? "" : `<span class="cops-money" data-act="money" type="button" aria-label="${esc(t("Your Lagos Life money"))}">
              ₦<b data-money>${naira(s.money)}</b>
          </span>`}
          ${util}
        </div>
      </div>


      <div class="cops-left">
        <nav class="cops-rail" aria-label="${esc(t("Sections"))}">${railHtml}</nav>
        <div class="cops-banner"${s.drop?.img ? ` style="background-image:url(${esc(s.drop.img)})"` : ""}>
          <span class="tx">
            <span class="cops-lbl">${esc(t("Next drop"))}</span>
            <b>${esc(s.drop?.name || "Meridian City")}</b>
            <i>${esc(s.drop?.line || "")}</i>
          </span>
        </div>


        
        <div class="cops-orders">
          <span class="lbl">${esc(t("Daily orders"))} <em>${ordersDone}/${Math.min(5, s.daily.length) || 5}</em></span>
          ${orders || ""}
        </div>
      </div>


      <div class="cops-friends" aria-label="${esc(t("Friends"))}">
          <span class="cops-lbl">
            ${esc(t("Friends"))} 
            <div> 
            <span data-fon>${s.friends.online ?? 0}</span> ${esc(t("online"))}
            </div>
            <div>
            <span data-fin>${s.friends.inMatch ?? 0}</span> ${esc(t("in match"))}
            </div>
          </span>
          ${
            (s.friendsList ?? []).length
              ? (s.friendsList ?? []).slice(0, 10).map((f) => {
                  const stateLabel = f.kind === "party"
                    ? t("In your party")
                    : f.state === "on"
                      ? t("In the lobby")
                      : f.state === "busy"
                        ? t("In a match")
                        : t("Offline");
                  const dotCls = f.state === "busy" ? "busy" : f.state === "off" ? "off" : "";
                  return `<div class="cops-fr">
                    <i class="d${dotCls ? ` ${dotCls}` : ""}"></i>
                    <span class="nm">${esc(f.name)}</span>
                    <em>${esc(stateLabel)}</em>
                    ${f.canInvite ? `<button data-act="finvite" data-name="${esc(f.name)}">${esc(f.kind === "recent" ? t("Add") : t("Invite")).toUpperCase()}</button>` : ""}
                  </div>`;
                }).join("")
              : // Empty state: exact layout, no dummy names. "-" for the name, "0" in the header counts above.
                `<div class="cops-fr empty-row" data-act="tab" data-tab="friends" role="button" tabindex="0">
                  <i class="d off"></i>
                  <span class="nm">-</span>
                  <em>0</em>
                </div>`
          }
        </div>


        <div class="cops-mid">${plinths}</div>

        
        
        <div class="cops-modes">${modeTabs}</div>
        <button class="cops-mode" data-act="mode"${m.img ? ` style="background-image:url(${esc(m.img)})"` : ""}>
        <span class="tx">
        <b>${esc(m.name)}</b>
        <i>${esc(m.line)}</i>
            <span class="map">${icon("target", "", 14)}${esc(m.goal)} <em>· ${esc(m.map)}</em></span>
          </span>
          <span class="chg">${icon("swap", "", 12)}MAP</span>
        </button>
        <div class="cops-opts">
        

  <button class="cops-opt" data-act="size" data-s="${solo ? "squad" : "solo"}">${solo ? "PLAY SOLO" : "PLAY ONLINE"}<b>${solo ? "PRACTICE" : "SQUAD · 4"}</b></button>

  


        <button class="cops-opt" data-act="fill">${esc(t("Fill")).toUpperCase()}<b>${fill ? `${icon("check", "", 12)}ON` : "OFF"}</b></button>
        <span class="cops-opt">${esc(t("Lagos")).toUpperCase()}<b>${icon("signal", "", 12)}38 ms</b></span>
        </div>

        <button class="cops-play" data-act="start" aria-label="${esc(t("Play"))}">


        <b>${esc(t("Play")).toUpperCase()}</b>
        </button>
        <div class="cops-stats">
        
        <div class="cops-career">${careerHtml}</div>
        
        <button class="cops-kitln" data-act="loadout">
            <span class="c">${esc(t("Loadout")).toUpperCase()}<b>${kitLine}</b></span>
            <span class="sw">${["#b9bcc2", "#ffb020", "#3a9bff", "#ff5a4a"].map((c) => `<i style="--c:${c}"></i>`).join("")}</span>
          </button>
          </div>
          </div>`;


    const node = this.mount("lobby", html, "lobby-cops");
    this.setPlayer(node, host);
  }


  /** Refresh the name/avatar if identity arrived after the lobby drew. */
  setPlayer(node: HTMLElement | null, host: Host): void {
    const root = node ?? this.root;
    for (const n of root.querySelectorAll<HTMLElement>("[data-name]")) n.textContent = host.player.name;
    const av = root.querySelector<HTMLElement>("[data-avatar]");
    if (!av) return;
    // v6: no pick of your own: the platform's picture (Lagos Life's), else the first preset.
    const inner = avatarInner(this.avatarPick || (host.player.avatar ? "" : "op-black"), host.player.avatar, "x");
    if (inner) av.innerHTML = inner;
    else av.textContent = host.player.name.trim().charAt(0).toUpperCase() || "E";
  }

  /** The player's avatar (a preset's id or a picture); the session sets it from Settings. */
  avatarPick = "";

  /** Pick an avatar: the drawn ones, or a picture from your phone. */
  avatarSheet(pick: string, platform: string | null = null, back = "back", upload = true): void {
    // v6: your platform's picture (Lagos Life's) first, when there is one: it's the default.
    const own = platform ? `<button class="tile av-tile ${pick === "" ? "on" : ""}" data-act="avatar-pick" data-id="" aria-label="${esc(t("Your Lagos Life picture"))}"><img alt="" src="${platform.replace(/"/g, "")}"></button>` : "";
    const tiles = own + AVATARS.map((a) => `<button class="tile av-tile ${pick === a.id ? "on" : ""}" data-act="avatar-pick" data-id="${a.id}" aria-label="${esc(t("Avatar"))}">${a.svg}</button>`).join("");
    this.sheet(
      "avatar",
      "Avatar",
      `<div class="grid av-grid">${tiles}</div>${upload ? `
       <label class="md av-up" style="margin:12px auto 0">${icon("user", "", 18)}<span class="grow"><b>${esc(t("Use a picture from your phone"))}</b><small>${esc(t("It stays on this phone. Other players don't see it."))}</small></span><input type="file" accept="image/*" data-avatar-file hidden></label>` : ""}`,
      { back },
    );
  }

  /** The player's Lagos Life money beside CP (null: Lagos Life hasn't said). */
  setMoney(n: number | null): void {
    const e = this.root.querySelector<HTMLElement>("[data-money]");
    if (e) e.textContent = n === null ? "-" : naira(n);
  }

  /** Live friend counts on the lobby. */
  setFriendCounts(online: number | null, inMatch: number | null): void {
    const a = this.root.querySelector<HTMLElement>("[data-fon]");
    const b = this.root.querySelector<HTMLElement>("[data-fin]");
    if (a) a.textContent = online === null ? "—" : String(online);
    if (b) b.textContent = inMatch === null ? "—" : String(inMatch);
  }

  blocked(message: string): void {
    this.mount("blocked", `<div class="sheet wide glass" style="top:30%;bottom:auto"><div class="sheet-head"><span class="h">Not today</span></div><div class="sheet-body"><p class="note" style="font-size:12px;color:#fff">${esc(message)}</p></div></div>`, "dim");
  }

  fatal(title: string, message: string): void {
    this.mount(
      "fatal",
      `<div class="sheet wide glass" style="top:30%;bottom:auto"><div class="sheet-head"><span class="h">${esc(title)}</span></div>
       <div class="sheet-body"><p class="note" style="font-size:12px;color:#fff">${esc(message)}</p></div>
       <div class="sheet-foot"><span class="grow"></span><button class="btn primary" data-act="reload">Try again</button></div></div>`,
      "dim",
    );
  }

  // ── Sheets around the character ────────────────────────────────────────────

  private sheet(name: string, title: string, body: string, opts: { tabs?: string; foot?: string; side?: "left" | "right" | "wide"; back?: string } = {}): HTMLElement {
    const cls = opts.side === "right" ? "right" : opts.side === "wide" ? "wide" : "";
    return this.mount(
      name,
      `<div class="sheet glass ${cls}" role="dialog" aria-label="${esc(title)}">
        <div class="sheet-head">
          <button class="ibtn" data-act="${opts.back ?? "back"}" aria-label="Back">${icon("back")}</button>
          <span class="h">${esc(title)}</span>
        </div>
        ${opts.tabs ? `<div class="sheet-tabs">${opts.tabs}</div>` : ""}
        <div class="sheet-body">${body}</div>
        ${opts.foot ? `<div class="sheet-foot">${opts.foot}</div>` : ""}
      </div>`,
      opts.side === "wide" ? "dim" : "",
    );
  }

  /**
   * 1 Dec 2026: the operator and the kit, by chip (the Store's Operator tab and Customize). "Operator": the Black
   * Spider (everyone's) and ÀṢẸ (bought in the Store), her five evolutions and four cores (earned by playing). The
   * kit's slots: tap a tile to try it on (you stand in it beside the panel); CP items are bought with CP, Store items
   * with naira, rank items are earned (locked until the rank, then yours for good), defaults are free.
   */
  private kitPanel(kit: StoreState["kit"], cp: number): string {
      const k: NonNullable<StoreState["kit"]> = kit ?? { had: [], worn: { ...KIT_DEFAULT }, trying: "", slot: "op" };
      const SLOT_NAME: Record<KitSlot | "op", string> = { op: "Operator", hair: "Hair", face: "Face", back: "Back", skin: "Skins", flair: "Frames", tone: "Skin tone", char: "Characters" };
      // (7 Dec 2026: the HUD's plates, ui/customize.css; the colour slots show what's worn as a dot)
      const dot = (sl: KitSlot | "op") => {
        const sw = sl === "skin" || sl === "tone" ? KIT_BY_ID[k.worn[sl]]?.swatch : undefined;
        return sw ? `<i class="cz-dot" style="--a:${sw[0]};--b:${sw[1] ?? sw[0]}"></i>` : "";
      };
      const slots = `<div class="kit-slots">${(["op", "tone", ...KIT_SLOTS.filter((x) => x !== "tone")] as const).map((sl) => `<button class="kit-chip ${k.slot === sl ? "on" : ""}" data-act="kit-slot" data-slot="${sl}">${dot(sl)}${esc(t(SLOT_NAME[sl]))}</button>`).join("")}</div>`;
      if (k.slot === "op") return slots + this.operatorPanel(k.op);
      // Skin tones (free for everyone): round lenses in each tone, one tap wears it.
      if (k.slot === "tone")
        return `${slots}<div class="cz-tones">${KIT.filter((d) => d.slot === "tone").map((d) => `<button class="cz-tone-b ${k.worn.tone === d.id ? "on" : ""}" data-act="kit-wear" data-id="${d.id}" aria-label="${esc(t(d.name))}"><i class="cz-tone" style="--a:${d.swatch?.[0] ?? "#5a3322"}"></i>${esc(t(d.name))}</button>`).join("")}</div><p class="note">${esc(t("Real skin tones, free for everyone, on every operator."))}</p>`;
      const op = k.op;
      const tile = (d: KitItem) => {
        const has = k.had.includes(d.id), worn = k.worn[d.slot] === d.id, trying = k.trying === d.id;
        const product = d.product ? PRODUCT_BY_ID[d.product] : undefined;
        const action = has
          ? `<button class="btn ${worn ? "secondary on" : "primary"}" style="height:32px;width:100%" data-act="kit-wear" data-id="${d.id}" ${worn ? "disabled" : ""}>${worn ? esc(t("Equipped")) : esc(t("Equip"))}</button>`
          : product
            ? op?.canBuy
              ? `<button class="btn primary" style="height:32px;width:100%" data-act="buy" data-id="${product.id}" ${op.busy ? "disabled" : ""}>${op.busy === product.id ? esc(t("Paying")) : naira(product.price)}</button>`
              : `<span class="kit-lock">${naira(product.price)} · ${esc(t("in Lagos Life"))}</span>`
            : d.cp
              ? `<button class="btn primary" style="height:32px;width:100%" data-act="kit-buy" data-id="${d.id}" ${cp < d.cp ? "disabled" : ""}>${d.cp.toLocaleString()} CP</button>`
              : `<span class="kit-lock">${icon("lock", "", 14)} ${esc(t("Reach"))} ${esc(rankName(d.rank ?? ""))}</span>`;
        return `<div class="tile kit-tile r-${d.rarity}${trying ? " on" : ""}${has ? "" : " locked"}" style="--rc:${RARITY_COLOUR[d.rarity]}">
          <button data-act="kit-try" data-id="${d.id}" class="kit-try" aria-label="${esc(t("Try on"))} ${esc(d.name)}">
            ${d.swatch ? `<i class="cz-sw" style="--a:${d.swatch[0]};--b:${d.swatch[1] ?? d.swatch[0]}"></i>` : ""}<span class="kit-rarity">${esc(t(d.rarity)).toUpperCase()}${d.rank ? ` · ${esc(t("Rank reward"))}` : d.product ? ` · ${esc(t("Store"))}` : ""}</span><span class="t">${esc(t(d.name))}</span><span class="s">${esc(t(d.blurb))}</span>
          </button>${action}</div>`;
      };
    // (on the African Warrior only his Feather Crown shows: other hair and masks are ÀṢẸ's; characters wear their own)
    const note =
      op?.body === "m" && (k.slot === "hair" || k.slot === "face")
        ? `<p class="note">${esc(t("On the African Warrior only his Feather Crown shows: other hair and masks show on ÀṢẸ."))}</p>`
        : k.slot === "char"
          ? `<p class="note">${esc(t("A character takes the African Warrior's place, with his own look and moves."))}</p>`
          : "";
    return `${slots}${note}<div class="grid wide">${KIT.filter((d) => d.slot === k.slot && d.id !== "feathers").map(tile).join("")}</div>`;
  }

  /** The operators (the African Warrior, ÀṢẸ) and, for ÀṢẸ, her evolution and cores (shop/mythic.ts). */
  private operatorPanel(op: NonNullable<StoreState["kit"]>["op"]): string {
    if (!op) return "";
    const ashe = PRODUCT_BY_ID[ASHE_PRODUCT];
    const warriorTile = `<div class="tile kit-tile r-epic${op.body === "m" ? " on" : ""}" style="--rc:${RARITY_COLOUR.epic}">
        <button data-act="look" data-key="body" data-val="m" class="kit-try" aria-label="${esc(t("Try on"))} African Warrior">
          <span class="kit-rarity">${esc(t("epic")).toUpperCase()} · ${esc(t("Free"))}</span><span class="t">African Warrior</span><span class="s">${esc(t("Everyone's operator: a feathered headdress, a woven wrap and his own moves. Every colourway recolours him."))}</span>
        </button>${op.body === "m" ? `<button class="btn secondary on" style="height:32px;width:100%" disabled>${esc(t("Equipped"))}</button>` : `<button class="btn primary" style="height:32px;width:100%" data-act="look" data-key="body" data-val="m">${esc(t("Equip"))}</button>`}</div>`;
    const asheAction = op.ashe
      ? op.body === "f"
        ? `<button class="btn secondary on" style="height:32px;width:100%" disabled>${esc(t("Equipped"))}</button>`
        : `<button class="btn primary" style="height:32px;width:100%" data-act="look" data-key="body" data-val="f">${esc(t("Equip"))}</button>`
      : op.canBuy
        ? `<button class="btn primary" style="height:32px;width:100%" data-act="buy" data-id="${ASHE_PRODUCT}" ${op.busy ? "disabled" : ""}>${op.busy === ASHE_PRODUCT ? esc(t("Paying")) : naira(ashe.price)}</button>`
        : `<span class="kit-lock">${naira(ashe.price)} · ${esc(t("in Lagos Life"))}</span>`;
    const asheTile = `<div class="tile kit-tile r-mythic${op.body === "f" ? " on" : ""}${op.ashe ? "" : " locked"}" style="--rc:${RARITY_COLOUR.mythic}">
        <button data-act="look" data-key="body" data-val="f" data-locked="${ASHE_PRODUCT}" class="kit-try" aria-label="${esc(t("Try on"))} ÀṢẸ">
          <span class="kit-rarity">${esc(t("mythic")).toUpperCase()} · ${esc(t("Store"))}</span><span class="t">ÀṢẸ, the Last Agojie</span><span class="s">${esc(t(ashe.blurb))}</span>
        </button>${asheAction}</div>`;
    let evo = "";
    if (op.body === "f") {
      const lock = op.ashe ? "" : ` data-locked="${ASHE_PRODUCT}"`;
      evo = `<h3 class="kit-h">${esc(t("Evolution"))}</h3><div class="evo-row">${MYTHIC_STAGES.map((st) => {
        const open = op.level >= st.level;
        return `<button class="evo ${op.myth === st.stage ? "on" : ""}${open ? "" : " locked"}" data-act="look" data-key="myth" data-val="${st.stage}" data-level="${st.level}"${lock} title="${esc(t(st.blurb))}">
            <b>${st.stage}</b><span>${esc(t(st.name))}</span><small>${open ? esc(t("Open")) : `${icon("lock", "", 11)} ${esc(t("Level"))} ${st.level}`}</small></button>`;
      }).join("")}</div>
      <p class="note">${esc(t(MYTHIC_STAGES[Math.max(0, op.myth - 1)].blurb))}</p>
      <h3 class="kit-h">${esc(t("Cores"))}</h3><div class="core-row">${MYTHIC_CORES.map((c, i) => {
        const open = op.level >= c.level;
        return `<button class="core ${op.core === i ? "on" : ""}${open ? "" : " locked"}" style="--cc:${c.hex}" data-act="look" data-key="core" data-val="${i}" data-level="${c.level}"${lock} title="${esc(c.orisha)}">
            <i></i><span>${esc(c.name)}</span><small>${open ? esc(t(c.orisha)) : `${icon("lock", "", 11)} ${esc(t("Level"))} ${c.level}`}</small></button>`;
      }).join("")}</div>
      <p class="note">${esc(t("Evolutions and cores are looks, earned by playing. Every operator has the same abilities."))}</p>`;
    }
    return `<div class="grid wide">${warriorTile}${asheTile}</div>${evo}`;
  }

  /** Character editor: the operator's kit (shop/kit.ts) and the body's height. */
  customize(look: Look, tab: string, kit?: StoreState["kit"], cp = 0): void {
    // 1 Dec 2026: the warrior wears her kit: the old suit's colours and the mythic armour are gone with the old operator.
    const tabs = [
      ["operator", "Operator"],
      ["body", "Body"],
    ]
      .map(([id, label]) => `<button class="tab ${tab === id ? "on" : ""}" data-act="ctab" data-tab="${id}">${label}</button>`)
      .join("");
    let body = "";
    if (tab !== "body") {
      body = this.kitPanel(kit, cp);
    } else if (tab === "body") {
      body = `<div class="row-set" style="margin-top:12px"><span class="lbl"><b>Height</b><small>A little taller or shorter</small></span>
          <input class="slider" type="range" min="95" max="105" step="1" value="${Math.round(look.height * 100)}" data-act="look-range" data-key="height" aria-label="Height" /></div>`;
    }
    this.sheet("customize", "Customize", body, {
      tabs,
      foot: `<span class="small grow">Changes save as you go. Everyone online sees them.</span><button class="btn secondary" data-act="random-look">${icon("refresh", "", 16)}Random</button>`,
    });
  }


  emotes(selected: EmoteId | null, owned: ReadonlySet<string>, wheel: EmoteId[], slot: number, canBuy: boolean): void {
  const packOwned = owned.has("emotes_owambe");
  // Disabled emotes stay on screen so the player sees *why* they're dead — faded, locked, unclickable.
  const tiles = EMOTE_BUTTONS.map(({ emote: e, disabled, reason }) => {
    const packLocked = !!e.pack && !packOwned;
    const locked = disabled || packLocked;
    const tip = disabled
      ? `${t("Disabled")}${reason ? `: ${t(reason)}` : ""}`
      : packLocked
        ? t("Owambe emote pack")
        : "";
    const attrs = disabled
      ? `disabled aria-disabled="true"`              // no data-act → click handler ignores it
      : `data-act="emote-pick" data-id="${e.id}"`;
    return `<button class="tile ${selected === e.id && !disabled ? "on" : ""} ${locked ? "locked" : ""}${disabled ? " off" : ""}" ${attrs} title="${esc(tip)}">
      ${locked ? `<span class="lock">${icon("lock", "", 14)}</span>` : ""}${icon(e.icon, "", 26)}<span class="t">${esc(e.label)}</span>${e.from ? `<span class="s">${esc(t(e.from))}</span>` : ""}
      ${wheel.includes(e.id) ? `<span class="owned">Wheel</span>` : ""}
    </button>`;
  }).join("");
  // Wheel slots: keep them selectable so a disabled slot can still be re-assigned,
  // but show the faded + lock state when they hold a dead emote.
  const slots = wheel
    .map((id, i) => {
      const off = isEmoteOff(EMOTE_BY_ID[id]);
      return `<button class="tile ${slot === i ? "on" : ""}${off ? " off" : ""}" data-act="emote-slot" data-i="${i}" style="min-height:58px" ${off ? `title="${esc(t("Disabled"))}"` : ""}>
        ${icon(EMOTE_BY_ID[id].icon, "", 20)}<span class="s">${i + 1} · ${esc(EMOTE_BY_ID[id].label)}</span>${off ? `<span class="lock">${icon("lock", "", 14)}</span>` : ""}
      </button>`;
    })
    .join("");
  this.sheet(
    "emotes",
    "Emotes",
    `<p class="note">Tap an emote to see it. Pick a wheel slot below, then an emote to put there. Hold the emote button in a round to use the wheel.</p>
     <div class="grid">${tiles}</div>
     <div class="label" style="margin:14px 0 8px">Emote wheel</div>
     <div class="grid hide" style="grid-template-columns:repeat(4,1fr)">${slots}</div>
     ${!packOwned && EMOTES.some((e) => e.pack) ? `<div class="status" style="margin-top:12px">${icon("lock", "", 14)} Some emotes come with the Party emote pack${canBuy ? ` · ${naira(PRODUCT_BY_ID.emotes_owambe.price)} in the Store` : " (inside Lagos Life)"}.</div>` : ""}`,
  );
}

  /** v6 max (3.11): your profile: every stat, the awards, the history, privacy, the way to your messages. */
  profile(p: ProfileView): void {
    this.sheet("profile", "Profile", profileBody(p));
  }

  /** v6 max (3.11): your messages: one row per friend. */
  inbox(p: Pick<ProfileView, "inbox" | "online" | "dmsOn">): void {
    this.sheet("inbox", "Messages", inboxBody(p), { back: "profile" });
  }

  /** v6 max (3.11): a thread with a friend; Enter or the button sends (the session reads the box). */
  thread(fid: string, name: string, th: DmThread | undefined, on: boolean): void {
    const node = this.sheet("thread", name, threadBody(fid, th, on), { back: "inbox" });
    const form = node.querySelector<HTMLFormElement>("form.dm-form");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const btn = form.querySelector<HTMLElement>("[data-act]");
      if (btn) this.onAction(btn.dataset.act!, btn, e);
    });
    const log = node.querySelector<HTMLElement>("[data-dm-log]");
    if (log) log.scrollTop = log.scrollHeight;
  }

  /** v6 max (3.12): this week's leaderboard. */
  weekBoard(b: Parameters<typeof boardBody>[0], online: boolean): void {
    this.sheet("week", "This week", boardBody(b, online), { back: "profile" });
  }

  /** v6 max (3.11): another player's public card (`back`: where Back goes). */
  card(name: string, c: WireCard | null, back = "back"): void {
    this.sheet("card", name || "Player", cardBody(name, c), { back });
  }

  /** v6 max (3.10): the Awards sheet: the badge worn, the milestones and their bars, the achievements. */
  awards(a: AwardState): void {
    this.sheet("awards", "Awards", awardsBody(a));
  }

  loadout(s: Settings): void {
    this.sheet(
      "loadout",
      "Loadout",


      `
    
       <button class="md" style="margin: 8px auto 0" data-act="boosts">${icon("bolt", "", 18)}<span class="grow"><b>Boosts</b><small>${s.boostsOn.length ? s.boostsOn.map((id) => `${BOOST_BY_ID[id].name} (${s.boosts[id] ?? 0})`).join(" · ") : `None on · ${s.cp} CP`}</small></span>${icon("next", "", 16)}</button>`,
    );
  }

  store(st: StoreState): void {
    const { owned, badge, busy, note, canBuy } = st;
    const prevScroll = this.current === "store" ? (this.root.querySelector<HTMLElement>(".sheet-body")?.scrollTop ?? 0) : 0;
    const tabs = `<button class="tab ${st.tab === "operator" ? "on" : ""}" data-act="store-tab" data-tab="operator">Operator</button><button class="tab ${st.tab === "boosts" ? "on" : ""}" data-act="store-tab" data-tab="boosts">Boosts · CP</button><button class="tab ${st.tab === "cosmetics" ? "on" : ""}" data-act="store-tab" data-tab="cosmetics">Cosmetics</button>`;
    let body: string;
    if (st.tab === "operator") {
      body = `<div class="cp-bar glass"><span class="label">Your CP</span><b class="num">${st.cp.toLocaleString()}</b><span class="small grow">${esc(t("CP is earned only by playing. Rank rewards unlock as you climb, and stay yours."))}</span></div>
        ${this.kitPanel(st.kit, st.cp)}`;
    } else if (st.tab === "boosts") {
      const on = new Set(st.boostsOn);
      const tile = (b: Boost) => {
        const left = st.boosts[b.id] ?? 0;
        const isOn = on.has(b.id);
        const full = !isOn && on.size >= BOOST_SLOTS;
        return `<div class="tile boost ${isOn ? "on" : ""}" style="min-height:150px;justify-content:space-between">
          ${icon(b.icon, "", 26)}<span class="t">${esc(b.name)}</span><span class="s">${esc(b.blurb)}</span>
          <span class="s">${left ? `${left} round${left === 1 ? "" : "s"} left` : "None yet"}</span>
          <span style="display:flex;gap:6px;width:100%">
            <button class="btn primary" style="height:32px;flex:1" data-act="buy-boost" data-id="${b.id}" ${st.cp < b.cp ? "disabled" : ""}>${b.cp} CP · ${BOOST_ROUNDS}</button>
            ${left ? `<button class="btn secondary ${isOn ? "on" : ""}" style="height:32px;flex:1" data-act="boost-on" data-id="${b.id}" ${full ? "disabled" : ""}>${isOn ? "On" : "Off"}</button>` : ""}
          </span>
        </div>`;
      };
      body = `<div class="cp-bar glass"><span class="label">Your CP</span><b class="num">${st.cp}</b><span class="small grow">Earned only by playing: every match, more for a win, a high place, kills and your rank.</span></div>
        <p class="note">Switch on up to ${BOOST_SLOTS}. Each one switched on uses a round when a round starts, in Solo and free matches. Boosts are always off in staked Lagos Life matches, and cost no money: CP only.</p>
        <div class="grid wide">${BOOSTS.filter((b) => !b.balls).map(tile).join("")}</div>`;
    } else {
      const tile = (p: (typeof PRODUCTS)[number]) => {
        const has = owned.has(p.id);
        let action: string;
        if (!has && canBuy) action = `<button class="btn primary" style="height:32px;width:100%" data-act="buy" data-id="${p.id}" ${busy ? "disabled" : ""}>${busy === p.id ? "Paying" : naira(p.price)}</button>`;
        else if (!has) action = `<span class="price num">${naira(p.price)}</span>`;
        else if (p.kind === "hoodie") action = `<button class="btn secondary" style="height:32px;width:100%" data-act="wear" data-id="${p.id}">Wear</button>`;
        else if (p.kind === "badge") action = `<button class="btn ${badge ? "secondary on" : "secondary"}" style="height:32px;width:100%" data-act="toggle-badge">${badge ? "On" : "Off"}</button>`;
        else action = `<span class="owned">Owned</span>`;
        return `<div class="tile" style="min-height:150px;justify-content:space-between">
          <button data-act="try" data-id="${p.id}" style="display:flex;flex-direction:column;align-items:center;gap:6px" aria-label="Try ${esc(p.name)}">
            ${icon(p.icon, "", 30)}<span class="t">${esc(p.name)}</span><span class="s">${esc(p.blurb)}</span>
          </button>${action}</div>`;
      };
      body = `${note ? `<p class="status" role="status">${esc(note)}</p>` : ""}
        <p class="note">${canBuy ? "Cosmetics only: nothing here helps you win. You pay with Lagos Life Game Naira on Lagos Life's own sheet, and the price there is the price. Each item is yours for good." : "Cosmetics only. Items are bought inside Lagos Life; here you can tap any item to try it on."}</p>
        <div class="grid wide">${PRODUCTS.filter((p) => !p.retired).map(tile).join("")}</div>`;
    }
    this.sheet("store", "Store", body, {
      tabs,
      foot: canBuy && st.tab === "cosmetics" ? `<button class="btn secondary" data-act="restore" ${busy ? "disabled" : ""}>${icon("refresh", "", 16)}Restore purchases</button><span class="grow"></span>` : undefined,
    });
    const el = this.root.querySelector<HTMLElement>(".sheet-body");
    if (el && prevScroll) el.scrollTop = prevScroll;
  }

  /** Update just the note on an open store. */
  storeNote(text: string): void {
    const el = this.root.querySelector<HTMLElement>("[data-screen=store] .status");
    if (el) el.textContent = text;
  }

  friends(s: FriendsState): void {
    const tabs = (["friends", "recent", "invite"] as const)
      .map((t) => `<button class="tab ${s.tab === t ? "on" : ""}" data-act="ftab" data-tab="${t}">${t === "friends" ? `Friends${s.requests.length ? ` <i class="dot-badge">${s.requests.length}</i>` : ""}` : t === "recent" ? "Recent players" : "Room code"}</button>`)
      .join("");
    const offline = s.online !== "ready" ? `<div class="status">Friends need the game server. ${s.online === "offline" ? "You're offline right now." : "It isn't switched on in this build yet."}</div>` : "";
    const inRoom = !!s.code;
    let body: string;
    if (s.tab === "invite") {
      body =
        s.online !== "ready"
          ? offline
          : s.code
            ? `<p class="note">Your room is open. Share this code, or invite a friend from the Friends tab.</p>
               <div class="code">${esc(s.code)}</div>
               <div style="display:flex;gap:8px;margin-top:10px"><button class="btn secondary" data-act="copy-code">${icon("copy", "", 16)}Copy code</button><button class="btn primary" data-act="room">Go to room</button></div>`
            : `<p class="note">Make a private room and share its six-letter code. Up to ${Math.max(...NET.privateSizes)} people; 2 to 4 matches Lagos Life's match seats.</p>
               <div class="label" style="margin:10px 0 8px">Room size</div>
               <div class="grid">${NET.privateSizes.map((n) => `<button class="tile" data-act="create" data-size="${n}">${icon("people", "", 22)}<span class="t">${n} players</span></button>`).join("")}</div>`;
    } else if (s.tab === "recent") {
      const rows = s.recent.length
        ? s.recent
            .map(
              (r, i) => `<li class="li"><span class="avatar" style="width:32px;height:32px;font-size:12px">${esc(r.name.charAt(0).toUpperCase())}</span><span class="grow"><b>${esc(r.name)}</b><small>Played ${ago(r.at)}</small></span>${
                r.friend ? `<span class="owned">Friend</span>` : r.seat && s.online === "ready" ? `<button class="btn secondary" style="height:30px" data-act="fadd" data-i="${i}">${icon("invite", "", 14)}Add</button>` : ""
              }</li>`,
            )
            .join("")
        : `<li class="li"><span class="grow"><b>No one yet</b><small>People you play online with show up here.</small></span></li>`;
      body = `<ul class="list">${rows}</ul><p class="note" style="margin-top:10px">Add someone while they're still online: they get a friend request. Players are known by display name only.</p>`;
    } else {
      const req = s.requests
        .map((r, i) => `<li class="li req"><span class="grow"><b>${esc(r.name)}</b><small>Wants to be friends</small></span><button class="btn secondary" style="height:30px" data-act="fno" data-i="${i}">No</button><button class="btn primary" style="height:30px" data-act="fyes" data-i="${i}">Accept</button></li>`)
        .join("");
      const inv = s.invites
        .map((v, i) => `<li class="li req"><span class="grow"><b>${esc(v.name)}</b><small>Invites you to a room</small></span><button class="btn secondary" style="height:30px" data-act="inv-no" data-i="${i}">No</button><button class="btn primary" style="height:30px" data-act="inv-join" data-i="${i}">Join</button></li>`)
        .join("");
      const label: Record<FriendState, string> = { off: "Offline", on: "In the lobby", room: "In a room", playing: "In a match" };
      const rows = s.friends.length
        ? s.friends
            .map(
              (f, i) => `<li class="li"><i class="dot ${f.state === "off" ? "" : f.state === "playing" ? "busy" : "on"}"></i><span class="grow"><b>${esc(f.name)}</b><small>${label[f.state]}</small></span>${
                inRoom && f.state !== "off" ? `<button class="btn primary" style="height:30px" data-act="finv" data-i="${i}">Invite</button>` : ""
              }<button class="ibtn" data-act="fdel" data-i="${i}" aria-label="Remove ${esc(f.name)}">${icon("close", "", 14)}</button></li>`,
            )
            .join("")
        : `<li class="li"><span class="grow"><b>No friends yet</b><small>Add people from Recent players, or tap a name in your room or on the scoreboard.</small></span></li>`;
      body = `${offline}
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <div class="glass" style="flex:1;padding:8px 10px"><div class="label">Online</div><div class="num" style="font-size:14px">${s.online === "ready" ? s.counts.online : "—"}</div></div>
          <div class="glass" style="flex:1;padding:8px 10px"><div class="label">In a match</div><div class="num" style="font-size:14px">${s.online === "ready" ? s.counts.inMatch : "—"}</div></div>
        </div>
        ${req || inv ? `<ul class="list" style="margin-bottom:10px">${inv}${req}</ul>` : ""}
        <ul class="list">${rows}</ul>
        <p class="note" style="margin-top:10px">${inRoom ? "Invite friends who are on: they get a notification in the lobby." : "Make a room (Room code) to invite friends who are on."} Your friends list is kept on this phone.</p>`;
    }
    this.sheet("friends", "Friends", body, { tabs });
  }

  /** A lobby notification (§7.5 #17): an invite or a friend request, with its answers. */
  notice(text: string, yes: string, no: string): void {
    let el = document.querySelector<HTMLElement>(".notice");
    if (!el) {
      el = document.createElement("div");
      el.className = "notice glass";
      el.setAttribute("role", "alert");
      el.dataset.ui = "1";
      this.toastEl.parentElement?.append(el);
      el.addEventListener("click", (e) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
        if (!t) return;
        el!.classList.remove("visible");
        this.onAction(t.dataset.act!, t, e);
      });
    }
    el.innerHTML = `<span class="grow">${esc(text)}</span><button class="btn secondary" style="height:30px" data-act="${no}">No</button><button class="btn primary" style="height:30px" data-act="${yes}">${yes.startsWith("inv") ? "Join" : "Accept"}</button>`;
    translateTree(el);
    el.classList.add("visible");
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => el!.classList.remove("visible"), 12000);
  }

  clan(): void {
    this.sheet(
      "clan",
      "Clan",
      `<div class="status">${icon("clan", "", 16)} Clans are coming: a crew name, a badge, and a weekly table for your street. Not yet.</div>
       <p class="note">Till then: make a private room, share the code, and run with your people.</p>`,
    );
  }

  boardLoading(): void {
    // (8 Dec 2026: every lobby panel docks left, the operator on the right; in portrait at the bottom, him on top)
    this.sheet("board", "Leaderboard", `<p class="note">Loading…</p>`);
  }

  board(b: Leaderboard | null, error: unknown): void {
    const rows = b?.top?.length
      ? b.top
        .map((r) => `
          <li class="li">
            <span class="rank ${r.rank <= 3 ? "top" : ""}">${r.rank}</span>
            <span class="grow"><b>${esc(String(r.name))}</b></span>
            <span class="num">${Number(r.score) || 0}</span>
          </li>`)
          .join("")
      : ` <li class="li">
            <span class="grow"><b>No scores yet</b><small>Be the first.</small></span>
          </li>`;
    const me = b?.me ? `
        <div class="li me" style="margin-top:8px">
          <span class="rank">${icon("user", "", 14)}</span>
          <span class="grow"><b>You · ${esc(b.me.label)}</b></span>
          <span class="num">${Number(b.me.score) || 0}</span>
        </div>` : "";
    this.sheet("board", "Leaderboard", `${error && !b ? `
      <div class="status error">${esc(errorText(error))}</div>` : ""}
      <ul class="list">${rows}</ul>${me}`);
  }

  // ── Play: game and mode select ─────────────────────────────────────────────

  /** The Play screen, Free For All picked: how to play (queue, room, practice, stakes), which mode, your party. */
  playFfa(s: FfaPlayState): void {
    const off = (m: PlayMode) => (m === "solo" ? false : m === "lagos" ? !s.lagosLife || s.online !== "ready" : s.online !== "ready");


    // Online modes stay clickable: the click handler shows the error when
    // there's no server, instead of a dead button the user can't diagnose.
    


    const info: Record<PlayMode, { name: string; sub: string; icon: string; tag: string }> = {
      new: { name: "Quick match", sub: "This week's featured modes · 12 players", icon: "people", tag: "Online" },
      friends: { name: "Private room", sub: "Any mode you've unlocked, with your people", icon: "invite", tag: "Online" },
      solo: { name: "Play Solo", sub: "Hold off the swarm, wave after wave: the big world on your own", icon: "target", tag: "Alone" },
      lagos: { name: "Lagos Life match", sub: "The Flag Duel · 2–4 players · optional stakes", icon: "trophy", tag: "Stakes" },
    };
    const order: PlayMode[] = ["new", "friends", "solo", "lagos"];
    const modes = order
      .filter((m) => m !== "lagos" || s.lagosLife)
      .map((m) => {
        const i = info[m];
        return `<button class="md ${s.mode === m ? "on" : ""}" data-act="pick-mode" data-mode="${m}" ${off(m) ? "disabled" : ""}>${icon(i.icon, "", 20)}<span class="grow"><b>${i.name}</b>${off(m) && s.online !== "ready" ? `<small>${s.online === "offline" ? "You're offline" : "Coming soon in this build"}</small>` : `<small class="pdesc">${i.sub}</small>`}</span><span class="tag">${i.tag}</span></button>`;
      })
      .join("");
    const games = s.games
      .map((g) => `<button class="gm ${g.id === "ffa" ? "on" : ""}" data-act="pick-game" data-g="${g.id}" ${g.state === "play" ? "" : "disabled"}>${esc(g.name)}${g.state === "play" ? "" : `<span class="soon">${g.state === "locked" ? "Locked" : "Soon"}</span>`}</button>`)
      .join("");
    // Which modes this way of playing offers: the queue has only the featured ones.
    const list = s.mode === "new" ? s.modes.filter((e) => s.rotation.includes(e.def.id)) : s.modes;
    const picked = list.find((e) => e.def.id === s.pick && e.state === "play") ?? list.find((e) => e.state === "play") ?? null;
    const seg = list
      .map((e) => {
        const why = e.state === "locked" ? `${icon("lock", "", 11)}${esc(e.unlocksAt ?? "")}` : e.state === "soon" ? "Soon" : "";
        return `<button class="${picked && e.def.id === picked.def.id ? "on" : ""}" data-act="ffa-mode" data-m="${esc(e.def.id)}" ${e.state === "play" ? "" : "disabled"}>${esc(e.def.name.en)}${why ? `<small>${why}</small>` : ""}</button>`;
      })
      .join("");
    const party = s.party;
    const lead = !party || party.lead === party.me;
    const partyBox =
      s.mode === "new" || s.mode === "friends"
        ? party
          ? `<div class="label">Party · <span class="num">${esc(party.code)}</span></div>
             <span class="small">${party.members.map((p) => esc(p.name) + (p.id === party.lead ? " (leader)" : "")).join(", ")}</span>
             ${lead ? "" : `<span class="small">The leader picks the game.</span>`}
             <button class="btn secondary" style="height:30px;padding:0 10px;align-self:flex-start" data-act="party-leave">Leave the party</button>`
          : `
          <span class="small pdesc">Up to 4: one squad, matched together.</span>
             <div class="row"><button class="btn secondary" style="height:30px;padding:0 10px" data-act="party-make">${icon("invite", "", 14)}Make a party</button></div>
             <form class="join party-join"><input name="pcode" maxlength="${NET.codeLength}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="PARTY CODE" aria-label="Party code" /><button class="btn secondary" type="button" data-act="party-join">Join</button></form>`
        : "";
    const join =
      s.mode === "friends" && !off("friends")
        ? `<form class="join room-join" style="margin-top:8px"><input name="code" maxlength="${NET.codeLength}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ROOM CODE" aria-label="Room code" /><button class="btn secondary" type="button" data-act="join">Join</button></form>`
        : "";
    const p = picked?.def;
    // Ranked: the public queue only, from Pro I.
    const ranked =
      s.mode === "new"
        ? `<button class="rk ${s.ranked && s.rankedOpen ? "on" : ""}" data-act="ffa-ranked" ${s.rankedOpen ? "" : "disabled"} aria-pressed="${s.ranked && s.rankedOpen}">${icon(s.rankedOpen ? "trophy" : "lock", "", 14)}<b>Ranked</b><small class="${s.rankedOpen ? "pdesc" : ""}">${s.rankedOpen ? "Double XP, harder rules" : "Opens at Pro I"}</small></button>`
        : "";
    const card =
      s.mode === "lagos"
        ? `<div class="label">Lagos Life match</div><span class="small pdesc">The Flag Duel on the market: the flag stands in the open, on your map. The first to take it and hold it for 10 s wins. Guns, the zone and items are on. Every staked match plays the same.</span>`
        : `<div class="seg wrap ffa-modes">${seg || `<span class="small">No mode here yet.</span>`}</div>
           ${ranked}
           ${s.mutator ? `<span class="small mu pdesc">${icon("star", "", 12)} ${esc(t("This week"))}: ${esc(t(s.mutator))}</span>` : ""}
           ${p ? `<span class="small pdesc">${esc(p.blurb.en)} ${p.players.min === p.players.max ? `${p.players.max} players` : `${p.players.min}–${p.players.max} players`}${p.players.squad[1] > 1 ? `, squads of ${p.players.squad[0] === p.players.squad[1] ? p.players.squad[0] : `up to ${p.players.squad[1]}`}` : ""}${p.modules.zone?.clock === true ? "" : `, ${Math.round(p.time / 60)} min`}.</span>` : ""}`;
    const label = s.mode === "friends" ? "Make a room" : s.mode === "solo" ? "Play Solo" : s.mode === "lagos" ? "Stakes" : "Start Match";
    const blocked = off(s.mode) || s.connecting || (s.mode !== "lagos" && !picked) || (s.mode === "new" && !lead);


      
        
    const node = this.mount(
      "play",
      `<div class="playscreen">
        <div class="head"><button class="ibtn glass" data-act="back" aria-label="Back">${icon("back")}</button><span class="h">Play</span><span class="grow"></span></div>
        <div class="games ">${games}</div>
        <div class="modes">${modes}${join}
          ${s.error ? `<div class="status error" role="alert">${esc(s.error)}</div>` : ""}
          ${s.connecting ? `<div class="status">Connecting…</div>` : ""}
        </div>
        <div class="side">
          <div class="glass mapcard">
            <div class=" pdesc"><b>Meridian Max</b></div>
            <span class="small pdesc">One world, 2 km across: the city in the middle, then Ironwood Forest, Glass District, Windmere Ridge, Harbour Yard, Frostline, Black Refinery, Dune Sea, Old Airfield, Mangrove Sink, Neon Row and The Arena. The zone closes in; stay outside too long and the sky finishes you.</span>
          </div>
          
          <div class="glass gamecard">${card}${partyBox}</div>

        </div>
        <div class="start">

          <button class="btn primary cops-play" data-act="go" ${blocked ? "disabled" : ""}>${label}
          </button>

      
        </div>
      </div>`,
      "dim",
    );
    for (const form of node.querySelectorAll("form")) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const btn = form.querySelector<HTMLElement>("[data-act]");
        if (btn) this.onAction(btn.dataset.act!, btn, e);
      });
    }
  }

  /**
   * A Free For All match's results. v8 (A1): concept A, Field Kit: MISSION COMPLETE or KIA slams in over the
   * winner's circle; the place line; the XP bar rolls (a tick per 50); the rank-up badge pops with a chime; the stats
   * grid; award cards flip in by rarity (a gold glint on Legendary). The daily chest, the streak, CP, and the match
   * report (the table and its commends, the play of the game, the heat map, the rewards line by line) are all kept.
   */
  /**
   * v9 (the owner: "a cinematic MVP screen that triggers after a match win, showcasing the operator's full mythic
   * upgrades"): the titles over the winner's cinematic (lobbyStage.mvp): letterbox bars, MVP in the core's light, the
   * name slammed in, their numbers and mythic form. A tap anywhere skips to the results.
   */
  mvp(v: { name: string; me: boolean; line: string; tag: string; core: string }): void {
    const U = (s: string) => esc(t(s)).toUpperCase();
    this.mount(
      "mvp",
      `<div class="mvp" style="--c:${esc(v.core)}" data-act="mvp-skip">
        <div class="mvp-big" aria-hidden="true">MVP</div>
        <div class="mvp-card">
          <small>${U("Match MVP")}</small>
          <h1>${esc(v.name.toUpperCase())}${v.me && v.name !== "You" ? `<i> · ${U("You")}</i>` : ""}</h1>
          ${v.line ? `<p class="num">${esc(v.line.toUpperCase())}</p>` : ""}
          <span class="tag">${esc(v.tag.toUpperCase())}</span>
        </div>
        <button class="ek-btn mvp-skip" data-act="mvp-skip" autofocus>${U("Skip")}</button>
      </div>`,
    );
  }

  ffaResults(r: FfaResultView, plates: { name: string; line: string; me: boolean }[], returnIn: number): void {
    const U = (s: string) => esc(t(s)).toUpperCase();
    const again =
      r.online === "match"
        ? `<button class="ek-btn" data-act="vmenu" autofocus>${U("Another match")}</button>`
        : r.online === "private"
          ? `<button class="ek-btn" data-act="room" autofocus>${U("Back to the room")}</button>`
          : `<button class="ek-btn" data-act="ffa-again" autofocus>${U("Play again")}</button>`;
    const lobbyBtn = `<button class="ek-btn" data-act="menu">${U(r.won ? "Continue" : r.online ? "Leave" : "Lobby")}</button>`;
    const acts = r.won
      ? `${lobbyBtn}${again}`
      : `<button class="ek-btn dim" data-ek="spec">${U("Spectate")}</button>${lobbyBtn}${again}`;
    // The top five, and you (wherever you came).
    const mine = r.rows.findIndex((x) => x.me);
    const shown = r.rows.filter((_, i) => i < 5 || i === mine);
    const rows = shown
      .map((x) => {
        // Honour (§10.12): commend one player you just played with.
        const commend = r.online && !x.me ? `<button class="mini commend" data-act="commend" data-id="${esc(x.id)}" aria-label="Commend ${esc(x.name)}" ${r.commended ? "disabled" : ""}>${icon("respect", "", 13)}</button>` : "";
        return `<tr class="${x.me ? "me" : ""}"><td class="num">${x.place}</td><td>${esc(x.name)}${x.me && x.name !== "You" ? " · You" : ""} ${commend}</td><td class="num">${r.measure ? (Number.isInteger(x.objective) ? x.objective : x.objective.toFixed(1)) : ""}</td></tr>`;
      })
      .join("");
    // The place line: "1ST OF 12 · TREASURE HUNT"; on a defeat, what put you down ("5TH OF 12 · SHOTGUN · 12 m").
    const k = r.stats?.killer;
    const place = r.place > 0 ? `${ordinal(r.place)} ${t("of")} ${r.sides}` : t("Match over");
    const sub = r.won
        ? `${place} · ${t(r.mode)}`
        : [place, k ? (k.how === "Zone" ? t("The zone") : t(k.how)) : t(r.mode), k && k.m ? `${k.m} m` : ""].filter(Boolean).join(" · ");
    // The rank line under the bar: a rank up's badge and chime, or who killed you.
    const killed = !r.won && k && k.who ? `<div class="ek-rank killed"><div><b>${U("Killed by")} ${esc(k.who.toUpperCase())}</b><small>${[U(k.how), k.m ? `${k.m} m` : "", k.heads ? `${k.heads} ${U(k.heads > 1 ? "Head shots" : "Head shot")}` : ""].filter(Boolean).join(" · ")}</small></div></div>` : "";
    const st = r.stats;
    const grid = `<div class="ek-stats">
        <div><b class="num">${r.kills ?? 0}</b><small>${U("Kills")}</small></div>
        <div><b class="num">${(st?.damage ?? 0).toLocaleString("en-US")}</b><small>${U("Damage")}</small></div>
        <div><b class="num">${fmtTime(st?.survived ?? r.seconds)}</b><small>${U("Survived")}</small></div>
        <div><b class="num">T${st?.armour ?? 0}</b><small>${U("Armour reached")}</small></div>
      </div>`;
    const report = `<div class="ek-report" data-ek-report aria-hidden="true">
        <div class="ek-rhead"><b>${U("Match report")}</b><button class="mini" data-ek="report" aria-label="${esc(t("Close"))}">${icon("close", "", 14)}</button></div>
        <table class="ffa-table"><thead><tr><th>#</th><th>Player</th><th>${esc(r.measure)}</th></tr></thead><tbody>${rows}</tbody></table>
        ${r.play ? `<div class="pm-play"><span class="label">${t("Play of the game")}</span><span class="small">${esc(r.play)}</span></div>` : ""}
        ${r.trail && r.trail.length > 4 ? `<div class="pm-heat"><span class="label">${t("Where you went")}</span><canvas width="120" height="120" data-heat></canvas></div>` : ""}
        ${rewardsHtml(r)}
      </div>`;
    this.mount(
      "results",
      `<div class="ek ${r.won ? "win" : "lose"}" data-ek>
       <div class="ek-shade"></div>
       <div class="pm-return glass" data-return>${returnIn > 0 ? `Returning to lobby in <span class="num">${returnIn}</span>` : ""}</div>
       ${r.chest ? chestHtml(r.chest) : ""}
       ${r.streak ? streakHtml(r.streak) : ""}
       <div class="pm-plates">${plates
         .map((p, i) => `<div class="plate glass" data-plate="${i}" style="left:-999px"><span class="pl">${i + 1}</span><span class="pn"><b>${esc(p.name)}${p.me && p.name !== "You" ? " · You" : ""}</b><small class="num">${esc(p.line)}</small></span></div>`)
         .join("")}</div>
       <div class="ek-left">
         <div class="ek-title"><h1>${U(r.won ? "Mission complete" : "KIA")}</h1><p>${esc(sub).toUpperCase()}</p></div>
         <div class="ek-xp" data-rank-line>${xpHtml(r)}</div>
         ${killed}
         ${r.awards?.length ? lootHtml(r.awards) : ""}
         ${r.cp ? `<div class="pm-cp"><b>+${r.cp} CP</b><small>${esc((r.cpParts ?? []).map((p) => `${t(p.label)} +${p.cp}`).join(" · "))}</small></div>` : ""}
         ${r.online === "match" ? `<div class="status" data-match-outcome>${esc(r.matchNote ?? "Sending the result to Lagos Life…")}</div>` : ""}
         ${r.completed?.length ? `<div class="status ok">${icon("check", "", 14)} Daily done: ${r.completed.map((c) => esc(t(c))).join(", ")}</div>` : ""}
       </div>
       ${grid}
       <div class="ek-acts"><button class="ek-btn dim ek-rep" data-act="emote-quick" aria-label="${esc(t("Emote"))}">${icon("emote", "", 14)}</button><button class="ek-btn dim ek-rep" data-ek="report">${icon("trophy", "", 14)}${U("Report")}</button>${acts}</div>
       ${report}
       <button class="ek-back ek-btn" data-ek="spec">${U("Back")}</button>
       </div>`,
    );
    const ek = this.root.querySelector<HTMLElement>("[data-ek]")!;
    ek.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ek]");
      if (!b || b === ek) return;
      if (b.dataset.ek === "spec") ek.classList.toggle("spec");
      else if (b.dataset.ek === "report") {
        const open = ek.classList.toggle("rep");
        ek.querySelector("[data-ek-report]")?.setAttribute("aria-hidden", open ? "false" : "true");
      }
      this.cue?.("ui");
    });
    this.rollXp(r);
    this.flipLoot(r.awards ?? []);
    this.countRewards();
    const heat = this.root.querySelector<HTMLCanvasElement>("canvas[data-heat]");
    if (heat && r.trail) this.drawHeat(heat, r.trail);
  }

  /** v8 (A1): the end screen's sounds (the session plays them): the XP's tick, the rank-up chime, a card's flip. */
  cue: ((k: "tick" | "rankup" | "flip" | "glint" | "ui") => void) | null = null;
  private xpRaf = 0;

  /** v8 (A1): the XP rolls up from what the match started at (a tick per 50), then a rank up's badge pops with its chime. */
  private rollXp(r: FfaResultView): void {
    cancelAnimationFrame(this.xpRaf);
    const box = this.root.querySelector<HTMLElement>("[data-rank-line]");
    const n = box?.querySelector<HTMLElement>("[data-xpn]");
    const bar = box?.querySelector<HTMLElement>(".track i");
    if (!box || !n || !bar || r.xp === null || !r.online) return;
    const xp = Math.max(0, r.xp);
    const k = r.rank;
    const to = k.top ? 1 : k.into / Math.max(1, k.need);
    const from = r.rankUp ? 0 : Math.max(0, (k.into - xp) / Math.max(1, k.need));
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now() + (still ? 0 : 600);
    const dur = still ? 1 : 2200;
    let ticks = 0;
    let popped = false;
    const step = () => {
      if (!n.isConnected) return;
      const u = Math.max(0, Math.min(1, (performance.now() - t0) / dur));
      const e = 1 - (1 - u) ** 3;
      const v = Math.round(xp * e);
      n.textContent = `+${v.toLocaleString("en-US")}`;
      bar.style.transform = `scaleX(${from + (to - from) * e})`;
      const tk = Math.floor(v / 50);
      if (tk > ticks && !still) {
        ticks = tk;
        this.cue?.("tick");
      }
      if (u >= 1 && !popped) {
        popped = true;
        const rk = box.querySelector<HTMLElement>(".ek-rank");
        if (rk) {
          rk.classList.add("on");
          this.cue?.("rankup");
        }
      }
      if (u < 1) this.xpRaf = requestAnimationFrame(step);
    };
    this.xpRaf = requestAnimationFrame(step);
  }

  /** v8 (A1): the award cards flip in one by one, each with its whoosh; Legendary and up glint in gold. */
  private flipLoot(list: readonly Unlock[]): void {
    if (!list.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    list.slice(0, 4).forEach((u, i) => setTimeout(() => {
      if (this.current !== "results") return;
      this.cue?.(u.tier >= 3 ? "glint" : "flip");
    }, 2900 + i * 350));
  }

  /** v6: the daily chest opens (its CP is already paid): it shakes, the lid flies up, the CP rises out. */
  openChest(): void {
    const b = this.root.querySelector<HTMLButtonElement>(".pm-chest");
    if (!b) return;
    b.disabled = true;
    b.classList.add("open");
  }

  /** The rewards' numbers count up, each after its line comes in. */
  private countRewards(): void {
    const els = [...this.root.querySelectorAll<HTMLElement>("[data-rewards] [data-count]")];
    if (!els.length) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now() + (still ? 0 : 2900);
    const tick = () => {
      if (!els[0].isConnected) return;
      const now = performance.now();
      let going = false;
      els.forEach((e, i) => {
        const v = Number(e.dataset.count);
        const u = still ? 1 : Math.max(0, Math.min(1, (now - t0 - i * 260) / 600));
        if (u < 1) going = true;
        const n = Math.round(Math.abs(v) * (1 - (1 - u) ** 3));
        e.textContent = `${v < 0 ? "−" : "+"}${n}`;
      });
      if (going) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** The heat map (§10.22): where you spent your match, gold where you had the objective. */
  private drawHeat(c: HTMLCanvasElement, trail: readonly [number, number, number][]): void {
    const g = c.getContext("2d");
    if (!g) return;
    const W = c.width;
    const half = 200;
    const px = (v: number) => ((v + half) / (2 * half)) * W;
    g.fillStyle = "rgba(20,16,12,0.85)";
    g.fillRect(0, 0, W, W);
    g.strokeStyle = "rgba(255,255,255,0.12)";
    for (const v of [-100, 0, 100]) {
      g.beginPath();
      g.moveTo(px(v), 0);
      g.lineTo(px(v), W);
      g.moveTo(0, px(v));
      g.lineTo(W, px(v));
      g.stroke();
    }
    g.globalCompositeOperation = "lighter";
    for (const [x, z, held] of trail) {
      const grad = g.createRadialGradient(px(x), px(z), 0, px(x), px(z), 6);
      grad.addColorStop(0, held ? "rgba(255,194,58,0.55)" : "rgba(255,90,58,0.28)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(px(x) - 6, px(z) - 6, 12, 12);
    }
    g.globalCompositeOperation = "source-over";
  }

  /** The server's XP for a Free For All match arrived after its results went up. */
  updateFfaRank(r: FfaResultView): void {
    const el = this.root.querySelector<HTMLElement>("[data-rank-line]");
    if (!el || !r.online) return;
    el.innerHTML = xpHtml(r);
    translateTree(el);
    this.rollXp(r);
  }

  maps(selected: string, cat: MapCategory): void {
    const tabs = CATEGORIES.map((c) => `<button class="tab ${c.id === cat ? "on" : ""}" data-act="mapcat" data-cat="${c.id}">${esc(c.label)}</button>`).join("");
    const tiles = MAPS.filter((x) => x.category === cat)
      .map(
        (x) => `<button class="tile ${x.id === selected ? "on" : ""}" data-act="pick-map" data-map="${x.id}">
          <span class="thumb">${thumbSvg(x)}</span>
          <span class="cap"><span class="t">${esc(x.name)}</span><span class="s">${SKY_LABEL[x.sky]}</span></span>
        </button>`,
      )
      .join("");
    this.sheet("maps", "Maps", `<div class="mapgrid">${tiles}</div>`, { tabs, side: "wide", back: "mode" });
  }

  // ── Settings ───────────────────────────────────────────────────────────────

  settings(s: Settings, tab: string, from: "lobby" | "pause", tierNote: string, confirmReset = false, ads = true): void {
    const sw = (key: keyof Settings, label: string, sub = "") => `
      <label class="row-set"><span class="lbl"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</span>
        <span class="switch"><input type="checkbox" data-act="toggle" data-key="${key}" ${s[key] ? "checked" : ""} /><i></i></span></label>`;
    const seg = (key: string, cur: string, opts: [string, string][]) =>
      `<span class="seg">${opts.map(([v, l]) => `<button class="${cur === v ? "on" : ""}" data-act="set" data-key="${key}" data-val="${v}">${l}</button>`).join("")}</span>`;
    const RANGE: Record<RangeKey, [number, number]> = { stickSens: [10, 100], sensH: [5, 100], sensV: [5, 100], stickOpacity: [30, 100], sens: [50, 200], master: [0, 100], musicVol: [0, 100], sfxVol: [0, 100], adsVol: [0, 100], lookAccel: [0, 300] };
    const range = (key: RangeKey, label: string, sub: string, off = false) =>
      `<div class="row-set${off ? " off" : ""}"><span class="lbl"><b>${label}</b><small>${sub}</small></span><input class="slider" type="range" min="${RANGE[key][0]}" max="${RANGE[key][1]}" step="1" value="${Math.round(s[key] * 100)}" data-act="range" data-key="${key}" aria-label="${label}" ${off ? "disabled" : ""} /><span class="num pct" data-pct="${key}">${Math.round(s[key] * 100)}%</span></div>`;
    const tabs = [
      ["graphics", "Graphics", "graphics"],
      ["audio", "Audio", "sound"],
      ["controls", "Controls", "controls"],
      ["game", "Game", "game"],
      ["account", "Account", "account"],
    ]
      .map(([id, label]) => `<button class="tab ${tab === id ? "on" : ""}" data-act="stab" data-tab="${id}">${label}</button>`)
      .join("");
    let body = "";
    if (tab === "graphics") {
      body = `<div class="row-set"><span class="lbl"><b>Quality</b><small>${esc(tierNote)}</small></span>${seg("graphics", s.graphics, [["auto", "Auto"], ["low", "Low"], ["medium", "Med"], ["high", "High"], ...(__HOST_BUILD__ === "playgama" ? [] : [["max", "Max"] as [string, string]])])}</div>
        <div class="row-set"><span class="lbl"><b>Style</b><small>The colour of everything: Realistic as made, Vibrant richer, Soft gentle, Cinematic deep and warm, Classic clean (Medium and up)</small></span>${seg("gfxStyle", s.gfxStyle, [["realistic", "Real"], ["vibrant", "Vivid"], ["soft", "Soft"], ["cinematic", "Cine"], ["classic", "Clean"]])}</div>
        <div class="row-set"><span class="lbl"><b>Light / dark mode</b><small>Light: full daylight, street lights off. Dark: full night, street lights and neon on; in Africa a starry night, moonlight and no shadows (switches live, even mid-match)</small></span>${seg("lightMode", s.lightMode, [["auto", "Map"], ["light", "Light"], ["dark", "Dark"]])}</div>
        ${sw("rotate", "Landscape (rotate the game)", "Off: portrait, the default. On: the game turns on its side, to play holding the phone sideways (works with rotation lock on)")}
        ${sw("dataSaver", "Data saver", "Half the updates from the server online. Others look a touch less smooth")}
        <p class="note" style="margin-top:10px">Low: no shadows, 2D clouds, lightest on battery, 30 fps on menus. Medium: shadows, sharper people and textures. High: full shadows, volumetric clouds, real reflections in puddles, glow and colour grading. Max: High plus ambient occlusion, god rays, depth of field when aiming, reflections on helmets and metal, for strong phones and computers. Auto picks for your phone and adjusts the sharpness as you play.</p>`;
    } else if (tab === "audio") {
      body = `${range("master", "Master volume", "Everything")}
        ${sw("music", "Music", "Songs and the car radio")}
        ${range("musicVol", "Music volume", "Songs and the car radio", !s.music)}
        ${sw("sound", "Sound effects")}
        ${range("sfxVol", "Sound effects volume", "Lasers, hits, footsteps, the drum", !s.sound)}
        ${sw("voice", "Announcer", "A voice for your orders and for who is eliminated (your phone's own speech voice until recorded lines arrive)")}
        ${ads ? `${sw("adsAudio", "Ads audio", "Sound from a billboard's film, when its advertiser allows it. Off: always silent")}
        ${range("adsVol", "Ads volume", "Billboard films", !s.adsAudio)}` : ""}
        ${sw("haptics", "Vibration")}
        <label class="row-set off"><span class="lbl"><b>Voice chat</b><small>Not available: games in Lagos Life have no microphone. Use text chat and quick chat</small></span><span class="switch"><input type="checkbox" disabled /><i></i></span></label>
        <div class="row-set off"><span class="lbl"><b>Voice chat volume</b><small>Not available</small></span><input class="slider" type="range" min="0" max="100" value="0" disabled aria-label="Voice chat volume" /></div>`;
    } else if (tab === "controls") {
      const preset = Object.entries(LOOK_PRESETS).find(([, [v, acc]]) => Math.abs(s.sens - v) < 0.005 && Math.abs(s.lookAccel - acc) < 0.005)?.[0] ?? "";
      body = `<p class="note" style="margin:0 0 8px">${s.oneThumb ? `Upright: the stick on the ${s.leftHanded ? "left" : "right"} walks, and pushing it sideways turns the view too. ` : ""}Turned sideways: look by dragging anywhere on the ${s.leftHanded ? "left" : "right"} half. The camera turns as far as your thumb travels, more for a quick flick. Nothing re-centres.</p>
        <div class="row-set"><span class="lbl"><b>Look feel</b><small>Precise: slow and steady. Classic: the default. Fast: quick flicks turn round. Linear: no acceleration</small></span>${seg("lookPreset", preset, [["precise", "Precise"], ["classic", "Classic"], ["fast", "Fast"], ["linear", "Linear"]])}</div>
        ${range("sens", "Camera sensitivity", "Both look speeds together")}
        ${range("sensH", "Horizontal sensitivity", "Looking sideways. Lower is calmer")}
        ${range("sensV", "Vertical sensitivity", "Looking up and down. Lower is calmer")}
        ${range("lookAccel", "Acceleration", "How much a quick flick turns on top. 0: the same for any speed")}
        <div class="row-set"><span class="lbl"><b>Dead zone</b><small>How far a finger moves before the camera turns, so a tap stays a tap</small></span><input class="slider" type="range" min="0" max="12" step="1" value="${s.lookDead}" data-act="range" data-key="lookDead" aria-label="Dead zone" /><span class="num pct" data-pct="lookDead">${s.lookDead} px</span></div>
        ${sw("lookDot", "Show touch point", "A faint circle under your look finger. Off: nothing drawn")}
        ${sw("autoFire", "Auto-shoot", "Fires by itself when the crosshair is on an enemy. Off: you press FIRE")}
        ${sw("aimAssist", "Aim assist", "Slows your aim on an enemy and follows them while you aim or fire; a steadier kick. Off: your aim only")}
        ${sw("arachnophobia", "Arachnophobia mode", "The spiders are drawn as round beetles with no legs. They still bite")}
        ${sw("fireAim", "Aim while firing", "A drag that starts on the fire button also turns the camera")}
        ${sw("invertY", "Invert Y axis", "Drag up to look down")}
        <div class="row-set"><span class="lbl"><b>Move stick</b><small>Fixed: always in the corner. Floating: appears where your thumb lands</small></span>${seg("moveStick", s.moveStick, [["fixed", "Fixed"], ["float", "Floating"]])}</div>
        <div class="row-set"><span class="lbl"><b>Stick size</b></span>${seg("stickSize", s.stickSize, [["small", "Small"], ["medium", "Medium"], ["large", "Large"]])}</div>
        ${range("stickOpacity", "Stick opacity", "How solid the move stick looks")}
        ${sw("oneThumb", "One-thumb when upright", "Phone held upright: one stick walks and turns the view, on your thumb's side. Turned sideways: two sticks")}
        ${sw("leftHanded", "Left-handed", "Move on the right, look on the left (one-thumb: the stick on the left)")}
        <div class="row-set"><span class="lbl"><b>Arrange the buttons</b><small>Drag every button where you want it and resize it. Saved for landscape and portrait apart</small></span><span class="seg"><button data-act="arrange-ctl">Arrange</button><button data-act="arrange-reset">Reset</button></span></div>
        <div class="row-set"><span class="lbl"><b>Sprint</b><small>Toggle: tap on, tap off. Hold: sprint while held. Auto: a full push sprints</small></span>${seg("sprintMode", s.sprintMode, [["toggle", "Toggle"], ["hold", "Hold"], ["auto", "Auto"]])}</div>
        <div class="row-set"><span class="lbl"><b>Mouse</b><small>Computer: click to take the mouse (Esc gives it back), or drag as a stick</small></span>${seg("mouseLook", s.mouseLook, [["lock", "Mouse look"], ["stick", "Joystick"]])}</div>
        ${range("stickSens", "Stick turn sensitivity", "How fast the move stick turns the view. Lower is calmer", !s.stickTurn)}
        ${sw("stickTurn", "Camera follows the stick", "Pushing the move stick (or A / D) sideways turns the view with you, so you stay in sight. Phones, tablets and computers, either way up")}
        ${sw("autoCam", "Camera drifts back behind you", "Off: the camera stays where you leave it")}
        <div class="row-set"><span class="lbl"><b>Camera distance</b><small>How far behind your operator the camera sits. Auto: further back in Play Solo, so you see all round you; over the shoulder online</small></span>${seg("camDist", s.camDist, [["auto", "Auto"], ["close", "Close"], ["standard", "Mid"], ["far", "Far"], ["wide", "Wide"]])}</div>
        ${sw("firstPerson", "Start in first person", "Switch any time with the eye button")}
        <div class="label" style="margin:14px 0 6px">Keyboard</div>
        <p class="note" style="margin:0 0 6px">Tap an action, then press the key you want for it. A key already used swaps over. Esc pauses; 1–0 are the backpack.</p>
        <ul class="list key-list">${KEY_ACTIONS.map((a) => `<li class="li"><span class="grow"><b>${esc(a.label)}</b></span><button class="mini key-bind${keyOf(s.keys, a.id) !== a.key ? " moved" : ""}" data-act="bind-key" data-id="${a.id}">${esc(keyName(keyOf(s.keys, a.id)))}</button></li>`).join("")}</ul>
        <div class="row-set"><span class="lbl"><b>Keys back to default</b></span><span class="seg"><button data-act="keys-reset">Reset</button></span></div>
        <div class="label" style="margin:14px 0 6px">All controls</div>
        <ul class="list ctl-list">${CONTROLS.map((c) => {
          const used = c.id !== "voice";
          return `<li class="li${used ? "" : " off"}">${icon(c.icon, "", 18)}<span class="grow"><b>${esc(c.label)}</b><small>${esc(used ? c.touch : unusedReason(c.id))}</small></span>${used && c.key ? `<span class="key">${esc(c.key)}</span>` : ""}</li>`;
        }).join("")}</ul>
        <p class="note" style="margin-top:10px">Also: WASD or the arrows to move, Q/E or a mouse drag to look, V for first person, Esc to pause.</p>`;
    } else if (tab === "game") {
      body = `<div class="row-set"><span class="lbl"><b>Language</b><small>Menus, the HUD and the tutorial</small></span>${seg("lang", s.lang, [["en", "English"], ["pcm", "Pidgin"]])}</div>
        <div class="row-set"><span class="lbl"><b>Map size</b><small>The minimap. Tap it in a round for the full map</small></span>${seg("mapSize", s.mapSize, [["small", "Small"], ["medium", "Medium"], ["large", "Large"]])}</div>
        ${sw("notify", "Notifications", "Invites and friend requests pop up in the lobby")}
        ${sw("friendReqs", "Friend requests", "Off: nobody can send you one")}
        ${sw("chat", "Online chat", "Waiting rooms and results. Tap a message, or a name on the scoreboard, to mute, block or report")}
        ${sw("killFeed", "Kill feed", "Who was eliminated, top centre")}
        ${sw("blood", "Blood effects", "Off shows dust instead")}
        ${sw("shake", "Screen shake")}`;
    } else {
      body = `<div class="li"><span class="avatar" style="width:36px;height:36px">${icon("user", "", 18)}</span><span class="grow"><b data-name></b><small>Your name comes from the app you play in</small></span></div>
        <div class="row-set"><span class="lbl"><b>Level</b><small>Earned by playing; kept on this device</small></span><span class="num">${s.xp} XP</span></div>
        <div class="row-set"><span class="lbl"><b>CP</b><small>Earned by playing; spent on boosts in the Store</small></span><span class="num">${s.cp} CP</span></div>
        <div class="row-set"><span class="lbl"><b>Rounds played</b></span><span class="num">${s.played}</span></div>
        <div class="row-set"><span class="lbl"><b>Lines crossed</b></span><span class="num">${s.wins}</span></div>
        <div class="row-set"><span class="lbl"><b>Best score</b></span><span class="num">${s.best}</span></div>
        <div class="row-set"><span class="lbl"><b>Tutorial</b><small>Watch a round played, every rule explained</small></span><button class="btn secondary" style="height:30px" data-act="tutorial">Play</button></div>
        <div class="row-set"><span class="lbl"><b>Reset to default</b><small>Every setting back to how it came. Your level, CP, boosts, friends and looks stay</small></span>${
          confirmReset
            ? `<span style="display:flex;gap:6px"><button class="btn secondary" style="height:30px" data-act="reset-no">Cancel</button><button class="btn primary" style="height:30px" data-act="reset-yes">Reset</button></span>`
            : `<button class="btn secondary" style="height:30px" data-act="reset">Reset</button>`
        }</div>
        <div class="row-set"><span class="lbl"><b>Credits</b><small>Operators: the African Warrior, from “African Warrior (Stylized)” by minglanders1 (CC BY 4.0, Sketchfab; re-rigged and recoloured), and the female warrior (made for LOOTLINE with Meshy). Characters (CC BY 4.0, Sketchfab): “Futuristic soldier (lowpoly)” and “Viking (lowpoly)” by SlagPerch 3D; the mannequin, from “Stichless Mannequin” by arvelmay (re-coloured). Kit (CC BY 4.0, Sketchfab): continuumreed (afro), OCBacon (cornrows), shimtimultimedia (Nubian wig), harsh4756 (wrap), vslite (mask), amirfiala1 (Tutankhamun mask), McMessenger_ (shotel), jellystuff (axe), Badboy17Aiden and Pieter Ferreira (spears), Companion_Cube (shield), rubenve (“Chevalier Sword”). Moves: Quaternius (Universal Animation Library, CC0). Dances: the CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu, created with funding from NSF EIA-0196217. Voice efforts: cicifyre (CC0). Huts (CC BY 4.0, Sketchfab): “Hut with Thatched Pointed Roof” by rhcreations, “Thatched Hut” by stealth86. Egg sacs: “Monster eggs” by xrooshka; the Mythic pistol: “Drakefire Pistol” by Teliri; the Mythic rifle: “Sci Fi Assault rifle laser blaster” by Artem Goyko; the upload terminal: “Sci-fi Terminal” by Tronin Dmitry; treasure chests: “Old wooden chest” by Yury Misiyuk (CC BY 4.0, Sketchfab). Nature (CC BY 4.0, Sketchfab): acacias by Aziz.Sisi.Akafomo, SCADL &amp; Co, Hora Timer and evolveduk; “African Baobab Med” by Valery.Li; “Plant Series – Palm Tree” by Spazio Silvestre; “Pine tree” by Andriy Shekh; grasses by ROY and Pratham.Bhatnagar; “Archway Rock Formation” by NE14ABJ; huts by Nucity and Sereib. Creatures: “Voided Spider” by RedVoid_. Items (CC BY 4.0, Sketchfab): “Tactical FIRST AID KIT” by Ruslan Koschey, “M18 Smoke Grenade” by RedRogueXIII, a sci-fi syringe by banka, “Sci-Fi Power Cell” by wallstreetgoat, “Stylized Energy Cell” by Citron Legacy, “Retro-futuristic walkie-talkie” by epavlenko, “Worn Sci-Fi Folding Map” by Kami Rapacz, “Gold Coin Pouch” by Nezumizm, “Jersey doblado low” by Roberto Domínguez, “Low-Poly 3D Small Flag” by Produk Cerdas, “Military Tactical Backpack” by DanlyVostok. Music, voices and sounds: CC0 from OpenGameArt (cynicmusic, Juhani Junkala, Emma_MA, Centurion_of_war, Cethiel, rubberduck) and Kenney; the blood splash: Sinestesia (CC0, OpenGameArt); textures and skies: Poly Haven and ambientCG (CC0). Everything else: LOOTLINE.</small></span></div>`;
    }
    this.sheet("settings", "Settings", body, { tabs, side: "wide", back: from === "pause" ? "pause-menu" : "back" });
  }

  /** A slider moved: its number follows without redrawing the sheet. */
  settingPct(key: string, pct: number, unit = "%"): void {
    const el = this.root.querySelector<HTMLElement>(`[data-pct="${key}"]`);
    if (el) el.textContent = `${pct}${unit}`;
  }

  // ── How to play ────────────────────────────────────────────────────────────

  // ── Pause ──────────────────────────────────────────────────────────────────

  /** The pause menu (§7.1, COD style): over an opaque blur. Online the round goes on. */
  pause(host: Host, online = false): void {
    this.mount(
      "pause",
      `<div class="pause-menu" role="dialog" aria-label="Paused">
        <div class="pause-head"><span class="h">Paused</span>${online ? `<span class="small">The round goes on online. You're standing still, and standing still is safe.</span>` : ""}</div>
        <div class="pause-list">
          <button class="md" data-act="resume" autofocus>${icon("play", "", 18)}<span class="grow"><b>Resume</b></span></button>
          <button class="md" data-act="pause-tab" data-tab="game">${icon("gear", "", 18)}<span class="grow"><b>Settings</b></span></button>
          <button class="md" data-act="pause-tab" data-tab="controls">${icon("controls", "", 18)}<span class="grow"><b>Controls</b></span></button>
          <button class="md" data-act="pause-tab" data-tab="audio">${icon("sound", "", 18)}<span class="grow"><b>Audio</b></span></button>
          <button class="md" data-act="pause-tab" data-tab="graphics">${icon("graphics", "", 18)}<span class="grow"><b>Graphics</b></span></button>
          ${online ? "" : `<button class="md" data-act="restart">${icon("refresh", "", 18)}<span class="grow"><b>Restart</b></span></button>`}
          <button class="md quit" data-act="menu">${icon("home", "", 18)}<span class="grow"><b>${online ? "Quit match" : "Quit to lobby"}</b></span></button>
          ${host.can.exit ? `<button class="md" data-act="exit">${icon("exit", "", 18)}<span class="grow"><b>Close game</b></span></button>` : ""}
        </div>
      </div>`,
      "pause-blur",
    );
  }

  // ── Post-match: the winner's circle ────────────────────────────────────────

  /** Move the podium name plates under their characters (screen px), and the countdown. */
  placePlates(pos: ({ x: number; y: number } | null)[], returnIn: number): void {
    pos.forEach((p, i) => {
      const el = this.root.querySelector<HTMLElement>(`[data-plate="${i}"]`);
      if (!el) return;
      el.style.left = p ? `${Math.round(p.x)}px` : "-999px";
      el.style.top = p ? `${Math.round(p.y)}px` : "-999px";
    });
    const r = this.root.querySelector<HTMLElement>("[data-return]");
    if (r) {
      const t = returnIn > 0 ? `Returning to lobby in <span class="num">${returnIn}</span>` : "";
      if (r.innerHTML !== t) r.innerHTML = t;
      r.style.display = returnIn > 0 ? "" : "none";
    }
  }

  /** Update the match line on an open results card (Lagos Life settles after we post). */
  matchOutcome(text: string): void {
    const el = this.root.querySelector<HTMLElement>("[data-match-outcome]");
    if (el) el.textContent = text;
  }

  // ── Online: the squad room ─────────────────────────────────────────────────

  /** Solo: a moment while the map is built. */
  loading(): void {
    this.mount("loading", `<div class="sq-status glass sq-loading" style="bottom:50%"><span>Loading</span><i class="sq-load busy"><b></b></i></div>`);
  }

  /**
   * The match loading screen (SPEC-V3 §12, Brief 1): your squad's cards (or you
   * alone in a run) over the 3D people on the stage behind, a map card with
   * the mode and its one-line goal, and a route sign that fills as the
   * world builds. A radio line. Free For All in amber, Dead
   * Streets red-black with lightning behind.
   */
  matchLoading(s: { kind: "ffa" | "run"; mode: string; goal: string; time: number; map: string; players: { name: string; rank: string; squad: number; me: boolean }[]; best?: number; daily?: string; top?: number[]; drop?: string; kit?: [string, string, string][]; size?: number; tips?: string[] }): void {
    // v4 rework: radio chatter in the player's language (English, or Pidgin when chosen); no minibus slang.
    const pcm = getLang() === "pcm";
    const lines = s.kind === "run"
      ? pcm
        ? ["Oya, the Mast dey wait. No waste time o!", "Torch battery na life. No play with am.", "If you hear drum, run go find cover!"]
        : ["Command: the Mast is waiting. Move.", "Watch your torch battery. It's your life.", "Hear the drum? Find cover. Now."]
      : pcm
        ? ["Oya, the treasure dey hide for chest o!", "Zone don dey close. Shine your eye!", "Na who sharp pass go win today o!"]
        : ["Command: the treasures are in the chests.", "The zone is closing. Eyes open.", "Weapons free. Last squad standing wins."];
    const line = lines[Math.floor(Math.random() * lines.length)];
    const cards = s.players
      .map((p) => `<div class="ld-card ${p.me ? "me" : ""}" style="--sq:${SQUAD_COLORS[p.squad % SQUAD_COLORS.length]}"><span class="bar"></span><b>${esc(p.name)}</b><small>${esc(p.rank)}</small>${p.me ? `<span class="tick">${icon("check", "", 12)}</span>` : ""}</div>`)
      .join("");
    const extra = s.kind === "run"
      ? `${s.best ? `<span class="small">${esc(t("Your best"))}: <b class="num">${fmtTime(s.best)}</b> · ${esc(t("its ghost runs with you"))}</span>` : ""}
         ${s.daily ? `<span class="small">${esc(t("Daily Run"))}: <b>${esc(s.daily)}</b></span>` : ""}
         ${s.top?.length ? `<span class="small">${esc(t("Today's best"))}: ${s.top.slice(0, 3).map((x, i) => `${i + 1}. <b class="num">${fmtTime(x)}</b>`).join(" · ")}</span>` : ""}`
      : "";
    const kit = s.kit?.length ? `<div class="ld-kit">${s.kit.map(([slot, name, col]) => `<div class="fk-card" style="--c:${col}"><span class="s">${esc(t(slot)).toUpperCase()}</span><span class="n">${esc(t(name)).toUpperCase()}</span></div>`).join("")}</div>` : "";
    // v8 (A2): the concept: the place big, mode · goal, three tips, the player slots filling, the streaming bar, DROPPING IN.
    const size = Math.max(1, Math.min(12, s.size ?? 12), s.players.length);
    const slots = Array.from({ length: size }, (_, i) => {
      const p = s.players[i];
      return p
        ? `<i class="pm-slot on${p.me ? " me" : ""}" style="--sq:${SQUAD_COLORS[p.squad % SQUAD_COLORS.length]};animation-delay:${0.4 + i * 0.12}s" title="${esc(p.name)}"><b>${esc((p.name || "?").slice(0, 2).toUpperCase())}</b></i>`
        : `<i class="pm-slot"></i>`;
    }).join("");
    const tips = (s.tips ?? []).slice(0, 3).map((x, i) => `<div class="pm-tip" style="animation-delay:${0.5 + i * 0.15}s"><span>${["◆", "◎", "▲"][i]}</span>${esc(t(x))}</div>`).join("");
    this.mount(
      "room",
      `<div class="loadscreen pm8 ${s.kind}">
        <div class="pm8-shade"></div>
        <div class="pm8-head"><div class="k">${esc(t(s.mode)).toUpperCase()} · ${esc(t(s.map)).toUpperCase()}</div><b>${esc(t(s.drop ?? s.map)).toUpperCase()}</b><p>${esc(t(s.goal))}${s.time > 0 ? ` · ${Math.round(s.time / 60)} min` : ""}</p></div>
        <div class="pm8-tips">${tips}</div>
        <div class="pm8-side">
          <button class="ek-btn dim ld-cancel" data-act="leave-room">${esc(t("Cancel")).toUpperCase()}</button>
          <div class="ld-people">${cards}</div>
          ${kit}${extra}
          <span class="ld-radio">“${esc(line)}”</span>
        </div>
        <div class="pm8-slots">${slots}</div>
        <div class="pm8-bar"><i data-ld-bar></i></div>
        <div class="pm8-cap"><span data-ld-what>${esc(t(s.kind === "run" ? "Waking the dead" : "Streaming the world")).toUpperCase()} <b data-ld-pct>0%</b></span> · <b>${s.players.length} / ${size}</b> ${esc(t(s.kind === "run" ? "ready" : "players ready")).toUpperCase()}</div>
        <div class="pm8-drop"><span>${esc(t("Dropping in")).toUpperCase()}</span><b data-ld-eta>0:--</b></div>
      </div>`,
    );
  }

  /** v8 (A2): the world build's progress (0…1) and the seconds left (−1: not known yet), on the pre-match. */
  loadProgress(u: number, secs: number): void {
    if (this.current !== "room") return;
    const bar = this.root.querySelector<HTMLElement>("[data-ld-bar]");
    if (!bar) return;
    bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, u))})`;
    const pct = this.root.querySelector<HTMLElement>("[data-ld-pct]");
    if (pct) pct.textContent = `${Math.round(u * 100)}%`;
    const eta = this.root.querySelector<HTMLElement>("[data-ld-eta]");
    if (eta) eta.textContent = u >= 1 ? "0:00" : secs >= 0 ? `0:${String(Math.min(59, Math.ceil(secs))).padStart(2, "0")}` : "0:--";
  }

  /** A short holding card while the server answers. */
    waiting(text: string): void {
      this.mount(
        "room",
        `<div class="sq-status glass" style="bottom:50%">${esc(text)} · One moment…</div>
         <div class="sq-bar glass"><button class="btn secondary" data-act="leave-room">Cancel</button></div>`,
      );
    }


  /**
   * The waiting room (SPEC-V2 §1.2) over the 3D circle: name tags with ready
   * marks, the ready button, text chat (the chat button), and the 2 s loading
   * once everyone is ready.
   */
  /** B18: the room panel open (the reference's: open by default), and which tab. */
  private rpOpen = true;
  private rpTab: "room" | "mine" = "room";

  /**
   * B18 (the owner: "10–15 controls ... a collapsible panel on the right like the reference, expanded by default ... the
   * leader's settings for everyone, each player's own just for them"): the private room's panel. The Room tab is
   * the leader's (everyone sees it; only the leader's arrows work); Just You is yours alone (your settings).
   */
  private roomPanel(room: RoomInfo, meId: string, p: RoomPanel): string {
    const o = room.ro;
    if (!o) return "";
    const lead = room.owner === meId && room.state === "lobby" && !room.map;
    const onOff = (v: number) => (v ? t("On") : t("Off"));
    const rows: [keyof RoomOpts, string, string][] = [
      ["mode", t("Mode"), p.modes.find((m) => m.id === o.mode)?.name ?? o.mode],
      ["size", t("Max players"), String(o.size)],
      ["time", t("Match time"), o.time ? `${o.time} min` : t("Mode's")],
      ["teams", t("Teams"), o.teams === 0 ? t("Mode's") : o.teams === 1 ? t("Everyone alone") : o.teams === 2 ? t("Red vs Blue") : `${o.teams} ${t("teams")}`],
      ["respawn", t("Respawn"), o.respawn === 2 ? t("Mode's") : onOff(o.respawn)],
      ["swarm", t("Swarm waves"), onOff(o.swarm)],
      ["spiders", t("Spiders"), onOff(o.spiders)],
      ["zone", t("Closing circle"), onOff(o.zone)],
      ["airfall", t("Supply drops"), onOff(o.airfall)],
      ["boats", t("Boats"), onOff(o.boats)],
      ["items", t("Loot"), `×${o.items}`],
      ["lock", t("Lock room"), onOff(o.lock)],
    ];
    // E9 (8 Dec 2026 night): a quick room's host sets the same, but not its mode (what it was matched for) nor a lock.
    const quick = room.kind === "quick";
    const roomRows = rows
      .filter(([k]) => !quick || (k !== "mode" && k !== "lock"))
      .map(([k, label, val]) =>
        lead
          ? `<div class="rp-row"><span>${esc(label)}</span><span class="rp-val"><button class="rp-ar" data-act="ropt" data-k="${k}" data-d="-1" aria-label="${esc(label)} −">‹</button><b>${esc(val)}</b><button class="rp-ar" data-act="ropt" data-k="${k}" data-d="1" aria-label="${esc(label)} +">›</button></span></div>`
          : `<div class="rp-row"><span>${esc(label)}</span><span class="rp-val ro"><b>${esc(val)}</b></span></div>`,
      )
      .join("");
    const mine = p.mine
      .map(([k, label, val]) => `<div class="rp-row"><span>${esc(t(label))}</span><span class="rp-val"><button class="rp-sw ${val === true ? "on" : ""}" data-act="rmine" data-k="${k}">${esc(typeof val === "string" ? t(val[0].toUpperCase() + val.slice(1)) : val ? t("On") : t("Off"))}</button></span></div>`)
      .join("");
    return `<aside class="rp ${this.rpOpen ? "open" : ""}" data-rp>
        <button class="rp-tog" data-act="rp-toggle" aria-label="${esc(t(this.rpOpen ? "Hide room settings" : "Room settings"))}">${this.rpOpen ? "›" : "‹"}</button>
        <div class="rp-body">
          <div class="rp-tabs"><button class="${this.rpTab === "room" ? "on" : ""}" data-act="rp-tab" data-tab="room">${esc(t("Room")).toUpperCase()}</button><button class="${this.rpTab === "mine" ? "on" : ""}" data-act="rp-tab" data-tab="mine">${esc(t("Just you")).toUpperCase()}</button></div>
          <div class="rp-note">${esc(this.rpTab === "room" ? (lead ? t(quick ? "You're the host: these apply to everyone" : "You lead: these apply to everyone") : t(quick ? "Set by the room's host (first in)" : "Set by the room's leader")) : t("Only you see these"))}</div>
          <div class="rp-list">${this.rpTab === "room" ? roomRows : mine}</div>
        </div>
      </aside>`;
  }

  /** B18: the room panel's own buttons (open/close, the tabs): redrawn here, nothing sent. */
  roomPanelAct(act: string, el: HTMLElement): boolean {
    if (act === "rp-toggle") this.rpOpen = !this.rpOpen;
    else if (act === "rp-tab") this.rpTab = el.dataset.tab === "mine" ? "mine" : "room";
    else return false;
    return true;
  }

  room(room: RoomInfo, meId: string, serverNow: number, error: string | null, panel?: RoomPanel): void {
    const n = room.players.length;
    const ready = room.players.filter((p) => p.ready).length;
    const me = room.players.find((p) => p.id === meId);
    const loading = !!room.map && room.state === "lobby";
    const canReady = room.kind !== "match" && room.state === "lobby" && !loading;
    const title = room.kind === "quick" ? "Play with New People" : room.kind === "match" ? "Lagos Life match" : "Invite Friends";
    this.mount(
      "room",
      `<div class="sq-head">
         <span class="label">${room.kind === "match" && room.stake ? `${naira(room.stake)} each` : `${esc(BUILTIN_MANIFEST.modes.find((d) => d.id === room.ffa)?.name.en ?? "Free For All")} · ${t(BUILTIN_MANIFEST.modes.find((d) => d.id === room.ffa)?.map.startsWith("max-world") ? "Meridian Max" : "Meridian City")}${room.rk ? ` · ${t("Ranked")}` : ""}`}</span>
         <span class="h">${title}</span>
         ${room.code && room.kind !== "match" ? `<div style="display:flex;gap:6px;align-items:center"><span class="code" style="padding:6px 10px;font-size:14px">${esc(room.code)}</span><button class="ibtn glass" data-act="copy-code" aria-label="Copy code">${icon("copy", "", 18)}</button></div>` : ""}
       </div>
       <div class="sq-right">
         <span class="sq-count glass" style="padding:4px 10px">${n}/${room.size}</span>
         ${room.kind !== "match" ? `<span class="sq-ready">${icon("check", "", 14)}<b>${ready}/${n}</b> ready</span>` : ""}
       </div>
       <div class="tags" data-tags>${room.players
         .map((p) => `<span class="ntag ${p.id === meId ? "me" : ""} ${p.ready ? "ready" : ""} ${p.away ? "away" : ""}" data-tag="${esc(p.id)}" style="left:-999px">${p.ready ? icon("check", "rd", 12) : ""}${esc(p.name)}</span>`)
         .join("")}</div>
       ${
        error
        ? `<div class="sq-status glass status error" role="alert">${esc(error)}</div>`
        : loading
             ? `<div class="sq-status glass sq-loading" data-starts="${room.startsAt ?? ""}" data-loading="1"><span>Loading</span><i class="sq-load"><b data-load></b></i></div>`
             : `<div class="sq-status glass" data-starts="${room.startsAt ?? ""}">${this.roomStatus(room, serverNow, !!me?.ready)}</div>`
       }
       ${(room.kind === "private" || (room.kind === "quick" && room.ro)) && panel ? this.roomPanel(room, meId, panel) : ""}
       <div class="sq-bar glass">
         <button class="btn secondary" data-act="leave-room">${icon("exit", "", 16)}Leave</button>
         <button class="btn secondary" data-act="emote-quick" aria-label="${esc(t("Emote"))}">${icon("emote", "", 16)}${esc(t("Emote"))}</button>
         ${canReady ? `<button class="btn ${me?.ready ? "secondary" : "primary"}" data-act="ready" data-on="${me?.ready ? "0" : "1"}">${icon("check", "", 16)}${me?.ready ? "Not ready" : "Ready"}</button>` : ""}
       </div>`,
    );
  }


  /** Name tags over the room members (screen px), by player id. */
  placeTags(pos: Map<string, { x: number; y: number }>): void {
    for (const el of this.root.querySelectorAll<HTMLElement>("[data-tag]")) {
      const p = pos.get(el.dataset.tag!);
      el.style.left = p ? `${Math.round(p.x)}px` : "-999px";
      el.style.top = p ? `${Math.round(p.y)}px` : "-999px";
    }
  }

  /** Called every frame while the room is showing: the countdown text, or the loading bar. */
  tickRoom(serverNow: number): void {
    const el = this.root.querySelector<HTMLElement>("[data-starts]");
    const at = Number(el?.dataset.starts);
    if (!el || !at) return;
    if (el.dataset.loading) {
      const bar = el.querySelector<HTMLElement>("[data-load]");
      const left = Math.max(0, at - serverNow) / (FLOW.loading * 1000);
      if (bar) bar.style.width = `${Math.round((1 - Math.min(1, left)) * 100)}%`;
      return;
    }
    const s = Math.max(0, Math.ceil((at - serverNow) / 1000));
    const text = s > 0 ? `Starting in ${s}s, or when everyone's ready` : "Here we go";
    if (el.textContent !== text) el.textContent = text;
  }

  private roomStatus(room: RoomInfo, serverNow: number, meReady: boolean): string {
    if (room.kind === "match") {
      if (room.state !== "lobby") return "Here we go";
      if (room.startsAt) {
        const s = Math.max(0, Math.ceil((room.startsAt - serverNow) / 1000));
        const missing = room.players.filter((p) => p.away).length;
        return missing ? `Starting in ${s}s · ${missing} still on the way…` : `Starting in ${s}s…`;
      }
      return "Waiting for everyone in the match…";
    }
    if (room.state === "playing") return "A round is running. You'll join the next one.";
    if (room.state === "ended") return "Round over. Back in a moment…";
    if (room.players.length < 2) return room.kind === "private" ? "Share the code. It starts when everyone's ready." : room.ffa ? `Finding players… (${room.players.length}/${room.size})` : "Waiting for more players…";
    if (room.startsAt) {
      const s = Math.max(0, Math.ceil((room.startsAt - serverNow) / 1000));
      return s > 0 ? `Starting in ${s}s, or when everyone's ready` : "Here we go";
    }
    return meReady ? "Waiting for everyone to be ready…" : "Tap Ready. It starts when everyone's ready.";
  }

  // ── Lagos Life matches ─────────────────────────────────────────────────────

  matchMenu(stake: number, seats: number, error: string | null, busy: boolean, closed: "nohost" | "closed" | null = null, dev = false): void {
    // v8 (re-check): staked matches that can't run here say so up front, calmly, and offer a friendly match.
    // v9: only "no Vatar here at all" disables the buttons; "not open yet" still lets the player ask again.
    const off = busy || closed === "nohost" ? "disabled" : "";
    const why =
      closed === "nohost"
        ? `<div class="status vclosed"><b>Staked matches run inside Lagos Life.</b> Open LOOTLINE from Lagos Life to stake your game money against other players.${dev ? " Testing here? Start the fake platform (server/scripts/mockvatar.ts, port 8790) and open the game with ?mockvatar." : ""}</div>`
        : closed === "closed"
          ? `<div class="status vclosed"><b>Not open yet.</b> Lagos Life hasn't switched matches on for this version of LOOTLINE. They open here as soon as it does: tap again any time, or play a friendly.</div>`
          : "";
    const chips = STAKES.map((n) => `<button class="chip ${n === stake ? "on" : ""}" data-act="vstake" data-stake="${n}" ${off}>${n === 0 ? "Free" : naira(n)}</button>`).join("");
    const segs = [2, 3, 4].map((n) => `<button class="${n === seats ? "on" : ""}" data-act="vseats" data-seats="${n}" ${off}>${n} players</button>`).join("");
    const node = this.sheet(
      "vmenu",
      "Lagos Life match",
      `<p class="note">Every staked match is Treasure Hunt on Meridian Max: find the 4 hidden treasures and upload them at the machine. The first to upload all 4 takes the pot. Nobody does before the zone shuts? It's a draw and every stake goes back.</p>
       ${why}
       ${error && !closed ? `<div class="status error" role="alert">${esc(error)}</div>` : ""}
       ${closed ? `<button class="btn primary" data-act="vfriendly" style="margin:4px 0 10px">${icon("play", "", 16)}Play a friendly match instead</button>` : ""}
       <div class="label" style="margin-bottom:6px">Stake each</div>
       <div style="display:flex;flex-wrap:wrap;gap:6px">${chips}</div>
       <p class="note" style="margin-top:6px">${esc(stakeTier(stake))}${stake ? ` · winner takes ${naira(payoutOf(stake, seats))} of a ${naira(stake * seats)} pot` : ""}</p>
       <div class="label" style="margin:10px 0 6px">Players</div><span class="seg">${segs}</span>
       <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px; ">
         <button class="btn primary" data-act="vcreate" ${off}>${busy ? "One moment" : `Create match${stake ? ` · ${naira(stake)}` : ""}`}</button>
         <button class="btn secondary" data-act="vquick" ${off}>${icon("bolt", "", 16)}Quick match · 2 players${stake ? ` · ${naira(stake)}` : ""}</button>
         <form class="join"><input name="vcode" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" aria-label="Lagos Life match code" ${off} /><button class="btn secondary" type="button" data-act="vjoin" ${off}>Join</button></form>
       </div>
       <p class="note" style="margin-top:10px">Stakes are Lagos Life game money: not real money, never cashed out. You confirm on Lagos Life's own sheet.</p>`,
      { side: "wide", back: "mode" },
    );
    const form = node.querySelector("form");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const btn = form.querySelector<HTMLElement>("[data-act=vjoin]");
      if (btn && !(btn as HTMLButtonElement).disabled) this.onAction("vjoin", btn, e);
    });
  }

  matchWaiting(m: MatchView, note: string | null): void {
    const players = m.players.map((p) => `<li class="li ${p.id === m.me ? "me" : ""}"><span class="grow"><b>${esc(p.name)}${p.id === m.me ? " · You" : ""}</b></span></li>`).join("");
    const empty = Math.max(0, m.seats - m.players.length);
    const open = Array.from({ length: empty }, () => `<li class="li"><span class="grow"><small>Waiting…</small></span></li>`).join("");
    this.sheet(
      "vwait",
      `Lagos Life match · ${m.stake ? `${naira(m.stake)} each` : "friendly"}`,
      `<p class="note">Share this code. The round starts when every seat is filled.</p>
       <div class="code">${esc(m.code)}</div>
       <ul class="list" style="margin-top:10px">${players}${open}</ul>
       ${m.stake ? `<p class="note" style="margin-top:8px">Pot ${naira(m.stake * m.seats)} · winner takes ${naira(payoutOf(m.stake, m.seats))}</p>` : ""}
       ${note ? `<div class="status">${esc(note)}</div>` : ""}`,
      { side: "wide", back: "vleave", foot: `<span class="grow"></span><button class="btn secondary" data-act="vleave">Leave${m.stake ? " · stake back" : ""}</button>` },
    );
  }
}

/**
 * v7 (3.1, the owner: "the top bar buttons ... added to the bottom tab section and the entire bottom tab moved to
 * the top"): one bar at the top with every section and action: a strip in landscape, a 5 × 2 grid of big buttons in
 * portrait (easy to reach).
 */

function ago(at: number): string {
  const m = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}



