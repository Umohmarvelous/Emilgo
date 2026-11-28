
// The game: owns the renderer, the lobby, the world, the round and the menus,
// and wires the referee's events to everything you see, hear and feel.
//
//   update(dt)   fixed 60 Hz: read input → (bots think) → round steps → events
//   render(dt)   every frame: the lobby stage, or the street — animate, move
//                the camera, refresh the HUD, draw
//
// Two kinds of round, one code path:
//   practice   a local RedLightRound with CPU contestants
//   online     an OnlineRound fed by the game server (real people only)
// Both implement RoundView, so everything below the round — the world, the
// effects, the HUD, results — is identical. What differs is spelled out where
// it happens: online rounds can't pause or slow down, because the server
// doesn't wait for anyone.
//
// Two views: the LOBBY (lobbyStage: your character on a golden-hour street,
// the waiting room, the winner's circle) and the GAME (the map, the run).
//
// The match flow (SPEC-V2 §1; flow/machine.ts): Play menu → waiting room →
// the pre-match screen → drop in → play → results. "How to play" opens the
// cards (v8 B3: Ball Haunt, its walkout, countdown and tutorial are gone).

import { shrinkPicture } from "../ui/avatars";
import { ACESFilmicToneMapping, BackSide, Mesh, type Object3D, PCFShadowMap, PCFSoftShadowMap, PMREMGenerator, ShaderMaterial, SphereGeometry, type Texture, PerspectiveCamera, Scene, Vector2, WebGLRenderer } from "three";

import { Sound } from "../audio/sound";
import { familyOn, modeOn, setLiveOff, NET } from "../config";
import { Loop } from "../core/loop";
import { QualityGovernor } from "../core/quality";
import { Rng, randomSeed } from "../core/rng";
import { Post } from "../graphics/post";
const NO_GRADE = import.meta.env.DEV && new URLSearchParams(location.search).has("nograde");
import { Grade, gradeLights, LOOKS, lookForSky, vignetteCss, type GradeLook } from "../graphics/grade";
import { MatchFlow } from "../flow/machine";
import { tierSpec, type Tier, type TierSpec } from "../graphics/tiers";
import { Controls } from "../input/controls";
import { editSpots } from "../input/layout";
import type { World } from "../maps/world";
import { DEFAULT_MAP, mapOf, type MapCategory } from "../maps/registry";
import { NetClient } from "../net/client";
import { ERROR_TEXT, normalizeCode, type ClientMsg, type RoomInfo, type ServerMsg, type StartInfo } from "../net/protocol";
import { directoryUrl, serverUrl } from "../net/serverUrl";
import { fetchFeed, reportSeen, type AdFeed } from "../net/ads";
import type { HouseInfo } from "../world/billboards";
import type { Host, MatchView } from "../platform/types";
import { errorCode, errorText } from "../platform/vatarErrors";
import { DEFAULT_WHEEL, LOOK_PRESETS, resetPrefs, saveSettings, type Settings } from "../settings";
import { BOOST_BY_ID, BOOST_ROUNDS, BOOST_SLOTS, boostsToWire, cpForMatch, type BoostId } from "../shop/boosts";
import { Friends, type Notice } from "../social/friends";
import { fmtTime, ordinal } from "../ui/dom";
import { getLang, setLang, t, translateTree } from "../ui/i18n";
import { Rotator, gameSize } from "../ui/rotate";
import { EMOTE_PACK, PRODUCT_BY_ID, fromWire, toWireLook } from "../shop/catalog";
import { ShopClient } from "../shop/client";
// import { EMOTE_BY_ID, EMOTES, type EmoteId } from "../social/emotes";
import { Hud } from "../ui/hud";
import { QuickChat } from "../ui/quickchat";
import { Scoreboard } from "../ui/scoreboard";
import { Screens, honourTitle, naira, payoutOf, type FfaResultView, type LobbyState, type LobbyTab, type OnlineAvailability, type PlayMode } from "../ui/screens";
import { NetStatus } from "../ui/netstatus";
import { showInterstitial } from "../ui/interstitial";
import { artForMap, nextDrop } from "../ui/places";
import { KITS } from "../world/human/gear";



import {
  DISABLED_EMOTES,
  // EMOTE_ALL,
  EMOTE_BY_ID,
  EMOTES,
  canSendEmote,
  isEmoteLive,
  isEmoteOff,
  type EmoteId,
} from "../social/emotes";



/** Dead Streets' run weapons, as the lobby's loadout names them. */
const RUN_WEAPON_NAME: Record<string, string> = { pistol: "Pistol", dane: "Dane gun", pestle: "Thunder Pestle", flame: "Gen-Set Torch" };
import { Bubbles, ChatPanel, EmoteWheel } from "../ui/social";
import { CameraRig } from "../world/camera";
import { Crowd } from "../world/crowd";
import { Effects } from "../world/fx";
import { ensureScanLevels, loadOperators, setMaxAnisotropy, warmLook } from "../world/human";
import { cleanLook, ownedOnly, randomLook, wearProduct, type ExtraId, type HoodieDesign, type Look } from "../world/human/wardrobe";
import type { PoseId } from "../world/human/animator";
import { LobbyStage, type Framing } from "../world/lobbyStage";
import { setTextureAnisotropy } from "../world/tex";
import { chestOffer, openChest } from "./chest";
import { addProgress, ensureDaily, today } from "./progress";


import { badgeOf, countDay, liveRun, nextStreakReward, recordMatch, type AwardState } from "../rank/awards";
import { initKtx2 } from "../assets/ktx";
import { dashCp, dashXp } from "./runner/dash";
import { DashMode, type DashResult } from "../modes/dash";
import { FIGURINE_BY_ID, figurineLook, type FigurineDef } from "../shop/figurines";
import { addHistory, myCard, unreadDms } from "../social/profile";
import { divisionName, type ProfileView } from "../ui/profile";
import { DIVISIONS, rankOf, rankUp } from "../rank/ladder";
import { xpParts } from "../rank/xp";
import { catalog, games } from "../content/catalog";
import { getAppDue, linkPlay, showGetApp, tapToPlay } from "../ui/getapp";
import type { ModeDef } from "../content/modes";
import type { OpenWorld } from "../maps/open/build";
import { dailySeed, medalOf, MUTATOR_NAME, RUN_MUTATOR_NAME, runMutator, weeklyMutator } from "./weekly";
import { divisionIndex } from "../content/validate";
import { divisionStart } from "../rank/ladder";
import { WEAPON_RANK, type RunWeapon } from "../config";
import { saveGhost } from "./ghost";
import type { MatchSnap, WireEvent } from "../net/matchWire";
import type { FfaMode } from "../modes/ffa";

/** The matches' chunk (modes/v3.ts). */
type V3 = typeof import("../modes/v3");
import { AdvertiseSheet } from "../ui/advertise";
import { HowTo } from "../ui/howto";
import type { ModeHost, ModeResult } from "../modes/types";
import { Content } from "../content/load";


const ME = "me";
/** Bodies on screen at most: 20 (Red Light, Green Light's rooms), 21 in a Dead Streets run (you and 20 zombies). */
const MAX_PEOPLE = 21;
const RETURN_AFTER = 15;

type MyState = "playing" | "out" | "safe";
type View = "lobby" | "game";

const _size = new Vector2();

export class Game {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  // Far enough for the mountains behind a 300 m run (the fog ends the view first).
  private readonly camera = new PerspectiveCamera(65, 1, 0.1, 900);
  private readonly rig: CameraRig;
  private readonly crowd = new Crowd(MAX_PEOPLE);
  private readonly fx = new Effects();
  /** High only: bloom, grade, vignette. */
  private post: Post | null = null;
  /** Medium's grade pass; Low grades through the lights, the exposure and the veil. */
  private grade: Grade | null = null;
  private readonly gradeVeil = document.createElement("div");
  private veilCss = "";
  private readonly quality: QualityGovernor;
  private readonly loop: Loop;
  private readonly sound = new Sound();
  private readonly controls: Controls;
  private readonly hud = new Hud();
  private readonly screens = new Screens();
  /** v6: the COD-style network banner (offline, reconnecting, restored), over every screen. */
  private netStatus!: NetStatus;
  private readonly touch: HTMLDivElement;
  private readonly chat: ChatPanel;
  private readonly wheel: EmoteWheel;
  private readonly bubbles: Bubbles;
  private readonly stage: LobbyStage;
  private spec: TierSpec;
  private world: World | null = null;
  private view: View = "lobby";
  private chatOn = false;
  private actionsOn = false;
  private readonly shop: ShopClient | null;
  private shopBusy: string | null = null;
  private shopNote: string | null = null;

  // The match flow
  private readonly flow = new MatchFlow();

  // Lobby state
  // private playMode: PlayMode = "new";
  // private playError: string | null = null;



  private playMode: PlayMode = "new";
  /** Clean Ops: "Fill" toggle in the lobby (matched with randoms fills the empty squad slots). */
  private lobbyFill = true;
  private playError: string | null = null;


  private customizeTab = "hoodie";
  private emoteSel: EmoteId | null = null;
  private wheelSlot = -1;
  private settingsTab = "graphics";
  private friendsTab: "friends" | "recent" | "invite" = "friends";
  private storeTab: "boosts" | "cosmetics" | "figurines" = "boosts";
  /** v6 max (3.8): the figurine being tried on in the Store ("" none). */
  private tryFig = "";
  /** Settings, Account: "Reset to default" asked, waiting for the yes. */
  private confirmReset = false;
  private readonly friends: Friends;
  /** The lobby notification showing (its answers act on it). */
  private notice: Notice | null = null;
  private readonly rotator: Rotator;
  private moneyNow: number | null = null;
  private moneyAt = 0;
  private readonly uiRoot: HTMLElement;
  /** Auto graphics: the highest tier this phone held (lowered when it struggles at the lowest resolution). */
  private autoCap: Tier = 2;
  private mapCat: MapCategory = "ng-urban";
  /** What the current world was built from (rebuilt when light / dark mode changes mid-round). */
  private worldMs = 0;
  private tryOn: Look | null = null;
  private rank: string | null = null;
  private returnAt = 0;

  private meId = ME;
  private mode: "practice" | "online" = "practice";
  private my: MyState = "playing";
  private paused = false;
  private hostPaused = false;
  private settingsFrom: "lobby" | "pause" = "lobby";
  private readonly board: Scoreboard;
  private readonly quick: QuickChat;

  // Elimination and highlights (SPEC-V2 §2.6–2.9)

  // Online
  private readonly server: string | null;
  private net: NetClient | null = null;
  private room: RoomInfo | null = null;
  private onlineError: string | null = null;
  private seatId: string | null = null;
  private connecting = false;

  // Free For All (SPEC-V3 Phase 4): the mode behind the GameMode seam (modes/),
  // Naija World (built once per graphics tier, in slices while the menus are
  // up), a start that arrived before the world was ready, your party, the results.
  private gm: FfaMode | null = null;
  /** v6 max (3.1): Horde Dash, while it runs. */
  private dash: DashMode | null = null;
  /** The open world for Free For All: Naija World, or (v4) Naija Max, the big world; one at a time. */
  private naija: { tier: Tier; id: string; p: Promise<OpenWorld>; w: OpenWorld | null } | null = null;
  /** Spooky World (Dead Streets), built when a run is first asked for. */
  private spooky: { tier: Tier; p: Promise<OpenWorld>; w: OpenWorld | null } | null = null;
  /** The run on screen, as the server knows it (none: played offline, not counted). */
  private runTok: { id: string; seed: number } | null = null;
  private runWait: ((tok: { id: string; seed: number } | null) => void) | null = null;
  private runWeapon = "pistol";
  /** Today's best Daily Run times, as the server last said (the loading screen's top 3). */
  private dailyTop: number[] = [];
  /** The fastest runs on the board (no names), from the last result; Lagos Life's own top names (shown there only). */
  private runTop: number[] = [];
  private llTop: { name: string; score: number }[] = [];
  /** Billboard feeds being fetched for a match (map → the answer), and when. */
  private readonly adFeeds = new Map<string, { at: number; p: Promise<AdFeed | null> }>();
  private ffaWait: { start: StartInfo; log: WireEvent[]; snap?: MatchSnap } | null = null;
  private ffaRes: FfaResultView | null = null;
  /** v8 (A3): the Free For All practice or run last started, for the pause menu's Restart. */
  private lastFfa: { kind: "ffa" | "run"; def: ModeDef } | null = null;
  private party: { code: string; members: { id: string; name: string }[]; lead: string } | null = null;
  private hostObj: ModeHost | null = null;
  /** start() has run: until then a resize draws nothing (the boot cover is up). */
  private started = false;
  /** The matches' code, once loaded (loadV3). */
  private v3: V3 | null = null;
  private v3p: Promise<V3> | null = null;
  private readonly cards: HowTo;
  /** v7 (2.9): the advertiser portal inside the game (the web host). */
  private readonly adSheet: AdvertiseSheet;
  /** v8 (A8): the owner's billboards switch is on (the server's word, kept for an offline start). */
  private boardsOpen = false;

  // Lagos Life matches
  private vmatch: MatchView | null = null;
  private vStake = 0;
  private vSeats = 2;
  private vBusy = false;
  private vError: string | null = null;
  private vPlaying: string | null = null;
  private vRetries = 0;
  private vOutcome: string | null = null;

  constructor(
    private readonly host: Host,
    private readonly settings: Settings,
    canvas: HTMLCanvasElement,
    ui: HTMLElement,
  ) {
    this.uiRoot = ui;
    // The live kill switch's last word, for a phone that starts offline.
    try {
      setLiveOff(JSON.parse(host.load("modes-off") ?? "[]"));
    } catch {
      /* nothing saved */
    }
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" });
    // v6 max (3.4): compressed textures (the worlds' baked atlases) for what this GPU takes.
    initKtx2(this.renderer);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    // A frame's cost is every pass in it (shadows, the mirror, post), not just the last.
    this.renderer.info.autoReset = false;
    this.spec = tierSpec(settings.graphics, this.renderer.getContext());
    this.renderer.shadowMap.enabled = this.spec.shadows;
    this.renderer.shadowMap.type = this.spec.tier === 2 ? PCFSoftShadowMap : PCFShadowMap;
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    setMaxAnisotropy(aniso);
    setTextureAnisotropy(this.spec.tier === 2 ? Math.min(8, aniso) : 4);
    this.server = serverUrl(host.server);
    // The shop needs Lagos Life (to pay) and our server (to check and deliver).
    this.shop = host.shop && this.server ? new ShopClient(host as Host & { shop: NonNullable<Host["shop"]> }, this.server) : null;

    this.scene.add(this.crowd.group, this.fx.group);
    this.crowd.tier = this.spec.tier;
    this.crowd.setShadows(this.spec.shadows);
    this.rig = new CameraRig(this.camera);
    // This week's modes: the copy kept on the phone now, the server's when online.
    this.content = new Content(this.host);
    this.content.onChange = () => {
      if (this.screens.name === "play") this.showPlay();
    };
    void this.content.boot();
    this.stage = new LobbyStage(this.renderer, this.spec, canvas);
    this.stage.gradeLights(LOOKS.lobby);
    // The film look's vignette over the canvas (Low, and the lobby), under every other piece of UI.
    this.gradeVeil.className = "grade-veil";
    ui.prepend(this.gradeVeil);

    // v5: a new size clears the canvas. Applied at the top of the next frame, never after a frame's drawing,
    // or the browser shows the empty canvas for one frame: a blink.
    this.quality = new QualityGovernor((pr) => {
      if (!this.loop?.isRunning) {
        this.renderer.setPixelRatio(Math.min(pr, this.spec.maxPixelRatio));
        this.resize();
      } else this.pendingRatio = pr;
    });

    // ── UI ──
    this.touch = document.createElement("div");
    this.touch.className = "touch";
    const moveStick = stickEl();
    const lookStick = stickEl();
    const bubbleLayer = document.createElement("div");
    bubbleLayer.className = "bubble-layer";
    ui.append(this.touch, bubbleLayer, this.hud.root, moveStick, lookStick);
    this.controls = new Controls(this.touch, moveStick, lookStick);
    ui.append(this.controls.actions, this.controls.moveSide, this.controls.vitals, this.controls.gunpad);
    this.board = new Scoreboard(ui);
    this.quick = new QuickChat(ui);
    ui.append(this.screens.root, this.screens.toastNode);
    this.netStatus = new NetStatus(ui);
    this.bubbles = new Bubbles(bubbleLayer);
    this.chat = new ChatPanel(ui, this.controls.chatBtn);
    this.wheel = new EmoteWheel(ui);
    this.wheel.setLocked(DISABLED_EMOTES);
    this.cards = new HowTo(ui);
    this.adSheet = new AdvertiseSheet(ui, () => this.server);
    // v8 (A8): the owner's billboards switch, as the server last said (off until a server says it's on).
    this.boardsOpen = host.load("boards-on") === "1";
    this.cards.staked = !!host.matches;
    this.chat.onSend((text) => this.net?.send({ t: "chat", text }));
    this.friends = new Friends(
      this.settings,
      () => saveSettings(this.host, this.settings),
      (m) => {
        if (this.net?.state === "open") this.net.send(m as ClientMsg);
      },
    );
    this.friends.onChange(() => {
      this.showFriendCounts();
      if (this.screens.name === "friends") this.showFriends();
      else if (this.screens.name === "inbox") this.showInbox();
      else if (this.screens.name === "thread" && this.dmFid) this.showThread(this.dmFid, true);
    });
    this.friends.onNotice((n) => this.showNotice(n));
    // v6 max (3.11): a direct message: into its open thread, else a toast (the lobby counts it).
    this.friends.onDm((fid, name) => {
      if (this.screens.name === "thread" && this.dmFid === fid) this.showThread(fid);
      else if (!this.gm || this.paused) this.screens.toast(`${t("Message from")} ${name}`);
    });
    this.chat.canFriend = (seat, name) => (this.mode === "online" || !!this.room) && seat !== this.seatId && !this.settings.friends.some((f) => f.name === name);
    this.board.onPick = (seat, name) => this.chat.moderate(seat, name);
    this.rotator = new Rotator(ui, canvas, () => this.resize());
    // Over the lobby or a match, never over a menu it could hide or block.
    // Not over a link's one big button either (3.4): the first tap must play.
    this.rotator.canShow = () => !this.linkWait && (!this.screens.name || this.screens.name === "lobby");
    this.rotator.onTap = () => {
      this.settings.rotate = !this.settings.rotate;
      saveSettings(this.host, this.settings);
      this.applySettings();
    };
    this.chat.onAction((a) => {
      if (a.kind === "card") this.askCard({ id: a.seat }, a.name);
      else if (a.kind === "friend") this.friends.ask(a.seat);
      else if (a.kind === "block") this.net?.send({ t: "block", id: a.seat });
      else if (a.kind === "report") this.net?.send({ t: "report", id: a.seat, reason: a.reason });
      else this.chat.add({ from: "", name: "", text: this.chat.isMuted(a.seat) ? `Muted ${a.name}.` : `Unmuted ${a.name}.`, mine: false, system: true });
    });

    // this.wheel.onEmote((id) => this.sendEmote(id));
    // this.wheel.onLocked(() => this.hud.pushFeed("Owambe emote pack: in the Store", "info"));


    this.wheel.onEmote((id) => {
      if (!isEmoteLive(id)) {
        this.hud.pushFeed(`${t(EMOTE_BY_ID[id].label)}: ${t("disabled")}`, "info");
        return;
      }
      this.sendEmote(id);
    });
    this.wheel.onLocked(() => this.hud.pushFeed("Owambe emote pack: in the Store", "info"));


    this.controls.onWheel = (open, x, y) => {
      if (open) this.wheel.open(x, y);
      else this.wheel.release();
    };
    this.controls.onWheelMove = (x, y) => this.wheel.hover(x, y);
    // v8 (A16): a gamepad picked up: say so once (its name as the browser gives it).
    this.controls.onGamepad = (name) => this.screens.toast(`${t("Controller connected")}: ${name.replace(/\s*\(.*$/, "").slice(0, 40)}`);
    this.controls.onChat = () => this.chat.toggle();
    // Quick chat: online it's a chat line to the room; in practice a bubble over you.
    this.controls.onQuick = () => {
      // In Free For All: the squad ping wheel (§10.7).
      this.quick.setPings(!!this.gm, t);
      this.quick.toggle();
    };
    this.quick.onPing((k) => {
      const gm = this.gm;
      const spot = gm?.pingSpot(k);
      if (!gm || !spot) return;
      if (this.mode === "online" && this.net) this.net.send({ t: "sping", k, x: spot.x, z: spot.z });
      gm.showPing(this.meId, k, spot.x, spot.z);
    });
    this.quick.onSend((text) => {
      if (this.mode === "online" && this.net) this.net.send({ t: "chat", text });
    });
    this.controls.onScoreboard = (open) => this.board.show(open);
    this.controls.onMap = () => this.hud.map.expand(!this.hud.map.expanded);
    this.controls.onFeed = () => {
      this.settings.killFeed = !this.settings.killFeed;
      saveSettings(this.host, this.settings);
      this.hud.setFeedOn(this.settings.killFeed);
      this.screens.toast(this.settings.killFeed ? "Kill feed on" : "Kill feed off");
    };
    this.hud.boardBtn.addEventListener("click", () => this.board.show(!this.board.open));
    // Settings, straight from the game (practice pauses; online carries on).
    this.hud.settingsBtn.addEventListener("click", () => {
      this.pause();
      if (this.paused) this.action("settings-pause", document.body);
    });
    this.controls.onFirstPerson = () => this.toggleView();
    this.hud.viewBtn.addEventListener("click", () => this.toggleView());
    this.shop?.onChange(() => this.onOwnedChanged());
    this.onOwnedChanged();
    this.controls.onFirstInput(() => this.sound.unlock());
    const unlock = () => {
      this.sound.unlock();
      window.removeEventListener("pointerdown", unlock, true);
    };
    window.addEventListener("pointerdown", unlock, true);
    this.controls.onPauseKey = () => (this.paused ? this.resume() : this.pause());
    // The first time the mouse is taken, say how to get it back (SPEC-V3: discoverability).
    let toldLock = false;
    this.controls.onPointerLock = (locked) => {
      if (locked && !toldLock) {
        toldLock = true;
        this.screens.toast("The mouse turns the camera. Esc gives it back.");
      }
    };
    this.hud.pauseBtn.addEventListener("click", () => this.pause());
    this.screens.handle((act, node) => this.action(act, node));
    // v8 (A5): during play (no menu over it), a toast is top-centre text, like the kill feed: no box.
    this.screens.toastTo = (text) => {
      if (this.view !== "game" || !this.gm || !this.settings.killFeed || this.screens.root.classList.contains("visible")) return false;
      this.hud.pushFeed(text, "info");
      return true;
    };
    // v8 (A1): the end screen's sounds: the XP's tick per 50, the rank-up chime, the cards' flips and gold glint.
    this.screens.cue = (k) => (k === "tick" ? this.sound.xpTick() : k === "rankup" ? this.sound.rankChime() : k === "ui" ? this.sound.ui() : this.sound.cardFlip(k === "glint"));

    // ── Host lifecycle ──
    host.onPause(() => this.hostPause());
    host.onResume(() => this.hostResume());
    host.onBack(() => this.back());
    host.onIdentity(() => {
      if (this.screens.name === "lobby") this.screens.setPlayer(null, host);
    });
    host.matches?.onUpdate((m) => this.onMatchUpdate(m));
    window.addEventListener("online", () => this.screens.name === "lobby" && this.toLobby());
    window.addEventListener("offline", () => this.screens.name === "lobby" && this.toLobby());

    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 150));
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.loop.stop();
      this.sound.suspend();
      this.screens.fatal("Graphics paused", "Your phone needed its graphics memory back. Tap to carry on.");
    });

    this.applySettings();
    this.loop = new Loop(
      (dt) => this.update(dt),
      (dt) => this.render(dt),
    );
    this.resize();
  }

  /** Budgets, for testing (draw calls, triangles, memory, how long the map took to build). */
  get stats(): { worldMs: number; calls: number; triangles: number; geometries: number; textures: number; map: string } {
    const r = this.renderer.info;
    return { worldMs: Math.round(this.worldMs), calls: r.render.calls, triangles: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, map: this.world?.info.id ?? "" };
  }

  start(): void {
    this.started = true;
    // The scanned people's finer detail, if this tier draws it, after the lobby is up.
    ensureScanLevels(this.spec.tier);
    if (this.host.blocked) {
      this.screens.blocked(this.host.blocked);
      this.renderOnce();
      return;
    }
    this.toLobby();
    this.loop.start();
    this.fromLink();
    // §6.5: a portrait phone is offered the turn as the game starts (after a link's button is tapped).
    this.rotator.prompt();
    void this.shop?.boot();
    const idle = (window as unknown as { requestIdleCallback?: (fn: () => void, o?: object) => void }).requestIdleCallback;
    const later = (fn: () => void, t: number) => (idle ? idle(fn, { timeout: t }) : setTimeout(fn, t));
    // Get the (silent) audio engine ready while the lobby is idle, and paint a few CPU outfits ahead so the first
    // match starts without a stall.
    later(() => this.sound.prepare(), 2500);
    // The matches' code (its own chunk): fetched while the lobby is idle, so a match starts without waiting.
    later(() => void this.loadV3().catch(() => undefined), 1500);
    later(() => {
      const rng = new Rng(1234);
      for (let i = 0; i < 6; i++) warmLook(randomLook(rng), this.spec.tier);
    }, 4000);
    this.host.matches
      ?.current()
      .then((m) => m && this.onMatchUpdate(m))
      .catch(() => {});
    this.refreshRank();
    this.pollCounts();
  }

  // ── Lobby ─────────────────────────────────────────────────────────────────

  private toLobby(): void {
    this.leaveOnline();
    this.endRound();
    this.flow.reset("lobby");
    this.paused = false;
    this.sound.hush(false);
    this.tryOn = null;
    this.returnAt = 0;
    this.view = "lobby";
    this.loop.setFpsCap(this.spec.tier === 2 ? 60 : 30);
    this.controls.enabled = false;
    this.setActions(false);
    this.touch.classList.remove("live");
    this.hud.show(false);
    this.hud.clearVerdict();
    this.stage.setMode("lobby");
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    this.stage.setFraming("center");
    this.stage.interactive = true;
    this.chat.setAvailable(false);
    this.showLobby();
    if (!this.loop.isRunning && !this.hostPaused) this.loop.start();
  }

  /** Ask the host for the player's money, at most every 30 s (a lobby can redraw often); the slot updates when it answers. */
  // private refreshMoney(): void {
  //   if (Date.now() - this.moneyAt < 30_000) return;
  //   this.moneyAt = Date.now();
  //   void this.host.money().then((n) => {
  //     this.moneyNow = n;
  //     if (this.screens.name === "lobby") this.screens.setMoney(n);
  //   });
  // }




  private refreshMoney(): void {
    // Re-fetch at most every 10 s. On success we push the number into the
    // lobby's [data-money] chip; on failure we leave it showing the placeholder.
    if (Date.now() - this.moneyAt < 10_000) return;
    this.moneyAt = Date.now();
    void this.host.money()
      .then((n) => {
        this.moneyNow = n;
        if (this.screens.name === "lobby") this.screens.setMoney(n);
      })
      .catch(() => {
        // Lagos Life isn't answering right now: keep whatever we last had.
        if (this.screens.name === "lobby") this.screens.setMoney(this.moneyNow);
      });
  }





  // private showLobby(): void {
  //   this.screens.avatarPick = this.settings.avatar;
  //   this.refreshMoney();
  //   // The lobby's track (v4 rework: a downloaded CC0 track, streamed).
  //   this.sound.score.play("lobby");
  //   // The announcer's recorded lines (v6 2.12), fetched once, a beat after the lobby shows.
  //   this.sound.voice.prefetch();
  //   const daily = ensureDaily(this.settings.daily);
  //   this.stage.setDummy(false);
  //   this.screens.lobby({
  //     advertise: this.boardsOpen,
  //     money: this.moneyNow,
  //     host: this.host,
  //     settings: this.settings,
  //     online: this.onlineAvailability(),
  //     shop: !!this.shop,
  //     rank: rankOf(this.rankXp),
  //     rankSaved: this.settings.rankKnown,
  //     board: this.rank,
  //     friends: { ...this.friendCounts(), recent: this.settings.recent.map((r) => r.name) },
  //     daily: daily.map((def, i) => ({ def, progress: this.settings.daily.progress[i] ?? 0 })),
  //     mode: this.playMode,
  //     badge: this.settings.badge && !!this.shop?.owned.has("badge_gold"),
  //     awards: { wear: badgeOf(this.settings.awards), fresh: this.settings.awards.fresh.length },
  //     dms: unreadDms(this.settings.dms),
  //     ...this.lobbyA(),
  //   });
  //   this.stage.setFraming("center");
  // }





private showLobby(): void {
    this.screens.avatarPick = this.settings.avatar;
    this.refreshMoney();
    this.sound.score.play("lobby");
    this.sound.voice.prefetch();
    const daily = ensureDaily(this.settings.daily);
    this.stage.setDummy(false);
    // Clean Ops: you in the middle, party on plinths either side.
    this.stage.setMode("lineup");
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    this.stage.setSquad(this.squadForLineup());
    this.screens.lobby({
      advertise: this.boardsOpen,
      money: this.moneyNow,
      host: this.host,
      settings: this.settings,
      online: this.onlineAvailability(),
      shop: !!this.shop,
      rank: rankOf(this.rankXp),
      rankSaved: this.settings.rankKnown,
      board: this.rank,
      friends: { ...this.friendCounts(), recent: this.settings.recent.map((r) => r.name) },
      daily: daily.map((def, i) => ({ def, progress: this.settings.daily.progress[i] ?? 0 })),
      mode: this.playMode,
      badge: this.settings.badge && !!this.shop?.owned.has("badge_gold"),
      awards: { wear: badgeOf(this.settings.awards), fresh: this.settings.awards.fresh.length },
      dms: unreadDms(this.settings.dms),
      ffa: !familyOn("ffa") ? "Dead Streets" : (this.ffaPick()?.name.en ?? "Free For All"),
      ...this.lobbyA(),
    });
    this.stage.setFraming("center");
  }

  /** The 3D people beside you on plinths (party members, not you). */
  private squadForLineup(): { id: string; name: string; look: Look }[] {
    const me = this.seatId ?? this.net?.id ?? "";
    return (this.party?.members ?? [])
      .filter((m) => m.id !== me)
      .slice(0, 3)
      .map((m, i) => ({ id: m.id, name: m.name, look: randomLook(new Rng(m.id.length * 7 + i)) }));
  }





  /** v4 Lobby A's parts: the next drop (also full-bleed behind you), this week's rotation, your squad, your loadout. */
  // private lobbyA(): Pick<LobbyState, "drop" | "rotation" | "squad" | "loadout"> {
  //   const drop = nextDrop();
  //   this.stage.setBackdrop(drop.url);
  //   this.stage.setOperator(KITS[this.myLook().hoodie % KITS.length]);
  //   if (!this.tryFig) this.stage.setFigurine(this.wornFig());
  //   const pick = this.ffaPick();
  //   const rotation = (familyOn("ffa") ? this.content.manifest.rotation : [])
  //     .filter(modeOn)
  //     .map((id) => this.content.manifest.modes.find((d) => d.id === id))
  //     .filter((d): d is NonNullable<typeof d> => !!d)
  //     .map((d) => ({ name: d.name.en, url: artForMap(d.map).url, on: d.id === pick?.id }));
  //   const me = this.seatId ?? this.net?.id ?? "";
  //   const squad = this.party ? this.party.members.map((m) => ({ name: m.name, me: m.id === me })) : [{ name: this.host.player.name || "You", me: true }];
  //   const kit = KITS[this.myLook().hoodie % KITS.length];
  //    return { drop, rotation, squad, loadout: { kit: kit.id[0].toUpperCase() + kit.id.slice(1), armour: 0, dead: !familyOn("survival") ? "" : RUN_WEAPON_NAME[this.settings.runWeapon] ?? "Pistol" } };
  // }




private lobbyA(): Pick<LobbyState, "drop" | "rotation" | "squad" | "loadout" | "modes" | "selectedMode" | "fill" | "career" | "friendsList"> {
    // const drop = nextDrop();
    // this.stage.setBackdrop(drop.url);
    // this.stage.setOperator(KITS[this.myLook().hoodie % KITS.length]);
    // if (!this.tryFig) this.stage.setFigurine(this.wornFig());




const drop = nextDrop();
    // Clean Ops lobby: the biome-harbour hero art behind the 3D lineup.
    const LOBBY_BACKDROP = "concepts/img/biome-harbour.webp";
    this.stage.setBackdrop(LOBBY_BACKDROP);
    this.stage.setOperator(KITS[this.myLook().hoodie % KITS.length]);
    if (!this.tryFig) this.stage.setFigurine(this.wornFig());





  // Rotation (unchanged).
    const pick = this.ffaPick();
    const rotation = (familyOn("ffa") ? this.content.manifest.rotation : [])
      .filter(modeOn)
      .map((id) => this.content.manifest.modes.find((d) => d.id === id))
      .filter((d): d is NonNullable<typeof d> => !!d)
      .map((d) => ({ name: d.name.en, url: artForMap(d.map).url, on: d.id === pick?.id }));

    // Squad: you plus party (up to 4 total, rest empty).
    const me = this.seatId ?? this.net?.id ?? "";
    const squad: { name: string; me: boolean; ready?: boolean; empty?: boolean }[] = [
      { name: this.host.player.name || "You", me: true, ready: true },
      ...(this.party?.members ?? [])
        .filter((m) => m.id !== me)
        .slice(0, 3)
        .map((m) => ({ name: m.name, me: false, ready: true })),
    ];
    while (squad.length < 4) squad.push({ name: "", me: false, ready: false, empty: true });

    // Loadout line.
    const kit = KITS[this.myLook().hoodie % KITS.length];
    const loadout = { kit: kit.id[0].toUpperCase() + kit.id.slice(1), armour: 0, dead: !familyOn("survival") ? "" : RUN_WEAPON_NAME[this.settings.runWeapon] ?? "Pistol" };

    // Mode families for Clean Ops: Free For All · Survival · Horde Dash.
    const ffaDef = pick;
    const ffaMapId = ffaDef?.map ?? "naija-world";
    const modes = [
      {
        tab: "Free For All",
        name: ffaDef?.name.en ?? "Free For All",
        line: ffaDef?.blurb.en ?? "The big world, matched with 12 players",
        img: artForMap(ffaMapId)?.url ?? "",
        goal: ffaDef?.modules.zone?.clock === true ? "Last team standing" : "Loot · fight · survive",
        map: ffaMapId.startsWith("max-world") ? "Meridian Max" : "Meridian City",
      },
      {
        tab: "Survival",
        name: "Dead Streets",
        line: "Cross the dead city to the Mast",
        img: artForMap("spooky-world")?.url ?? "",
        goal: "Survive the night",
        map: "Spooky World",
      },
      {
        tab: "Dash",
        name: "Horde Dash",
        line: "Run the street, ahead of the horde",
        img: artForMap("spooky-world")?.url ?? "",
        goal: this.settings.dash.score ? `Best ${this.settings.dash.score}` : "Endless",
        map: "The Dash",
      },
    ];
    const selectedMode = this.settings.game === "survival" ? 1 : this.settings.game === "runner" ? 2 : 0;

    // Career line.
    const played = this.settings.played || 0;
    const wins = this.settings.wins || 0;
    const kills = this.settings.history.reduce((a, h) => a + (h.kills || 0), 0);
    const career: [string, string][] = [
      [String(played), "Matches"],
      [String(wins), "Wins"],
      [played ? `${Math.round((wins / played) * 100)}%` : "—", "Win rate"],
      [String(kills), "Kills"],
      [String(liveRun(this.settings.awards)), "Days"],
    ];


  return {
      drop: { name: drop.name, line: drop.line, img: drop.url },
      rotation,
      squad,
      loadout,
      modes,
      selectedMode,
      fill: this.lobbyFill,
      career,
      friendsList: this.lobbyFriendsList(),
    };
  }

  /**
   * The Clean Ops friends panel: party members first ("in your party"),
   * then your friends list with their state, then recent players you could
   * add. De-duped by display name; capped at 10 rows.
   */
  private lobbyFriendsList(): NonNullable<LobbyState["friendsList"]> {
    const me = this.seatId ?? this.net?.id ?? "";
    const out: NonNullable<LobbyState["friendsList"]> = [];
    const seen = new Set<string>();

    // 1. Party members (people you already invited).
    for (const m of this.party?.members ?? []) {
      if (m.id === me || seen.has(m.name)) continue;
      out.push({ name: m.name, state: "on", kind: "party", canInvite: false });
      seen.add(m.name);
    }

    // 2. Friends list.
    for (const f of this.friends.list) {
      if (seen.has(f.name)) continue;
      const st = this.friends.stateOf(f.fid);
      out.push({
        name: f.name,
        state: st === "off" ? "off" : st === "playing" ? "busy" : "on",
        kind: "friend",
        canInvite: st !== "off" && this.room?.kind === "private",
      });
      seen.add(f.name);
    }

    // 3. Recent players (previously played with).
    for (const r of this.settings.recent) {
      if (out.length >= 10) break;
      if (seen.has(r.name)) continue;
      out.push({ name: r.name, state: "on", kind: "recent", canInvite: !!r.seat });
      seen.add(r.name);
    }

    return out;
  }


  /** Back to the lobby screen without leaving the stage (closing a panel). */
  private closePanel(): void {
    this.tryOn = null;
    this.tryFig = "";
    this.stage.setFigurine(this.wornFig());
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    this.showLobby();
  }

  private frame(f: Framing): void {
    this.stage.setFraming(f);
  }

  /** The modes this game offers (SPEC-V3 §1.3): built in, or a newer verified manifest. */
  private readonly content: Content;

  /** Your rank's XP: the server's total once known, else this phone's own count (a guest). */
  private get rankXp(): number {
    return this.settings.rankKnown ? this.settings.rankXp : this.settings.deviceXp;
  }

  /** This session proved who it is to the server (a rank profile), so a guest's count mustn't grow. */
  private ranked = false;
  /** A round's XP that arrived before the results were made (rare; the results pick it up). */
  private pendingGain: number | null = null;

  /** Tell the server who we are, for a rank profile (SPEC-V3 §1.4). Guests send nothing. */
  private sendIdentity(): void {
    const net = this.net;
    this.host
      .rankIdentity()
      .then((id) => {
        this.ranked = !!id;
        if (id && net === this.net) net?.send({ t: "id", k: id.k, tok: id.tok });
      })
      .catch(() => {});
  }

  private onRank(m: Extract<ServerMsg, { t: "rank" }>): void {
    const before = this.rankXp;
    if (m.xp !== undefined) {
      this.settings.rankXp = m.xp;
      this.settings.rankKnown = true;
      // Lagos Life's board keeps each player's highest number: total XP only ever grows.
      if (this.host.kind === "lagoslife") this.host.submitScore(m.xp);
    } else if (m.off && m.gain && !this.ranked) {
      this.settings.deviceXp += m.gain;
    }
    if (m.gain === undefined) {
      saveSettings(this.host, this.settings);
      if (this.screens.name === "lobby") this.showLobby();
      return;
    }
    saveSettings(this.host, this.settings);
    const up = rankUp(before, this.rankXp);
    if (up) {
      // The unlock ceremony (§10.15): the new rank, and the modes it opens.
      const had = new Set(catalog(this.content.manifest, { xp: before }).filter((e) => e.state === "play").map((e) => e.def.id));
      const opened = catalog(this.content.manifest, { xp: this.rankXp }).filter((e) => e.state === "play" && !had.has(e.def.id));
      this.screens.ceremony(up.name, opened.map((e) => ({ name: e.def.name.en, blurb: e.def.blurb.en })));
      this.sound.win();
    }
    const f = this.ffaRes;
    if (f && f.online && f.xp === null) {
      f.xp = m.gain;
      f.rank = rankOf(this.rankXp);
      f.rankUp = !!up;
      f.xpNote = m.off && this.ranked ? "Not saved: couldn't confirm who you are. Reopen the game to rank." : m.off ? "Counted on this device only" : null;
      this.screens.updateFfaRank(f);
      return;
    }
    this.pendingGain = m.gain;
  }

  private refreshRank(): void {
    if (!this.host.can.leaderboard) return;
    this.host
      .leaderboard()
      .then((b) => {
        this.rank = b?.me?.label ?? null;
        if (this.host.kind === "lagoslife") this.llTop = (b?.top ?? []).slice(0, 3).map((r) => ({ name: r.name, score: r.score }));
        if (this.screens.name === "lobby") this.showLobby();
      })
      .catch(() => {});
  }

  /** The friends panel's counts: a light connection to the server while in the lobby. */
  private pollCounts(): void {
    if (this.onlineAvailability() !== "ready") return;
    const net = this.ensureNet();
    net?.connect().catch(() => {});
    // At most once a session: this week's modes (signed; kept on the phone).
    if (!this.contentAsked) {
      this.contentAsked = true;
      void this.content.refresh(this.server);
    }
  }
  private contentAsked = false;

  /** v6: a guard against a second ad over the first; the purchase itself (after the ad). */
  private adShowing = false;

  private buyBoost(id: BoostId): void {
    const b = BOOST_BY_ID[id];
    if (!b || this.settings.cp < b.cp) return;
    this.settings.cp -= b.cp;
    this.settings.boosts[b.id] = Math.min(999, (this.settings.boosts[b.id] ?? 0) + BOOST_ROUNDS);
    // Bought with a slot free: switched on for the next round.
    if (!this.settings.boostsOn.includes(b.id) && this.settings.boostsOn.length < BOOST_SLOTS) this.settings.boostsOn.push(b.id);
    saveSettings(this.host, this.settings);
    this.sendPrefs();
    this.haptic("success");
    this.screens.toast(t(`${b.name}: ${BOOST_ROUNDS} rounds`));
    this.showStore();
  }

  private setAvatar(pick: string): void {
    this.settings.avatar = pick;
    this.settings.avatarSet = pick !== "";
    saveSettings(this.host, this.settings);
    this.screens.avatarPick = pick;
    this.closePanel();
  }

  /** The sheet's file input: a picture from the phone, shrunk and kept here. */
  private watchAvatarFile(): void {
    const input = document.querySelector<HTMLInputElement>("[data-avatar-file]");
    input?.addEventListener("change", () => {
      const f = input.files?.[0];
      if (!f) return;
      void shrinkPicture(f).then((u) => u && this.setAvatar(u));
    });
  }

  private showCustomize(): void {
    this.frame("left-panel");
    this.screens.customize(this.tryOn ?? this.settings.look, this.customizeTab, this.owned(), !!this.shop, rankOf(this.rankXp).k);
  }

  private showEmotes(): void {
    this.frame("left-panel");
    this.screens.emotes(this.emoteSel, this.owned(), this.settings.wheel, this.wheelSlot, !!this.shop);
  }

  // ── v6 max (3.11): the profile, the public card, messages ──

  /** The friend whose thread is open; the card we're waiting for. */
  private dmFid = "";
  private cardWant: { id?: string; fid?: string; name: string } | null = null;

  /** Tell the server my public card (and whether I take messages): on connect, after a match, on a change. */
  private sendCard(): void {
    if (this.net?.state !== "open") return;
    this.net.send({ t: "card", c: myCard(this.settings, rankOf(this.rankXp).k), dms: this.settings.dmsOn });
  }

  /** Ask for a player's card (a seat or a recent player, or a friend). */
  private askCard(who: { id?: string; fid?: string }, name: string): void {
    if (this.net?.state !== "open") return void this.screens.toast(t("Profiles need the game server."));
    this.cardWant = { ...who, name };
    this.net.send({ t: "cardq", ...who });
  }

  private profileView(): ProfileView {
    const rk = rankOf(this.rankXp);
    return {
      name: this.host.player.name || t("You"),
      rank: { name: rk.name, into: rk.into, need: rk.need, top: rk.top, saved: this.settings.rankKnown },
      awards: this.settings.awards,
      history: this.settings.history,
      cp: this.settings.cp,
      honour: this.settings.honour,
      honourTitle: honourTitle(this.settings.honour),
      form: this.settings.form,
      streak: this.settings.streak,
      runBest: this.settings.runBest,
      inbox: this.inboxRows(),
      dmsOn: this.settings.dmsOn,
      cardPublic: this.settings.cardPublic,
      online: this.net?.state === "open",
    };
  }

  /** Friends with a thread first (newest), then the rest of the list. */
  private inboxRows(): ProfileView["inbox"] {
    const dms = this.settings.dms;
    const last = (fid: string) => dms[fid]?.lines[dms[fid].lines.length - 1];
    return this.friends.list
      .map((f) => ({ fid: f.fid, name: f.name, on: this.friends.stateOf(f.fid) !== "off", unread: dms[f.fid]?.unread ?? 0, last: last(f.fid)?.text ?? "", at: last(f.fid)?.at ?? 0 }))
      .sort((a, b) => b.at - a.at)
      .map(({ at: _at, ...r }) => r);
  }

  private showProfile(): void {
    this.dmFid = "";
    this.frame("left-panel");
    this.screens.profile(this.profileView());
  }

  private showInbox(): void {
    this.dmFid = "";
    this.frame("left-panel");
    if (this.onlineAvailability() === "ready") this.ensureNet()?.connect().catch(() => {});
    this.screens.inbox(this.profileView());
  }

  /** A thread; `keep`: re-drawn for an update (the box keeps what's typed). */
  private showThread(fid: string, keep = false): void {
    const f = this.friends.list.find((x) => x.fid === fid);
    if (!f) return this.showInbox();
    const typed = keep ? (document.querySelector<HTMLInputElement>("[data-dm-input]")?.value ?? "") : "";
    this.dmFid = fid;
    this.frame("left-panel");
    this.screens.thread(fid, f.name, this.settings.dms[fid], this.friends.stateOf(fid) !== "off");
    this.friends.readDm(fid);
    const box = document.querySelector<HTMLInputElement>("[data-dm-input]");
    if (box && typed) box.value = typed;
  }

  /** v6 max (3.10): the Awards sheet; what was new is seen now (the lobby's dot goes). */
  private showAwards(): void {
    this.frame("left-panel");
    this.screens.awards(this.settings.awards);
    if (this.settings.awards.fresh.length) {
      this.settings.awards.fresh = [];
      saveSettings(this.host, this.settings);
    }
  }

  private showLoadout(): void {
    this.frame("left-panel");
    this.screens.loadout(this.settings);
  }

  private showStore(): void {
    this.frame("left-panel");
    const s = this.settings;
    this.screens.store({ tab: this.storeTab, owned: this.owned(), badge: s.badge, busy: this.shopBusy, note: this.shopNote, canBuy: !!this.shop, cp: s.cp, boosts: s.boosts, boostsOn: s.boostsOn, figs: { owned: s.figs, worn: s.fig, trying: this.tryFig } });
  }

  private showFriends(): void {
    this.frame("right-panel");
    if (this.onlineAvailability() === "ready") this.ensureNet()?.connect().catch(() => {});
    const names = new Set(this.settings.friends.map((f) => f.name));
    this.screens.friends({
      online: this.onlineAvailability(),
      tab: this.friendsTab,
      code: this.room?.kind === "private" ? this.room.code : null,
      counts: this.friends.counts(),
      friends: this.friends.list.map((f) => ({ name: f.name, state: this.friends.stateOf(f.fid) })),
      requests: this.friends.requests,
      invites: this.friends.invites,
      recent: this.settings.recent.map((r) => ({ ...r, friend: names.has(r.name) })),
    });
  }

  /** Friends online / in a match, for the lobby (null while we can't know). */
  private friendCounts(): { online: number | null; inMatch: number | null } {
    return this.net?.state === "open" ? this.friends.counts() : { online: null, inMatch: null };
  }

  private showFriendCounts(): void {
    const c = this.friendCounts();
    this.screens.setFriendCounts(c.online, c.inMatch);
  }

  /** An invite or a friend request (notifications on): over the lobby only, never mid-round. */
  private showNotice(n: Notice): void {
    if (this.gm || this.view !== "lobby") return;
    this.notice = n;
    this.sound.ui();
    if (n.kind === "invite") this.screens.notice(t(`${n.inv.name} invites you to a room`), "ninv-join", "ninv-no");
    else this.screens.notice(t(`${n.req.name} wants to be friends`), "nreq-yes", "nreq-no");
  }

  /** Join a room by its code (the code box, or an invite). */
  private joinCode(code: string): void {
    this.onlineError = null;
    this.online((net) => {
      net.send({ t: "join", code });
      this.showWaiting("Joining…");
    });
  }

  /** Boosts switched on that have a round left (at most BOOST_SLOTS). */
  private boostsReady(): BoostId[] {
    return this.settings.boostsOn.filter((b) => (this.settings.boosts[b] ?? 0) > 0).slice(0, BOOST_SLOTS);
  }

  /** What the server acts on: boosts for free rooms, data saver, friend requests. */
  private sendPrefs(): void {
    if (!this.net || this.net.state !== "open") return;
    this.net.send({ t: "prefs", bo: boostsToWire(this.boostsReady()), ds: this.settings.dataSaver, fr: this.settings.friendReqs });
  }

  /** The live kill switch: remember what's off (a phone offline keeps the last word) and redraw a menu that's open. */
  private applyModesOff(off: readonly string[]): void {
    setLiveOff(off.filter((x) => x !== "billboards"));
    this.host.save("modes-off", JSON.stringify(off.filter((x) => x !== "billboards")));
    // v8 (A8): "billboards" in the list is the owner's switch, off.
    this.boardsOpen = !off.includes("billboards");
    this.host.save("boards-on", this.boardsOpen ? "1" : "0");
    if (!this.boardsOpen && this.adSheet.open) this.adSheet.close();
    if (this.screens.name === "play") this.showPlay();
    else if (this.screens.name === "lobby") this.showLobby();
  }

  private showPlay(): void {
    this.frame("full");
    // v6 max (3.1): Horde Dash beside the families of modes (played alone, on the phone: always on).
    const list = [...games(this.content.manifest, { xp: this.rankXp }), { id: "runner" as const, name: "Horde Dash", state: "play" as const, sub: "" }];
    // A game switched off in code (FEATURES) can't stay picked: the first one left takes over.
    if (!list.some((g) => g.id === this.settings.game) && list[0]) this.settings.game = list[0].id;
    if (this.settings.game === "runner") {
      const d = this.settings.dash;
      this.screens.playDash({ games: list, error: this.playError, best: d.score ?? 0 });
      return;
    }
    if (this.settings.game === "survival") {
      const k = rankOf(this.rankXp).k;
      const st = this.settings;
      const mu = runMutator(Date.now());
      this.screens.playRun({
        games: list,
        best: st.runBest,
        error: this.playError,
        weapon: st.runWeapon,
        perks: st.runPerks,
        charms: st.runCharms,
        mods: st.runMods,
        daily: st.runDaily,
        open: { dane: k >= divisionIndex(WEAPON_RANK.dane), pestle: k >= divisionIndex(WEAPON_RANK.pestle), flame: k >= divisionIndex(WEAPON_RANK.flame), perk2: k >= divisionIndex("legendary-1") },
        mutator: mu ? RUN_MUTATOR_NAME[mu] : "",
      });
      return;
    }
    {
      const net = this.net;
      this.screens.playFfa({
        mode: this.playMode,
        online: this.onlineAvailability(),
        // lagosLife: !!this.host.matches && modeOn("flag-duel"),
        lagosLife: true,
        error: this.playError,
        connecting: this.connecting,
        games: list,
        modes: catalog(this.content.manifest, { xp: this.rankXp }).filter((e) => e.def.family === "ffa"),
        rotation: this.content.manifest.rotation ?? [],
        pick: this.settings.ffaMode,
        party: this.party && net ? { ...this.party, me: this.seatId ?? net.id } : null,
        ranked: this.settings.ranked,
        rankedOpen: rankOf(this.rankXp).k >= DIVISIONS,
        mutator: ((mu) => (mu ? MUTATOR_NAME[mu] : ""))(weeklyMutator(Date.now())),
      });
    }
  }

  private showSettings(): void {
    this.frame("full");
    this.screens.settings(this.settings, this.settingsTab, this.settingsFrom, this.tierNote(), this.confirmReset, this.host.kind !== "lagoslife");
    this.screens.setPlayer(null, this.host);
  }

  private tierNote(): string {
    const s = this.spec;
    return this.settings.graphics === "auto" ? `Auto chose ${s.name} for this device` : `${s.name}`;
  }

  /** Put the chosen look on and tell everyone. */
  private setLook(next: Look, preview = false): void {
    const clean = cleanLook(next);
    if (preview) {
      this.tryOn = clean;
      this.stage.setLook(clean, this.settings.lobbyPose);
      return;
    }
    this.tryOn = null;
    this.settings.look = clean;
    saveSettings(this.host, this.settings);
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    this.sendLook();
  }

  private owned(): ReadonlySet<string> {
    return this.shop?.owned ?? new Set<string>();
  }

  // ── Flow ──────────────────────────────────────────────────────────────────

  /** Stop whatever round is running and put the world back to idle. */
  private endRound(): void {
    this.endFfa();
    this.endDash();
    this.loop.timeScale = 1;
    this.loop.setStepping(false);
    this.sound.stopSong();
    this.fx.clear();
    this.bubbles.clear();
    this.wheel.close();
    this.rig.firstPerson = false;
    this.crowd.hideMyHead = false;
    this.hud.setFirstPerson(false);
    this.rig.clearZoom();
    this.sound.stopTension();
  }

  // ── Walkout, countdown, tutorial (SPEC-V2 §1.3, §1.5) ────────────────────

  /** Particle sizes follow the drawing buffer and the lens. */
  private sizeParticles(): void {
    const h = this.renderer.getDrawingBufferSize(_size).y || window.innerHeight;
    this.world?.setScale(h, this.camera.fov);
  }

  private setActions(on: boolean): void {
    this.actionsOn = on;
    this.controls.showActions(on);
  }

  private toggleView(): void {
    if (!this.gm || this.my !== "playing") return;
    const on = !this.rig.firstPerson;
    this.rig.firstPerson = on;
    this.crowd.hideMyHead = on;
    this.hud.setFirstPerson(on);
    this.haptic("select");
  }

  // ── Fixed step ────────────────────────────────────────────────────────────

  private update(dt: number): void {
    if (this.dash) {
      this.dash.update(dt);
      return;
    }
    if (this.gm) {
      if (!(this.paused && this.mode === "practice")) this.gm.update(dt);
      return;
    }
  }

  // ── Online ────────────────────────────────────────────────────────────────

  private onlineAvailability(): OnlineAvailability {
    if (!this.server) return "unavailable";
    if (navigator.onLine === false) return "offline";
    return "ready";
  }

  /** The connection, made if needed. */
  private ensureNet(): NetClient | null {
    if (!this.server) return null;
    if (!this.net) {
      const net = new NetClient(this.server, this.host.player.name, directoryUrl());
      net.on((m) => this.onServer(m));
      net.onState((s) => this.onNetState(s));
      this.net = net;
    }
    return this.net;
  }

  /** Connect, then run `then` (or show the error on the play screen). */
  // private online(then: (net: NetClient) => void): void {
  //   const net = this.ensureNet();
  //   if (!net) return;


  /** Connect, then run `then` (or show the error on the play screen). */
  private online(then: (net: NetClient) => void): void {
    const net = this.ensureNet();
    if (!net) {
      // No server URL configured at all: the only online modes that can run are none.
      this.playError = "Online play isn't set up in this build. Use Practice, or install with a game server.";
      if (this.screens.name === "play") this.showPlay();
      else this.showPlay();
      return;
    }


    this.playError = null;
    this.connecting = net.state !== "open";
    if (this.screens.name === "play") this.showPlay();
    net
      .connect()
      .then(() => {
        this.connecting = false;
        then(net);
      })
      .catch(() => {
        this.connecting = false;
        this.playError = "Can't reach the game server. Check your connection and try again.";
        if (this.screens.name === "play") this.showPlay();
        else this.showPlay();
      });
  }

  // ── Lagos Life matches ────────────────────────────────────────────────────

  private showMatchMenu(): void {
    this.frame("full");
    this.screens.matchMenu(this.vStake, this.vSeats, this.vError, this.vBusy);
  }

  /** create / quick / join through the world. Stakes go on the world's own sheet. */
  private async matchCall(run: () => Promise<MatchView>): Promise<void> {
    if (this.vBusy) return;
    this.vBusy = true;
    this.vError = null;
    this.showMatchMenu();
    try {
      const m = await run();
      this.vBusy = false;
      this.onMatchUpdate(m);
    } catch (e) {
      this.vBusy = false;
      const code = errorCode(e);
      this.vError =
        code === "cancelled"
          ? "No wahala. Nothing was staked."
          : code === "error" || code === "not_available"
            ? "Lagos Life matches aren't open for this game yet. Try a friendly match for now."
            : errorText(e);
      if (this.screens.name === "vmenu") this.showMatchMenu();
    }
  }

  private onMatchUpdate(m: MatchView): void {
    const fresh = !this.vmatch || this.vmatch.id !== m.id;
    this.vmatch = m;
    switch (m.status) {
      case "open":
        if (fresh || ["vmenu", "vwait", "play", "lobby"].includes(this.screens.name)) this.screens.matchWaiting(m, null);
        break;
      case "playing":
        void this.playMatch(m);
        break;
      case "done":
        this.setOutcome(this.matchOutcomeText(m));
        break;
      case "cancelled":
      case "void":
        this.vPlaying = null;
        this.vError = "That match was called off. Every stake went back.";
        if (this.screens.name === "vwait" || this.screens.name === "room") this.showMatchMenu();
        else this.setOutcome(this.vError);
        break;
    }
  }

  /** The match is full: ask OUR server to referee it, proving who we are with a session. */
  private async playMatch(m: MatchView, attempt = 0): Promise<void> {
    if (this.vPlaying === m.id && attempt === 0) return;
    this.vPlaying = m.id;
    const net = this.ensureNet();
    if (!net || !this.host.matches) {
      this.screens.fatal("Can't start the match", "This build has no game server. Every stake goes back automatically if the match isn't played.");
      return;
    }
    this.vOutcome = null;
    if (!this.gm) this.showWaiting("Starting the match…");
    try {
      await net.connect();
      const session = await this.host.matches.session();
      net.send({ t: "vmatch", id: m.id, session });
    } catch {
      if (attempt < 3) setTimeout(() => void this.playMatch(m, attempt + 1), 1500);
      else this.screens.fatal("Can't reach the game server", "Check your connection. If the match isn't played, every stake goes back automatically.");
    }
  }

  private setOutcome(text: string): void {
    this.vOutcome = text;
    if (this.ffaRes) this.ffaRes.matchNote = text;
    this.screens.matchOutcome(text);
  }

  private matchOutcomeText(m: MatchView): string {
    if (m.winner === "draw" || !m.winner) return m.stake ? "Draw. Every stake went back." : "Draw. Nobody claimed the flag.";
    const winner = m.players.find((p) => p.id === m.winner)?.name ?? "Someone";
    if (!m.stake) return m.winner === m.me ? "You won the match." : `${winner} won the match.`;
    const pay = naira(payoutOf(m.stake, m.players.length));
    return m.winner === m.me ? `You won ${pay} Lagos Life game money.` : `${winner} took the pot (${pay}).`;
  }

  private onServer(m: ServerMsg): void {
    if (this.friends.receive(m)) return;
    switch (m.t) {
      case "modes":
        this.applyModesOff(m.off);
        break;
      case "welcome":
        if (m.off) this.applyModesOff(m.off);
        if (this.net?.lostSeat) this.seatLost();
        this.sendIdentity();
        this.sendLook();
        this.sendPrefs();
        this.friends.hello();
        this.sendCard();
        break;
      case "lb":
        if (this.screens.name === "week") this.screens.weekBoard(m, true);
        break;
      case "card": {
        // v6 max (3.11): a card we asked for (a stale answer for someone else is dropped).
        const want = this.cardWant;
        if (!want || (m.fid ?? "") !== (want.fid ?? "") || (m.id ?? "") !== (want.id ?? "")) break;
        this.cardWant = null;
        const name = m.name || want.name;
        if (this.gm && !this.paused && !this.screens.name.match(/^(results|room|lobby)$/)) {
          const c = m.c;
          this.screens.toast(c ? `${name} · ${divisionName(c.r)}${c.p ? "" : ` · ${c.w} ${t("wins")} · ${c.k} ${t("kills")}`}` : `${name}: ${t("no card")}`);
        } else {
          this.frame("left-panel");
          this.screens.card(name, m.c, want.fid ? "dm-back" : "back");
        }
        break;
      }
      case "rank":
        if (m.hon !== undefined) this.settings.honour = m.hon;
        if (m.st !== undefined) this.settings.streak = m.st;
        this.onRank(m);
        break;
      case "runtok":
        this.runWait?.({ id: m.id, seed: m.seed });
        break;
      case "runres": {
        if (m.daily && m.board) this.dailyTop = m.board.map((b) => b.secs);
        if (!m.daily && m.board) this.runTop = m.board.map((b) => b.secs);
        const f = this.ffaRes;
        if (f) {
          f.runNote = m.ok ? `${t("Checked")}: +${m.gain ?? 0} XP${m.place ? ` · ${ordinal(m.place)} ${t("on the board")}` : ""}` : `${t("Not counted")}: ${m.why ?? ""}`;
          if (m.board) f.board = m.board;
          if (this.screens.name === "results") this.screens.updateRun(f);
        }
        break;
      }
      case "honour":
        if (m.n !== undefined) {
          const was = honourTitle(this.settings.honour);
          this.settings.honour = m.n;
          saveSettings(this.host, this.settings);
          const now = honourTitle(m.n);
          if (now && now !== was) this.screens.toast(`${t("New title")}: ${t(now)}`);
        }
        this.screens.toast(`${m.by} ${t("commended you")}`);
        break;
      case "stats":
        // The whole server's numbers: the lobby shows your friends instead.
        break;
      case "seat":
        this.seatId = m.id;
        break;
      case "chat":
        if (this.settings.chat) this.chat.add({ from: m.from, name: m.name, text: m.text, mine: m.from === this.seatId, gold: m.b === 1 });
        break;
      case "emote":
        if (m.from !== this.seatId && !this.chat.isMuted(m.from) && isEmoteLive(m.e)) {
          this.stage.emoteMember(m.from, m.e);
          if (!this.gm && this.settings.chat) {
            const who = this.room?.players.find((p) => p.id === m.from)?.name ?? "Someone";
            this.chat.add({ from: m.from, name: who, text: EMOTE_BY_ID[m.e].label, mine: false });
          }
        }
        break;
      case "note":
        this.chat.add({ from: "", name: "", text: m.text, mine: false, system: true });
        if (this.gm && this.my === "playing") this.hud.pushFeed(m.text, "info");
        break;
      case "vresult":
        if (!m.posted) {
          this.setOutcome("Couldn't reach Lagos Life with the result. If it doesn't settle within 2 hours, every stake goes back.");
        } else {
          if (this.vmatch?.status !== "done") this.setOutcome("Result sent. Lagos Life is settling the match…");
          setTimeout(() => this.host.matches?.current().then((x) => x && this.onMatchUpdate(x)).catch(() => {}), 800);
        }
        break;
      case "room":
        this.room = m.room;
        if (m.room.state === "lobby" && !this.gm) this.flow.go(m.room.map ? "loading" : "waiting");
        // Free For All: Naija World starts building while the room fills.
        if (m.room.ffa) void this.ensureNaija(this.content.manifest.modes.find((d) => d.id === m.room!.ffa)?.map);
        if (this.screens.name === "room" || this.screens.name === "friends") this.showRoom();
        break;
      case "start":
        if (m.start.ffa) this.startFfa(m.start);
        break;
      case "msync":
        if (this.gm?.receive(m)) break;
        if (this.ffaWait && this.ffaWait.start.seed === m.sync.seed) this.ffaWait = { start: this.ffaWait.start, log: [...m.sync.log], snap: m.sync.snap };
        else this.startFfa({ seed: m.sync.seed, s: m.sync.s, roster: m.sync.roster, init: [], ffa: m.sync.ffa }, m.sync.log, m.sync.snap);
        break;
      case "mev":
        // The world still building: the match's events wait with its start.
        if (this.ffaWait) this.ffaWait.log.push(...m.e);
        break;
      case "msnap":
        if (this.ffaWait) this.ffaWait.snap = m;
        break;
      case "party":
        this.party = "off" in m ? null : { code: m.code, members: m.members, lead: m.lead };
        if (this.screens.name === "play") this.showPlay();
        break;
      case "left":
        this.room = null;
        break;
      case "err":
        if ((m.code === "match_state" || m.code === "verify") && this.vmatch?.status === "playing" && !this.gm && this.vRetries++ < 3) {
          setTimeout(() => this.vmatch && void this.playMatch(this.vmatch, this.vRetries), 1500);
          break;
        }
        this.onlineError = m.msg ?? ERROR_TEXT[m.code];
        if (this.screens.name === "room") this.showRoom();
        else {
          this.playError = this.onlineError;
          // Only over the Play menu: a background check (the friends counts)
          // never pulls the menu over the lobby or a Solo round.
          if (this.screens.name === "play") this.showPlay();
        }
        break;
      default:
        break;
    }
  }

  private onNetState(s: NetClient["state"]): void {
    // v6: the network banner says it, everywhere (the HUD's own line is no longer needed).
    this.netStatus.socket(s, this.mode === "online" && !!this.gm);
    if (s === "closed" && this.room && !this.gm) {
      this.room = null;
      if (this.screens.name === "room") {
        this.playError = "Lost the connection to the game server.";
        this.toLobby();
      }
    }
  }

  /** Back online, but too late: the server had already let our seat go. */
  private seatLost(): void {
    const room = this.room;
    const midRound = this.mode === "online" && !!this.gm;
    if (!room && !midRound) return;
    this.room = null;
    // Still looking for new people: just look again.
    if (room?.kind === "quick" && !midRound) {
      this.net?.send({ t: "fq", m: room.ffa });
      return;
    }
    this.toLobby();
    this.playError = "Your connection dropped for too long, so you lost your place.";
    this.showPlay();
  }

  /** The match loading screen (Brief 1) while the world builds: you on the stage, the cards, the map card, the route sign. */
  private showLoading(kind: "ffa" | "run", def: ModeDef, players?: { name: string; rank: string; squad: number; me: boolean }[]): void {
    void this.adFeed(kind === "run" ? "spooky-world" : "max-world");
    this.sound.score.play("menu");
    this.view = "lobby";
    this.stage.setMode("lobby");
    this.stage.setDummy(false);
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    this.stage.setFraming("center");
    // v4: the drop's picture full-bleed behind you (Dead Streets keeps its night street).
    const art = kind === "run" ? null : artForMap(def.map);
    this.stage.setBackdrop(art?.url ?? null);
    const mods = def.modules as Record<string, unknown>;
    const guns = kind === "ffa" && (!!mods.guns || (!!mods.melee && !mods.tag && !mods.blackout));
    const kit: [string, string, string][] = kind === "run"
      ? [["Run weapon", RUN_WEAPON_NAME[this.settings.runWeapon] ?? "Pistol", "#ff5a4a"], ["Torch", "Battery: full", "#ffb020"]]
      : guns
        ? [["Spawn with", "Pistol", "#b9bcc2"], ["Loot", "Rifle · SMG · shotgun", "#ffb020"]]
        : [["Hands", "Gidigbo", "#3a9bff"], ["Loot", "Items", "#ffb020"]];
    const me = { name: this.host.player.name || "You", rank: rankOf(this.rankXp).name, squad: 0, me: true };
    this.screens.matchLoading({
      kind,
      mode: def.name.en,
      goal: def.blurb.en,
      // v7: when the zone is the clock there are no minutes to show (0: the loading screen shows none).
      time: def.modules.zone?.clock === true ? 0 : def.time,
      map: kind === "run" ? "Spooky World" : def.map.includes(":") ? "Meridian City · the arcade" : def.map.startsWith("naija-max") ? "Meridian Max" : "Meridian City",
      players: players?.length ? players.map((p) => (p.me ? { ...p, rank: me.rank } : p)) : [me],
      drop: art?.name ?? "Spooky World",
      kit,
      size: kind === "run" ? 1 : Math.max(players?.length ?? 1, def.players.max),
      tips: loadTips(kind, def, guns),
      ...(kind === "run" ? { best: this.settings.runBest, ...(this.settings.runDaily ? { daily: new Date().toISOString().slice(0, 10) } : {}), top: this.dailyTop } : {}),
    });
  }

  private showWaiting(text: string): void {
    this.view = "lobby";
    this.stage.setMode("lobby");
    this.stage.setDummy(true);
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    this.stage.setFraming("center");
    this.screens.waiting(text);
  }


  // private showWaiting(text: string): void {
  //   this.view = "lobby";
  //   this.stage.setMode("lobby");
  //   // "Play with friends" has no practice dummy: no 3D object, no button.
  //   const inFriends = this.playMode === "friends";
  //   this.stage.setDummy(!inFriends);
  //   this.stage.setLook(this.myLook(), this.settings.lobbyPose);
  //   this.stage.setFraming("center");
  //   this.screens.waiting(text, !inFriends);
  // }


  /** The squad room: everyone in it standing around you on the street. */
  // private showRoom(): void {
  //   const net = this.net;
  //   if (!net || !this.room) return;
  //   this.view = "lobby";
  //   this.stage.setMode("squad");
  //   this.stage.setDummy(true);
  //   this.stage.setLook(this.myLook(), this.settings.lobbyPose);
  //   const me = this.seatId ?? net.id;
  //   this.stage.setSquad(this.room.players.filter((p) => p.id !== me).map((p) => ({ id: p.id, name: p.name, look: fromWire(p.look) })));
  //   this.stage.setFraming("center");
  //   this.stage.interactive = true;
  //   this.loop.setFpsCap(30);
  //   this.screens.room(this.room, me, net.serverNow(), this.onlineError);
  // }


  private showRoom(): void {
    const net = this.net;
    if (!net || !this.room) return;
    this.view = "lobby";
    this.stage.setMode("squad");
    // A private room is "Play with friends": the practice dummy is off there.
    // this.stage.setDummy(this.room.kind !== "private");
    // Multiplayer: no dummy anywhere (button removed in screens.ts).
    this.stage.setDummy(false);
    this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    const me = this.seatId ?? net.id;
    this.stage.setSquad(this.room.players.filter((p) => p.id !== me).map((p) => ({ id: p.id, name: p.name, look: fromWire(p.look) })));
    this.stage.setFraming("center");
    this.stage.interactive = true;
    this.loop.setFpsCap(30);
    this.screens.room(this.room, me, net.serverNow(), this.onlineError);
  }

  /** Leave any room (the lobby keeps a light connection for the counts). */
  private leaveOnline(): void {
    if (this.net && this.room) this.net.send({ t: "leave" });
    if (this.net && this.mode === "online") this.net.resetInput();
    this.room = null;
    this.onlineError = null;
    this.seatId = null;
    this.chat.clear();
    this.vPlaying = null;
    this.vRetries = 0;
    this.mode = "practice";
    this.meId = ME;
    this.hud.setOnline(false);
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  private render(frameDt: number): void {
    if (this.pendingRatio > 0) {
      this.renderer.setPixelRatio(Math.min(this.pendingRatio, this.spec.maxPixelRatio));
      this.pendingRatio = 0;
      this.resize();
    }
    const workStart = performance.now();
    this.renderer.info.reset();
    const { w, h } = gameSize();
    if (this.view === "lobby") {
      this.stage.update(frameDt);
      this.drawLobby();
      if (this.screens.name === "room" && this.net) {
        this.screens.tickRoom(this.net.serverNow());
        this.screens.placeTags(this.stage.squadTags(w, h, this.seatId ?? this.net.id));
      }
      if (this.screens.name === "results") {
        const left = this.returnAt ? Math.max(0, Math.ceil((this.returnAt - performance.now()) / 1000)) : 0;
        this.screens.placePlates(this.stage.podiumPlates(w, h), left);
        if (this.returnAt && left <= 0) {
          this.returnAt = 0;
          this.action(this.ffaRes?.online === "private" ? "room" : "menu", document.body);
        }
      }
      this.updateSocial();
      this.quality.sample(frameDt * 1000, performance.now() - workStart, this.loop.targetMs);
      return;
    }

    if (this.dash) {
      this.dash.render(frameDt);
      this.quality.sample(frameDt * 1000, performance.now() - workStart, this.loop.targetMs);
      return;
    }
    if (this.gm) {
      this.gm.render(frameDt);
      this.updateSocial();
      this.quality.sample(frameDt * 1000, performance.now() - workStart, this.loop.targetMs);
      return;
    }
  }

  /** The film look for what's on screen (graphics/grade.ts): the map's sky, or the lobby's. */
  private lookNow(): GradeLook {
    if (this.view === "lobby" || !this.world) return LOOKS.lobby;
    return LOOKS[lookForSky(this.world.time, this.world.weather)];
  }

  /** The page's vignette: on for Low's game view and the lobby, off where a pass draws its own. */
  private setVeil(look: GradeLook | null): void {
    const css = look ? vignetteCss(look) : "none";
    if (css === this.veilCss) return;
    this.veilCss = css;
    this.gradeVeil.style.background = css;
  }

  /**
   * The game view, graded: High the post chain (bloom, grade, grain) after the
   * puddles' mirror; Medium one grade pass; Low a plain draw (its grade is in
   * the lights, the exposure and the veil).
   */
  private draw(look: GradeLook = this.lookNow()): void {
    if (this.spec.fancy) {
      this.world?.beforeRender(this.renderer, this.scene, this.camera);
      if (!this.post) this.post = new Post();
      // Max: the depth passes; the depth of field follows the sights, the aberration the camera's kick.
      this.post.setMax(this.spec.max, this.rig.ads, Math.min(1, this.rig.shakeNow * 1.6));
      this.envFor(this.spec.max);
      this.post.setLook(look, this.renderer);
      this.post.render(this.renderer, this.scene, this.camera);
      this.setVeil(null);
    } else if (this.spec.tier === 1 && !NO_GRADE) {
      if (!this.grade) this.grade = new Grade(1);
      this.grade.set(look, this.renderer);
      this.grade.render(this.renderer, this.scene, this.camera);
      this.setVeil(null);
    } else {
      this.renderer.toneMappingExposure = look.exposure;
      this.renderer.render(this.scene, this.camera);
      this.setVeil(look);
    }
  }

  /**
   * Max (v4): a soft sky as the scene's environment, so helmets, visors,
   * guns and wet metal catch reflections. Off on every other tier.
   */
  private envFor(on: boolean): void {
    // v4 rework: a world with an HDR sky lights High and Max with it (helmets, leather, glass, wet ground).
    const hdr = this.spec.tier >= 2 ? this.openSkyEnv() : null;
    if (hdr) {
      if (this.skyEnvSrc !== hdr) {
        this.skyEnvSrc = hdr;
        const pm = new PMREMGenerator(this.renderer);
        this.skyEnvTex?.dispose();
        this.skyEnvTex = pm.fromEquirectangular(hdr).texture;
        pm.dispose();
      }
      if (this.scene.environment !== this.skyEnvTex) {
        this.scene.environment = this.skyEnvTex;
        this.scene.environmentIntensity = this.spec.max ? 0.55 : 0.4;
      }
      return;
    }
    if (!on) {
      if (this.scene.environment) this.scene.environment = null;
      return;
    }
    if (!this.envTex) {
      const pm = new PMREMGenerator(this.renderer);
      const sky = new Scene();
      const geo = new SphereGeometry(10, 24, 12);
      const mat = new ShaderMaterial({
        side: BackSide,
        vertexShader: "varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "varying vec3 vP; void main() { float h = normalize(vP).y; vec3 c = mix(vec3(0.35, 0.3, 0.26), vec3(0.75, 0.82, 0.95), smoothstep(-0.2, 0.6, h)); c += vec3(1.6, 1.4, 1.1) * pow(max(0.0, dot(normalize(vP), normalize(vec3(0.4, 0.7, 0.3)))), 40.0); gl_FragColor = vec4(c, 1.0); }",
      });
      sky.add(new Mesh(geo, mat));
      this.envTex = pm.fromScene(sky, 0.04).texture;
      geo.dispose();
      mat.dispose();
      pm.dispose();
    }
    if (this.scene.environment !== this.envTex) {
      this.scene.environment = this.envTex;
      this.scene.environmentIntensity = 0.35;
    }
  }
  private envTex: Texture | null = null;
  private skyEnvSrc: Texture | null = null;
  private skyEnvTex: Texture | null = null;
  /** The HDR light of the open world being played, if it has one. */
  private openSkyEnv(): Texture | null {
    const gm = this.gm as { world?: { skyEnv?: Texture | null } } | null;
    return gm?.world?.skyEnv ?? null;
  }

  /** The lobby: its own pipeline (the blurred set), graded the Low way on every tier. */
  private drawLobby(): void {
    this.renderer.toneMappingExposure = LOOKS.lobby.exposure;
    this.setVeil(LOOKS.lobby);
    this.stage.render();
  }

  // ── Shop and looks ────────────────────────────────────────────────────────

  /** What you look like, keeping only what you own (and dressed as your figurine, when you wear one you own). */
  private myLook(): Look {
    return figurineLook(ownedOnly(this.settings.look, this.owned()), this.wornFig());
  }

  /** v6 max (3.8): the figurine you wear (owned), or null. */
  private wornFig(): FigurineDef | null {
    const s = this.settings;
    return s.figs.includes(s.fig) ? (FIGURINE_BY_ID[s.fig] ?? null) : null;
  }

  /** v6 max (3.8): the lobby shows you as your figurine, or as the one tried on in the Store. */
  private stageFigurine(): void {
    const trying = this.tryFig ? FIGURINE_BY_ID[this.tryFig] : null;
    const fig = trying ?? this.wornFig();
    this.stage.setFigurine(fig);
    this.stage.setLook(trying ? figurineLook(ownedOnly(this.settings.look, this.owned()), trying) : this.myLook(), this.settings.lobbyPose);
  }

  /** Tell the game server what I look like (and, with the ticket, what I own). */
  private sendLook(): void {
    if (!this.net || this.net.state !== "open") return;
    const badge = this.settings.badge && this.owned().has("badge_gold");
    this.net.send({ t: "look", ticket: this.shop?.ticket ?? undefined, look: toWireLook(this.myLook(), badge, badgeOf(this.settings.awards), this.wornFig()?.id ?? "") });
  }

  private onOwnedChanged(): void {
    const owned = this.owned();
    this.wheel.setOwned(owned.has(EMOTE_PACK) ? EMOTES.filter((e) => e.pack).map((e) => e.id) : []);
    this.wheel.setSlots(this.settings.wheel);
    this.sendLook();
    if (this.screens.name === "store") this.showStore();
    if (this.screens.name === "lobby") {
      this.stage.setLook(this.myLook(), this.settings.lobbyPose);
      this.showLobby();
    }
  }

  private async buy(id: string): Promise<void> {
    if (!this.shop || this.shopBusy) return;
    this.shopBusy = id;
    this.shopNote = null;
    this.showStore();
    const r = await this.shop.buy(id);
    this.shopBusy = null;
    const name = PRODUCT_BY_ID[id]?.name ?? "It";
    if (r.ok) {
      this.shopNote = `${name} is yours.`;
      // Put it on straight away.
      const p = PRODUCT_BY_ID[id];
      const worn = p?.kind === "hoodie" ? wearProduct(this.settings.look, id) : null;
      if (worn) this.setLook(worn);
      if (p?.kind === "badge") this.settings.badge = true;
      saveSettings(this.host, this.settings);
      this.sendLook();
      this.haptic("success");
    } else {
      this.shopNote =
        r.code === "cancelled"
          ? "No wahala. Nothing was charged."
          : r.code === "claim"
            ? "Paid, thank you. We couldn't reach our server just now; it will be delivered the next time you open the game."
            : r.code === "owned"
              ? "You already own this. Tap Restore purchases."
              : errorText({ code: r.code });
    }
    if (this.screens.name === "store") this.showStore();
  }

  // ── Social ────────────────────────────────────────────────────────────────

  /** An emote: on your figure in the lobby, the room and the results (v8 A15), and to the room. */
  private sendEmote(id: EmoteId): void {
    // A disabled emote is a dead button everywhere: no animation, no network, no score.
    if (!canSendEmote(id, { ownsPack: this.owned().has(EMOTE_PACK) })) {
      this.screens.toast(`${t(EMOTE_BY_ID[id].label)}: ${t("disabled")}`);
      return;
    }
    const seen = this.stage.emote(id);
    if (!seen) this.screens.toast(`${t("You")}: ${t(EMOTE_BY_ID[id].label)}`);
    if (this.room) this.net?.send({ t: "emote", e: id });
    this.haptic("tap");
    addProgress(this.settings.daily, "emotes", 1);
  }

  /** Who may see chat / buttons right now — set only when it changes. */
  private updateSocial(): void {
    const s = this.screens.name;
    const online = this.mode === "online" || s === "room";
    const chatOn = this.settings.chat && !!this.net && (s === "room" || (online && s === "results"));
    if (chatOn !== this.chatOn) {
      this.chatOn = chatOn;
      this.chat.setAvailable(chatOn);
      // In the room and results, the chat button stands alone (no play buttons).
      if (!this.actionsOn) this.controls.actions.hidden = !chatOn;
    }
  }

  private pendingRatio = 0;
  private readonly sizeNow = new Vector2();

  private renderOnce(): void {
    if (this.view === "lobby") {
      this.stage.update(0.016);
      this.drawLobby();
      return;
    }
    this.rig.update(0.016, null);
    this.renderer.render(this.scene, this.camera);
  }

  // ── Pause / host lifecycle ────────────────────────────────────────────────

  private pause(): void {
    if (!this.gm || this.paused || this.screens.name === "results" || this.view !== "game") return;
    this.paused = true;
    this.controls.reset();
    this.controls.releasePointer();
    this.wheel.close();
    if (this.mode === "practice") {
      this.loop.stop();
      this.sound.suspend();
    } else {
      this.net?.resetInput();
      this.sound.hush(true);
    }
    this.screens.pause(this.host, this.mode === "online");
  }

  private resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.screens.hide();
    this.controls.enabled = this.my === "playing";
    this.sound.hush(false);
    if (!this.hostPaused) {
      this.sound.resume();
      this.loop.start();
    }
  }

  private hostPause(): void {
    this.hostPaused = true;
    this.net?.resetInput();
    if (this.gm && !this.paused && this.screens.name !== "results" && this.view === "game") this.pause();
    // The lobby's animations stop too: a backgrounded game costs nothing.
    this.loop.stop();
    this.sound.suspend();
  }

  private hostResume(): void {
    this.hostPaused = false;
    if (this.paused && this.mode === "practice") return;
    this.sound.resume();
    this.loop.start();
  }

  private back(): void {
    if (this.cards.open) return this.cards.cancel();
    if (this.adSheet.open) return this.adSheet.close();
    const s = this.screens.name;
    if (this.gm && !this.paused && !s) this.pause();
    else if (s === "pause") this.resume();
    else if (s === "settings") this.action(this.settingsFrom === "pause" ? "pause-menu" : "back", document.body);
    else if (s === "room") this.action("leave-room", document.body);
    else if (s === "maps") this.action("mode", document.body);
    else if (s === "vmenu") this.action("mode", document.body);
    // vwait: a stake may be on the table — leaving is a deliberate tap on Leave.
    else if (s === "lobby" && this.host.can.exit) this.host.exit();
    else if (s === "results" || s === "") this.toLobby();
    else if (s !== "vwait" && s !== "lobby") this.action("back", document.body);
  }

  // ── Menu actions ──────────────────────────────────────────────────────────

  private action(act: string, node: HTMLElement): void {
    if (act !== "toggle" && act !== "range" && act !== "look-range") this.sound.ui();
    const d = node.dataset;
    switch (act) {
      // Lobby
      case "tab":
        this.lobbyTab(d.tab as LobbyTab);
        break;
      case "avatar":
        this.screens.avatarSheet(this.settings.avatar, this.host.player.avatar);
        this.frame("left-panel");
        this.watchAvatarFile();
        break;
      case "avatar-pick":
        this.setAvatar(d.id ?? "");
        break;
      case "customize":
        this.showCustomize();
        break;
      case "ctab":
        this.customizeTab = d.tab ?? "hoodie";
        this.showCustomize();
        break;
      case "look":
      case "look-range": {
        const base = this.tryOn ?? this.settings.look;
        const key = d.key!;
        const val = act === "look-range" ? (node as HTMLInputElement).value : d.val!;
        let next: Look = { ...base };
        if (key === "body") next.body = val === "f" ? "f" : "m";
        else if (key === "hoodie") next.hoodie = Number(val);
        else if (key === "design") next.design = val as HoodieDesign;
        else if (key === "skin") next.skin = Number(val);
        else if (key === "hair") next.hair = val as Look["hair"];
        else if (key === "hairColor") next.hairColor = Number(val);
        else if (key === "outfit") next.outfit = val;
        else if (key === "height") next.height = Number(val) / 100;
        else if (key === "mask") {
          if (val === "closed") next.mask = "closed";
          else delete next.mask;
        }
        else if (key === "extra") {
          const id = val as ExtraId;
          next = { ...base, extras: base.extras.includes(id) ? base.extras.filter((e) => e !== id) : [...base.extras.filter((e) => !conflicts(e, id)), id] };
        }
        // Locked (paid, not owned; or a rank reward above your rank): try it on, don't keep it.
        const locked = d.locked && !this.owned().has(d.locked);
        if (d.rank && rankOf(this.rankXp).k < divisionIndex(d.rank)) {
          this.setLook(next, true);
          this.screens.toast(`${t("Unlocks at")} ${rankOf(divisionStart(divisionIndex(d.rank))).name}`);
        } else if (locked) {
          this.setLook(next, true);
          this.screens.toast(this.shop ? "Trying it on. Buy it in the Store to keep it." : "Trying it on. Shop items are bought inside Lagos Life.");
        } else {
          this.setLook(next);
        }
        if (act === "look") this.showCustomize();
        break;
      }
      case "random-look":
        this.setLook(randomLook(new Rng(randomSeed())));
        this.showCustomize();
        break;
      case "emote-quick": {
        // v8 (A15): emotes everywhere: the lobby, the waiting room, the results.
        const r = node.getBoundingClientRect();
        this.wheel.open(r.left + r.width / 2, r.top + r.height / 2);
        break;
      }
      case "emotes":
        this.showEmotes();
        break;
      // case "emote-pick": {
      //   const id = d.id as EmoteId;
      //   this.emoteSel = id;
      //   this.stage.emote(id);
      //   const e = EMOTE_BY_ID[id];
      //   const free = !e.pack || this.owned().has(EMOTE_PACK);
      //   if (this.wheelSlot >= 0 && free) {
      //     this.settings.wheel[this.wheelSlot] = id;
      //     this.wheelSlot = -1;
      //     saveSettings(this.host, this.settings);
      //     this.wheel.setSlots(this.settings.wheel);
      //   }
      //   this.showEmotes();
      //   break;
      // }
      case "emote-pick": {
        const id = d.id as EmoteId;
        const e = EMOTE_BY_ID[id];
        // Disabled: the tile is there, faded and locked; clicking does nothing.
        if (!e || isEmoteOff(e)) break;
        this.emoteSel = id;
        this.stage.emote(id);
        const free = !e.pack || this.owned().has(EMOTE_PACK);
        if (this.wheelSlot >= 0 && free) {
          this.settings.wheel[this.wheelSlot] = id;
          this.wheelSlot = -1;
          saveSettings(this.host, this.settings);
          this.wheel.setSlots(this.settings.wheel);
        }
        this.showEmotes();
        break;
      }
      case "emote-slot":
        this.wheelSlot = this.wheelSlot === Number(d.i) ? -1 : Number(d.i);
        this.showEmotes();
        break;
      case "loadout":
        this.showLoadout();
        break;
      case "awards":
        this.showAwards();
        break;
      case "profile":
        this.showProfile();
        break;
      case "week": {
        // v6 max (3.12): this week's leaderboard (the sorted set every node adds to).
        const on = this.net?.state === "open";
        this.frame("left-panel");
        this.screens.weekBoard(null, on);
        if (on) this.net!.send({ t: "lbq", k: this.host.kind === "lagoslife" ? "ll" : "em" });
        break;
      }
      case "inbox":
        this.showInbox();
        break;
      case "dm-open":
        this.showThread(d.fid ?? "");
        break;
      case "dm-back":
        if (this.dmFid) this.showThread(this.dmFid);
        else this.showInbox();
        break;
      case "dm-send": {
        const box = document.querySelector<HTMLInputElement>("[data-dm-input]");
        const text = box?.value.trim() ?? "";
        const fid = d.fid ?? "";
        if (!text || !fid) break;
        if (this.net?.state !== "open") {
          this.screens.toast(t("Messages need the game server."));
          break;
        }
        this.friends.sendDm(fid, text);
        this.showThread(fid);
        document.querySelector<HTMLInputElement>("[data-dm-input]")?.focus();
        break;
      }
      case "dm-card": {
        const f = this.friends.list.find((x) => x.fid === d.fid);
        if (f) this.askCard({ fid: f.fid }, f.name);
        break;
      }
      case "dm-report": {
        const fid = d.fid ?? "";
        this.friends.reportDm(fid, "abuse");
        this.screens.toast(t("Reported. Block them too if you want them gone."));
        break;
      }
      case "dm-block": {
        const f = this.friends.list.find((x) => x.fid === d.fid);
        if (f) {
          this.friends.block(f.fid);
          this.screens.toast(`${t("Blocked")} ${f.name}`);
        }
        this.showInbox();
        break;
      }
      case "pf-public":
        this.settings.cardPublic = !this.settings.cardPublic;
        saveSettings(this.host, this.settings);
        this.sendCard();
        this.showProfile();
        break;
      case "pf-dms":
        this.settings.dmsOn = !this.settings.dmsOn;
        saveSettings(this.host, this.settings);
        this.sendCard();
        this.showProfile();
        break;
      case "award-wear": {
        // Wear a reached badge (or take it off): everyone online sees it from the next look.
        const a = this.settings.awards;
        const id = d.id ?? "";
        a.wear = id && a.got[id] ? id : "";
        saveSettings(this.host, this.settings);
        this.sendLook();
        this.sendCard();
        this.showAwards();
        break;
      }
      case "pose":
        this.settings.lobbyPose = d.id as PoseId;
        saveSettings(this.host, this.settings);
        this.stage.setPose(this.settings.lobbyPose);
        this.showLoadout();
        break;
      case "store":
        this.shopNote = null;
        this.showStore();
        break;
      case "store-tab":
        this.storeTab = d.tab === "cosmetics" ? "cosmetics" : d.tab === "figurines" ? "figurines" : "boosts";
        if (this.tryFig) {
          this.tryFig = "";
          this.stageFigurine();
        }
        this.showStore();
        break;
      case "fig-try": {
        // Anyone can try one on: you stand as it beside the Store (tap again to take it off).
        const id = d.id ?? "";
        this.tryFig = this.tryFig === id || !FIGURINE_BY_ID[id] ? "" : id;
        this.stageFigurine();
        this.showStore();
        break;
      }
      case "fig-buy": {
        const f = FIGURINE_BY_ID[d.id ?? ""];
        const st = this.settings;
        if (!f || st.figs.includes(f.id)) break;
        if (st.cp < f.cp) {
          this.screens.toast(`${t("You need")} ${(f.cp - st.cp).toLocaleString()} ${t("more CP")}`);
          break;
        }
        // CP is earned only by playing; spent here, for good. Worn at once.
        st.cp -= f.cp;
        st.figs = [...st.figs, f.id];
        st.fig = f.id;
        this.tryFig = "";
        saveSettings(this.host, st);
        this.stageFigurine();
        this.sendLook();
        this.screens.toast(`${f.name} ${t("is yours")}`);
        this.showStore();
        break;
      }
      case "fig-wear": {
        const st = this.settings;
        const id = d.id ?? "";
        if (!st.figs.includes(id)) break;
        st.fig = st.fig === id ? "" : id;
        this.tryFig = "";
        saveSettings(this.host, st);
        this.stageFigurine();
        this.sendLook();
        this.showStore();
        break;
      }
      case "boosts":
        this.storeTab = "boosts";
        this.showStore();
        break;
      case "buy-boost": {
        const b = BOOST_BY_ID[d.id as BoostId];
        if (!b || this.settings.cp < b.cp) break;
        // v6: an ad first (the web and the app; never in Lagos Life), then the purchase.
        if (this.host.kind === "lagoslife") {
          this.buyBoost(b.id);
          break;
        }
        // A tap while the ad is up buys nothing more (it would skip the ad).
        if (this.adShowing) break;
        this.adShowing = true;
        void showInterstitial(this.uiRoot, () => this.sound.hush(true), () => this.sound.hush(false), this.boardsOpen).then(() => {
          this.adShowing = false;
          this.buyBoost(b.id);
        });
        break;
      }
      case "boost-on": {
        const id = d.id as BoostId;
        if (!BOOST_BY_ID[id]) break;
        const on = this.settings.boostsOn;
        if (on.includes(id)) this.settings.boostsOn = on.filter((b) => b !== id);
        else if (on.length < BOOST_SLOTS && (this.settings.boosts[id] ?? 0) > 0) on.push(id);
        saveSettings(this.host, this.settings);
        this.sendPrefs();
        this.showStore();
        break;
      }
      case "try": {
        const p = PRODUCT_BY_ID[d.id ?? ""];
        const worn = p?.kind === "hoodie" ? wearProduct(this.settings.look, p.id) : null;
        if (worn) this.setLook(worn, !this.owned().has(p!.id));
        else if (p?.kind === "emotes") this.stage.emote("zanku");
        if (p && !this.owned().has(p.id)) this.screens.toast("Trying it on.");
        break;
      }
      case "buy":
        void this.buy(d.id ?? "");
        break;
      case "wear": {
        const p = PRODUCT_BY_ID[d.id ?? ""];
        if (p && this.owned().has(p.id)) {
          const worn = p.kind === "hoodie" ? wearProduct(this.settings.look, p.id) : null;
          if (worn) this.setLook(worn);
          this.showStore();
        }
        break;
      }
      case "toggle-badge":
        if (this.owned().has("badge_gold")) {
          this.settings.badge = !this.settings.badge;
          saveSettings(this.host, this.settings);
          this.sendLook();
          this.showStore();
        }
        break;
      case "restore":
        this.shopNote = "Checking with Lagos Life…";
        this.showStore();
        void this.shop?.boot().then(() => {
          this.shopNote = "All your purchases are here.";
          if (this.screens.name === "store") this.showStore();
        });
        break;
      case "friends":
        this.friendsTab = "friends";
        this.showFriends();
        break;
      case "invite":
        this.friendsTab = "invite";
        this.showFriends();
        break;
      case "ftab":
        this.friendsTab = d.tab === "invite" ? "invite" : d.tab === "recent" ? "recent" : "friends";
        this.showFriends();
        break;
      case "fadd": {
        const r = this.settings.recent[Number(d.i)];
        if (r?.seat) this.ensureNet()?.connect().then(() => this.friends.ask(r.seat!)).catch(() => this.screens.toast(t("Can't reach the game server.")));
        break;
      }
      case "fyes":
      case "fno": {
        const r = this.friends.requests[Number(d.i)];
        if (r && act === "fyes") this.friends.accept(r);
        else if (r) this.friends.decline(r);
        break;
      }
      case "finv": {
        const f = this.friends.list[Number(d.i)];
        if (f) this.friends.invite(f.fid);
        break;
      }
      case "fdel": {
        const f = this.friends.list[Number(d.i)];
        if (f) {
          this.friends.remove(f.fid);
          this.screens.toast(t(`Removed ${f.name}`));
        }
        break;
      }
      case "inv-join":
      case "inv-no": {
        const v = this.friends.invites[Number(d.i)];
        if (!v) break;
        this.friends.dropInvite(v);
        if (act === "inv-join") this.joinCode(v.code);
        break;
      }
      case "nreq-yes":
      case "nreq-no":
        if (this.notice?.kind === "request" && act === "nreq-yes") this.friends.accept(this.notice.req);
        else if (this.notice?.kind === "request") this.friends.decline(this.notice.req);
        this.notice = null;
        break;
      case "ninv-join":
      case "ninv-no":
        if (this.notice?.kind === "invite") {
          this.friends.dropInvite(this.notice.inv);
          if (act === "ninv-join") this.joinCode(this.notice.inv.code);
        }
        this.notice = null;
        break;
      case "copy-code": {
        const code = this.room?.code;
        if (code) {
          navigator.clipboard?.writeText(code).then(
            () => this.screens.toast(`Code ${code} copied`),
            () => this.screens.toast(`Code: ${code}`),
          );
        }
        break;
      }

      // Play
      case "start":
      case "mode":
        this.playError = null;
        this.showPlay();
        break;


      case "pick-mode":
        this.playMode = d.mode as PlayMode;
        this.playError = null;
        this.showPlay();
        break;


      // case "pick-mode":
      //   this.playMode = d.mode as PlayMode;
      //   this.playError = null;
      //   // If the picked mode needs the server but it isn't there, say so
      //   // immediately (instead of a silent button that does nothing).
      //   if ((this.playMode === "new" || this.playMode === "friends") && this.onlineAvailability() !== "ready") {
      //     this.playError =
      //       this.onlineAvailability() === "offline"
      //         ? "You're offline. Connect to the internet to play with other people."
      //         : "Online play isn't set up in this build. Use Practice.";
      //   }
      //   this.showPlay();
      //   break;

      // Clean Ops lobby: the three mode tabs set the family directly.
      case "setmode": {
        const i = Number(d.i);
        const games = ["ffa", "survival", "runner"] as const;
        if (games[i] && this.settings.game !== games[i]) {
          this.settings.game = games[i];
          saveSettings(this.host, this.settings);
        }
        this.showLobby();
        break;
      }
      // Solo vs Squad, straight from the lobby.
      case "size": {
        this.playMode = d.s === "solo" ? "solo" : "new";
        this.showLobby();
        break;
      }
      // Fill: whether empty squad slots are filled with randoms (visual state for now).
      case "fill": {
        this.lobbyFill = !this.lobbyFill;
        this.showLobby();
        break;
      }

      // Clean Ops friends panel: invite a friend (private room) or open the
      // friends/recent tab so you can add someone you've played with.
      case "finvite": {
        const name = d.name ?? "";
        const f = this.friends.list.find((x) => x.name === name);
        if (f && this.room?.kind === "private") {
          this.friends.invite(f.fid);
          this.screens.toast(`${t("Invited")} ${name}`);
          break;
        }
        if (this.onlineAvailability() !== "ready") {
          this.screens.toast(t("Friends need the game server."));
          break;
        }
        this.friendsTab = f ? "friends" : "recent";
        this.showFriends();
        break;
      }


      case "maps":
        this.mapCat = mapOf(this.settings.map).category;
        this.frame("full");
        this.screens.maps(this.settings.map, this.mapCat);
        break;
      case "mapcat":
        this.mapCat = d.cat as MapCategory;
        this.screens.maps(this.settings.map, this.mapCat);
        break;
      case "pick-map":
        this.settings.map = d.map ?? DEFAULT_MAP;
        saveSettings(this.host, this.settings);
        this.showPlay();
        break;
      case "sky":
        this.showPlay();
        break;
      case "go":
        this.go();
        break;
      case "pick-game":
        this.settings.game = d.g === "runner" ? "runner" : d.g === "survival" && familyOn("survival") ? "survival" : familyOn("ffa") ? "ffa" : "survival";
        saveSettings(this.host, this.settings);
        this.showPlay();
        break;
      case "ffa-ranked":
        this.settings.ranked = !this.settings.ranked;
        saveSettings(this.host, this.settings);
        this.showPlay();
        break;
      case "ffa-mode":
        if (d.m) this.settings.ffaMode = d.m;
        saveSettings(this.host, this.settings);
        this.showPlay();
        break;
      case "party-make":
        this.online((net) => net.send({ t: "party", op: "make" }));
        break;
      case "party-join": {
        const input = this.screens.root.querySelector<HTMLInputElement>("input[name=pcode]");
        const code = normalizeCode(input?.value ?? "");
        if (code.length !== NET.codeLength) {
          this.playError = "Party codes are six letters.";
          this.showPlay();
          break;
        }
        this.online((net) => net.send({ t: "party", op: "join", code }));
        break;
      }
      case "party-leave":
        this.net?.send({ t: "party", op: "leave" });
        this.party = null;
        this.showPlay();
        break;
      case "ffa-tutorial": {
        const def = this.ffaPick();
        if (this.playMode === "lagos") this.cards.show("flag-duel");
        else if (def) this.cards.show(def.id);
        break;
      }

      // case "dummy": {
      //   // No dummy in "Play with friends": the friends room and its pre-room wait.
      //   if (this.playMode === "friends" || this.room?.kind === "private") break;
      //   // The queue mini-game (§10.17): practice shoves while you wait.
      //   const r = this.stage.shoveDummy();
      //   this.sound.strike("push", true);
      //   if (r.down) this.screens.toast(`${t("Down in")} ${r.hits} ${t("shoves")}`);
      //   break;
      // }

      case "photo": {
        // Photo mode (§3.4 #20): the results away, the camera turning slowly round you; a tap brings them back.
        const el = this.screens.root;
        el.style.visibility = "hidden";
        const done = () => {
          el.style.visibility = "";
          document.removeEventListener("pointerdown", done, true);
        };
        setTimeout(() => document.addEventListener("pointerdown", done, true), 50);
        break;
      }
      case "run-weapon":
      case "run-perk":
      case "run-charm":
      case "run-mod":
      case "run-daily": {
        const id = node.dataset.id ?? "";
        const st = this.settings;
        const flip = (list: string[], most: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(-most));
        if (act === "run-weapon") st.runWeapon = id;
        else if (act === "run-perk") st.runPerks = flip(st.runPerks, rankOf(this.rankXp).k >= divisionIndex("legendary-1") ? 2 : 1);
        else if (act === "run-charm") st.runCharms = flip(st.runCharms, 3);
        else if (act === "run-mod") st.runMods = flip(st.runMods, 2);
        else st.runDaily = !st.runDaily;
        saveSettings(this.host, st);
        this.showPlay();
        break;
      }
      case "chest": {
        // v6: the daily chest: its CP paid now, the lid opened on screen.
        const f = this.ffaRes;
        if (!f?.chest || f.chest.opened) break;
        const aw = this.settings.awards;
        const cp = openChest(this.settings.chest, undefined, aw.day === today() ? aw.run : 0);
        f.chest.opened = true;
        if (cp > 0) this.settings.cp += cp;
        saveSettings(this.host, this.settings);
        this.sound.chestOpen();
        this.haptic("success");
        this.screens.openChest();
        // Time to see it: the trip back to the lobby waits a moment more.
        if (this.returnAt) this.returnAt = Math.max(this.returnAt, performance.now() + 5000);
        break;
      }
      case "commend": {
        const id = node.dataset.id;
        const f = this.ffaRes;
        if (!id || !f || f.commended || this.mode !== "online" || !this.net) break;
        this.net.send({ t: "commend", id });
        f.commended = true;
        for (const b of this.screens.root.querySelectorAll<HTMLButtonElement>("[data-act=commend]")) b.disabled = true;
        break;
      }
      case "ffa-again":
        this.ffaRes = null;
        if (this.mode === "online") {
          this.playMode = "new";
          this.goFfa();
        } else {
          this.playMode = "solo";
          this.goFfa();
        }
        break;
      case "again":
      case "restart":
        // v8 (A3): Restart in Free For All (or a Dead Streets run) restarts that match.
        this.paused = false;
        this.sound.hush(false);
        this.sound.resume();
        if (this.lastFfa?.kind === "run") this.goRun();
        else if (this.lastFfa) this.practiceFfa(this.lastFfa.def);
        else this.go();
        break;
      case "tutorial":
        this.cards.hub();
        break;
      case "advertise":
        // v6 (the owner: "ads purchase in a place players can see it"): the advertiser portal, where a business
        // books a numbered billboard for 1 or 2 weeks. The app opens its own over the game; the web, since v7 (2.9),
        // a sheet inside the game with the portal in it, never a browser tab. Never in Lagos Life.
        if (!this.boardsOpen) break;
        if (this.host.kind === "emilgo") (this.host as unknown as { advertise(): void }).advertise();
        else if (this.host.kind === "web") this.adSheet.intro();
        break;

      // case "money":
      //   this.screens.toast(this.moneyNow === null ? "Your Lagos Life money shows here once Lagos Life shares it with games." : "Your Lagos Life money.", 3200);
      //   break;

      case "money":
        this.screens.toast(
          this.moneyNow === null
            ? t("Your Lagos Life money shows here once Lagos Life shares it with games.")
            : `${t("Your Lagos Life money")}: ${naira(this.moneyNow)}`,
          3200,
        );
      break;

      case "back":
        if (this.gm && this.paused) this.screens.pause(this.host, this.mode === "online");
        else if (this.screens.name === "maps") this.showPlay();
        else if (this.room && !this.gm) this.showRoom();
        else this.closePanel();
        break;
      case "settings":
        this.settingsFrom = "lobby";
        this.showSettings();
        break;
      case "settings-pause":
        this.settingsFrom = "pause";
        this.showSettings();
        break;
      case "stab":
        this.confirmReset = false;
        this.settingsTab = d.tab ?? "graphics";
        this.showSettings();
        break;
      case "pause-menu":
        this.screens.pause(this.host, this.mode === "online");
        break;
      case "arrange-ctl":
        // Arrange the buttons (v4 rework): drag, resize, save per orientation.
        void editSpots(document.body, this.settings.ctlLayout, this.controls.lefty).then((out) => {
          if (out === null) return;
          this.settings.ctlLayout = out;
          saveSettings(this.host, this.settings);
          this.applySettings();
        });
        break;
      case "arrange-reset":
        this.settings.ctlLayout = "";
        saveSettings(this.host, this.settings);
        this.applySettings();
        this.showSettings();
        break;
      case "pause-tab":
        this.settingsFrom = "pause";
        this.settingsTab = d.tab ?? "game";
        this.confirmReset = false;
        this.showSettings();
        break;
      case "reset":
      case "reset-no":
        this.confirmReset = act === "reset";
        this.showSettings();
        break;
      case "reset-yes": {
        Object.assign(this.settings, resetPrefs(this.host, this.settings));
        this.confirmReset = false;
        this.applySettings();
        saveSettings(this.host, this.settings);
        this.sendPrefs();
        this.screens.toast(t("Settings reset"));
        this.showSettings();
        break;
      }
      case "toggle": {
        const key = d.key as keyof Settings;
        const on = (node as HTMLInputElement).checked;
        if (typeof this.settings[key] === "boolean") {
          (this.settings as unknown as Record<string, boolean>)[key] = on;
          this.applySettings();
          saveSettings(this.host, this.settings);
          if (key === "sound" && on) this.sound.ui();
          if (key === "dataSaver" || key === "friendReqs") this.sendPrefs();
          // The volume sliders follow their switches; rotating redraws everything.
          if (key === "music" || key === "sound" || key === "rotate" || key === "adsAudio") this.showSettings();
        }
        break;
      }
      case "set": {
        const key = d.key;
        if (key === "graphics" && ["auto", "low", "medium", "high", "max"].includes(d.val ?? "")) this.settings.graphics = d.val as Settings["graphics"];
        if (key === "moveStick" && (d.val === "fixed" || d.val === "float")) this.settings.moveStick = d.val;
        if (key === "lookPreset" && d.val && LOOK_PRESETS[d.val]) [this.settings.sens, this.settings.lookAccel] = LOOK_PRESETS[d.val];
        if (key === "mouseLook" && (d.val === "lock" || d.val === "stick")) this.settings.mouseLook = d.val;
        if (key === "stickSize" && (d.val === "small" || d.val === "medium" || d.val === "large")) this.settings.stickSize = d.val;
        if (key === "mapSize" && (d.val === "small" || d.val === "medium" || d.val === "large")) this.settings.mapSize = d.val;
        if (key === "sprintMode" && (d.val === "toggle" || d.val === "hold" || d.val === "auto")) this.settings.sprintMode = d.val;
        if (key === "lang" && (d.val === "en" || d.val === "pcm")) this.settings.lang = d.val;
        if (key === "lightMode" && (d.val === "auto" || d.val === "light" || d.val === "dark")) {
          this.settings.lightMode = d.val;
          this.stage.setLightMode(this.settings.lightMode);
        }
        this.applySettings();
        saveSettings(this.host, this.settings);
        this.showSettings();
        break;
      }
      case "range": {
        const LIMITS: Record<string, [number, number]> = { sensH: [0.05, 1], sensV: [0.05, 1], stickOpacity: [0.3, 1], sens: [0.5, 2], master: [0, 1], musicVol: [0, 1], sfxVol: [0, 1], adsVol: [0, 1], lookAccel: [0, 3] };
        const key = d.key as "sensH" | "sensV" | "stickOpacity" | "sens" | "master" | "musicVol" | "sfxVol" | "adsVol" | "lookAccel" | "lookDead";
        if (key === "lookDead") {
          // The dead zone is whole px (0–12), not a percentage.
          this.settings.lookDead = Math.max(0, Math.min(12, Math.round(Number((node as HTMLInputElement).value))));
          this.screens.settingPct(key, this.settings.lookDead, " px");
          this.applySettings();
          saveSettings(this.host, this.settings);
          break;
        }
        const lim = LIMITS[key];
        if (!lim) break;
        this.settings[key] = Math.max(lim[0], Math.min(lim[1], Number((node as HTMLInputElement).value) / 100));
        this.screens.settingPct(key, Math.round(this.settings[key] * 100));
        this.applySettings();
        saveSettings(this.host, this.settings);
        break;
      }
      case "resume":
        this.resume();
        break;
      case "menu": {
        // v5: quitting a match shows its defeat screen first.
        const gm = this.gm as { forfeit?: () => void } | null;
        if (gm?.forfeit && this.paused) {
          this.paused = false;
          this.sound.hush(false);
          this.sound.resume();
          gm.forfeit();
        } else this.toLobby();
        break;
      }
      case "exit":
        this.host.exit();
        break;
      case "watch":
        this.screens.hide();
        this.view = "game";
        this.returnAt = 0;
        this.loop.setFpsCap(this.spec.tier === 0 ? 30 : 60);
        this.hud.show(true);
        this.hud.clearVerdict();
        this.rig.follow();
        break;
      case "reload":
        location.reload();
        break;

      // Online
      case "join": {
        const input = this.screens.root.querySelector<HTMLInputElement>("input[name=code]");
        const code = normalizeCode(input?.value ?? "");
        if (code.length !== 6) {
          this.playError = "Room codes are six letters.";
          this.showPlay();
          break;
        }
        this.joinCode(code);
        break;
      }
      case "ready":
        this.net?.send({ t: "ready", on: d.on === "1" });
        break;
      case "room":
        this.endRound();
        this.hud.show(false);
        this.setActions(false);
        this.touch.classList.remove("live");
        this.returnAt = 0;
        this.showRoom();
        break;
      case "leave-room":
        this.net?.send({ t: "leave" });
        this.room = null;
        this.endRound();
        this.toLobby();
        break;

      // Lagos Life matches
      case "vmenu":
        this.vError = null;
        this.endRound();
        this.hud.show(false);
        this.setActions(false);
        this.touch.classList.remove("live");
        this.view = "lobby";
        this.stage.setMode("lobby");
        this.showMatchMenu();
        break;
      case "vstake":
        this.vStake = Number(d.stake) || 0;
        this.showMatchMenu();
        break;
      case "vseats":
        this.vSeats = Number(d.seats) || 2;
        this.showMatchMenu();
        break;
      case "vcreate":
        void this.matchCall(() => this.host.matches!.create(this.vStake, this.vSeats));
        break;
      case "vquick":
        void this.matchCall(() => this.host.matches!.quick(this.vStake));
        break;
      case "vjoin": {
        const code = normalizeCode(this.screens.root.querySelector<HTMLInputElement>("input[name=vcode]")?.value ?? "");
        if (code.length !== 6) {
          this.vError = "Match codes are six letters.";
          this.showMatchMenu();
          break;
        }
        void this.matchCall(() => this.host.matches!.join(code));
        break;
      }
      case "vleave":
        this.host.matches
          ?.leave()
          .catch(() => null)
          .then(() => {
            this.vmatch = null;
            this.vError = "You left the match. Your stake went back.";
            this.showMatchMenu();
          });
        break;
    }
  }

  // ── Free For All (SPEC-V3 Phase 4) ──────────────────────────────────────────

  /**
   * The matches' code (modes/v3.ts): its own chunk, fetched once the lobby is
   * up (or when a world is first wanted). Every match starts after a world is
   * built through it, so `v3` is there by then.
   */
  private loadV3(): Promise<V3> {
    return (this.v3p ??= import("../modes/v3").then(
      (m) => (this.v3 = m),
      (e) => {
        this.v3p = null;
        throw e;
      },
    ));
  }

  /** The matches' code or a world couldn't load (offline since the lobby came up): back to Play, saying so. */
  private matchLoadFailed(): void {
    if (this.gm) return;
    this.toLobby();
    this.playError = "Couldn't load the match. Check your connection and try again.";
    this.showPlay();
  }

  /** Naija World for this graphics tier: built once, in slices between frames, then kept. */
  /**
   * v8 (A2): the pre-match's streaming bar: the world build's steps over the last build's count on this phone (the
   * first build eases towards full instead), and an honest seconds-left from the pace so far.
   */
  private buildSteps(id: string): (n: number, done: boolean) => void {
    const key = `world-steps-${id}-${this.spec.tier}`;
    const total = Number(this.host.load(key)) || 0;
    const t0 = performance.now();
    return (n, done) => {
      if (done) {
        this.host.save(key, String(n));
        this.screens.loadProgress(1, 0);
        return;
      }
      const u = total > 0 ? Math.min(0.98, n / total) : 1 - Math.exp(-n / 400);
      const secs = u > 0.05 ? ((performance.now() - t0) / 1000) * ((1 - u) / u) : -1;
      this.screens.loadProgress(u, secs);
    };
  }

  private ensureNaija(map = "naija-world"): Promise<OpenWorld> {
    const tier = this.spec.tier;
    const id = map.startsWith("max-world") ? "max-world" : "naija-world";
    if (this.naija && this.naija.tier === tier && this.naija.id === id) return this.naija.p;
    if (this.naija?.w && !this.gm) this.naija.w.dispose();
    const slot: { tier: Tier; id: string; p: Promise<OpenWorld>; w: OpenWorld | null } = { tier, id, p: Promise.resolve(null as unknown as OpenWorld), w: null };
    slot.p = this.loadV3().then((v) => v.buildOpenWorldIdle(id === "max-world" ? v.buildMaxWorld() : v.buildNaijaWorld(), this.spec, { onStep: this.buildSteps(id) }, id === "max-world" ? 16 : 8)).then((w) => {
      // Low has no grade pass: the look reaches the lights instead.
      if (tier === 0) gradeLights(w.group, LOOKS.naija);
      slot.w = w;
      return w;
    });
    // Couldn't load (offline since boot): forget it, so the next try fetches again.
    slot.p.catch(() => {
      if (this.naija === slot) this.naija = null;
    });
    this.naija = slot;
    return slot.p;
  }

  /**
   * The billboards' ads for a match on `map` (SPEC-V3 §8): asked once at the
   * match's start (the loading screen asks early; a minute's answer is reused).
   * Never asked in Lagos Life.
   */
  private adFeed(map: string): Promise<AdFeed | null> {
    const had = this.adFeeds.get(map);
    if (had && Date.now() - had.at < 60_000) return had.p;
    const p = fetchFeed(this.host, this.host.kind, this.server, map);
    this.adFeeds.set(map, { at: Date.now(), p });
    return p;
  }

  /** What the house boards say: this week's modes, today's Daily Run, the best, the ranks. */
  private houseInfo(family: "ffa" | "dead"): HouseInfo {
    const lang = this.settings.lang;
    const m = this.content.manifest;
    const modes = (m.rotation ?? [])
      .filter(modeOn)
      .map((id) => m.modes.find((d) => d.id === id))
      .filter((d): d is ModeDef => !!d)
      .map((d) => ({ name: d.name[lang] ?? d.name.en, blurb: d.blurb[lang] ?? d.blurb.en }));
    const day = new Date().toISOString().slice(0, 10);
    return { kind: this.host.kind, family, modes, daily: { seed: dailySeed(day), top: this.dailyTop }, top: this.host.kind === "lagoslife" ? this.llTop : [], runTop: this.runTop };
  }

  /** What the session lends a mode (modes/types.ts). */
  private modeHost(): ModeHost {
    if (this.hostObj) return this.hostObj;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    const host: ModeHost = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      rig: this.rig,
      crowd: this.crowd,
      hud: this.hud,
      controls: this.controls,
      sound: this.sound,
      get spec() {
        return g.spec;
      },
      settings: this.settings,
      ui: this.uiRoot,
      get paused() {
        return g.paused;
      },
      draw: (look) => this.draw(look),
      haptic: (k) => this.haptic(k),
      myLook: () => this.myLook(),
      onEnd: (r) => this.onFfaEnd(r),
      saveSettings: () => saveSettings(this.host, this.settings),
      boardFeed: (map) => this.adFeed(map),
      houseInfo: (family) => this.houseInfo(family),
      boardsSeen: (feed, seen) => void reportSeen(this.host.kind, this.server, feed, seen),
    };
    this.hostObj = host;
    return host;
  }

  /** The mode picked on the Play screen, if it can be played that way (the queue has only the featured ones). */
  private ffaPick(): ModeDef | null {
    const list = catalog(this.content.manifest, { xp: this.rankXp }).filter((e) => e.def.family === "ffa" && e.state === "play");
    const rot = this.content.manifest.rotation ?? [];
    const ok = this.playMode === "new" ? list.filter((e) => rot.includes(e.def.id)) : list;
    return (ok.find((e) => e.def.id === this.settings.ffaMode) ?? ok[0])?.def ?? null;
  }

  /** START with Free For All picked. */
  private goFfa(): void {
    const def = this.ffaPick();
    if (this.playMode === "lagos") {
      void this.ensureNaija("naija-world");
      const seen = this.settings.ffaSeen.split(",").filter(Boolean);
      if (!seen.includes("flag-duel")) {
        this.settings.ffaSeen = [...seen, "flag-duel"].join(",");
        saveSettings(this.host, this.settings);
        this.cards.show("flag-duel", () => this.goFfa());
        return;
      }
      this.vError = null;
      this.showMatchMenu();
      return;
    }
    if (!def) {
      this.screens.toast("Pick a mode first.");
      return;
    }
    this.settings.ffaMode = def.id;
    // The first match of a mode: its "How to play" cards first (SPEC-V3 §3.3 #16).
    const seen = this.settings.ffaSeen.split(",").filter(Boolean);
    if (!seen.includes(def.id)) {
      this.settings.ffaSeen = [...seen, def.id].join(",");
      saveSettings(this.host, this.settings);
      this.cards.show(def.id, () => this.goFfa());
      return;
    }
    saveSettings(this.host, this.settings);
    switch (this.playMode) {
      case "solo":
        this.practiceFfa(def);
        break;
      case "new":
        this.chat.clear();
        this.onlineError = null;
        this.endRound();
        this.hud.show(false);
        this.online((net) => {
          void this.ensureNaija(def.map);
          const ranked = this.settings.ranked && rankOf(this.rankXp).k >= DIVISIONS;
          net.send({ t: "fq", m: def.id, ...(ranked ? { r: true } : {}) });
          this.room = null;
          this.showWaiting("Finding players…");
        });
        break;
      case "friends":
        this.chat.clear();
        this.onlineError = null;
        this.online((net) => {
          void this.ensureNaija(def.map);
          net.send({ t: "create", size: def.players.max, m: def.id });
          this.showWaiting("Making your room…");
        });
        break;
    }
  }

  /** Spooky World for this graphics tier, at night: built once, in slices between frames, then kept. */
  private ensureSpooky(): Promise<OpenWorld> {
    const tier = this.spec.tier;
    if (this.spooky && this.spooky.tier === tier) return this.spooky.p;
    if (this.spooky?.w && !this.gm) this.spooky.w.dispose();
    const slot: { tier: Tier; p: Promise<OpenWorld>; w: OpenWorld | null } = { tier, p: Promise.resolve(null as unknown as OpenWorld), w: null };
    slot.p = this.loadV3().then((v) => v.buildOpenWorldIdle(v.buildSpookyWorld(), this.spec, { night: true, onStep: this.buildSteps("spooky-world") })).then((w) => {
      slot.w = w;
      return w;
    });
    slot.p.catch(() => {
      if (this.spooky === slot) this.spooky = null;
    });
    this.spooky = slot;
    return slot.p;
  }

  /** START on Dead Streets: a solo run (its first time, the cards first). */
  private goRun(): void {
    const def = this.content.manifest.modes.find((d) => d.id === "dead-streets");
    if (!def) return;
    this.lastFfa = { kind: "run", def };
    this.leaveOnline();
    this.endRound();
    this.mode = "practice";
    this.showLoading("run", def);
    // Online, the server hands out the run (its seed and the clock); offline it's played, not counted.
    const net = this.net;
    const tok =
      net && net.state === "open"
        ? new Promise<{ id: string; seed: number } | null>((res) => {
            this.runWait = res;
            net.send({ t: "runstart", ...(this.settings.runDaily ? { daily: true } : {}) });
            setTimeout(() => res(null), 2500);
          })
        : Promise.resolve(null);
    void Promise.all([this.ensureSpooky(), tok]).then(([w, k]) => {
      this.runWait = null;
      if (this.screens.name !== "room" || this.room || this.gm) return;
      this.runTok = k;
      // The loadout: a rank weapon only from its rank; this week's mutator (the Daily Run's too).
      const st = this.settings;
      const kk = rankOf(this.rankXp).k;
      const weapon = kk >= divisionIndex(WEAPON_RANK[st.runWeapon as RunWeapon] ?? "rookie-1") ? st.runWeapon : "pistol";
      const loadout = { weapon, perks: st.runPerks, charms: st.runCharms, mods: st.runMods, mutator: runMutator(Date.now()) };
      const runDef = { ...def, modules: { ...def.modules, survival: { ...def.modules.survival, ...loadout } } };
      this.runWeapon = weapon;
      const seed = k?.seed ?? (st.runDaily ? dailySeed(new Date().toISOString().slice(0, 10)) : randomSeed());
      this.beginFfa(this.v3!.FfaMode.run(this.modeHost(), w, runDef, seed, this.host.player.name || "You"));
    }, () => this.matchLoadFailed());
  }

  /** Practice: the mode on your own (there are no bots in Free For All, ever). */
  private practiceFfa(def: ModeDef): void {
    this.lastFfa = { kind: "ffa", def };
    this.leaveOnline();
    this.endRound();
    this.mode = "practice";
    this.showLoading("ffa", def);
    void this.ensureNaija(def.map).then((w) => {
      // Cancelled while it built.
      if (this.screens.name !== "room" || this.room || this.gm) return;
      this.beginFfa(this.v3!.FfaMode.practice(this.modeHost(), w, def, randomSeed(), this.host.player.name || "You"));
    }, () => this.matchLoadFailed());
  }

  /** An online Free For All match starts (or is rejoined): now, or once Naija World is built. */
  private startFfa(start: StartInfo, log: readonly WireEvent[] = [], snap?: MatchSnap): void {
    const net = this.net;
    if (!net) return;
    this.endRound();
    this.mode = "online";
    this.meId = this.seatId ?? net.id;
    const at = Date.now();
    for (const r of start.roster) {
      if (r.id === this.meId) continue;
      this.settings.recent = [{ name: r.name, at, seat: r.id }, ...this.settings.recent.filter((x) => x.name !== r.name)].slice(0, 30);
    }
    const want = start.ffa?.map?.startsWith("max-world") ? "max-world" : "naija-world";
    const w = this.naija?.tier === this.spec.tier && this.naija.id === want ? this.naija.w : null;
    if (!w) {
      this.ffaWait = { start, log: [...log], snap };
      const def = this.content.manifest.modes.find((d) => d.id === start.ffa?.mode);
      if (def) this.showLoading("ffa", def, start.roster.map((r, i) => ({ name: r.name, rank: "", squad: start.ffa?.sq[i] ?? i, me: r.id === this.meId })));
      else this.showWaiting("Building Naija World…");
      void this.ensureNaija(start.ffa?.map).then(
        () => {
          const wait = this.ffaWait;
          if (!wait || !this.naija?.w) return;
          this.ffaWait = null;
          this.openFfa(wait.start, wait.log, wait.snap);
        },
        () => {
          this.ffaWait = null;
          this.matchLoadFailed();
        },
      );
      return;
    }
    this.openFfa(start, log, snap);
  }

  private openFfa(start: StartInfo, log: readonly WireEvent[], snap?: MatchSnap): void {
    const net = this.net;
    const w = this.naija?.w;
    if (!net || !w) return;
    try {
      this.beginFfa(this.v3!.FfaMode.online(this.modeHost(), w, start, this.meId, net, log, snap));
    } catch {
      // A mode this build doesn't have in the same version: the copy would disagree with the server.
      this.toLobby();
      this.playError = "Update the game to play this mode.";
      this.showPlay();
    }
  }

  /** The mode is on: the game view, its loop, its controls. */
  private beginFfa(gm: FfaMode): void {
    // v8 (A2): DROPPING IN: the drop's whoosh as the pre-match gives way.
    if (this.screens.name === "room") this.sound.dropWhoosh();
    if (this.world) this.scene.remove(this.world.group);
    this.hud.clearCourse();
    this.gm = gm;
    this.ffaRes = null;
    this.paused = false;
    this.view = "game";
    this.stage.interactive = false;
    this.flow.reset("play");
    this.screens.hide();
    this.sound.hush(false);
    this.touch.classList.add("live");
    this.setActions(true);
    this.rig.firstPerson = this.settings.firstPerson;
    this.crowd.hideMyHead = this.settings.firstPerson;
    this.hud.setFirstPerson(this.settings.firstPerson);
    this.loop.setStepping(true);
    this.loop.setFpsCap(this.spec.tier === 0 ? 30 : 60);
    if (!this.loop.isRunning && !this.hostPaused) this.loop.start();
    this.board.show(false);
    this.quick.toggle(false);
    this.settings.played++;
    saveSettings(this.host, this.settings);
    this.rotator.prompt();
    this.warmScene();
  }

  /**
   * v8 (B12, the launch check): every shader the match can need, compiled as it starts, not on first use. On a
   * throttled phone the first power-up, the first pickup's glass, the map's far cells each stalled a frame for a
   * quarter to over a second as their programs built. Everything hidden is shown for the compile's walk of the
   * scene (synchronous: nothing is drawn meanwhile) and hidden again; the programs link in the background.
   */
  private warmScene(): void {
    requestAnimationFrame(() => {
      const hidden: Object3D[] = [];
      this.scene.traverse((o) => {
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
      });
      try {
        void this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
      } catch {
        /* a compile failure shows on first use, as before */
      } finally {
        for (const o of hidden) o.visible = false;
      }
    });
  }

  // ── v6 max (3.1): Horde Dash ────────────────────────────────────────────────

  /** A dash, from the start (Run, or Run again on its end card). */
  private goDash(): void {
    this.leaveOnline();
    this.endRound();
    this.mode = "practice";
    if (this.world) this.scene.remove(this.world.group);
    this.hud.clearCourse();
    const st = this.settings.dash;
    void loadOperators().catch(() => {});
    this.dash = new DashMode(this.modeHost(), {
      seed: randomSeed(),
      // v8 (B9): endless: one best, the score (old saves kept times per level: not comparable, not shown).
      best: st.score ?? 0,
      onEnd: (r) => this.onDashEnd(r),
      onAgain: () => this.goDash(),
      onLeave: () => {
        this.toLobby();
        this.showLobby();
      },
    });
    this.paused = false;
    this.view = "game";
    this.stage.interactive = false;
    this.flow.reset("play");
    this.screens.hide();
    this.sound.hush(false);
    this.touch.classList.add("live");
    this.setActions(false);
    this.loop.setStepping(true);
    this.loop.setFpsCap(this.spec.tier === 0 ? 30 : 60);
    if (!this.loop.isRunning && !this.hostPaused) this.loop.start();
    this.board.show(false);
    this.quick.toggle(false);
    this.settings.played++;
    saveSettings(this.host, this.settings);
    this.rotator.prompt();
    this.warmScene();
  }

  /** The dash is over (caught: v8 B9, it's endless): pay CP, the device XP (never the rank), the best, the history. */
  private onDashEnd(r: DashResult): void {
    const st = this.settings;
    const pay = dashCp({ z: r.metres, coins: r.coins });
    st.cp += pay.cp;
    // v8 (B9, the owner: "XP but not rank"): the level's XP on this device; the rank ladder never moves for a run.
    const xp = dashXp({ z: r.metres, coins: r.coins });
    st.xp += xp;
    const best = r.score > (st.dash.score ?? 0);
    if (best) st.dash.score = r.score;
    let day: ReturnType<typeof countDay> = null;
    const got = recordMatch(st.awards, {
      mode: "horde-dash", online: false, ranked: false, won: best, place: best ? 1 : 0, sides: 1, seconds: r.seconds,
      kills: 0, heads: 0, deaths: 1, treasures: 0, uploads: 0, crates: 0, items: 0, boosters: [], downs: 0, helps: 0, swum: 0, hour: new Date().getHours(),
    }, (a: AwardState) => (day = countDay(a)));
    // v7 (2.7): a day streak's reward, if today reached one.
    const dayCp = (day as ReturnType<typeof countDay>)?.cp ?? 0;
    st.cp += dayCp;
    const awardCp = got.reduce((a, u) => a + u.cp, 0) + dayCp;
    st.cp += awardCp;
    st.history = addHistory(st.history, { mode: "Horde Dash", won: best, place: 0, sides: 1, kills: 0, cp: pay.cp + awardCp, online: false, at: Date.now() });
    saveSettings(this.host, st);
    const parts = [...pay.parts.map((p) => `${t(p.label)} +${p.cp}`), ...(awardCp ? [`${t(got.length > 1 ? "Awards" : "Award")} +${awardCp}`] : [])];
    this.dash?.showPay(`${pay.cp + awardCp ? `+${pay.cp + awardCp} CP · ${parts.join(" · ")} · ` : ""}+${xp} XP${best ? ` · ${t("New best!")}` : ""}`);
  }

  private endDash(): void {
    const d = this.dash;
    if (!d) return;
    this.dash = null;
    d.dispose();
    if (this.world) {
      this.scene.add(this.world.group);
      this.scene.fog = this.world.fog;
      this.renderer.setClearColor(this.world.clear);
      this.rig.colliders = this.world.colliders;
    }
    this.camera.far = 900;
    this.camera.updateProjectionMatrix();
    this.controls.enabled = false;
    this.setActions(false);
    this.touch.classList.remove("live");
  }

  /** Free For All is over, or left: put Red Light, Green Light's world back as it was. */
  private endFfa(): void {
    this.ffaWait = null;
    const gm = this.gm;
    if (!gm) return;
    this.gm = null;
    gm.dispose();
    if (this.world) {
      this.scene.add(this.world.group);
      this.scene.fog = this.world.fog;
      this.renderer.setClearColor(this.world.clear);
      this.rig.colliders = this.world.colliders;
    }
    this.camera.far = 900;
    this.camera.updateProjectionMatrix();
    this.controls.enabled = false;
    this.setActions(false);
    this.touch.classList.remove("live");
  }

  /** The match is over: the winner's circle, everyone's places, the XP (it follows from the server). */
  private onFfaEnd(r: ModeResult): void {
    const online: FfaResultView["online"] = r.online ? (this.vPlaying ? "match" : this.room?.kind === "private" ? "private" : "quick") : null;
    const me = r.standings.find((x) => x.me);
    // A Dead Streets run's circle is you alone (the others were the dead).
    const top = r.run ? r.standings.filter((x) => x.me) : r.standings.slice(0, 3);
    const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
    this.ffaRes = {
      mode: r.def.name.en,
      won: r.won,
      place: me?.place ?? 0,
      sides: new Set(r.standings.map((x) => x.squad)).size,
      seconds: r.seconds,
      measure: r.measure,
      rows: r.standings.map((x) => ({ id: x.id, place: x.place, name: x.name, me: x.me, squad: x.squad, objective: x.objective, won: x.won })),
      online,
      matchNote: this.vOutcome,
      xp: online ? this.pendingGain : 0,
      xpNote: null,
      rank: rankOf(this.rankXp),
      rankUp: false,
      ...(r.play ? { play: r.play } : {}),
      ...(r.trail ? { trail: r.trail } : {}),
    };
    this.pendingGain = null;
    // The rewards, line by line (the server's total is the one that counts: it adds the day's first match).
    this.ffaRes.kills = r.kills ?? 0;
    if (r.stats) this.ffaRes.stats = r.stats;
    // v6: CP for every match, COD-style: more for a win, a high place, kills, and a higher rank.
    const pay = cpForMatch({ won: r.won, place: me?.place ?? 0, sides: this.ffaRes.sides, kills: r.kills ?? 0, online: !!online, division: rankOf(this.rankXp).k, seconds: r.seconds });
    this.settings.cp += pay.cp;
    this.ffaRes.cp = pay.cp;
    this.ffaRes.cpParts = pay.parts;
    // v6 max (3.10): the awards: the match's feats counted, what they reached shown, each paying its CP once.
    if (r.feats) {
      const ty = r.run?.tally;
      let day: ReturnType<typeof countDay> = null;
      const got = recordMatch(
        this.settings.awards,
        {
          ...r.feats,
          ranked: !!this.ranked && !!online,
          ...(ty ? { run: { finished: ty.finished, seconds: ty.seconds, kills: ty.kills, heads: ty.headshots, hurt: ty.hurt } } : {}),
        },
        (a: AwardState) => (day = countDay(a)),
      );
      // v7 (2.7): the day streak: today counted (a new day in a row, or a shield's save), its reward if it reached one.
      const d = day as ReturnType<typeof countDay>;
      if (d) {
        const aw = this.settings.awards;
        this.ffaRes.streak = { run: d.day, cp: d.cp, shield: aw.shield > 0, gotShield: d.shield, saved: d.saved, next: nextStreakReward(d.day) };
        if (d.cp > 0) {
          this.settings.cp += d.cp;
          this.ffaRes.cp = (this.ffaRes.cp ?? 0) + d.cp;
          this.ffaRes.cpParts = [...(this.ffaRes.cpParts ?? []), { label: `Day streak ${d.day}`, cp: d.cp }];
        }
      }
      if (got.length) {
        const cp = got.reduce((a, u) => a + u.cp, 0);
        this.settings.cp += cp;
        this.ffaRes.cp = (this.ffaRes.cp ?? 0) + cp;
        this.ffaRes.cpParts = [...(this.ffaRes.cpParts ?? []), { label: got.length > 1 ? `Awards ×${got.length}` : "Award", cp }];
        this.ffaRes.awards = got;
      }
    }
    // v6 max (3.11): the profile's history, and the public card's new numbers.
    this.settings.history = addHistory(this.settings.history, { mode: r.run ? "Dead Streets" : this.ffaRes.mode, won: r.won, place: me?.place ?? 0, sides: this.ffaRes.sides, kills: r.kills ?? 0, cp: this.ffaRes.cp ?? 0, online: !!online, at: Date.now() });
    this.sendCard();
    // v6: the day's chest, until it's opened (on this screen or the next match's).
    const aw = this.settings.awards;
    const chest = chestOffer(this.settings.chest, undefined, aw.day === today() ? aw.run : 0);
    if (chest) this.ffaRes.chest = { ...chest, run: aw.day === today() ? aw.run : 0, shield: aw.shield > 0 };
    if (online && !r.run && me) {
      this.ffaRes.rewards = xpParts({
        players: this.ffaRes.sides,
        place: me.place,
        won: r.won,
        stayed: true,
        objective: me.objective,
        objectiveTop: Math.max(0, ...r.standings.map((x) => x.objective)),
        kills: r.kills ?? 0,
        ...(r.bounties ? { bounties: r.bounties } : {}),
        seconds: r.seconds,
        ...(this.ranked ? { ranked: true } : {}),
      });
    }
    if (r.won) this.settings.wins++;
    // Today's challenges (v3's list while Ball Haunt is hidden).
    const d = this.settings.daily;
    this.ffaRes.completed = [
      ...addProgress(d, "matches", 1),
      ...(r.won && !r.run ? addProgress(d, "wins", 1) : []),
      ...(r.online && !r.run ? addProgress(d, "online", 1) : []),
      ...(r.run ? [...addProgress(d, "runs", 1), ...addProgress(d, "zombies", r.run.tally.kills)] : []),
    ];
    // A Dead Streets run: its line, your best here, and the server's check.
    if (r.run) {
      const ty = r.run.tally;
      const secs = ty.finished ? ty.seconds : r.seconds;
      this.ffaRes.mode = "Dead Streets";
      this.ffaRes.measure = "";
      this.ffaRes.runLine = `${ty.finished ? `${t("At the Mast in")} ${fmtTime(secs)}` : `${Math.round(ty.route * 100)}% ${t("of the way")}`} · ${ty.kills} ${t("down")} · ${ty.headshots} ${t("head shots")}`;
      if (ty.finished && (!this.settings.runBest || secs < this.settings.runBest)) {
        this.settings.runBest = Math.round(secs);
        // Your best run's ghost (§3.4 #12): kept on this phone.
        saveGhost(this.host, r.run.trace);
      }
      const medal = medalOf(ty);
      const flawless = ty.finished && ty.hurt <= 0;
      if (medal || flawless) this.ffaRes.runLine += ` · ${medal ? t(medal[0].toUpperCase() + medal.slice(1)) : ""}${flawless ? ` ${t("Flawless")}` : ""}`;
      if (!ty.finished) {
        const tr = r.run.trace;
        if (tr.length >= 4) this.settings.runDeaths = [...this.settings.runDeaths, [tr[tr.length - 3], tr[tr.length - 2]] as [number, number]].slice(-30);
      }
      this.ffaRes.runMap = { trace: r.run.trace, deaths: this.settings.runDeaths, missed: r.run.missed };
      const net = this.net;
      const tok = this.runTok;
      this.runTok = null;
      if (tok && net && net.state === "open") {
        this.ffaRes.runNote = t("Checking your run…");
        this.ffaRes.online = "quick";
        const pts = r.run.trace;
        for (let i = 0; i < pts.length; i += 540) net.send({ t: "runpart", id: tok.id, pts: pts.slice(i, i + 540) });
        net.send({ t: "runend", id: tok.id, secs: Math.round(secs * 10) / 10, fin: ty.finished, kills: ty.kills, heads: ty.headshots, route: Math.round(ty.route * 1000) / 1000, wp: this.runWeapon, charm: ty.charm });
      } else this.ffaRes.runNote = t("Played offline: not counted");
    }
    // The Form badge (§10.18): online matches only.
    if (online) this.settings.form = ((r.won ? "W" : "L") + this.settings.form).slice(0, 5);
    this.endFfa();
    this.hud.show(false);
    this.view = "lobby";
    this.stage.setMode("podium");
    this.stage.setPodium(top.map((x) => x.look), top.map((x) => KITS[x.look.hoodie % KITS.length]), top.findIndex((x) => x.me));
    this.stage.interactive = false;
    this.flow.reset("post");
    this.returnAt = online === null || online === "quick" ? performance.now() + RETURN_AFTER * 1000 : 0;
    // v4: the cinematic's sting (the win/lose cue at the match's end was the short one).
    if (this.ffaRes.won) this.sound.victory();
    else this.sound.defeat();
    this.screens.ffaResults(
      this.ffaRes,
      top.map((x) => ({ name: x.name, line: r.measure ? `${fmt(x.objective)}` : x.won ? "Won" : "", me: x.me })),
      this.returnAt ? RETURN_AFTER : 0,
    );
    this.loop.setFpsCap(30);
    saveSettings(this.host, this.settings);
    this.maybeGetApp(r.seconds);
  }

  /**
   * One click from X (v5, 3.4): a link with ?play (or ?play=<mode>) opens on
   * one big button over the lobby; a tap plays that mode at once, a practice
   * on the big world (no account, no queue, no How to Play first).
   */
  private linkWait = false;

  private fromLink(): void {
    const want = linkPlay();
    if (want === null || !familyOn("ffa")) return;
    const open = catalog(this.content.manifest, { xp: this.rankXp }).filter((e) => e.state === "play" && e.def.family === "ffa" && !e.def.tags?.includes("staked"));
    const def = open.find((e) => e.def.id === want)?.def ?? open.find((e) => e.def.id === this.content.manifest.rotation[0])?.def ?? open[0]?.def;
    if (!def) return;
    this.linkWait = true;
    void tapToPlay(this.uiRoot, def.name.en, getLang() === "pcm" && def.blurb.pcm ? def.blurb.pcm : def.blurb.en).then(() => {
      this.linkWait = false;
      if (this.gm || this.screens.name !== "lobby") return;
      const seen = this.settings.ffaSeen.split(",").filter(Boolean);
      if (!seen.includes(def.id)) this.settings.ffaSeen = [...seen, def.id].join(",");
      this.settings.game = "ffa";
      this.settings.ffaMode = def.id;
      saveSettings(this.host, this.settings);
      this.sound.unlock();
      this.practiceFfa(def);
    });
  }

  /** Between matches in a browser, after a few minutes of play: the app is the full game (once a day at most). */
  private maybeGetApp(seconds: number): void {
    if (this.host.kind !== "web") return;
    this.settings.webSeconds += Math.max(0, Math.round(seconds));
    saveSettings(this.host, this.settings);
    if (!getAppDue(this.settings)) return;
    setTimeout(() => {
      if (this.gm || !["results", "lobby"].includes(this.screens.name)) return;
      showGetApp(this.uiRoot, this.settings, () => saveSettings(this.host, this.settings));
    }, 4200);
  }

  /** START on the play screen. */
  private go(): void {
    if (this.settings.game === "runner") return this.goDash();
    // A saved pick of a game now switched off falls through to one that's on.
    if (this.settings.game === "survival" && familyOn("survival")) return this.goRun();
    if (!familyOn("ffa") && familyOn("survival")) return this.goRun();
    this.goFfa();
  }

  private lobbyTab(tab: LobbyTab): void {
    switch (tab) {
      case "lobby":
        this.closePanel();
        break;
      case "loadout":
        this.showLoadout();
        break;
      case "store":
        this.showStore();
        break;
      case "friends":
        this.friendsTab = "friends";
        this.showFriends();
        break;
      case "clan":
        this.frame("right-panel");
        this.screens.clan();
        break;
      case "board":
        this.frame("right-panel");
        this.screens.boardLoading();
        this.host
          .leaderboard()
          .then((b) => this.screens.name === "board" && this.screens.board(b, null))
          .catch((e) => this.screens.name === "board" && this.screens.board(null, e));
        break;
    }
  }

  private applySettings(): void {
    const s = this.settings;
    this.sound.setLevels(s.master, s.music ? s.musicVol : 0, s.sound ? s.sfxVol : 0);
    if (getLang() !== s.lang) {
      // Whatever is already on screen (the HUD, the buttons) follows at once.
      setLang(s.lang);
      translateTree(this.uiRoot);
    }
    this.rotator?.set(s.rotate);
    this.fx.setBlood(s.blood);
    this.rig.shakeEnabled = s.shake;
    this.rig.autoCenter = s.autoCam;
    this.rig.invertY = s.invertY;
    this.rig.sensH = s.sensH * s.sens;
    this.rig.sensV = s.sensV * s.sens;
    this.stage?.setLightMode(s.lightMode);
    this.controls.oneThumb = s.oneThumb;
    this.sound.voice.enabled = s.voice && s.sound;
    this.controls.setLayout(s.leftHanded, s.moveStick === "fixed", s.ctlLayout);
    // Touch look: "Camera sensitivity" scales both axes; the horizontal and vertical sliders (0.3 = 1×) each axis.
    this.controls.setPad(s.sens, s.sensH / 0.3, (s.sensV / 0.3) * 0.8, s.lookAccel, s.lookDead, s.lookDot, s.fireAim);
    this.controls.mouseMode = s.mouseLook;
    this.controls.setStyle(s.stickSize, s.stickOpacity, s.sprintMode);
    this.hud.map.setSize(s.mapSize);
    this.hud.setFeedOn(s.killFeed);
    this.wheel.setSlots(s.wheel.length === 8 ? s.wheel : DEFAULT_WHEEL);
    const spec = tierSpec(s.graphics, this.renderer.getContext(), this.autoCap);
    if (spec.tier !== this.spec?.tier || spec.name !== this.spec?.name) {
      const changed = !!this.spec && spec.tier !== this.spec.tier;
      this.spec = spec;
      this.renderer.shadowMap.enabled = spec.shadows;
      // Medium: basic shadows; High: full, soft (SPEC-V2 §6.3).
      this.renderer.shadowMap.type = spec.tier === 2 ? PCFSoftShadowMap : PCFShadowMap;
      this.crowd.tier = spec.tier;
      this.crowd.setShadows(spec.shadows);
      this.stage?.setSpec(spec);
      ensureScanLevels(spec.tier);
      if (changed && this.stage) this.stage.setLook(this.myLook(), this.settings.lobbyPose);
    }
    this.quality.setMode(s.graphics === "low" ? "saver" : s.graphics === "high" || s.graphics === "max" ? "sharp" : "auto");
    if (this.gm && !this.paused) this.loop.setFpsCap(this.spec.tier === 0 ? 30 : 60);
  }

  private haptic(kind: Parameters<Host["haptic"]>[0]): void {
    if (this.settings.haptics) this.host.haptic(kind);
  }

  private resize(): void {
    const { w, h } = gameSize();
    // Setting a canvas's size clears it, even to the size it has: only when it really changed (a phone's address bar fires this a lot).
    const sz = this.renderer.getSize(this.sizeNow);
    if (sz.x !== w || sz.y !== h) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // The brief's 65° is a landscape lens; a portrait phone needs a wider one
    // to see the street (horizontal view kept near the landscape one).
    this.rig.baseFov = w / h < 0.7 ? 82 : w / h < 1 ? 74 : 65;
    this.camera.updateProjectionMatrix();
    if (this.stage) this.stage.aspect = w / h;
    if (this.world) this.sizeParticles();
    // Before start() nothing is on screen yet (the boot cover is up): the first frame draws it.
    if (!this.loop?.isRunning && this.started) this.renderOnce();
  }

}

/** Two extras that can't be worn together (one head item, one face item). */
function conflicts(a: ExtraId, b: ExtraId): boolean {
  const head: ExtraId[] = ["fila", "gele", "headset"];
  const face: ExtraId[] = ["shades", "glasses"];
  return (head.includes(a) && head.includes(b)) || (face.includes(a) && face.includes(b));
}

function stickEl(): HTMLDivElement {
  const s = document.createElement("div");
  s.className = "stick";
  s.setAttribute("aria-hidden", "true");
  // A centre dot for reference, the thumb, and (move stick) your stamina above it.
  s.innerHTML = `<i class="dot"></i><i class="knob"></i><i class="bar"><b></b></i>`;
  return s;
}

/** v8 (A2): the pre-match's three tips, for this mode (short, one line each). */
function loadTips(kind: "ffa" | "run", def: ModeDef, guns: boolean): string[] {
  if (kind === "run") return ["Watch your torch battery: it is your life.", "Hear the drum? Find cover, now.", "Head shots drop the dead fastest."];
  const m = def.modules as Record<string, unknown>;
  const tips: string[] = [];
  if (m.treasure) tips.push("Treasures hide in chests. Carry them to a scan machine to upload.");
  if (m.flags) tips.push("Find the flag in the stash spots and hold it.");
  if (m.zone) tips.push("The zone closes in. Stay outside too long and the sky finishes you.");
  if (guns) tips.push("Aim (ADS) slows you but tightens your spread.");
  tips.push("Pick up armour plates: more plates, harder to drop.");
  tips.push("Billboards show this week's events.");
  return tips.slice(0, 3);
}


