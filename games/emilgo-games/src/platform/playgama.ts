// Host: the game inside Playgama (playgama.com and the portals its Bridge SDK publishes to).
//
// The build for it (vite build --mode playgama → dist-playgama/, zipped by scripts/playgama-zip.sh) loads the
// Bridge SDK as the first script in <head> (Playgama's rule). Their rules this host keeps
// (wiki.playgama.com/playgama/game-requirements):
//   - ads only through Bridge: no AdSense, no paid billboards (house boards only), nothing from our ad server;
//   - pause and mute when Bridge says (an ad opening, the tab hidden), and start muted if audio is off;
//   - saves through bridge.storage, not localStorage: everything is kept in one JSON value, read once at start;
//   - `game_ready` only once the first playable frame is up (main.ts calls ready()).
// No shop here: the Store's paid looks are Lagos Life's (Bridge payments would need their own products).

import {
  type HapticKind,
  type Host,
  type Leaderboard,
  type Player,
  Signal,
  safeStorage,
  vibrate,
  type RankIdentity,
} from "./types";

/** The parts of Playgama's Bridge SDK v2 this game uses. */
export interface PlaygamaBridge {
  initialize(): Promise<void>;
  setGameLoadingProgress?(percent: number): void;
  EVENT_NAME: { PAUSE_STATE_CHANGED: string; AUDIO_STATE_CHANGED: string; INTERSTITIAL_STATE_CHANGED: string };
  platform: {
    id: string;
    isAudioEnabled?: boolean;
    sendMessage(m: string): void;
    on(ev: string, fn: (v: boolean) => void): void;
  };
  advertisement: {
    isInterstitialSupported?: boolean;
    interstitialState?: string;
    showInterstitial(placement?: string): void;
    on(ev: string, fn: (state: string) => void): void;
  };
  storage: {
    get(key: string | string[]): Promise<unknown>;
    set(key: string | string[], value: unknown): Promise<void>;
  };
}

export function playgamaBridge(): PlaygamaBridge | null {
  return ((window as unknown as { bridge?: PlaygamaBridge }).bridge ?? null) as PlaygamaBridge | null;
}

/** All saves live under this one Bridge key. */
const SAVE_KEY = "lootline";

class PlaygamaHost implements Host {
  readonly kind = "playgama" as const;
  mode: "live" | "test" | "local" = "local";
  player: Player = { id: null, name: "You", avatar: null };
  readonly can = { leaderboard: false, exit: false };
  blocked: string | null = null;
  readonly server = null;
  readonly matches = null;
  readonly shop = null;

  private readonly pause = new Signal();
  private readonly resume = new Signal();
  private readonly audio = new Signal<boolean>();
  private paused = false;
  private data: Record<string, string>;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Without Bridge (a local test of the build) saves fall back to the browser. */
  private readonly local = safeStorage("emilgo-games.playgama.");

  constructor(
    private readonly bridge: PlaygamaBridge | null,
    data: Record<string, string>,
  ) {
    this.data = data;
    const setPaused = (p: boolean) => {
      if (p === this.paused) return;
      this.paused = p;
      if (p) this.pause.emit();
      else this.resume.emit();
    };
    if (bridge) {
      try {
        bridge.platform.on(bridge.EVENT_NAME.PAUSE_STATE_CHANGED, (p) => setPaused(!!p));
        bridge.platform.on(bridge.EVENT_NAME.AUDIO_STATE_CHANGED, (on) => this.audio.emit(!!on));
      } catch {
        /* an old Bridge: the page's own visibility below still pauses */
      }
    }
    document.addEventListener("visibilitychange", () => setPaused(document.hidden));
  }

  /** Bridge's audio switch at start (the event alone doesn't give it). */
  audioOn(): boolean {
    return this.bridge?.platform.isAudioEnabled !== false;
  }

  onPause(fn: () => void) {
    return this.pause.on(fn);
  }
  onResume(fn: () => void) {
    return this.resume.on(fn);
  }
  onAudio(fn: (on: boolean) => void) {
    return this.audio.on(fn);
  }
  onBack() {
    return () => {};
  }
  onIdentity() {
    return () => {};
  }
  money(): Promise<number | null> {
    return Promise.resolve(null);
  }
  rankIdentity(): Promise<RankIdentity | null> {
    return Promise.resolve(null);
  }
  submitScore(): void {}
  leaderboard(): Promise<Leaderboard> {
    return Promise.resolve({ top: [], me: null });
  }
  haptic(kind: HapticKind): void {
    vibrate(kind);
  }
  load(key: string) {
    if (!this.bridge) return this.local.load(key);
    return Object.prototype.hasOwnProperty.call(this.data, key) ? this.data[key] : null;
  }
  save(key: string, value: string) {
    if (!this.bridge) return this.local.save(key, value);
    this.data[key] = value;
    // Many settings change together: one write a moment later.
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.bridge?.storage.set(SAVE_KEY, JSON.stringify(this.data)).catch(() => {});
    }, 400);
  }
  exit(): void {}
}

/** Loading progress for Playgama's own loading bar (0–1). */
export function playgamaProgress(p: number): void {
  try {
    playgamaBridge()?.setGameLoadingProgress?.(Math.round(Math.max(0, Math.min(1, p)) * 100));
  } catch {
    /* fine */
  }
}

/** The first playable frame is on screen. */
export function playgamaReady(): void {
  try {
    playgamaBridge()?.platform.sendMessage("game_ready");
  } catch {
    /* fine */
  }
}

export async function createPlaygamaHost(): Promise<Host> {
  const bridge = playgamaBridge();
  let data: Record<string, string> = {};
  if (bridge) {
    try {
      await bridge.initialize();
      const raw = await bridge.storage.get(SAVE_KEY);
      const v = Array.isArray(raw) ? raw[0] : raw;
      const parsed = typeof v === "string" && v ? (JSON.parse(v) as unknown) : null;
      if (parsed && typeof parsed === "object") data = parsed as Record<string, string>;
    } catch {
      /* no saves yet, or Bridge failed: start fresh */
    }
  }
  return new PlaygamaHost(bridge, data);
}
