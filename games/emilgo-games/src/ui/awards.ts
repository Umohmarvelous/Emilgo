// The awards on screen (v6 max, 3.10): the emblem (a crest in its step's
// metal: bronze, silver, gold, a shimmering diamond, the award's own icon in
// it), the Awards sheet (the milestones with their bars, the achievements),
// and the row the results card gets when a match reached something. Our own
// drawings; the rules are rank/awards.ts.

import { AWARD_BY_ID, AWARD_TIERS, AWARDS, badgeCount, parseBadge, shown, stepOf, type AwardState, type Unlock } from "../rank/awards";
import { esc } from "./dom";
import { t } from "./i18n";
import { icon } from "./icons";

// C11: the emblem is a crest drawn in SVG: a bevelled hexagon in its step's
// metal, laurel wings from Silver, a star from Gold, a jewelled crown and a
// sweep of light on Diamond, a ribbon with one pip per step. The gradients sit
// once in a hidden <svg> so every crest on the page shares them.
const METAL: Record<string, [string, string, string, string]> = {
  // light, mid, dark, ink
  t1: ["#ffd2a6", "#c27a3c", "#5a300f", "#2e1606"],
  t2: ["#ffffff", "#aeb9c4", "#4a5662", "#1c242c"],
  t3: ["#fff3b8", "#e3a81e", "#7a4f00", "#3a2400"],
  t4: ["#f2feff", "#5fd2ff", "#145a8c", "#062236"],
  off: ["#6a6f78", "#3a3e45", "#1d2024", "#8a909a"],
};
let defsIn = false;
function embDefs(): void {
  if (defsIn || typeof document === "undefined") return;
  defsIn = true;
  const g = Object.entries(METAL)
    .map(
      ([k, [l, m, d]]) => `
    <linearGradient id="emb-rim-${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${l}"/><stop offset=".45" stop-color="${m}"/><stop offset=".55" stop-color="${d}"/><stop offset=".8" stop-color="${m}"/><stop offset="1" stop-color="${l}"/></linearGradient>
    <radialGradient id="emb-face-${k}" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="${l}"/><stop offset=".5" stop-color="${m}"/><stop offset="1" stop-color="${d}"/></radialGradient>
    <linearGradient id="emb-leaf-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${l}"/><stop offset="1" stop-color="${d}"/></linearGradient>`,
    )
    .join("");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.innerHTML = `<defs>${g}
    <linearGradient id="emb-ribbon" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d6283c"/><stop offset="1" stop-color="#7a0d1c"/></linearGradient>
    <linearGradient id="emb-gem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd1f4"/><stop offset=".5" stop-color="#e0309a"/><stop offset="1" stop-color="#5a0a3e"/></linearGradient></defs>`;
  document.body.appendChild(svg);
}

const HEX = (r: number, cx = 50, cy = 56) => {
  const p: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    p.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return p.join(" ");
};
/** One side's laurel: five leaves along an arc (mirrored for the right). */
function laurel(k: string, right: boolean): string {
  let out = "";
  for (let i = 0; i < 5; i++) {
    const a = (Math.PI / 180) * (200 - i * 26);
    const x = 50 + Math.cos(a) * 41;
    const y = 60 - Math.sin(a) * 41;
    const rot = (-i * 26 + 20).toFixed(0);
    out += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="8" ry="3.6" transform="rotate(${rot} ${x.toFixed(1)} ${y.toFixed(1)})" fill="url(#emb-leaf-${k})" stroke="rgba(0,0,0,.35)" stroke-width=".8"/>`;
  }
  return `<g${right ? ' transform="translate(100 0) scale(-1 1)"' : ""}>${out}</g>`;
}
const STAR = (cx: number, cy: number, r: number) => {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    p.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return p.join(" ");
};

/** An award's emblem at a step (0: not reached, drawn dark). */
export function emblem(id: string, tier: number, size = 40, cls = ""): string {
  embDefs();
  const def = AWARD_BY_ID[id];
  // An achievement is one step: gold when reached.
  const k = def && !def.stat && tier > 0 ? 3 : Math.max(0, Math.min(4, Math.floor(tier)));
  const m = k ? `t${k}` : "off";
  const pips = def && !def.stat ? 1 : k;
  let art = "";
  if (k >= 2) art += laurel(m, false) + laurel(m, true);
  if (k >= 4)
    art += `<path d="M30 20 L36 8 L43 16 L50 4 L57 16 L64 8 L70 20 Z" fill="url(#emb-rim-${m})" stroke="#062236" stroke-width="1.2" stroke-linejoin="round"/>
      <circle cx="50" cy="10" r="3" fill="url(#emb-gem)"/><circle cx="36.5" cy="13" r="2.2" fill="url(#emb-gem)"/><circle cx="63.5" cy="13" r="2.2" fill="url(#emb-gem)"/>`;
  art += `<polygon points="${HEX(36)}" fill="url(#emb-rim-${m})" stroke="${METAL[m][3]}" stroke-width="1.6" stroke-linejoin="round"/>
    <polygon points="${HEX(29)}" fill="url(#emb-face-${m})" stroke="${METAL[m][2]}" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M50 27 L75 41.5 L75 48 Q50 38 25 48 L25 41.5 Z" fill="rgba(255,255,255,${k ? 0.28 : 0.08})"/>`;
  if (k >= 3 && k < 4) art += `<polygon points="${STAR(50, 15, 8)}" fill="url(#emb-rim-${m})" stroke="${METAL[m][3]}" stroke-width="1"/>`;
  if (pips) {
    art += `<path d="M24 90 L76 90 L82 98 L76 106 L24 106 L18 98 Z" fill="url(#emb-ribbon)" stroke="#3a0610" stroke-width="1"/>`;
    for (let i = 0; i < pips; i++) art += `<polygon points="${STAR(50 + (i - (pips - 1) / 2) * 11, 98, 4.6)}" fill="${METAL[m][0]}" stroke="${METAL[m][2]}" stroke-width=".6"/>`;
  }
  return `<span class="emb ${m} ${cls}" style="--es:${size}px" aria-hidden="true"><svg viewBox="0 0 100 110" class="emb-art">${art}</svg>${icon(def?.icon ?? "medal", "", Math.round(size * 0.36))}</span>`;
}

/** A worn badge from the wire ("veteran.3"), as an emblem; "" for none or a bad one. */
export function badgeEmblem(wire: string | undefined, size = 18, cls = ""): string {
  const b = parseBadge(wire);
  return b ? emblem(b[0].id, b[1], size, cls) : "";
}

/** "Veteran · Gold", "Rampage". */
export function awardTitle(id: string, tier: number): string {
  const def = AWARD_BY_ID[id];
  if (!def) return "";
  return def.stat ? `${t(def.name)} · ${t(AWARD_TIERS[Math.max(0, tier - 1)])}` : t(def.name);
}

/** The results card's row: what this match reached, and the CP it paid. */
export function unlockedHtml(list: readonly Unlock[]): string {
  if (!list.length) return "";
  const cp = list.reduce((a, u) => a + u.cp, 0);
  const items = list
    .slice(0, 6)
    .map((u) => `<span class="aw-new">${emblem(u.id, u.tier, 34, "pop")}<span><b>${esc(awardTitle(u.id, u.tier))}</b><small>${esc(t(AWARD_BY_ID[u.id]?.blurb ?? ""))}</small></span></span>`)
    .join("");
  return `<div class="pm-awards"><span class="label">${esc(t("Awards unlocked"))} · <b>+${cp} CP</b></span><div class="aw-list">${items}</div>${list.length > 6 ? `<span class="small">+${list.length - 6} ${esc(t("more in Awards"))}</span>` : ""}</div>`;
}

/** The Awards sheet's body. */
export function awardsBody(s: AwardState): string {
  const { got, all } = badgeCount(s);
  const worn = s.wear ? s.got[s.wear] ?? 0 : 0;
  const head = `<div class="aw-head">
      ${worn ? emblem(s.wear, worn, 56) : emblem("veteran", 0, 56)}
      <span class="grow"><b>${worn ? esc(awardTitle(s.wear, worn)) : esc(t("No badge worn"))}</b>
        <small>${esc(t("Your worn badge shows on your profile card, beside your name. Never on your body in a match."))}</small>
        <span class="aw-bar"><i style="width:${Math.round((got / Math.max(1, all)) * 100)}%"></i></span>
        <small class="num">${got} / ${all} ${esc(t("badges"))}</small></span>
      ${worn ? `<button class="btn secondary" data-act="award-wear" data-id="">${esc(t("Take off"))}</button>` : ""}
    </div>`;
  const wear = (id: string) =>
    s.wear === id ? `<span class="aw-on">${icon("check", "", 12)}${esc(t("Worn"))}</span>` : `<button class="mini" data-act="award-wear" data-id="${id}">${esc(t("Wear"))}</button>`;
  const miles = AWARDS.filter((d) => d.stat)
    .map((d) => {
      const n = s.stats[d.stat!] ?? 0;
      const k = s.got[d.id] ?? stepOf(d, n);
      const next = k < 4 ? d.steps![k] : d.steps![3];
      const from = k > 0 ? d.steps![k - 1] : 0;
      const pct = k >= 4 ? 100 : Math.round(Math.max(0, Math.min(1, (n - from) / Math.max(1, next - from))) * 100);
      const unit = d.unit === "h" ? " h" : d.unit === "m" ? " m" : "";
      const pips = [1, 2, 3, 4].map((i) => `<i class="${i <= k ? `t${i}` : ""}"></i>`).join("");
      return `<div class="aw-row${s.fresh.includes(d.id) ? " fresh" : ""}">
        ${emblem(d.id, k, 40)}
        <span class="grow"><b>${esc(t(d.name))}${k ? ` <small>${esc(t(AWARD_TIERS[k - 1]))}</small>` : ""}</b>
          <small>${esc(t(d.blurb))}</small>
          <span class="aw-bar"><i style="width:${pct}%"></i></span>
          <small class="num">${shown(d, n).toLocaleString()}${k < 4 ? ` / ${shown(d, next).toLocaleString()}` : ""}${unit}</small></span>
        <span class="aw-side"><span class="aw-pips">${pips}</span>${k ? wear(d.id) : ""}</span>
      </div>`;
    })
    .join("");
  const feats = AWARDS.filter((d) => !d.stat)
    .map((d) => {
      const k = s.got[d.id] ?? 0;
      return `<div class="aw-tile${k ? "" : " locked"}${s.fresh.includes(d.id) ? " fresh" : ""}">
        ${emblem(d.id, k, 40)}<b>${esc(t(d.name))}</b><small>${esc(t(d.blurb))}</small>${k ? wear(d.id) : `<span class="aw-lock">${icon("lock", "", 12)}</span>`}
      </div>`;
    })
    .join("");
  return `${head}
    <div class="label" style="margin:14px 0 8px">${esc(t("Milestones"))}</div>
    <div class="aw-rows">${miles}</div>
    <div class="label" style="margin:14px 0 8px">${esc(t("Achievements"))}</div>
    <div class="aw-grid">${feats}</div>
    <p class="note" style="margin-top:12px">${esc(t("Every badge pays CP once, the moment you reach it. Matches left in the first minute count nothing."))}</p>`;
}
