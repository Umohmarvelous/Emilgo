
// Network status, COD-style (v6, the owner: "network status showing when the
// user is offline and when network is restored"): a small banner at the top
// centre, over every screen.
//
//   offline       the phone has no network (the browser says so): red. It
//                 slides in, stays a few seconds, slides away, and comes back
//                 every few minutes while the phone is still offline, until
//                 the network returns.
//   reconnecting  shown first when the phone's network comes back (and also
//                 when the game server's link drops): amber, with the
//                 spinner, "you're standing still" in a match. It stays on
//                 screen while things settle.
//   restored      once the connection is stable, the same banner turns green
//                 for a moment, then slides away.
//
// The phone's own network state comes from the browser's online/offline
// events; the server link from NetClient's states (session.onNetState). A
// banner for the server only shows once a link had been open, so a player who
// never went online never sees it.

import { el, esc } from "./dom";
import { t } from "./i18n";

type Shown = "none" | "offline" | "reconnecting" | "restored";

/** How long the offline banner stays on screen before sliding away. */
const OFFLINE_SHOW_MS = 6000;
/** While the phone is still offline, how long to wait before showing it again. */
const OFFLINE_RETURN_MS = 10 * 1000;
/** How long the "restored" banner stays before sliding away. */
const RESTORED_SHOW_MS = 4000;
/** After coming back online, how long the "reconnecting" banner waits before calling it stable. */
const STABLE_CHECK_MS = 1500;
/**
 * D10 (8 Dec 2026, the owner: "keep on reloading automatically while they are still in the game ... if it continues
 * to remain like that send them a message if they want to go back to the game, keep sending this message after
 * refreshing for a while just like the reference"): in a match, still cut off after PROMPT_FIRST_MS, a card asks; Keep waiting
 * puts it away for PROMPT_AGAIN_MS (the game goes on trying all the while); Leave match quits. Never closed for you.
 */
const PROMPT_FIRST_MS = 25 * 1000;
const PROMPT_AGAIN_MS = 45 * 1000;
/** Keep in sync with the slide transition in the CSS (0.34s). */
const SLIDE_MS = 340;

/** Bars of signal: full, or crossed out. */
function bars(cut: boolean): string {
  return `<svg class="ns-bars" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
    <rect x="3" y="15" width="3.2" height="5" rx="0.6"/><rect x="8" y="11.5" width="3.2" height="8.5" rx="0.6" ${cut ? 'opacity=".35"' : ""}/>
    <rect x="13" y="8" width="3.2" height="12" rx="0.6" ${cut ? 'opacity=".35"' : ""}/><rect x="18" y="4" width="3.2" height="16" rx="0.6" ${cut ? 'opacity=".35"' : ""}/>
    ${cut ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' : ""}</svg>`;
}

export class NetStatus {
  private readonly root = el("div", "netstat");
  private shown: Shown = "none";
  private visible = false;
  private offline = typeof navigator !== "undefined" && navigator.onLine === false;
  private link: "none" | "ok" | "reconnecting" = "none";
  private inMatch = false;
  private resuming = false;
  private offlineSnoozed = false;
  private timer = 0;
  private returnTimer = 0;
  private stableTimer = 0;
  private slideTimer = 0;
  /** D10: the keep-waiting card, its timer, and what Leave match does (the session's). */
  private readonly card = el("div", "ns-card");
  private cardTimer = 0;
  onLeave: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.root.setAttribute("role", "status");
    this.root.setAttribute("aria-live", "polite");
    parent.append(this.root);
    this.card.dataset.ui = "1";
    this.card.setAttribute("role", "dialog");
    this.card.hidden = true;
    this.card.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-ns]");
      if (!b) return;
      this.card.hidden = true;
      if (b.dataset.ns === "leave") {
        clearTimeout(this.cardTimer);
        this.cardTimer = 0;
        this.onLeave?.();
      } else this.armCard(PROMPT_AGAIN_MS);
    });
    parent.append(this.card);
    window.addEventListener("offline", () => {
      this.offline = true;
      this.offlineSnoozed = false;
      this.resuming = false;
      clearTimeout(this.returnTimer);
      clearTimeout(this.stableTimer);
      this.render();
    });
    window.addEventListener("online", () => {
      const was = this.offline;
      this.offline = false;
      this.offlineSnoozed = false;
      clearTimeout(this.returnTimer);
      if (!was) {
        this.render();
        return;
      }
      // Back on the network: slide in the reconnecting banner first. It becomes
      // "restored" once things are stable (either the socket reopens, or the
      // link is not reconnecting and a short stability window passes).
      this.resuming = true;
      this.render();
      if (this.link !== "reconnecting") {
        clearTimeout(this.stableTimer);
        this.stableTimer = window.setTimeout(() => {
          if (this.offline) return;
          if (this.link === "reconnecting") return; // socket is still coming back; it will flash
          this.flash();
        }, STABLE_CHECK_MS);
      }
    });
    this.render();
  }

  /** The game server's link (NetClient states, simplified); `inMatch` adds what that means for you. */
  socket(state: "open" | "connecting" | "reconnecting" | "closed" | "idle", inMatch: boolean): void {
    this.inMatch = inMatch;
    const was = this.link;
    if (state === "open") {
      this.link = "ok";
      if (was === "reconnecting") this.flash();
      else this.render();
      return;
    }
    // A drop only counts once there was a link.
    if ((state === "reconnecting" || state === "connecting") && was !== "none") this.link = "reconnecting";
    else if (state === "closed" || state === "idle") this.link = was === "none" ? "none" : "reconnecting";
    this.render();
  }

  /** The server link given up for good (left online play): no banner for it. */
  forget(): void {
    this.link = "none";
    this.resuming = false;
    this.render();
  }

  /** The connection is stable: turn the banner green, then let it slide away. */
  private flash(): void {
    clearTimeout(this.stableTimer);
    this.resuming = false;
    this.showRestored();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (this.shown === "restored") this.render(true);
    }, RESTORED_SHOW_MS);
  }

  private render(afterFlash = false): void {
    this.watchCard();
    // Don't stomp the green banner while its display timer is running.
    if (this.shown === "restored" && !afterFlash && !this.offline && !this.resuming && this.link !== "reconnecting") return;
    if (this.offline) {
      // Auto-hidden offline banner: wait for the 3-minute return, don't pop back on every socket tick.
      if (this.offlineSnoozed && !afterFlash) return;
      this.showOffline();
      return;
    }
    if (this.resuming || this.link === "reconnecting") {
      this.showReconnecting();
      return;
    }
    this.hideBanner();
  }

  private showOffline(): void {
    clearTimeout(this.stableTimer);
    this.resuming = false;
    if (this.shown !== "offline") {
      this.offlineSnoozed = false;
      this.fill("offline");
      this.root.classList.remove("offline", "reconnecting", "restored");
      this.root.classList.add("offline");
      this.shown = "offline";
      this.slideIn();
      // Show it for a while, then slide away; come back after OFFLINE_RETURN_MS if still offline.
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        if (this.shown !== "offline" || !this.offline) return;
        this.hideBanner();
        this.offlineSnoozed = true;
        clearTimeout(this.returnTimer);
        this.returnTimer = window.setTimeout(() => {
          if (!this.offline) return;
          this.offlineSnoozed = false;   // <-- clear the snooze so render() will actually show it
          this.render();
        }, OFFLINE_RETURN_MS);
      }, OFFLINE_SHOW_MS);
    } else {
      this.slideIn();
    }
  }

  private showReconnecting(): void {
    clearTimeout(this.timer); // cancel any pending offline auto-hide
    if (this.shown !== "reconnecting") {
      this.fill("reconnecting");
      this.root.classList.remove("offline", "reconnecting", "restored");
      this.root.classList.add("reconnecting");
      this.shown = "reconnecting";
    }
    this.slideIn();
  }

  private showRestored(): void {
    if (this.shown !== "restored") {
      this.fill("restored");
      this.root.classList.remove("offline", "reconnecting", "restored");
      this.root.classList.add("restored");
      this.shown = "restored";
    }
    this.slideIn();
  }

  /** Bring the banner on screen (no-op if it's already there). */
  private slideIn(): void {
    if (this.visible) return;
    clearTimeout(this.slideTimer);
    // Force a style flush so the transition plays after a recent slide-out.
    void this.root.offsetWidth;
    this.visible = true;
    this.root.classList.add("visible");
  }

  /** Slide the banner out of the screen; it stays in the DOM for the transition. */
  private hideBanner(): void {
    clearTimeout(this.timer);
    clearTimeout(this.stableTimer);
    this.shown = "none";
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.remove("visible");
    clearTimeout(this.slideTimer);
    this.slideTimer = window.setTimeout(() => {
      if (!this.visible) this.root.classList.remove("offline", "reconnecting", "restored");
    }, SLIDE_MS);
  }

  /** D10: cut off in a match? Arm the card (once); back on, or out of the match: put it away. */
  private watchCard(): void {
    const cut = this.inMatch && (this.offline || this.link === "reconnecting");
    if (!cut) {
      clearTimeout(this.cardTimer);
      this.cardTimer = 0;
      this.card.hidden = true;
      return;
    }
    if (!this.cardTimer && this.card.hidden) this.armCard(PROMPT_FIRST_MS);
  }

  private armCard(ms: number): void {
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => {
      this.cardTimer = 0;
      if (!(this.inMatch && (this.offline || this.link === "reconnecting"))) return;
      this.card.innerHTML = `<b>${esc(t("Still no network"))}</b><p>${esc(t("Your match is still on and we keep reconnecting by ourselves. You can keep playing; everyone else will move again when you're back."))}</p>
        <div class="ns-card-row"><button class="btn primary" data-ns="wait">${esc(t("Keep waiting"))}</button><button class="btn" data-ns="leave">${esc(t("Leave match"))}</button></div>`;
      this.card.hidden = false;
    }, ms);
  }

  private fill(s: Shown): void {
    const [head, sub] =
      s === "offline"
        ? [t("No connection"), t("You're offline. Check your data or Wi-Fi.")]
        : s === "reconnecting"
          ? [t("Connection lost"), this.inMatch ? t("No network: reconnecting… keep playing") : t("Reconnecting…")]
          : [t("Connection restored"), ""];
    this.root.innerHTML = `${bars(s === "offline")}<span class="ns-txt"><b>${esc(head)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${s === "reconnecting" ? '<i class="ns-spin" aria-hidden="true"></i>' : ""}`;
  }
}