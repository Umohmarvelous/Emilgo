// Free For All (SPEC-V3 §4, §9; Phase 4) behind the GameMode seam: one
// match on Naija World — online (a copy of the server's match, net/
// onlineMatch.ts) or a practice walk on your own (a local match, no bots:
// there are none, ever). The shared match scene draws the zone, the items and
// Airfall (world/matchScene.ts); the Free For All view adds melee and the
// flags (world/ffa.ts), and the cars their own (world/vehicles.ts: driving
// pulls the camera back and swings it behind the car); the session lends the renderer, the people, the HUD
// and the controls (modes/types.ts).

import { Birds, Vultures } from "../maps/birds";
import { Vector3 } from "three";

import { RADIO_IDS, RADIO_NAME, type RadioId } from "../audio/radio";
import { GROWTH, GUN_KINDS, GUNS, HARMATTAN, MOVE, VEHICLES } from "../config";
import { ITEM_DEFS, portalAct } from "../content/items";
import { type ModeDef } from "../content/modes";
import { Rng } from "../core/rng";
import { camArm } from "../settings";
import type { Contestant } from "../game/core/body";
import { KIT, KIT_DEFAULT, wornFrom, type Worn } from "../shop/kit";
import { Match, settingsOf, weeklyMutator, type MatchWorld } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import type { CaptureModule } from "../game/modules/capture";
import type { FlagsModule } from "../game/modules/flags";
import type { GadgetsModule } from "../game/modules/gadgets";
import type { MeleeModule } from "../game/modules/melee";
import type { HarmattanModule } from "../game/modules/harmattan";
import type { VehiclesModule } from "../game/modules/vehicles";
import { LOOKS, type GradeLook } from "../graphics/grade";
import { MUTATOR_NAME } from "../game/weekly";
import type { OpenWorld } from "../maps/open/build";
import { matchWorldOf } from "../maps/open/matchWorld";
import type { NetClient } from "../net/client";
import type { MatchSnap, MatchSync, WireEvent } from "../net/matchWire";
import { OnlineMatch } from "../net/onlineMatch";
import type { ServerMsg, StartInfo } from "../net/protocol";
import { fromWire, type WireLook } from "../shop/catalog";
import type { MapMark } from "../ui/hud";
import type { AirfallModule } from "../game/modules/airfall";
import type { AdFeed } from "../net/ads";
import { BillboardView } from "../world/billboards";
import type { ItemsModule } from "../game/modules/items";
import type { TreasureModule } from "../game/modules/treasure";
import type { ZoneModule } from "../game/modules/zone";
import { gunStats, HIT_KINDS, type GunsModule } from "../game/modules/guns";
import { CombatHud, GUN_NAMES } from "../ui/combat";
import { avatarInner } from "../ui/avatars";
import { Juice } from "../ui/juice";
import { rankOf } from "../rank/ladder";
import { FieldKit, leftLine, type ZombieBar } from "../ui/fieldkit";
import { Vitals } from "../ui/vitals";
import { armourTier, KITS } from "../world/human/gear";
import { WorldSound } from "../audio/world";
import { emittersOf, Scenery } from "../world/scenery";
import { GunsView } from "../world/gunsView";
import { SpidersView } from "../world/spidersView";
import type { RunModule } from "../game/modules/run";
import { LEAP, SPIDERS, SURGE, spiderAt, type Spider, type SpidersModule } from "../game/modules/spiders";

const _sp = { x: 0, z: 0 };
const _mz: [number, number, number] = [0, 0, 0];
/** The operator's own pick (FfaMode.autoAim): how far he looks for a mannequin (m, and never past his gun's range), how
 *  far to either side of the camera (rad), and how fast his aim swings to one (rad/s). */
const AUTO_REACH = 60;
const AUTO_SIDE = 1.15;
const AUTO_TURN = 7;
import { HitFlash } from "../world/hitFlash";
import { PALETTE, TeamMarks, type TeamBody } from "../world/teamMarks";
import { KillCam, type KillCamFrame } from "../world/killCam";
import { ReplayOverlay } from "../ui/replay";
import { getLang, t } from "../ui/i18n";
import { PING_LINES } from "../ui/quickchat";
import { gameSize } from "../ui/rotate";
import { PlayHud } from "../ui/play";
import { accentOf } from "../world/crowd";
import { displacement, FfaView, PLAY_SCORE, PROP_NAME } from "../world/ffa";
import { el, esc, fmtTime } from "../ui/dom";
import { randomLook, type Look } from "../world/human/wardrobe";
import { MatchScene } from "../world/matchScene";
import { GadgetView } from "../world/gadgets";
import { ModesView } from "../world/modesView";
import { TreasureView } from "../world/treasure";
import { RunView } from "../world/runView";
import { GrowthView } from "../world/growth";
import "../ui/run.css";
import { PEAK_S, POWER_CSS, PowerView, RISE_SECONDS, SLOW_S } from "../world/power";
import { PICK_SWING_S } from "../world/pickupFx";
import { WaterFx } from "../world/water";
import { AimAssist, STEADY_SIDE, STEADY_UP, type AssistTarget } from "../input/aimAssist";
import { VehicleView } from "../world/vehicles";
import type { GameMode, ModeHost, ModeResult } from "./types";

/** Seconds from the end to the results: the last moment, seen. */
const RESULTS_AFTER_MS = 3500;

const worlds = new WeakMap<OpenWorld, Map<string, MatchWorld>>();

/** The match's world for a map ("naija-world", "naija-world:market"), on this phone's copy of Naija World. */
export function matchWorldFor(world: OpenWorld, map: string): MatchWorld {
  let byMap = worlds.get(world);
  if (!byMap) worlds.set(world, (byMap = new Map()));
  let w = byMap.get(map);
  if (!w) byMap.set(map, (w = matchWorldOf(world.layout, world.space, map)));
  return w;
}

/** Where the match comes from: the server's (a copy), or a practice walk here. */
interface Source {
  readonly def: ModeDef;
  readonly match: Match;
  readonly me: Contestant | null;
  readonly measures?: readonly number[];
  setInput(x: number, z: number): void;
  setButtons(sprint: boolean, stance: 0 | 1 | 2, jump: number, tac?: boolean): void;
  setActions(attack: number, grab: number): void;
  setMatchButtons(brace: boolean, interact: number, hold: boolean, pack: number): void;
  /** Guns (v4): the camera's aim and the gun buttons. */
  setAim(yaw: number, pitch: number, trigger: boolean, ads: boolean, reload: number, swap: number): void;
  step(dt: number): void;
  drain(): MatchEvent[];
  dispose(): void;
}

/** Practice: the mode on your own, refereed here. */
class LocalSource implements Source {
  readonly match: Match;
  readonly me: Contestant;

  constructor(readonly def: ModeDef, seed: number, world: MatchWorld, name: string) {
    // A staked match has no weekly mutator.
    const mu = def.tags?.includes("staked") ? undefined : weeklyMutator(Date.now());
    this.match = new Match({ seed, world, settings: settingsOf(def, false, mu), contestants: [{ id: "me", name, bot: false }], countdown: 3 });
    this.me = this.match.contestants[0];
  }

  setInput(x: number, z: number): void {
    this.match.setInput("me", x, z);
  }
  setButtons(sprint: boolean, stance: 0 | 1 | 2, jump: number, tac = false): void {
    this.match.setButtons("me", sprint, stance, jump, tac);
  }
  setActions(attack: number, grab: number): void {
    this.match.setActions("me", attack, grab);
  }
  setMatchButtons(brace: boolean, interact: number, hold: boolean, pack: number): void {
    this.match.setBrace("me", brace);
    this.match.setInteract("me", interact, hold);
    this.match.setPack("me", pack);
  }
  setAim(yaw: number, pitch: number, trigger: boolean, ads: boolean, reload: number, swap: number): void {
    this.match.setAim("me", yaw, pitch, trigger, ads, reload, swap);
  }
  step(dt: number): void {
    this.match.step(dt);
  }
  drain(): MatchEvent[] {
    return this.match.drain();
  }
  dispose(): void {}
}

const _bar = new Vector3();
const _fwd = new Vector3();
const _shotAt = new Vector3();
const _shotLook = new Vector3();
const _rigAt = new Vector3();
const _rigLook = new Vector3();
const smooth01 = (x: number): number => x * x * (3 - 2 * x);
/** v8 (B9, v7 3.4): a respawn's drop: from this high (m), falling for DROP_S, then the landing and the rise. */
const DROP_H = 18;
const DROP_S = 0.75;
const DROP_DONE = 1.5;

/** The winning-streak glow on someone's clothes. */
const STREAK_GLOW = 0x5a3c00;

/** A squad ping stays on the map this long (s). */
const PING_SHOW = 8;

/** How far off you can hear someone walking, metres. */
const STEP_RANGE = 38;

const _spAt = { x: 0, z: 0 };
export class FfaMode implements GameMode {
  over = false;
  private src: Source;
  private readonly ms: MatchScene;
  /** v11: the camera's yaw before your walk through a portal (it goes back there after). */
  private pcamYaw: number | null = null;
  private readonly view: FfaView;
  private readonly cars: VehicleView | null;
  private readonly gadgets: GadgetView;
  private readonly modes6: ModesView;
  /** Treasure Hunt's boxes, relics and machine (that mode only). */
  private readonly treasure: TreasureView | null;
  /** 8 Dec 2026 (C14): Play Solo's terminal run (world/runView.ts). */
  private readonly runView: RunView | null;
  /** v5: grown bodies' fiercer look; the Map Print (whether it opened the full map). */
  private readonly growth: GrowthView;
  /** v6 max (3.2): the boosters' transformation, and camouflage. */
  private readonly power: PowerView;
  /** v6 max (3.5): swimming, splashes and ripples. */
  private readonly water: WaterFx;
  /** v6 max: your rise's camera: where it started (yaw, arm), or null. */
  /** v8 (B5): your rise's shot: the side of you it films from (a heading), chosen clear of walls at the start. */
  private powerCam: { dir: number } | null = null;
  /** v8 (B9, v7 3.4): bodies dropping back in after a respawn: index → when (performance.now ms). */
  private readonly drops = new Map<number, number>();
  /** v8 (B6): your orbit pickup's 360° camera (the rig's yaw, arm and pitch to come back to), when you stood still. */
  private pickCam: { yaw: number; arm: number; pitch: number } | null = null;
  private printOpened = false;
  /** The announcer's last look: seconds left, and whether you were outside the circle. */
  private lastLeft = Infinity;
  private wasOut = false;
  /** Rivals you killed this match. */
  private kills = 0;
  /** v7 (H10): bounties claimed. */
  private bounties = 0;
  /** v8 (A1): the end screen's stats: damage you dealt rivals, your peak armour, when you first went down, who did it. */
  private readonly stat = { damage: 0, armour: 0, downAt: -1, killer: null as { who: string; how: string; m: number; heads: number } | null, headsTaken: 0 };
  /** v6 max (3.10): what you did this match, for the awards (rank/awards.ts MatchFeats). */
  private readonly feats = { heads: 0, deaths: 0, deadAt: -9, treasures: 0, uploads: 0, crates: 0, items: 0, boosters: [] as string[], downs: 0, helps: 0, swum: 0 };
  /** Dead Streets' screen side (a run only). */
  /** The billboards (SPEC-V3 §8), this match's ads once they come, and whether their seconds have been sent. */
  private readonly boards: BillboardView | null;
  private boardFeed: AdFeed | null = null;
  private boardsSent = false;
  private gone = false;
  private dimmed = 0;
  /** The Harmattan: the dust now (eased), as last set on the world; in a storm; whose siren has sounded. */
  private dust = 0;
  private dustSet = 0;
  private inStorm = false;
  private sirenAt = -1;
  private readonly dimLook = { ...LOOKS.naija };
  /** 7 Dec 2026: the light / dark setting the world was last told (−1 not yet), and the night shown (0 … 1). */
  private nightWant = -1;
  private nightShown = -1;
  /** The Africa world's grade between its day and its night. */
  private readonly nightLook = { ...LOOKS.africa, lift: [...LOOKS.africa.lift] as [number, number, number], gain: [...LOOKS.africa.gain] as [number, number, number] };
  /** The car you were in last frame (−1: none), and your radio's station. */
  private inCar = -1;
  private station: RadioId | null = null;
  private readonly play = new PlayHud();
  /** Guns (v4): the guns drawn, and the gun HUD (Free For All's shooter modes only). */
  private readonly gunsView: GunsView | null;
  /** v10: the spiders (riding with the guns). */
  private readonly spiders: SpidersView | null;
  /** v10: when the spiders' warning was last in the feed (seconds of play). */
  private spiderSaid = -99;
  private readonly combat: CombatHud | null;
  /** v7 (3.1): the big shooters' vitals (a health bar, armour plates) and ALIVE · KILLS under the map; guns only. */
  private readonly vitals: Vitals | null;
  /** v6 2.11: the kill cam (the shooter modes; Dead Streets' zombies have none), its tag, what it says, and on screen. */
  private readonly killCam: KillCam | null;
  private readonly kcUi: ReplayOverlay | null;
  private kcCard = { who: "", what: "" };
  /** v8 (A19): the flocks in the sky. */
  private readonly birds: Birds | null;
  /** v10 (row 15): the Africa world's vultures, by day. */
  private readonly vultures: Vultures | null;
  private kcOn = false;
  private dryAt = 0;
  private autoTick = 0;
  /** v10 (row 4): the aim assist, its targets (reused), how steady the gun is held now. */
  private readonly assist = new AimAssist();
  private readonly assistTargets: AssistTarget[] = [];
  private steady = 0;
  private stepAt = new Float32Array(0);
  /** v8 (B10): the half-stride each body was on (a footstep as it changes: a heel strike), and your fall's speed. */
  private stepHalf = new Int8Array(0);
  private fallV = 0;
  private wasAir = false;
  private wasTac = false;
  private adsWas = false;
  private slotWas = -1;
  private winded = false;
  private autoWas = false;
  /**
   * 10 Dec 2026 (the owner: "let my operator start shooting the mannequin from a far distance, train my operator to
   * find and shoot any mannequin in front of it and can also turn a little to his side to shoot any enemy which is
   * the mannequin coming from his side"): with Auto-shoot on, the operator picks his own mannequin, the nearest in
   * sight within his gun's reach, ahead or up to AUTO_SIDE to either side of where the camera looks; the shot's aim
   * (and so his body and gun) swings to it at AUTO_TURN rad/s, and he fires once lined up. The camera stays yours.
   */
  private autoAim: { id: number; yaw: number; pitch: number; ready: boolean } | null = null;
  private autoYaw = 0;
  private autoPitch = 0;
  /** The aim sent this frame (the crosshair's, or the operator's own pick). */
  private aimYawNow = 0;
  private aimPitchNow = 0;
  /** HUD A (v4 Phase 3): the watch, the plates, the edges, the zombies' bars. */
  private readonly fk = new FieldKit();
  /** v9: damage numbers, hit-direction arcs, badges (ui/juice.ts). */
  private readonly juice = new Juice();
  /** 7 Dec 2026: what your rounds land on blinks white. */
  private readonly flash = new HitFlash();
  /** 7 Dec 2026 (B19): squads' colours: chevrons over heads, rings at feet, bands and a badge on the body. */
  private teams: TeamMarks | null = null;
  private readonly teamBodies: TeamBody[] = [];
  private readonly teamSeen: { at: number; on: boolean }[] = [];
  /** v9: each body's armour as last seen (an armour break), your kills' times (streaks), who last dropped you. */
  private readonly lastAr = new Map<string, number>();
  private readonly killTimes: number[] = [];
  private lastKiller: string | null = null;
  private firstBloodDone = false;
  /** When each body was last hurt (seconds of play): its health bar shows for 3 s. */
  private zHitAt = new Float32Array(0);
  private readonly zBars: ZombieBar[] = [];
  /** v4 Phase 8: the places' sounds and the score; the turbines' rotors. */
  private readonly worldSound: WorldSound;
  private readonly scenery: Scenery;
  private actionAt = -99;
  private readonly focus = new Vector3();
  private readonly marks: MapMark[] = [];
  private readonly looks: Look[];
  private press = 0;
  private hold = false;
  private packN = 0;
  private packAct = 0;
  private endAt = -1;
  /** The play of the game so far, and your trail for the heat map. */
  private best = { score: 0, text: "" };
  private readonly trail: [number, number, number][] = [];
  private trailAt = 0;
  private lastCount = -1;
  /**
   * E8 (8 Dec 2026 night, the owner: "make it very visually appealing and cinematic and epic"): the drop-in (through
   * the countdown the camera swoops down from high and wide onto you, the mode's title between letterbox bars) and the
   * finish (the camera circles you slowly till the results; offline, the winning moment in slow motion).
   */
  private introYaw = Number.NaN;
  private introDone = false;
  private introEl: HTMLElement | null = null;
  private slowUntil = 0;
  private readonly boostChip = document.createElement("div");
  private readonly boostName = document.createElement("b");
  private readonly boostBar = document.createElement("i");
  /** F4: when the surge lands (performance.now ms), 0 none. */
  private surgeAt = 0;
  private spectate = -1;
  /** The spectators' Airfall vote panel (§10.6), and which vote it shows (−1: hidden). */
  private readonly voteEl = el("div", "airvote glass");
  private voteFor = -1;
  private voteKey = "";
  /** Squad pings on the map (§10.7): what, where, until when (seconds of play). */
  private readonly pings: { k: number; x: number; z: number; until: number }[] = [];

  private constructor(
    private readonly host: ModeHost,
    private readonly world: OpenWorld,
    src: Source,
    wire: readonly (WireLook | undefined)[],
    private readonly online: { net: NetClient; myId: string } | null,
  ) {
    this.src = src;
    const m = src.match;
    const me = src.me!;
    const h = host;
    // Everyone in their own clothes (Free For All has no match suit); strangers as the seed dresses them.
    const rng = new Rng(m.seed ^ 0x5eed);
    // The operator's kits (shop/kit.ts): yours (what you have), what the others' phones sent, a bot's from the seed
    // (a hair or a skin now and then, so a match isn't twenty of the same warrior).
    const kits: Worn[] = m.contestants.map((c, i) => {
      if (c === me) return h.myKit();
      if (wire[i]) return wornFrom(wire[i]!.fg);
      const r = new Rng((m.seed ^ 0xf19) + i * 7919), w = { ...KIT_DEFAULT };
      for (const slot of ["hair", "skin", "face", "back"] as const) {
        const pool = KIT.filter((k) => k.slot === slot && k.id !== KIT_DEFAULT[slot]);
        if (r.next() < (slot === "face" ? 0.1 : 0.35)) w[slot] = pool[Math.floor(r.next() * pool.length)].id;
      }
      return w;
    });
    const looks: Look[] = m.contestants.map((c, i) => (c === me ? h.myLook() : wire[i] ? fromWire(wire[i]!) : randomLook(new Rng((rng.next() * 1e9) ^ (i * 977)))));
    this.looks = looks;
    h.crowd.setup(looks, me.index);
    // The streak glow (§10.18): 3 wins in a row or more, as the server's profile says.
    wire.forEach((w, i) => {
      if ((w?.st ?? 0) >= 3) h.crowd.setTint(i, null, STREAK_GLOW);
    });
    h.crowd.hideMyHead = h.rig.firstPerson;
    // v4: everyone a tactical operator (their kit by their colours).
    m.contestants.forEach((_c, i) => {
      h.crowd.setGear(i, KITS[looks[i].hoodie % KITS.length], 0);
      h.crowd.setKit(i, kits[i]);
    });

    // The world, its sky, and the camera's walls.
    h.scene.add(world.group);
    h.scene.fog = world.fog;
    h.renderer.setClearColor(world.clear);
    h.camera.far = world.view + 40;
    h.camera.updateProjectionMatrix();
    h.rig.wallX = Infinity;
    h.rig.dollZ = -1e6;
    h.rig.colliders = [];
    h.rig.near = (x, z, r) => world.space.camBoxes(x, z, r);
    // v9 (row 17): and above the hills.
    const terrain = world.layout?.terrain;
    h.rig.ground = terrain ? (x, z) => terrain.at(x, z) : null;

    this.ms = new MatchScene({
      tier: h.spec.tier,
      view: world.view,
      ground: "dust",
      crowd: h.crowd,
      hud: h.hud,
      play: this.play,
      sound: h.sound,
      me: me.index,
      printsAt: (x, z, feet) => {
        const s = world.space.surfaceAt(x, z, feet);
        return s !== "puddle" && s !== "metal";
      },
      ...(terrain ? { groundAt: (x: number, z: number) => terrain.at(x, z) } : {}),
      // v10: the dust-snap waits while a kill cam is coming or playing (it borrows the bodies).
      holdSnaps: () => this.killCam?.busy ?? false,
    });
    this.view = new FfaView({ crowd: h.crowd, hud: h.hud, sound: h.sound, me: me.index, layer: h.ui, places: world.layout.landmarks });
    // v6 max (3.11): text chat in an online match (the room's chat: the server cleans every line).
    h.controls.chatBtn.hidden = !online;
    h.scene.add(this.ms.group, this.view.group);
    this.cars = m.module<VehiclesModule>("vehicles") ? new VehicleView({ crowd: h.crowd, sound: h.sound, rig: h.rig, me: me.index, stands: m.world.fuel ?? [] }) : null;
    if (this.cars) h.scene.add(this.cars.group);
    this.gadgets = new GadgetView({ crowd: h.crowd, hud: h.hud, sound: h.sound, me: me.index });
    // v8 (A19): the flocks from Ball Haunt's sky, crossing Free For All's (by day: not Dead Streets' night, not Lights Out).
    this.birds = !m.module("blackout") ? new Birds(m.seed, 0, true) : null;
    this.vultures = world.layout.props?.length && h.settings.lightMode !== "dark" && !m.module("blackout") ? new Vultures() : null;
    if (this.vultures) h.scene.add(this.vultures.group);
    // v10 (row 15): the night's thunder, heard here.
    world.onThunder = (d) => h.sound.thunder(d);
    // v11 (row 9): the Africa night's crickets.
    // (the night bed: set with the live switch, in update)
    if (this.birds) h.scene.add(this.birds.group);
    h.scene.add(this.gadgets.group);
    this.modes6 = new ModesView({ crowd: h.crowd, hud: h.hud, sound: h.sound, me: me.index });
    h.scene.add(this.modes6.group);
    this.treasure = m.module("treasure") ? new TreasureView({ hud: h.hud, sound: h.sound, me: me.index, layer: h.ui, tier: h.spec.tier }) : null;
    this.runView = m.module("run") ? new RunView({ me: me.index, tier: h.spec.tier, layer: h.ui, juice: this.juice, sound: h.sound, haptic: (k) => h.haptic(k) }) : null;
    if (this.runView) h.scene.add(this.runView.group);
    this.growth = new GrowthView(h.crowd);
    this.power = new PowerView(h.crowd, this.ms.pickFx, h.spec.tier);
    h.scene.add(this.power.group);
    // F18: the booster's chip: its name and seconds while it lasts.
    this.boostChip.className = "run-rounds boost-chip";
    this.boostChip.hidden = true;
    this.boostChip.append(this.boostName, document.createElement("span"));
    (this.boostChip.lastChild as HTMLElement).className = "run-bar";
    (this.boostChip.lastChild as HTMLElement).append(this.boostBar);
    h.ui.append(this.boostChip);
    this.dryChip.className = "run-rounds dry-chip";
    this.dryChip.hidden = true;
    this.dryChip.style.setProperty("--rc", "#ff4a3a");
    this.dryChip.append(this.dryName);
    h.ui.append(this.dryChip);
    this.water = new WaterFx(h.crowd, h.sound);
    h.scene.add(this.water.group);
    this.power.onShock = (who, kind) => {
      const mm = this.src.match;
      const c = mm.contestants[who];
      const mine = who === this.src.me?.index;
      const d = c && this.src.me ? Math.hypot(c.x - this.src.me.x, c.z - this.src.me.z) : 99;
      if (mine || d < 45) h.sound.powerShock(kind, mine ? 1 : Math.max(0.15, 1 - d / 45));
      if (mine) {
        h.hud.flash(POWER_CSS[kind === 1 ? 1 : 2]);
        h.haptic("heavy");
      }
    };
    this.power.onFade = (who) => {
      if (who !== this.src.me?.index) return;
      h.sound.powerDown();
      h.hud.pushFeed(t("Your power fades"), "info");
    };
    h.sound.voice.prepare();
    h.scene.add(this.growth.group);
    if (this.treasure) h.scene.add(this.treasure.group);
    const guns = m.module<GunsModule>("guns");
    this.gunsView = guns ? new GunsView({ crowd: h.crowd, sound: h.sound, tier: h.spec.tier, me: me.index, blood: h.settings.blood, fleshy: () => !!m.module("run") && h.settings.blood }) : null;
    this.combat = guns ? new CombatHud() : null;
    // D11: the terminal run aims where the operator faces: no crosshair.
    if (this.combat && m.module("run")) this.combat.noSights(true);
    this.vitals = guns ? new Vitals() : null;
    if (this.gunsView) h.scene.add(this.gunsView.group);
    this.spiders = m.module("spiders")
      ? new SpidersView({ sound: h.sound, tier: h.spec.tier, me: me.index, arachnophobia: () => h.settings.arachnophobia, blood: () => h.settings.blood, floor: (x, z) => m.world.space.floorAt(x, z, 400).h })
      : null;
    if (this.spiders) h.scene.add(this.spiders.group);
    this.killCam = guns ? new KillCam(h.crowd) : null;
    this.kcUi = this.killCam ? new ReplayOverlay(h.ui) : null;
    this.kcUi?.skipBtn.addEventListener("click", () => {
      h.sound.ui();
      this.endKillCam();
    });
    this.worldSound = new WorldSound(h.sound, h.spec.tier === 0 ? 6 : 12);
    this.worldSound.theme = "ffa";
    this.worldSound.setEmitters(emittersOf(world.layout));
    this.scenery = new Scenery(world.layout, h.spec.tier);
    h.scene.add(this.scenery.group);

    // The billboards: house boards at once, the booked ads when the feed comes (never asked in Lagos Life).
    const slots = world.layout.boards ?? [];
    this.boards = slots.length
      ? new BillboardView(slots, {
          tier: h.spec.tier,
          night: false,
          info: h.houseInfo("ffa"),
          feed: null,
          space: world.space,
          cellOn: (x, z) => world.cellOn(x, z),
          audio: () => ({ on: h.settings.adsAudio, vol: h.settings.master * h.settings.adsVol }),
        })
      : null;
    if (this.boards) {
      h.scene.add(this.boards.group);
      void h.boardFeed(world.layout.id).then((f) => {
        if (this.gone || !f) return;
        this.boardFeed = f;
        this.boards?.setFeed(f);
      });
    }

    // The HUD.
    h.hud.reset(looks.map((l, i) => ({ accent: accentOf(l), me: i === me.index })));
    h.hud.setOnline(!!online);
    h.hud.show(true);
    const map = h.hud.map;
    map.setTerrain(world.terrain);
    map.reach = 80;
    map.names = world.layout.landmarks;
    h.ui.append(this.play.root);
    // HUD A, Field Kit: Free For All and Dead Streets (Ball Haunt keeps its own).
    h.ui.append(this.fk.root);
    h.ui.append(this.juice.root);
    // v9: the profile plate (where the watch was): your picture, name and rank.
    this.fk.setProfile(me.name || "You", rankOf(h.settings.rankXp).name, avatarInner(h.settings.avatar, null, ""));
    h.hud.setFieldKit(true);
    this.play.root.classList.add("fieldkit");
    if (this.combat) {
      h.ui.append(this.combat.root);
      this.combat.onSwap = () => h.controls.swap();
    }
    if (this.vitals) {
      h.ui.append(this.vitals.root);
      h.hud.map.root.after(this.vitals.count);
    }
    this.play.onInteract = (down) => this.interact(down);
    this.play.onUse = (slot) => (this.packAct = ((++this.packN & 511) << 5) | slot);
    // 1 Dec 2026: the mythic abilities ride the same word (game/modules/abilities.ts: their own codes).
    this.play.onAbility = (code) => (this.packAct = ((++this.packN & 511) << 5) | code);
    this.play.onDrop = (slot) => (this.packAct = ((++this.packN & 511) << 5) | 16 | slot);
    // v10 (row 15): a Glyph Portal: the full map opens; the region tapped is where it opens (the server checks it).
    this.play.onPortal = () => {
      const m = this.src.match;
      const me = this.src.me;
      const regions = m.world.regions;
      const items = m.module<ItemsModule>("items");
      if (!regions?.length || !me || !items || items.portals[me.index] <= 0 || items.opening[me.index] >= 0) return;
      h.hud.map.pick(
        regions.map((r, i) => ({ name: r.name, x: r.x, z: r.z, ok: items.portalOk(m, me, i) })),
        (i) => {
          if (i !== null) this.packAct = portalAct(++this.packN, i);
        },
      );
    };

    // The controls: Free For All's buttons and keys.
    const c = h.controls;
    c.layout = "ffa";
    // The interact prompt, the backpack and the weapon panel are arranged with the buttons (v4 rework).
    c.extraRoots.length = 0;
    c.extraRoots.push(this.play.root);
    if (this.combat) c.extraRoots.push(this.combat.root);
    c.arrange();
    c.reset();
    c.onInteract = (down) => this.interact(down);
    c.onPack = () => this.play.openPack(!this.play.packOpen);
    c.onSlot = (slot, drop) => this.play.key(slot, drop);
    c.onRadio = () => this.nextStation();
    c.setGuns(!!guns);
    h.rig.follow(true, { x: me.x, z: me.z, y: me.y, stance: me.stance, ground: me.h });
  }

  /** An online match from its start (or a rejoin's log and snapshot). */
  static online(host: ModeHost, world: OpenWorld, start: StartInfo, myId: string, net: NetClient, log: readonly WireEvent[] = [], snap?: MatchSnap): FfaMode {
    const src = new OnlineMatch(start, myId, net, matchWorldFor(world, start.ffa!.map), log, snap);
    src.interpMs = host.settings.dataSaver ? src.interpMs + 90 : src.interpMs;
    return new FfaMode(host, world, src, start.roster.map((r) => r.look), { net, myId });
  }

  static fromSync(host: ModeHost, world: OpenWorld, sync: MatchSync, myId: string, net: NetClient): FfaMode {
    return FfaMode.online(host, world, { seed: sync.seed, s: sync.s, roster: sync.roster, init: [], ffa: sync.ffa }, myId, net, sync.log, sync.snap);
  }

  /** Practice: the mode on your own. */
  static practice(host: ModeHost, world: OpenWorld, def: ModeDef, seed: number, name: string): FfaMode {
    return new FfaMode(host, world, new LocalSource(def, seed, matchWorldFor(world, def.map), name), [], null);
  }

  get match(): Match {
    return this.src.match;
  }

  /** The seed of the match being played (a rejoin's sync for another match starts afresh). */
  get seed(): number {
    return this.src.match.seed;
  }

  private interact(down: boolean): void {
    if (down) this.press = (this.press + 1) & 255;
    this.hold = down;
  }

  receive(msg: ServerMsg): boolean {
    if (msg.t === "sping") {
      this.showPing(msg.from, msg.k, msg.x, msg.z);
      return true;
    }
    if (msg.t !== "msync" || !this.online) return false;
    // Back after a drop: the match rebuilt from the server's log (the screen carries on).
    if (msg.sync.seed !== this.src.match.seed) return false;
    const next = new OnlineMatch({ seed: msg.sync.seed, s: msg.sync.s, roster: msg.sync.roster, init: [], ffa: msg.sync.ffa }, this.online.myId, this.online.net, matchWorldFor(this.world, msg.sync.ffa.map), msg.sync.log, msg.sync.snap);
    this.endKillCam();
    this.src.dispose();
    this.src = next;
    return true;
  }

  // ── The spectators' Airfall vote (§10.6) ───────────────────────────────────

  private votePanel(m: Match, me: Contestant): void {
    const air = m.module<AirfallModule>("airfall");
    const b = air?.ballot;
    if (!b || me.status === "alive" || m.elapsed >= b.until) {
      if (this.voteFor >= 0) {
        this.voteFor = -1;
        this.voteEl.remove();
      }
      return;
    }
    b.spots.forEach((s) => this.marks.push({ x: s.x, z: s.z, kind: "crate" }));
    const voted = b.cast.has(me.index);
    const key = `${b.crate}:${voted}:${b.votes.join(",")}:${Math.ceil(b.until - m.elapsed)}`;
    if (key === this.voteKey) return;
    this.voteKey = key;
    if (this.voteFor < 0) {
      this.voteFor = b.crate;
      this.host.ui.append(this.voteEl);
    }
    const near = (x: number, z: number) => {
      let best = "";
      let bd = Infinity;
      for (const l of this.world.layout.landmarks) {
        const d = Math.hypot(l.x - x, l.z - z);
        if (d < bd) {
          bd = d;
          best = l.name;
        }
      }
      return best;
    };
    this.voteEl.innerHTML = `<span class="label">${esc(t("Where should the next Airfall land?"))} <span class="num">${Math.max(0, Math.ceil(b.until - m.elapsed))} s</span></span>
      <div class="opts">${b.spots.map((s, k) => `<button class="btn ${voted ? "secondary" : "primary"}" data-vote="${k}" ${voted ? "disabled" : ""}>${"ABC"[k]} · ${esc(t("near"))} ${esc(near(s.x, s.z))}${voted ? ` <b class="num">${b.votes[k]}</b>` : ""}</button>`).join("")}</div>`;
    for (const btn of this.voteEl.querySelectorAll<HTMLButtonElement>("[data-vote]")) {
      btn.onclick = () => {
        const k = Number(btn.dataset.vote);
        if (this.online) this.online.net.send({ t: "mvote", c: k });
        else air?.vote(m, me, k);
        btn.disabled = true;
      };
    }
  }

  // ── Squad pings (§10.7) ────────────────────────────────────────────────────

  /** Where ping k points: you (Help, Here), the nearest item on the ground (Item), or 18 m where you look. */
  pingSpot(k: number): { x: number; z: number } | null {
    const m = this.src.match;
    const me = this.src.me;
    if (!me || me.status !== "alive") return null;
    if (k === 1 || k === 4) return { x: me.x, z: me.z };
    if (k === 2) {
      let best: { x: number; z: number } | null = null;
      let bestD = 30;
      for (const it of m.module<ItemsModule>("items")?.items ?? []) {
        if (it.taken) continue;
        const d = Math.hypot(it.x - me.x, it.z - me.z);
        if (d < bestD) {
          bestD = d;
          best = { x: it.x, z: it.z };
        }
      }
      if (best) return best;
    }
    // The camera looks along (−sin yaw, −cos yaw).
    const yaw = this.host.rig.yaw;
    return { x: me.x - Math.sin(yaw) * 18, z: me.z - Math.cos(yaw) * 18 };
  }

  /** A ping from `from` (you or a squad mate): on the map for a few seconds, and in the feed. */
  showPing(from: string, k: number, x: number, z: number): void {
    const m = this.src.match;
    const c = m.get(from);
    if (!c) return;
    this.pings.push({ k, x, z, until: m.elapsed + PING_SHOW });
    if (this.pings.length > 8) this.pings.shift();
    const what = t(PING_LINES[k] ?? "Here");
    this.host.hud.pushFeed(`${c === this.src.me ? t("You") : c.name}: ${what}`, k === 3 ? "out" : "safe");
  }

  /** Auto-shoot: is the crosshair on someone it could hit? Checked every other frame; the last answer between. */
  /** v10 (row 4): the aim assist this frame: enemies in sight and in range (as auto-shoot sees them), chest high. */
  private aimAssist(dt: number, m: Match, me: Contestant): ReturnType<AimAssist["update"]> {
    const h = this.host;
    const c = h.controls;
    this.assist.enabled = h.settings.aimAssist;
    const g = m.module<GunsModule>("guns");
    const slot = g ? g.slot[me.index] : 0;
    const range = g ? GUNS.kinds[GUN_KINDS[g.gun[me.index][slot]] ?? "pistol"].range : GUNS.kinds.pistol.range;
    const gd = m.module<GadgetsModule>("gadgets");
    const list = this.assistTargets;
    list.length = 0;
    if (this.assist.enabled)
      for (const t of m.contestants) {
        if (t === me || t.status !== "alive" || m.squads[t.index] === m.squads[me.index] || m.seated(t)) continue;
        if (gd && (gd.hidden(m, t.index) || gd.shownSquad(m, t.index) === m.squads[me.index])) continue;
        list.push({ id: t.index, x: t.x, y: t.h + t.y + 1.25, z: t.z });
      }
    // F5/F6 (9 Dec 2026): the creatures too (the Terminal Run's mannequins): the aim settles and stays on them.
    const sm = m.module<SpidersModule>("spiders");
    if (this.assist.enabled && sm)
      for (const s of sm.live) {
        spiderAt(s, m.elapsed, _sp);
        const q = m.contestants[s.tg];
        list.push({ id: 10000 + s.index, x: _sp.x, y: (q?.h ?? me.h) + SPIDERS.kind[s.kind].y, z: _sp.z });
      }
    const o = h.camera.position;
    const space = m.world.space;
    const engaged = c.trigger || c.autoTrigger || h.rig.ads > 0.5;
    return this.assist.update(dt, o, h.rig.aimYaw, h.rig.aimPitch, list, engaged, range + Math.hypot(o.x - me.x, o.z - me.z), (x, y, z, d) => {
      const k = 1 / Math.max(1e-3, d);
      return space.ray(o.x, o.y, o.z, (x - o.x) * k, (y - o.y) * k, (z - o.z) * k, d) >= d - 0.4;
    });
  }

  /** The operator's own pick (autoAim, above): this frame's target and the aim swung toward it, or null. */
  private findMann(dt: number, m: Match, me: Contestant): { id: number; yaw: number; pitch: number; ready: boolean } | null {
    const h = this.host;
    const sm = m.module<SpidersModule>("spiders");
    const g = m.module<GunsModule>("guns");
    if (!sm || !g || !sm.live.length) return (this.autoAim = null);
    const slot = g.slot[me.index];
    if (g.mag[me.index][slot] <= 0 && !(m.effect(me, "rounds") > 0)) return (this.autoAim = null);
    const range = GUNS.kinds[GUN_KINDS[g.gun[me.index][slot]] ?? "pistol"].range;
    const reach = Math.min(range, AUTO_REACH);
    const o = g.muzzle(m, me, _mz);
    const camYaw = h.rig.aimYaw;
    const space = m.world.space;
    // (uploading at the terminal: all round him)
    const side = m.module<RunModule>("run")?.holding() ? Math.PI : AUTO_SIDE;
    let best: Spider | null = null;
    let bestScore = Infinity;
    let by = 0;
    let bp = 0;
    for (const s of sm.live) {
      spiderAt(s, m.elapsed, _sp);
      const K = SPIDERS.kind[s.kind];
      const gy = space.floorAt(_sp.x, _sp.z, o[1]).h;
      const air = s.kind === "mann" && s.leap && m.elapsed < s.t1 ? (() => { const u = Math.max(0, Math.min(1, (m.elapsed - s.t0) / Math.max(0.01, s.t1 - s.t0))); return 4 * LEAP.arc * u * (1 - u); })() : 0;
      const ty = gy + (s.kind === "mann" ? 1.05 : K.y) + air;
      const dx = _sp.x - o[0];
      const dy = ty - o[1];
      const dz = _sp.z - o[2];
      const flat = Math.hypot(dx, dz);
      const d = Math.hypot(flat, dy);
      if (d < 0.6 || d > reach) continue;
      const yaw = Math.atan2(-dx, -dz);
      const off = Math.abs(Math.atan2(Math.sin(yaw - camYaw), Math.cos(yaw - camYaw)));
      if (off > side) continue;
      if (space.ray(o[0], o[1], o[2], dx / d, dy / d, dz / d, d) < d - 0.5) continue;
      // Nearest first, those ahead before those to the side, and the one already in hand kept a little longer.
      const score = d * (1 + off * 0.8) * (this.autoAim && this.autoAim.id === s.index ? 0.7 : 1);
      if (score < bestScore) {
        bestScore = score;
        best = s;
        by = yaw;
        bp = -Math.atan2(dy, flat);
      }
    }
    if (!best) return (this.autoAim = null);
    // From where the aim is now (the crosshair's, the first time), swung toward it.
    if (!this.autoAim) {
      this.autoYaw = camYaw;
      this.autoPitch = h.rig.aimPitch;
    }
    const turn = AUTO_TURN * dt;
    const dyaw = Math.atan2(Math.sin(by - this.autoYaw), Math.cos(by - this.autoYaw));
    this.autoYaw += Math.max(-turn, Math.min(turn, dyaw));
    this.autoPitch += Math.max(-turn, Math.min(turn, bp - this.autoPitch));
    const ready = Math.abs(dyaw) < 0.06 && Math.abs(bp - this.autoPitch) < 0.06;
    return (this.autoAim = { id: best.index, yaw: this.autoYaw, pitch: this.autoPitch, ready });
  }

  private onEnemy(m: Match, me: Contestant): boolean {
    if (this.autoTick++ % 2) return this.autoWas;
    const h = this.host;
    const g = m.module<GunsModule>("guns");
    const slot = g ? g.slot[me.index] : 0;
    if (g && g.mag[me.index][slot] <= 0) return (this.autoWas = false);
    const range = g ? GUNS.kinds[GUN_KINDS[g.gun[me.index][slot]] ?? "pistol"].range : GUNS.kinds.pistol.range;
    const yaw = h.rig.aimYaw;
    const pitch = h.rig.aimPitch;
    const cp = Math.cos(pitch);
    const dx = -Math.sin(yaw) * cp;
    // (v10: a positive pitch looks down, as the camera and the gun have it; this read it the other way.)
    const dy = -Math.sin(pitch);
    const dz = -Math.cos(yaw) * cp;
    const o = h.camera.position;
    const reach = range + Math.hypot(o.x - me.x, o.z - me.z);
    const space = m.world.space;
    const gd = m.module<GadgetsModule>("gadgets");
    for (const c of m.contestants) {
      if (c === me || c.status !== "alive" || m.squads[c.index] === m.squads[me.index] || m.seated(c)) continue;
      // v6 max: auto-shoot can't see into smoke or camouflage, and takes a rival in your colours for a mate.
      if (gd && (gd.hidden(m, c.index) || gd.shownSquad(m, c.index) === m.squads[me.index])) continue;
      const px = c.x - o.x;
      const pz = c.z - o.z;
      const dist = px * dx + pz * dz;
      if (dist < 1) continue;
      const along = dist / Math.max(1e-3, cp * cp);
      if (along > reach) continue;
      // Across: the body's radius. Up: from its feet to its head.
      const cx = o.x + dx * along - c.x;
      const cz = o.z + dz * along - c.z;
      if (cx * cx + cz * cz > 0.2) continue;
      const y = o.y + dy * along - (c.h + c.y);
      if (y < 0 || y > 1.85) continue;
      if (space.ray(o.x, o.y, o.z, dx, dy, dz, along) < along - 0.4) continue;
      return (this.autoWas = true);
    }
    // F5 (9 Dec 2026, the owner: "Let us make guns to shoot automatically"): the creatures too.
    const sm = m.module<SpidersModule>("spiders");
    if (sm)
      for (const s of sm.live) {
        spiderAt(s, m.elapsed, _sp);
        const K = SPIDERS.kind[s.kind];
        const cy = (m.contestants[s.tg]?.h ?? me.h) + K.y;
        const px = _sp.x - o.x;
        const py = cy - o.y;
        const pz = _sp.z - o.z;
        const along = px * dx + py * dy + pz * dz;
        if (along < 1 || along > reach) continue;
        const ex = px - dx * along;
        const ey = py - dy * along;
        const ez = pz - dz * along;
        const r = K.r * 1.15;
        if (ex * ex + ey * ey + ez * ez > r * r) continue;
        if (space.ray(o.x, o.y, o.z, dx, dy, dz, along) < along - 0.4) continue;
        return (this.autoWas = true);
      }
    return (this.autoWas = false);
  }

  // ── Fixed step ─────────────────────────────────────────────────────────────

  update(dt: number): void {
    const h = this.host;
    const c = h.controls;
    const src = this.src;
    const m = src.match;
    const me = src.me!;
    const live = me.status === "alive" && m.phase === "play" && !this.over && !h.paused;
    // The awards' metres swum.
    if (live && me.swim) this.feats.swum += Math.min(10, Math.hypot(me.vx, me.vz)) * dt;
    const auto = live && !m.seated(me) && h.settings.autoFire && !!this.gunsView ? this.findMann(dt, m, me) : (this.autoAim = null);
    c.autoTrigger = live && !m.seated(me) && h.settings.autoFire && !!this.gunsView && (auto ? auto.ready : this.onEnemy(m, me));
    // (while he has his own pick and you aren't aiming yourself: his aim, else the crosshair's)
    const own = auto && !c.ads && !(c.trigger && !c.autoTrigger);
    this.aimYawNow = own ? auto.yaw : h.rig.aimYaw;
    this.aimPitchNow = own ? auto.pitch : h.rig.aimPitch;
    c.update();
    c.enabled = (m.phase === "play" || m.phase === "countdown") && !this.over && !h.paused;
    // v8 (B5): your rise: you stop and strike the pose; the controls wait until the camera is nearly back.
    const rising = (() => {
      const r = this.power.riseOf(me.index);
      return (r >= 0 && r < RISE_SECONDS - 0.3) || !!this.pickCam;
    })();
    if (live && rising) {
      src.setInput(0, 0);
      src.setButtons(false, 0, c.jumps);
      src.setMatchButtons(false, this.press, false, this.packAct);
      if (this.gunsView) src.setAim(h.rig.aimYaw, h.rig.aimPitch, false, false, c.reloads, c.swaps);
    } else if (live && m.module<RunModule>("run")?.holding()) {
      // 10 Dec 2026: uploading at the terminal: he stands his ground in the circle, the camera slowly round him.
      src.setInput(0, 0);
      src.setButtons(false, 0, 0);
      src.setMatchButtons(false, this.press, false, this.packAct);
      h.rig.yaw += dt * 0.42;
      h.rig.pitch += (0.16 - h.rig.pitch) * Math.min(1, dt * 2);
      if (this.gunsView) src.setAim(this.aimYawNow, this.aimPitchNow, c.trigger, false, c.reloads, c.swaps);
    } else if (live) {
      const { x, y } = c.move;
      const yaw = h.rig.yaw;
      // The stick is camera-relative: up is where the camera looks.
      src.setInput(Math.cos(yaw) * x - Math.sin(yaw) * y, -Math.sin(yaw) * x - Math.cos(yaw) * y);
      src.setButtons(c.sprint, c.stance as 0 | 1 | 2, c.jumps, c.tac);
      src.setActions(c.attacks, c.grabs);
      src.setMatchButtons(c.brace, this.press, this.hold, this.packAct);
      if (this.gunsView) src.setAim(this.aimYawNow, this.aimPitchNow, c.trigger, c.ads, c.reloads, c.swaps);
    } else {
      src.setInput(0, 0);
      src.setButtons(false, 0, c.jumps);
      src.setMatchButtons(false, this.press, false, this.packAct);
      if (this.gunsView) src.setAim(h.rig.aimYaw, h.rig.aimPitch, false, false, c.reloads, c.swaps);
    }
    src.step(dt);
    const events = src.drain();
    const cam = h.camera.position;
    this.ms.events(events, m, cam);
    this.view.events(events, m, cam);
    this.cars?.events(events, m, cam);
    this.gadgets.events(events, m, cam);
    this.power.events(events, m, cam);
    this.modes6.events(events, m);
    this.treasure?.events(events, m, cam);
    this.runView?.events(events, m, cam);
    this.killCam?.note(events, m);
    if (!this.killCam?.active) this.gunsView?.events(events, m, cam);
    this.spiders?.events(events, m, cam);
    for (const e of events) this.onEvent(e);
    // Your trail, once a second of play (the heat map).
    if (m.phase === "play" && me.status === "alive" && m.elapsed >= this.trailAt) {
      this.trailAt = m.elapsed + 1;
      const flags = m.module<FlagsModule>("flags");
      this.trail.push([Math.round(me.x), Math.round(me.z), flags?.heldBy(me.index) ? 1 : 0]);
    }
    if (this.endAt > 0 && performance.now() >= this.endAt && !this.over) this.finish();
  }

  /** v6 max (3.10): the awards' count of what you did (your own events only). */
  private tally(e: MatchEvent, m: Match, me: Contestant): void {
    const f = this.feats;
    switch (e.type) {
      case "kill":
      case "eliminated": {
        // Going down for good, once (a kill and its elimination come together).
        const id = e.type === "kill" ? e.tg : e.id;
        if (id === me.id && m.elapsed - f.deadAt > 1) {
          f.deaths++;
          f.deadAt = m.elapsed;
        }
        break;
      }
      case "tre":
        if (e.id === me.id && (e.how === "find" || e.how === "take")) f.treasures++;
        break;
      case "upl":
        if (e.id === me.id && e.how === "done") f.uploads++;
        break;
      case "open":
        if (e.id === me.id) f.crates++;
        break;
      case "use":
        if (e.id === me.id) f.items++;
        break;
      case "take":
        if (e.id === me.id && (e.kind === "strength-booster" || e.kind === "speed-booster") && !f.boosters.includes(e.kind)) f.boosters.push(e.kind);
        break;
      case "down":
        if (e.by === me.id && e.id !== me.id) f.downs++;
        break;
      case "helpup":
        if (e.id === me.id) f.helps++;
        break;
    }
  }

  /** v8 (A1): the end screen's numbers: damage dealt to rivals, head shots taken, and the shot that put you down. */
  private endStats(e: MatchEvent, m: Match, me: Contestant): void {
    const st = this.stat;
    if (e.type === "dmg") {
      if (e.by === me.id && e.tg !== me.id) {
        const tg = m.get(e.tg);
        if (tg && !m.sameSquad(tg, me)) st.damage += e.amt;
      }
      if (e.tg === me.id && e.head && e.by && e.by !== me.id) st.headsTaken++;
    } else if (e.type === "kill" && e.tg === me.id && st.downAt < 0 && m.phase === "play") {
      st.downAt = m.elapsed;
      const by = e.by && e.by !== me.id ? m.get(e.by) : null;
      if (by && e.how !== "zone") {
        const how = e.how === "blast" ? "Blast" : e.how === "melee" ? "Melee" : GUN_NAMES[e.how] ?? "Shot";
        st.killer = { who: by.name || t("A rival"), how, m: Math.round(Math.hypot(by.x - me.x, by.z - me.z)), heads: st.headsTaken };
      } else if (e.how === "zone") st.killer = { who: "", how: "Zone", m: 0, heads: 0 };
    }
  }

  private onEvent(e: MatchEvent): void {
    const h = this.host;
    const m = this.src.match;
    const me = this.src.me!;
    if (e.type === "kill" && e.by === me.id && e.tg !== me.id) {
      const tg = m.get(e.tg);
      if (tg && !m.sameSquad(tg, me)) {
        this.kills++;
        if (e.head) this.feats.heads++;
      }
    }
    if (e.type === "bclaim" && e.id === me.id) this.bounties++;
    this.endStats(e, m, me);
    this.tally(e, m, me);
    if (e.type === "kill" && e.tg === me.id && e.by && e.by !== me.id && e.how !== "zone" && m.phase === "play") this.killedBy(m, me, e);
    switch (e.type) {
      case "phase":
        if (e.phase === "play") {
          // F17 (9 Dec 2026, the owner): no "go go go" call at the start.
          h.sound.cine("braam");
          const b = this.src.def.blurb;
          h.hud.pushFeed(getLang() === "pcm" && b.pcm ? b.pcm : b.en, "info");
          const mu = m.settings.mutator;
          if (mu) h.hud.pushFeed(`${t("This week")}: ${t(MUTATOR_NAME[mu])}`, "info");
          h.haptic("select");
        }
        break;
      case "down": {
        // The play of the game: the best displacement so far.
        const score = PLAY_SCORE[e.why] ?? 0;
        const by = e.by ? m.get(e.by) : null;
        const c = m.get(e.id);
        if (c && score > this.best.score) {
          const line = displacement(e.why, by?.name ?? null, c.name, c.h < -0.3);
          if (line) this.best = { score, text: `${line} (${fmtTime(m.elapsed)})` };
        }
        break;
      }
      case "eliminated": {
        // v10: the vultures come over to circle where someone fell near you.
        if (this.vultures && Math.hypot(e.x - me.x, e.z - me.z) < 250) this.vultures.gather(e.x, e.z);
        // The announcer: who is out (you, a teammate, an enemy; the name is on screen).
        const c = m.get(e.id);
        if (c) h.sound.voice.eliminated(c === me ? "you" : m.sameSquad(c, me) ? "mate" : "enemy");
        // v11 (row 16): you out, the world drops away; the last two left (you one), a heartbeat under a horn.
        if (c === me) {
          h.sound.cine("down");
          // F11: your fall, offline, in slow motion with a jolt (online the server's clock can't wait).
          h.rig.kick(0.6);
          if (!this.online && !this.slowUntil) {
            h.setTimeScale?.(0.4);
            this.slowUntil = performance.now() + 1300;
          }
        } else if (me.status === "alive" && m.phase === "play" && m.contestants.filter((k) => k.status === "alive").length === 2) h.sound.cine("last-two");
        break;
      }
      case "flag":
        if (e.how === "take" || e.how === "found") {
          const c = e.id ? m.get(e.id) : null;
          if (c === me) h.sound.voice.say("flag_taken");
          else if (c && !m.sameSquad(c, me)) h.sound.voice.say("flag_enemy");
        }
        break;
      case "flare":
        if (m.phase === "play") {
          h.sound.voice.say("airdrop");
          h.sound.cine("airdrop", 0.8);
        }
        break;
      case "zone": {
        // A new circle: closing (the last one said as the final circle). Not the first, set as play starts.
        const z = m.module<ZoneModule>("zone");
        if (z && m.elapsed > 5) {
          const last = e.phase >= z.phases.length - 1;
          h.sound.voice.say(last ? "zone_final" : "zone_closing");
          h.sound.cine(last ? "final-circle" : "riser");
        }
        break;
      }
      case "won": {
        const mine = e.squad >= 0 && e.squad === m.squads[me.index];
        if (mine) h.sound.win();
        else h.sound.lose();
        h.sound.cine(mine ? "triumph" : "doom");
        // E8: offline, the winning moment in slow motion (online the server's clock can't wait).
        if (!this.online) {
          h.setTimeScale?.(0.3);
          this.slowUntil = performance.now() + 1600;
        }
        const who = e.id ? m.get(e.id) : null;
        h.hud.pushFeed(mine ? t("You won") : who ? `${who.name} ${t("won")}` : t("Match over"), mine ? "safe" : "out");
        break;
      }
      case "ended":
        this.endKillCam();
        if (this.endAt < 0) this.endAt = performance.now() + RESULTS_AFTER_MS;
        if (!m.winner) h.hud.pushFeed(t("Time"), "info");
        break;
      case "portal":
        // v10 (row 15): through your own Glyph Portal: the camera there at once (not swept across the world).
        if (e.id === me.id && e.at === -1) {
          h.sound.cine("portal-out");
          this.portalFlare();
          h.haptic("heavy");
        }
        if (e.id === me.id && e.at === -1) h.rig.follow(true, { x: me.x, z: me.z, y: me.y, stance: me.stance, ground: me.h }, h.rig.yaw, 0.12);
        break;
      case "respawn": {
        // v8 (B9, v7 3.4): a real respawn: the body drops in from the sky, lands in a crouch and rises; your camera
        // rides down with you (drawn only: the referee has you standing there already).
        const who = m.get(e.id);
        if (who && (e.id === me.id || Math.hypot(who.x - me.x, who.z - me.z) < 140)) this.drops.set(who.index, performance.now());
        if (e.id === me.id) {
          this.endKillCam();
          // Looking down on yourself as you fall (levelled again as you land: dropFrame).
          h.rig.follow(true, { x: me.x, z: me.z, y: me.y + DROP_H, stance: me.stance, ground: me.h }, h.rig.yaw, 0.55);
          h.sound.dropWhoosh();
          h.sound.cine("air");
        }
        break;
      }
      // ── Cars ──
      case "wreck":
        // Your car blows up: the moment in slow motion, on your screen only.
        if (e.state >= 4 && e.car === this.inCar) {
          h.crowd.slowFall(me.index, 0.3, 1.6);
          h.rig.push(0.8, 1.6);
          h.haptic("heavy");
        } else if (e.state === 3 && e.car === this.inCar) h.hud.pushFeed(t("Your car is on fire"), "out");
        break;
      case "fuel":
        if (e.car !== this.inCar) break;
        if (e.why === "empty") h.hud.pushFeed(t("Out of fuel"), "out");
        else if (e.why === "boy") h.hud.pushFeed(t("Fuel boy: +10 s"), "safe");
        else if (e.why === "can") h.hud.pushFeed(t("Jerrycan: +15 s"), "safe");
        break;
      case "hijack":
        if (e.how === "done" && e.car === this.inCar && e.id !== me.id) h.hud.pushFeed(t("Pulled out of your car"), "out");
        break;
      case "dodge":
        if (e.id === me.id) {
          h.hud.pushFeed(t("Too fast for the sky"), "safe");
          h.sound.cine("slide");
        }
        break;
      case "use": {
        // v6 max (3.2): a booster: the surge, and what it does.
        if ((e.kind === "strength-booster" || e.kind === "speed-booster") && e.id === me.id) {
          const str = e.kind === "strength-booster";
          h.sound.powerUp(str ? 1 : 2);
          // F4: the surge lands at the rise's peak (spiders.ts SURGE.at): the cinematic beat there (cinema()).
          if (str) this.surgeAt = performance.now() + SURGE.at * 1000;
          h.hud.pushFeed(str ? t("STRENGTH: guns +35%, blows +50%, 25 s") : t("SPEED: much faster, sprint twice as long, 20 s"), "safe");
        }
        // v5: growth and the Map Print, said.
        const items = m.module<ItemsModule>("items");
        if (e.kind === "titan-serum") {
          const c = m.get(e.id);
          const lv = c && items ? items.growth[c.index] : 0;
          if (c === me) h.hud.pushFeed(`${t("Titan Serum")}: ${t("level")} ${lv} · ${Math.round((1 - GROWTH.take[lv]) * 100)}% ${t("less damage")}`, "safe");
          else if (c && lv >= GROWTH.max && Math.hypot(c.x - me.x, c.z - me.z) < 80) h.hud.pushFeed(`${c.name} ${t("is fully grown: it takes twice the shots")}`, "out");
          if (c === me) h.sound.voice.say("serum");
        } else if (e.kind === "map-print" && e.id === me.id) {
          h.sound.voice.say("print");
          h.hud.pushFeed(t("Map Print: everyone and everything, for 20 s"), "safe");
          if (!h.hud.map.expanded) {
            h.hud.map.expand(true);
            this.printOpened = true;
          }
        }
        // The first time you use an item: how it's beaten (SPEC-V3 §10.16).
        if (e.id !== me.id) break;
        const seen = h.settings.itemsSeen.split(",").filter(Boolean);
        const counter = ITEM_DEFS[e.kind].counter;
        if (seen.includes(e.kind) || !counter) break;
        h.settings.itemsSeen = [...seen, e.kind].join(",");
        h.saveSettings();
        h.hud.pushFeed(`${t("Beaten by")}: ${getLang() === "pcm" && counter.pcm ? counter.pcm : counter.en}`, "info");
        break;
      }
      case "car":
        if (m.phase === "play") h.hud.pushFeed(t("A van has arrived"), "info");
        break;
      case "claw":
      case "hazard":
        if (("tg" in e ? e.tg : e.id) === me.id) {
          this.fk.hurt();
          this.actionAt = m.elapsed;
        }
        break;
      case "shot":
        if (e.id === me.id) this.actionAt = m.elapsed;
        // Dead Streets: your shot on a zombie, marked like Free For All's.
        if (e.id === me.id && e.tg) {
          this.combat?.hitMark(e.head, false);
          h.sound.hitMarker(e.head, false);
        }
        break;
      case "zdie":
        if (e.by === me.id) this.combat?.hitMark(e.head, true);
        break;
      // ── Guns (v4) ──
      case "fire": {
        if (Math.hypot(e.x - me.x, e.z - me.z) < 30) this.actionAt = m.elapsed;
        // The shooter's arms kick (the mocap's shot), anyone in view.
        const sh = m.get(e.id);
        if (sh) h.crowd.human(sh.index)?.shot();
        // 10 Dec 2026: any round into a mannequin bleeds it (the shot's line: from the shooter).
        if (HIT_KINDS[e.hit] === "spider" && sh) {
          const sp = this.spiders?.nearest(e.x, e.y, e.z);
          const sm = m.module<SpidersModule>("spiders");
          if (sp && sm?.list[sp.index]?.kind === "mann") this.spiders!.bleed(e.x, e.y, e.z, e.x - sh.x, e.z - sh.z, (GUN_KINDS[e.g] ?? "pistol") !== "smg");
        }
        // v10: your round in a spider: marked as a hit on anyone.
        if (e.id === me.id && HIT_KINDS[e.hit] === "spider") {
          this.combat?.hitMark(false, false);
          h.sound.hitMarker(false, false);
          // 7 Dec 2026: the spider blinks white and its number floats off it (the round's damage at that range).
          const sp = this.spiders?.nearest(e.x, e.y, e.z);
          if (sp) {
            this.flash.flash(sp.root);
            const kind = GUN_KINDS[e.g] ?? "pistol";
            const K = GUNS.kinds[kind];
            const gm = m.module<GunsModule>("guns");
            const dmg = gm ? gunStats(kind, gm.rarity[me.index]?.[gm.slot[me.index]] ?? 0).dmg : K.dmg;
            const d = Math.hypot(e.x - me.x, e.z - me.z);
            const fall = d <= K.near ? 1 : d >= K.far ? K.low : 1 - ((d - K.near) / (K.far - K.near)) * (1 - K.low);
            this.juice.damage(m.elapsed, `sp${sp.index}`, sp.root.position.x, sp.root.position.y + 0.7, sp.root.position.z, dmg * fall * K.pellets, "body");
          }
        }
        if (e.id === me.id) {
          const K = GUNS.kinds[GUN_KINDS[e.g] ?? "pistol"];
          const ads = h.rig.ads;
          // (v10: tracking a target, the kick is steadier: less sideways, a little less climb.)
          const st = this.steady;
          if (this.gunsView) this.gunsView.fp.kick = 1;
          h.rig.recoil(K.recoil * (1 - 0.35 * ads) * (1 - (1 - STEADY_UP) * st), (Math.random() - 0.5) * K.recoil * 0.5 * (1 - (1 - STEADY_SIDE) * st));
          h.rig.kick(K.pellets > 1 ? 0.25 : 0.06);
        }
        break;
      }
      // ── v10: the spiders ──
      case "sp":
        if (e.tg === me.id) {
          this.actionAt = m.elapsed;
          if (m.elapsed - this.spiderSaid > 20) {
            this.spiderSaid = m.elapsed;
            h.hud.pushFeed(t(e.sk === 3 ? "Mannequins! Shoot them before they jump on you" : "Spiders! Shoot them before they reach you"), "out");
          }
        }
        break;
      case "spdie":
        if (e.by === me.id) {
          this.combat?.hitMark(false, true);
          h.sound.hitMarker(false, true);
          h.haptic("select");
          // 10 Dec 2026 (the owner: "make killing the mannequin very satisfying … cinematic like CODM"): the kill
          // marker, the points off the body and the tally; a hit-stop on every kill, and solo, a beat of slow motion on
          // a chain of three or more.
          const sm = m.module<SpidersModule>("spiders");
          const sd = sm?.list[e.s];
          if (sd?.kind === "mann") {
            spiderAt(sd, m.elapsed, _spAt);
            const chain = this.juice.kill(m.elapsed, _spAt.x, m.world.space.floorAt(_spAt.x, _spAt.z, 400).h + 1.9, _spAt.z);
            h.rig.kick(chain >= 3 ? 0.5 : 0.22);
            if (!this.online) {
              h.setTimeScale?.(chain >= 3 ? 0.3 : 0.12);
              this.slowUntil = performance.now() + (chain >= 3 ? 650 : 70);
            }
            if (chain >= 3) h.sound.cine(chain >= 5 ? "streak" : "multi");
          }
          // (in the swarm, the count on the wave says it; the feed would flood)
          if (!m.module<SpidersModule>("spiders")?.swarm && !m.module("run")) h.hud.pushFeed(t("Spider down: it dropped something"), "safe");
        }
        break;
      case "swarm":
        // 7 Dec 2026: the swarm's waves (Play Solo): a wave coming, a wave cleared and the FRENZY it earns.
        if (e.id === me.id) {
          if (e.on === 0) {
            this.juice.award("wave", `${t("Wave")} ${e.wave} · ${e.n}`);
            h.sound.cine("braam");
            h.haptic("heavy");
          } else {
            this.juice.award("cleared", t("Frenzy: double fire rate"));
            h.sound.cine("triumph");
            h.haptic("select");
          }
        }
        break;
      case "spbite":
        if (e.tg === me.id) {
          this.actionAt = m.elapsed;
          h.haptic("tap");
        }
        break;
      case "dmg":
        if (e.by === me.id || e.tg === me.id) this.actionAt = m.elapsed;
        this.markHit(m, e.tg);
        if (e.by === me.id && e.tg !== me.id) {
          const dead = e.hp <= 0;
          // v9: the number off them; an armour break is its own colour (and a badge).
          const was = this.lastAr.get(e.tg) ?? 0;
          const broke = was > 0 && e.ar <= 0;
          const tc = m.get(e.tg);
          if (tc) this.juice.damage(m.elapsed, e.tg, tc.x, tc.h + tc.y + (e.head ? 1.95 : 1.55), tc.z, e.amt, e.head ? "head" : broke ? "break" : "body");
          // 7 Dec 2026: and they blink white.
          if (tc) this.flash.flash(h.crowd.human(tc.index)?.mesh);
          if (broke && !dead) {
            this.juice.award("break");
            h.sound.cine("armor-break", 0.9);
          }
          this.combat?.hitMark(e.head, dead);
          h.sound.hitMarker(e.head, dead);
          h.haptic("select");
        }
        if (e.tg === me.id) {
          this.fk.hurt();
          // v6: you hear yourself take it (the zone's gas too).
          if (e.hp > 0) h.sound.hurt(e.amt >= 20);
          // v11 (row 16): nearly gone (once each time you fall under 30).
          if (e.hp > 0 && e.hp < 30 && e.hp + e.amt >= 30) h.sound.cine("low-hp");
          const by = e.by ? m.get(e.by) : null;
          if (by) {
            // Where it came from, on screen: 0 ahead, + to the right.
            const yaw = h.rig.aimYaw;
            const a = Math.atan2(by.x - me.x, by.z - me.z);
            const fwd = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
            this.combat?.hurt(-Math.atan2(Math.sin(a - fwd), Math.cos(a - fwd)));
            // v9: an arc per shooter, turning with you while it lasts.
            this.juice.hurtFrom(m.elapsed, by.id, by.x, by.z, e.amt >= 20);
          }
          h.hud.flashRed();
          h.haptic("heavy");
        }
        this.lastAr.set(e.tg, e.ar);
        break;
      case "kill": {
        const tg = m.get(e.tg);
        const by = e.by ? m.get(e.by) : null;
        if (!tg) break;
        if (by === me && tg !== me) {
          this.combat?.killed(tg.name, e.head);
          this.killBadges(m, me, tg, e.head);
        }
        if (tg === me && by && by !== me) this.lastKiller = by.id;
        this.firstBloodDone = true;
        if (e.how === "spider" && (!by || by === tg)) {
          h.hud.pushFeed(`${tg === me ? t("You") : tg.name} ${t("fell to the spiders")}`, tg === me ? "out" : "info");
          break;
        }
        const how = e.how === "blast" ? t("blew up") : e.how === "melee" ? t("knocked out") : t("dropped");
        h.hud.pushFeed(by ? `${by === me ? t("You") : by.name} ${how} ${tg === me ? t("you") : tg.name}${e.head ? " · " + t("head") : ""}` : `${tg === me ? t("You") : tg.name} ${e.how === "zone" ? t("fell to the zone") : t("went down")}`, tg === me ? "out" : by === me ? "safe" : "info");
        break;
      }
      case "reload":
        if (e.how === "start") {
          const rc = m.get(e.id);
          if (rc) h.crowd.human(rc.index)?.reload(Math.max(0.4, e.at - m.elapsed));
        }
        if (e.id === me.id && e.how === "start") {
          const g = m.module<GunsModule>("guns");
          const kind = GUN_KINDS[g?.gun[me.index][e.s] ?? 0] ?? "pistol";
          h.sound.reload(kind, Math.max(0.4, e.at - m.elapsed));
        }
        break;
      case "ptake":
        if (e.id === me.id) {
          const g = m.module<GunsModule>("guns");
          const p = g?.pickups[e.p];
          if (p?.kind === "plate") h.sound.plate();
          else if (p?.kind === "cash") {
            // v9: money: the coins' rattle and a "+CP" line.
            h.sound.cash(p.rarity);
            h.hud.pushFeed(`+${GUNS.cash.value[p.rarity] ?? 0} CP`, "safe");
          } else h.sound.pickup(p?.kind === "gun" || p?.kind === "ammo");
          if (p?.kind === "gun") h.hud.pushFeed(`${t(GUN_NAMES[GUN_KINDS[p.gun]] ?? "Gun")} · ${t(["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"][p.rarity])}`, "safe");
        }
        break;
      default:
        break;
    }
  }

  /** The radio: off, then each station in turn. */
  private nextStation(): void {
    const i = this.station ? RADIO_IDS.indexOf(this.station) : -1;
    this.station = i + 1 < RADIO_IDS.length ? RADIO_IDS[i + 1] : null;
    this.host.sound.carRadio(this.station);
  }

  /** In a car: the camera, the buttons, the HUD's panel, the engine and the radio. Returns the HUD's car panel. */
  private carFrame(dt: number, m: Match, me: Contestant, cam: Vector3): { panel: NonNullable<Parameters<MatchScene["update"]>[4]>["car"]; target: { kind: "car"; label: string; progress: number; d: number } | null } {
    const h = this.host;
    const v = m.module<VehiclesModule>("vehicles");
    const seat = v && me.status === "alive" ? m.seatOf(me) : -1;
    const car = seat >= 0 ? v!.cars[seat] : undefined;
    // Out of the car: the radio stops.
    if (seat !== this.inCar) {
      if (seat < 0 && this.station) {
        this.station = null;
        h.sound.carRadio(null);
      }
      this.inCar = seat;
    }
    // The camera: further back and higher; behind the car while you aren't looking round.
    const k = 1 - Math.exp(-dt * 4);
    // 8 Dec 2026 (C2, the owner: "drift the camera further away ... only applies in solo and players can also change
    // this ... in the settings"): Settings' camera distance (Auto: further back and a little higher in Play Solo).
    const arm = camArm(h.settings, !this.online);
    h.rig.arm += ((car ? Math.max(2.6, arm) : arm) - h.rig.arm) * k;
    h.rig.lift += ((car ? 0.7 : 0.35 * (arm - 1)) - h.rig.lift) * k;
    const c = h.controls;
    if (car && car.speed > 1 && !c.looking) {
      const want = car.heading + Math.PI;
      const d = Math.atan2(Math.sin(want - h.rig.yaw), Math.cos(want - h.rig.yaw));
      h.rig.yaw += d * (1 - Math.exp(-dt * 2.2));
    }
    c.setDriving(car ? (car.seats[0] === me.index ? "driver" : "rider") : null, !!car?.hijack);
    // The engine you hear: yours, or the nearest going.
    let level = 0;
    let rev = 0;
    if (car && car.state < 4) {
      level = 1;
      rev = car.speed / VEHICLES.kinds[car.kind].top;
    } else if (v) {
      for (const o of v.cars) {
        if (!o || o.state >= 4 || (o.seats[0] < 0 && o.speed < 0.5)) continue;
        const near = 1 - Math.hypot(o.x - cam.x, o.z - cam.z) / 30;
        if (near > level) {
          level = near * 0.7;
          rev = o.speed / VEHICLES.kinds[o.kind].top;
        }
      }
    }
    h.sound.engine(this.over ? 0 : level, rev);
    // What interact would do at a car.
    let target: { kind: "car"; label: string; progress: number; d: number } | null = null;
    const o = v && me.status === "alive" && m.phase === "play" ? v.option(m, me) : null;
    if (o) {
      const oc = v!.cars[o.car];
      const label = o.kind === "drive" ? t("Drive") : o.kind === "ride" ? t("Get in") : o.kind === "pull" ? t("Hold: pull them out") : t("Get out");
      const mine = oc.hijack && oc.hijack.by === me.index;
      target = { kind: "car", label, progress: mine ? Math.min(1, (m.elapsed - oc.hijack!.since) / VEHICLES.hijack.hold) : 0, d: o.d };
    }
    const panel = car
      ? {
          fuel: car.fuel / VEHICLES.fuel.full,
          state: car.state,
          blowIn: car.state === 3 ? car.blow - m.elapsed : -1,
          hijack: !!car.hijack && car.seats[0] === me.index,
          radio: this.station ? RADIO_NAME[this.station] : "",
        }
      : null;
    return { panel, target };
  }

  // ── Frame ──────────────────────────────────────────────────────────────────

  /** v8 (B9): how high a dropping body is still drawn above where it stands (0: landed). */
  private dropLift(i: number): number {
    const at = this.drops.get(i);
    if (at === undefined) return 0;
    const u = (performance.now() - at) / 1000 / DROP_S;
    return u >= 1 ? 0 : DROP_H * (1 - u * u);
  }

  /** v8 (B9): the drops in flight: each body lowered; at touchdown the crouch, the thud, the camera's jolt (yours). */
  private dropFrame(m: Match, me: Contestant): void {
    const h = this.host;
    for (const [i, at] of this.drops) {
      const age = (performance.now() - at) / 1000;
      const c = m.contestants[i];
      if (!c || c.status !== "alive" || age > DROP_DONE) {
        h.crowd.setLift(i, 0);
        this.drops.delete(i);
        continue;
      }
      h.crowd.setLift(i, this.dropLift(i));
      // Your camera, looking down through the fall, levels out after the landing.
      if (c === me && age > DROP_S * 0.7) h.rig.pitch += (0.12 - h.rig.pitch) * 0.12;
      if (age >= DROP_S && !this.landed.has(i)) {
        this.landed.add(i);
        // Down on one knee's worth of crouch, then up.
        h.crowd.human(i)?.act("grab");
        if (c === me) {
          h.sound.land(1);
          h.sound.cine("touchdown");
          h.rig.kick(0.5);
          h.haptic("heavy");
        } else h.sound.thud(Math.max(0, 1 - Math.hypot(c.x - me.x, c.z - me.z) / 60));
      }
    }
    for (const i of this.landed) if (!this.drops.has(i)) this.landed.delete(i);
  }
  private readonly landed = new Set<number>();

  /** v8 (B5): which side of you the rise films from: in front if it's clear (3.6 m, at the knee), else turned
   * 40°, 80° either way, else from behind. */
  private shotDir(m: Match, me: Contestant): number {
    for (const off of [0, 0.7, -0.7, 1.4, -1.4, Math.PI]) {
      const d = me.heading + off;
      if (m.world.space.lineClear(me.x, me.z, me.x + Math.sin(d) * 3.6, me.z + Math.cos(d) * 3.6, me.h + 0.5)) return d;
    }
    return me.heading;
  }

  /**
   * v8 (B5): your rise on camera. It drops from the rig's shot to a worm's-eye one in front of you (knee height,
   * 3.4 m out), pushes in to 2.1 m while it tilts up from your chest to your face, shakes at the peak (the eruption),
   * then eases back into the rig's shot over the last RISE_SECONDS − SLOW_S. Blended, so nothing jumps.
   */
  private powerShot(rise: number, me: Contestant): void {
    const cam = this.host.camera;
    const dir = this.powerCam!.dir;
    const w = smooth01(Math.min(1, rise / 0.35)) * smooth01(rise > SLOW_S ? Math.max(0, 1 - (rise - SLOW_S) / (RISE_SECONDS - SLOW_S)) : 1);
    if (w <= 0) return;
    const u = Math.min(1, rise / SLOW_S);
    const push = 1 - (1 - u) * (1 - u);
    const dist = 3.4 - 1.3 * push;
    const fx = Math.sin(dir);
    const fz = Math.cos(dir);
    const e = rise - PEAK_S;
    const sh = e > 0 && e < 0.7 ? 0.035 * (1 - e / 0.7) : 0;
    _shotAt.set(
      me.x + fx * dist + fz * 0.35 + Math.sin(rise * 71) * sh,
      me.h + 0.28 + 0.1 * push + Math.sin(rise * 59 + 1) * sh,
      me.z + fz * dist - fx * 0.35 + Math.sin(rise * 83 + 2) * sh,
    );
    _shotLook.set(me.x, me.h + 1.0 + 0.75 * push, me.z);
    _rigAt.copy(cam.position);
    cam.getWorldDirection(_rigLook).multiplyScalar(10).add(_rigAt);
    cam.position.lerpVectors(_rigAt, _shotAt, w);
    cam.lookAt(_rigLook.lerp(_shotLook, w));
  }

  /** E8: the drop-in and the finish (see introYaw). */
  private cinema(dt: number, m: Match): void {
    const h = this.host;
    // F4 (9 Dec 2026, "make this highly cinematic"): the surge's moment: a white-gold flash, the camera kicked hard,
    // a boom, and (offline) a beat of slow motion while they fly.
    if (this.surgeAt > 0 && performance.now() >= this.surgeAt) {
      this.surgeAt = 0;
      h.hud.flash("#ffd36a");
      h.rig.kick(1.4);
      h.sound.cine("braam");
      h.sound.explosion(1);
      if (!this.online) {
        h.setTimeScale?.(0.35);
        this.slowUntil = performance.now() + 1100;
      }
    }
    if (m.phase === "countdown" && !this.introDone && !h.settings.firstPerson) {
      const u = Math.min(1, m.phaseTime / Math.max(0.5, m.phaseDuration));
      if (Number.isNaN(this.introYaw)) {
        this.introYaw = h.rig.yaw;
        this.showIntro();
      }
      const e = u * u * (3 - 2 * u);
      const k = 1 - e;
      h.rig.arm = 1 + 4.5 * k * k;
      h.rig.yaw = this.introYaw + 1.3 * k;
      h.rig.pitch = 0.12 + 0.6 * k;
    } else if (!this.introDone && m.phase !== "countdown") {
      this.introDone = true;
      if (!Number.isNaN(this.introYaw)) {
        h.rig.arm = 1;
        h.rig.yaw = this.introYaw;
        h.rig.pitch = 0.12;
      }
      this.hideIntro();
    }
    if (this.endAt > 0 && !this.over && !this.killCam?.active) {
      h.rig.yaw += dt * 0.45;
      h.rig.pitch += (0.24 - h.rig.pitch) * (1 - Math.exp(-dt * 2));
      h.rig.arm += (1.7 - h.rig.arm) * (1 - Math.exp(-dt * 1.2));
    }
    if (this.slowUntil > 0 && performance.now() > this.slowUntil) {
      this.slowUntil = 0;
      h.setTimeScale?.(1);
    }
  }

  private showIntro(): void {
    const def = this.src.def;
    const lang = getLang() === "pcm";
    const name = (lang && def.name.pcm) || def.name.en;
    const blurb = (lang && def.blurb.pcm) || def.blurb.en;
    const box = document.createElement("div");
    box.className = "mi-intro";
    box.innerHTML = `<i class="lb t"></i><i class="lb b"></i><div class="mi-t"><span class="k">${esc(t(this.online ? "Online" : "Drop in").toUpperCase())}</span><b>${esc(name.toUpperCase())}</b><span class="p">${esc(blurb)}</span></div>`;
    this.host.ui.append(box);
    this.introEl = box;
  }

  private hideIntro(): void {
    const box = this.introEl;
    if (!box) return;
    this.introEl = null;
    box.classList.add("gone");
    setTimeout(() => box.remove(), 700);
  }

  render(dt: number): void {
    const h = this.host;
    const c = h.controls;
    const m = this.src.match;
    const me = this.src.me!;
    this.cinema(dt, m);
    const cam = h.camera.position;
    const md = c.consumeMouse();
    const pd = c.consumePad();
    this.safe("birds", () => {
      if (this.birds) {
        this.birds.follow(cam.x, me.h, cam.z);
        this.birds.update(dt);
      }
      this.vultures?.update(dt, cam.x, me.h, cam.z);
    });
    // The kill cam: the bodies as they were, from behind whoever took you out.
    const kc = this.killCam?.frame(m) ?? null;
    if (!kc && this.kcOn) this.kcShow(false);
    // v8 (B5): your rise is a cinematic (powerShot, after the rig): the rig keeps following you behind it, untouched,
    // so the way back has nothing to snap to. Your look waits till it's done.
    const rise = !kc && me.status === "alive" && !h.rig.firstPerson ? this.power.riseOf(me.index) : -1;
    // v8 (B6): your orbit pickup (the physical items), standing still: the camera swings once round you, in and up,
    // and settles back where it was (a full turn: no snap); your look and your steps wait.
    const swing = rise < 0 && !kc && me.status === "alive" && !h.rig.firstPerson ? this.ms.pickFx.swingOf(me.index) : -1;
    if (swing >= 0 && !this.pickCam && swing < 0.1 && Math.hypot(me.vx, me.vz) < 1.2 && !c.ads) this.pickCam = { yaw: h.rig.yaw, arm: h.rig.arm, pitch: h.rig.pitch };
    if (this.pickCam && (swing < 0 || swing > PICK_SWING_S)) {
      h.rig.yaw = this.pickCam.yaw;
      h.rig.arm = this.pickCam.arm;
      h.rig.pitch = this.pickCam.pitch;
      this.pickCam = null;
    }
    if (rise >= 0 && rise <= RISE_SECONDS) {
      if (!this.powerCam) this.powerCam = { dir: this.shotDir(m, me) };
      h.rig.adsWant = 0;
    } else if (this.pickCam && swing >= 0) {
      const u = swing / PICK_SWING_S;
      const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
      const bump = Math.sin(Math.PI * u);
      h.rig.yaw = this.pickCam.yaw + e * Math.PI * 2;
      h.rig.pitch = this.pickCam.pitch - 0.18 * bump;
      h.rig.arm = this.pickCam.arm * (1 - 0.35 * bump);
      h.rig.adsWant = 0;
    } else {
      this.powerCam = null;
      if (c.enabled && !kc) {
        // v10 (row 4): the aim assist slows the look on a target, then follows it while you aim or fire.
        const a = me.status === "alive" && this.gunsView ? this.aimAssist(dt, m, me) : null;
        h.rig.assistScale = a ? a.scale : 1;
        h.rig.orbit(c.look.x, c.look.y, dt, md.x, md.y);
        h.rig.turn(pd.x, pd.y);
        if (a) {
          h.rig.yaw += a.dYaw;
          h.rig.pitch += a.dPitch;
        }
        this.steady = a ? a.steady : 0;
      }
    }
    h.crowd.update(kc ? dt * kc.k : dt, kc ? kc.people : m.contestants, cam);
    if (!kc) this.killCam?.record(dt, m, me.index, this.gunsView?.myAiming ?? false);

    // v11: your walk through a Glyph Portal, as a scene: the camera swings round to watch you from the side.
    if (!kc) this.portalCam(dt);
    // Who the camera follows: you; out for good, someone still in (your squad first); the killer in the kill cam.
    let target = me;
    if (kc) target = this.killCamFrame(kc);
    else if (me.status !== "alive" && m.respawnIn(me) < 0) {
      if (this.spectate < 0 || m.contestants[this.spectate]?.status !== "alive") {
        const alive = m.contestants.filter((x) => x.status === "alive");
        const pick = alive.find((x) => m.sameSquad(x, me)) ?? alive[0];
        this.spectate = pick ? pick.index : -1;
      }
      if (this.spectate >= 0) target = m.contestants[this.spectate];
    }
    if (h.rig.firstPerson && target === me) h.rig.eyeValid = !!h.crowd.eye(me.index, h.rig.eye);
    // (v6 max, 3.5: a swimmer lies along the water: framed low, as lying down is.)
    this.dropFrame(m, me);
    h.rig.update(dt, { x: target.x, z: target.z, y: target.y + this.dropLift(target.index), stance: target.swim && target.status === "alive" ? 2 : target.stance, ground: target.h });
    if (this.powerCam && target === me && rise >= 0) this.powerShot(rise, me);
    this.focus.set(target.x, target.h, target.z);
    this.safe("world", () => this.world.update(dt, this.focus, cam));
    this.safe("boards", () => this.boards?.update(dt, h.camera));

    // The map: your squad and the objectives only (rivals aren't shown: a holder's ping is the point).
    this.marks.length = 0;
    this.votePanel(m, me);
    for (let k = this.pings.length - 1; k >= 0; k--) {
      const p = this.pings[k];
      if (p.until <= m.elapsed) this.pings.splice(k, 1);
      else this.marks.push({ x: p.x, z: p.z, kind: "ping" });
    }
    const tg = this.view.target(m);
    const car = this.carFrame(dt, m, me, cam);
    const flagNear = tg
      ? tg.kind === "mate"
        ? { kind: "job" as const, d: tg.d, label: tg.how === "rescue" ? t("Pull them out of the gutter") : t("Help them up"), progress: 0 }
        : { kind: tg.kind, d: tg.d, label: tg.prop ? t(PROP_NAME[tg.prop]) : undefined, progress: 0 }
      : null;
    const tgt6 = this.modes6.target(m);
    const trNear = this.treasure?.target(m) ?? null;
    const jobNear = trNear && (!tgt6 || trNear.d <= tgt6.d) ? trNear : tgt6;
    const near = jobNear && (!flagNear || jobNear.d < flagNear.d) ? jobNear : flagNear;
    this.cars?.update(dt, m, cam, this.marks);
    const { inSmoke } = this.gadgets.update(dt, m, cam, this.marks);
    const extra = {
      target: car.target && (!near || car.target.d < near.d) ? car.target : near,
      objective: m.phase === "play" ? this.runView?.objectiveLine(m) || this.treasure?.objectiveLine(m) || this.view.objectiveLine(m, this.src.measures) || this.modes6.objectiveLine(m) : "",
      car: car.panel,
      smoke: inSmoke,
    };
    const { pin } = this.ms.update(dt, m, cam, this.marks, extra);
    const { goal: flagGoal } = this.view.update(dt, m, h.camera, this.marks, h.rig.firstPerson && target === me);
    if (this.gunsView) this.safe("guns", () => this.gunFrame(dt, m, me, kc));
    this.safe("spiders", () => this.spiders?.update(dt, m, h.camera));
    this.safe("flash", () => this.flash.update(dt));
    this.safe("team", () => this.teamFrame(dt, m, me));
    this.safe("field", () => this.fieldFrame(m, me));
    this.safe("sound", () => this.soundFrame(dt, m, me));
    const trPin = this.safe("treasure", () => this.treasure?.update(dt, m, h.camera, this.marks).pin) ?? null;
    this.safe("growth", () => this.growth.update(dt, m, cam, me.index, h.rig.firstPerson));
    this.safe("power", () => this.power.update(dt, m, cam, me.index, h.rig.firstPerson));
    this.safe("boost", () => this.boostFrame(m, me));
    this.safe("dry", () => this.dryFrame(m, me));
    this.safe("water", () => this.water.update(dt, m, cam, me.index));
    this.safe("prints", () => this.printFrame(m, me));
    const runPin = this.safe("run", () => this.runView?.update(dt, m, h.camera, this.marks).pin) ?? null;
    const goal = runPin ?? trPin ?? flagGoal ?? this.modes6.update(dt, m, this.marks).pin;
    // The Harmattan: the siren, then the dust; footprints gone; headlights on (or in a power cut).
    const hm = m.module<HarmattanModule>("harmattan");
    if (hm) {
      const storm = hm.now(m);
      const nx = hm.next(m);
      if (nx >= 0 && nx <= HARMATTAN.siren && this.sirenAt !== hm.storms.findIndex((s) => s.at - m.elapsed === nx)) {
        this.sirenAt = hm.storms.findIndex((s) => s.at - m.elapsed === nx);
        h.sound.siren();
        h.hud.pushFeed(t("Sandstorm incoming!"), "info");
      }
      if (storm && !this.inStorm) this.ms.prints.wipe();
      this.inStorm = !!storm;
      this.dust += ((storm ? 1 : 0) - this.dust) * (1 - Math.exp(-dt * (storm ? 1.5 : 0.8)));
      if (Math.abs(this.dust - this.dustSet) > 0.01) {
        this.dustSet = this.dust;
        this.world.setDust(this.dust, HARMATTAN.see);
        h.renderer.setClearColor(this.world.clear);
      }
    }
    this.cars?.setLights(this.dust > 0.3 || this.dimmed > 0.4);
    // 7 Dec 2026: Settings → light / dark, live: the world crossfades (OpenWorld.setNight); the sky's clear colour and
    // the night's sounds follow it.
    {
      const want = h.settings.lightMode === "dark" ? 1 : 0;
      if (want !== this.nightWant) {
        const first = this.nightWant < 0;
        this.nightWant = want;
        this.world.setNight(want, first ? 0 : 4);
        h.sound.nightBed(!!this.world.layout.props?.length && want === 1);
      }
      const nk = this.world.nightK;
      if (Math.abs(nk - this.nightShown) > 0.002) {
        this.nightShown = nk;
        h.renderer.setClearColor(this.world.clear);
      }
    }
    // Lights Out: the city as dark as the mode says.
    if (m.module("blackout") && Math.abs(this.modes6.dim - this.dimmed) > 0.01) {
      this.dimmed = this.modes6.dim;
      this.world.setDim(this.dimmed);
      this.boards?.setDim(this.dimmed);
      h.renderer.setClearColor(this.world.clear);
    }
    h.hud.setMap({ x: target.x, z: target.z, heading: target.heading, out: me.status !== "alive" }, this.marks, null, h.rig.yaw);
    h.hud.setCompass(h.rig.yaw, target, null, this.world.layout.landmarks, pin, goal);
    // v8 (A4): no match clock where the zone is the clock.
    if (!m.module<ZoneModule>("zone")?.clock) h.hud.setTimer(m.phase === "play" ? m.timeLeft : m.settings.time, m.phase === "play" && m.timeLeft <= 30);
    // The announcer: the time, and stepping outside the circle.
    if (m.phase === "play" && !this.over) {
      const left = m.timeLeft;
      // v7: when the zone is the clock there is no match clock to call.
      const clock = !m.module<ZoneModule>("zone")?.clock;
      if (clock && this.lastLeft > 120 && left <= 120 && m.settings.time > 240) h.sound.voice.say("time_two");
      if (clock && this.lastLeft > 30 && left <= 30) h.sound.voice.say("time_thirty");
      this.lastLeft = left;
      const z = m.module<ZoneModule>("zone");
      const out = !!z && me.status === "alive" && !z.inside(me.x, me.z);
      if (out && !this.wasOut) h.sound.voice.say("zone_outside");
      this.wasOut = out;
    }

    // The countdown.
    if (m.phase === "countdown") {
      const n = Math.max(1, Math.ceil(m.phaseDuration - m.phaseTime));
      if (n !== this.lastCount) {
        this.lastCount = n;
        h.hud.setCountdown(n, 0);
        h.sound.countTick(n === 1);
      }
    } else if (this.lastCount !== 0) {
      this.lastCount = 0;
      h.hud.setCountdown(0, 0);
    }

    // The buttons: melee's always there in play; holding someone, the finishers.
    const live = me.status === "alive" && m.phase === "play";
    h.controls.showActions(live || m.phase === "countdown");
    const seated = m.seated(me);
    if (!seated) h.controls.setNear(live, live);
    const mel = m.module<MeleeModule>("melee");
    h.controls.setFinisher(!!mel && live && mel.clinchOf(me.index) >= 0);
    h.controls.setStamina(me.stamina, me.sprinting);
    // v7 (H4): heavy loot: too much carried to sprint or slide.
    h.controls.setLaden(live && !!m.module<TreasureModule>("treasure")?.laden(me.index));

    // Lights Out: the film look darkens with the city. (v11: the Africa world its own film grade, day and night.)
    const base = this.world.layout.props?.length ? this.africaLook(this.world.nightK) : LOOKS.naija;
    if (this.dimmed > 0.01) {
      Object.assign(this.dimLook, base);
      this.dimLook.exposure = base.exposure * (1 - 0.7 * this.dimmed);
      this.dimLook.saturation = base.saturation * (1 - 0.35 * this.dimmed);
      h.draw(this.dimLook);
    } else h.draw(base);
  }

  /**
   * F16: your gun empty (magazine and spare): a chip says so and how far the nearest ammo or loaded gun is, and the
   * map marks it. Walking over that gun swaps it in (guns.ts pre); over ammo, it refills.
   */
  private dryFrame(m: Match, me: Contestant): void {
    const g = m.module<GunsModule>("guns");
    const dry = !!g && me.status === "alive" && m.phase === "play" && g.dry(me.index);
    this.dryChip.hidden = !dry;
    if (!dry) return;
    let best: { x: number; z: number; d: number; gun: boolean } | null = null;
    for (const p of g!.pickups) {
      if (p.taken || (p.kind !== "ammo" && p.kind !== "gun") || (p.kind === "gun" && p.mag === 0 && p.res === 0)) continue;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if (!best || d < best.d) best = { x: p.x, z: p.z, d, gun: p.kind === "gun" };
    }
    const txt = best ? `${t("Out of ammo")} · ${t(best.gun ? "gun" : "ammo")} ${Math.round(best.d)} m` : t("Out of ammo: find a gun or ammo");
    if (this.dryName.textContent !== txt) this.dryName.textContent = txt;
    if (best) this.marks.push({ x: best.x, z: best.z, kind: "loot" });
  }
  private readonly dryChip = document.createElement("div");
  private readonly dryName = document.createElement("b");

  /** F18: the booster's chip (Strength 25 s, Speed 20 s). */
  private boostFrame(m: Match, me: Contestant): void {
    const str = me.status === "alive" ? m.effect(me, "strength") : 0;
    const spd = me.status === "alive" && !str && m.effectValue(me, "speed") >= 1.3 ? m.effect(me, "speed") : 0;
    const left = str || spd;
    this.boostChip.hidden = left <= 0;
    if (left <= 0) return;
    const txt = `${t(str ? "Strength" : "Speed")} · ${Math.ceil(left)}s`;
    if (this.boostName.textContent !== txt) this.boostName.textContent = txt;
    this.boostChip.style.setProperty("--rc", POWER_CSS[str ? 1 : 2]);
    this.boostBar.style.width = `${Math.min(100, (left / (str ? 25 : 20)) * 100)}%`;
  }

  /** F8 (9 Dec 2026): one view's fault costs that view this frame, never the frame (the camera, the drawing). */
  private safe<T>(k: string, f: () => T): T | undefined {
    try {
      return f();
    } catch (e) {
      const n = (this.faults.get(k) ?? 0) + 1;
      this.faults.set(k, n);
      if (n <= 3 || n % 600 === 0) console.error(`[ffa] ${k} failed (${n}×)`, e);
      return undefined;
    }
  }
  private readonly faults = new Map<string, number>();

  /** 7 Dec 2026: the Africa world's film look at night share k (0 day … 1 night). */
  private africaLook(k: number): GradeLook {
    if (k <= 0) return LOOKS.africa;
    if (k >= 1) return LOOKS.africaNight;
    const a = LOOKS.africa;
    const b = LOOKS.africaNight;
    const o = this.nightLook;
    const l = (x: number, y: number) => x + (y - x) * k;
    o.exposure = l(a.exposure, b.exposure);
    o.temp = l(a.temp, b.temp);
    o.tint = l(a.tint, b.tint);
    o.contrast = l(a.contrast, b.contrast);
    o.saturation = l(a.saturation, b.saturation);
    o.vignette = l(a.vignette, b.vignette);
    o.grain = l(a.grain, b.grain);
    for (let i = 0; i < 3; i++) {
      o.lift[i] = l(a.lift[i], b.lift[i]);
      o.gain[i] = l(a.gain[i], b.gain[i]);
    }
    return o;
  }

  /** The places' sounds where the camera is, and the score's state: low health, the final circle, a fight, or exploring. */
  private soundFrame(dt: number, m: Match, me: Contestant): void {
    const h = this.host;
    this.scenery.update(dt, h.camera, this.world.fog.color, this.world.view);
    const cam = h.camera;
    cam.getWorldDirection(_fwd);
    this.worldSound.update(dt, cam.position, _fwd);
    this.feet(dt, m, me);
    const g = m.module<GunsModule>("guns");
    const hp = g ? g.hp[me.index] / GUNS.hp : 1;
    const fight = m.elapsed - this.actionAt < 8;
    const final = !!this.play.state?.zone?.final;
    // v5: the score carries on while you wait to respawn (it stopped and restarted: part of "the music keeps skipping").
    // v9: out for good (no comeback in this match): the lament while you watch.
    const out = me.status !== "alive" && !m.settings.respawn.on;
    // v11 (P3, the owner: "music must know when a player is on the game and start playing immediately"): from the
    // walkout on (it waited for the play phase, then for its file: a silent drop-in), not only once play starts.
    const on = !this.over && m.phase !== "ended" && this.inCar < 0;
    this.worldSound.setMusic(!on ? "off" : m.phase !== "play" ? "explore" : out ? "out" : hp < 0.3 ? "low" : final ? "final" : fight ? "combat" : "explore");
  }

  /**
   * v5: footsteps. Yours, and everyone else's within earshot, panned to where
   * they are and quieter the further off (crouching is near silent), so you can
   * hear who is coming; your jump and your landing.
   */
  private feet(dt: number, m: Match, me: Contestant): void {
    const h = this.host;
    if (this.stepAt.length !== m.contestants.length) {
      this.stepAt = new Float32Array(m.contestants.length);
      this.stepHalf = new Int8Array(m.contestants.length).fill(-1);
    }
    const air = me.status === "alive" && me.y > 0.05;
    if (air && !this.wasAir && me.vy > 0) h.sound.jump();
    // v8 (B10): the landing as heavy as the fall (a hop's soft, off a roof hard).
    else if (!air && this.wasAir && me.status === "alive") h.sound.land(Math.max(0, Math.min(1, (-this.fallV - 4) / 12)));
    this.fallV = air ? Math.min(this.fallV, me.vy) : 0;
    this.wasAir = air;
    // v6: a sprint that ran the stamina dry ends in hard breathing.
    if (me.stamina < 0.08 && !this.winded && me.status === "alive") {
      this.winded = true;
      h.sound.breath();
    } else if (me.stamina > 0.5) this.winded = false;
    if (m.phase !== "play" || this.over) return;
    const cam = h.camera;
    cam.getWorldDirection(_fwd);
    const rx = -_fwd.z;
    const rz = _fwd.x;
    const rl = Math.hypot(rx, rz) || 1;
    for (const c of m.contestants) {
      if (c.status !== "alive" || c.y > 0.02 || m.seated(c)) continue;
      const sp = Math.hypot(c.vx, c.vz);
      if (sp < 0.8) continue;
      const i = c.index;
      // v8 (B10): on the heel strikes the body really makes (the mocap stride lands a heel at each half), else a timer.
      const an = h.crowd.human(i)?.anim;
      if (an?.mocap && an.mSpeed > 0.8) {
        const half = Math.floor(an.mPhase * 2);
        if (half === this.stepHalf[i]) continue;
        const first = this.stepHalf[i] < 0;
        this.stepHalf[i] = half;
        if (first) continue;
      } else {
        this.stepHalf[i] = -1;
        this.stepAt[i] -= dt;
        if (this.stepAt[i] > 0) continue;
        this.stepAt[i] = sp > MOVE.run + 0.5 ? 0.24 : sp > 3 ? 0.3 : 0.44;
      }
      const pace = Math.min(1, sp / MOVE.sprint);
      const surface = m.world.space.surfaceAt(c.x, c.z, c.h + c.y) ?? "concrete";
      if (c === me) {
        h.sound.step(surface, pace);
        // v6 max (3.2): on the Strength Booster your steps land heavy.
        if (m.effect(me, "strength") > 0) h.sound.heavyStep(pace);
        continue;
      }
      const dx = c.x - me.x;
      const dz = c.z - me.z;
      const d = Math.hypot(dx, dz);
      if (d > STEP_RANGE) continue;
      const k = 1 - d / STEP_RANGE;
      h.sound.stepNear(surface, pace, k * k * (c.stance > 0 ? 0.25 : sp < 3 ? 0.55 : 1), d > 0.5 ? ((dx * rx + dz * rz) / (d * rl)) * 0.85 : 0);
    }
  }

  /** HUD A, each frame: the watch, the plates, the edges; Dead Streets' centre arc and the zombies' bars. */
  /**
   * v7 (the owner: "slowly loss speed, breath slower with sound effect like cod-style, make struggling human sound
   * ... and the sound of their heart beat running slow"): under a third of your health, the world goes muffled, a
   * heavy heart beats slower the nearer you are (68 → 42 a minute), the breath comes in ragged gasps and shaking
   * breaths out, longer and longer, and past halfway a strained groan every few seconds. (The legs slow too:
   * WEAK, guns.ts; the screen's edges pulse red: fieldkit.)
   */
  private nearDeath(level: number): void {
    const s = this.host.sound;
    const w = this.weak;
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - w.last);
    w.last = now;
    if (level <= 0) {
      if (w.on) s.muffle(0);
      w.on = false;
      w.beat = w.breath = 0;
      w.groan = 2.5;
      w.inhale = true;
      return;
    }
    w.on = true;
    s.muffle(0.35 + 0.65 * level);
    w.beat -= dt;
    w.breath -= dt;
    w.groan -= dt;
    if (w.beat <= 0) {
      s.weakHeart(level);
      w.beat = 60 / (68 - 26 * level);
    }
    if (w.breath <= 0) {
      s.weakBreath(level, w.inhale);
      w.breath = w.inhale ? 0.65 + 0.35 * level : 0.95 + 0.9 * level;
      w.inhale = !w.inhale;
    }
    if (level > 0.45 && w.groan <= 0) {
      s.weakGroan(level);
      w.groan = 3.5 + Math.random() * 3 - level * 1.2;
    }
  }
  private readonly weak = { on: false, last: 0, beat: 0, breath: 0, groan: 2.5, inhale: true };

  private fieldFrame(m: Match, me: Contestant): void {
    this.armourLook(m);
    this.captains(m);
    const ps = this.play.state;
    const g = m.module<GunsModule>("guns");
    const alive = me.status === "alive";
    const playing = m.phase === "play" || m.phase === "countdown";
    this.fk.show(playing && !this.over);
    if (!playing) return;
    let watch: { big: string; line: string; arc: number; urgent: boolean };
    let health = 1;
    let armour = 0;
    let tag = "";
    {
      const z = ps?.zone;
      const left = m.contestants.filter((c) => c.status === "alive").length;
      // v7 (the owner: "remove the timer"): when the zone is the clock the watch counts down to the next circle, or to
      // the closing one shutting; never the match clock.
      const zm = m.module<ZoneModule>("zone");
      const zoneClock = !!zm?.clock;
      const playing = m.phase === "play";
      const zc = zoneClock && playing ? zm!.clockAt(m.elapsed) : null;
      const big = zoneClock ? fmtTime(zc ? zc.left : playing ? m.timeLeft : 0) : z && z.closesIn >= 0 && !z.closing ? fmtTime(z.closesIn) : fmtTime(playing ? m.timeLeft : m.settings.time);
      watch = {
        big,
        line: `${z?.closing ? t("Zone closing") : z?.final ? t("Final circle") : t("Zone")} · ${leftLine(left)}`,
        arc: zoneClock ? (zc ? Math.min(1, zc.left / 210) : 0) : playing ? m.timeLeft / m.settings.time : 1,
        urgent: !!z?.closing || !!zc?.closing || (!zoneClock && playing && m.timeLeft <= 30),
      };
      if (g) {
        health = g.hp[me.index] / GUNS.hp;
        armour = g.armour[me.index];
        if (armour > this.stat.armour) this.stat.armour = armour;
        tag = `${t("Armour")} ${Math.round(armour)}`;
      }
    }
    const heat = ps ? (ps.outside ? 0.35 + 0.65 * ps.exposure : ps.exposure * 0.5) : 0;
    this.fk.update({ watch, armour, armourMax: GUNS.armour.max, tag, health: alive ? health : 1, heat: alive ? heat : 0, doomed: !!ps?.doomed });
    this.fk.setKills(this.kills);
    {
      // D12: the corner's score lines.
      let inN = 0;
      for (const o of m.contestants) if (o.status === "alive") inN++;
      this.fk.setScore(this.kills, inN, m.contestants.length);
    }
    this.juiceFrame(m, me);
    // v7: near death (shot, or worn down by the gas): the breath, the heart, the voice, the world muffled.
    this.nearDeath(alive && g && !this.over ? g.weakness(me.index) : 0);
    if (g) this.playerBars(m, me, g);
  }

  private markHit(m: Match, id: string): void {
    const c = m.get(id);
    if (!c) return;
    if (this.zHitAt.length !== m.contestants.length) this.zHitAt = new Float32Array(m.contestants.length).fill(-99);
    this.zHitAt[c.index] = m.elapsed;
  }

  /** v9: the badges a kill of yours earns (first blood, headshot, distance, streaks, revenge). */
  private killBadges(m: Match, me: Contestant, tg: Contestant, head: boolean): void {
    const j = this.juice;
    if (!this.firstBloodDone) j.award("first", tg.name);
    // v11 (row 16): the kill's cinematic hit (the gong for first blood, a stab for a streak).
    const snd = this.host.sound;
    const now = m.elapsed;
    this.killTimes.push(now);
    while (this.killTimes.length && now - this.killTimes[0] > 4) this.killTimes.shift();
    const streak = this.killTimes.length;
    if (streak >= 4) j.award("multi", `×${streak}`);
    else if (streak === 3) j.award("triple");
    else if (streak === 2) j.award("double");
    snd.cine(streak >= 4 ? "streak" : streak >= 2 ? "multi" : !this.firstBloodDone ? "first-blood" : head ? "kill-head" : "hit");
    if (this.lastKiller === tg.id) {
      j.award("revenge", tg.name);
      this.lastKiller = null;
    }
    const d = Math.hypot(tg.x - me.x, tg.z - me.z);
    if (d >= 45) j.award("longshot", `${Math.round(d)} m`);
    else if (d <= 3) j.award("blank");
    if (head) j.award("headshot");
  }

  /** v9: the juice's frame (numbers follow their body, arcs turn with you, the next badge). */
  private juiceFrame(m: Match, me: Contestant): void {

    const { w: W, h: H } = gameSize();
    const cam = this.host.camera;
    this.juice.frame(
      m.elapsed,
      (x, y, z) => {
        _bar.set(x, y, z).project(cam);
        if (_bar.z > 1) return null;
        return { x: ((_bar.x + 1) / 2) * W, y: ((1 - _bar.y) / 2) * H };
      },
      me,
      this.host.rig.aimYaw,
    );
  }

  /** v5: a small health bar over anyone being shot (3 s after the last hit), near and on screen, nearest first. */
  private playerBars(m: Match, me: Contestant, g: GunsModule): void {
    const { w: W, h: H } = gameSize();
    const cam = this.host.camera;
    this.zBars.length = 0;
    if (this.zHitAt.length === m.contestants.length) {
      const list: [number, ZombieBar][] = [];
      for (const c of m.contestants) {
        if (c === me || c.status !== "alive" || m.elapsed - this.zHitAt[c.index] > 3 || m.seated(c)) continue;
        if (m.module<GadgetsModule>("gadgets")?.hidden(m, c.index)) continue;
        const d = Math.hypot(c.x - me.x, c.z - me.z);
        if (d > 80) continue;
        _bar.set(c.x, c.h + c.y + 2.05, c.z).project(cam);
        if (_bar.z > 1 || Math.abs(_bar.x) > 1.05 || Math.abs(_bar.y) > 1.05) continue;
        list.push([d, { x: ((_bar.x + 1) / 2) * W, y: ((1 - _bar.y) / 2) * H, v: g.hp[c.index] / GUNS.hp, on: true, masked: g.armour[c.index] > 0 }]);
      }
      list.sort((a, b) => a[0] - b[0]);
      for (const [, b] of list) this.zBars.push(b);
    }
    this.fk.zombies(this.zBars);
  }

  /** The armour ladder's look: each body's gear follows its armour (a changed tier re-dresses it). */
  private armourLook(m: Match): void {
    const g = m.module<GunsModule>("guns");
    const crowd = this.host.crowd;
    for (const c of m.contestants) {
      const points = g ? g.armour[c.index] : 0;
      const tier = armourTier(points);
      const h = crowd.human(c.index);
      if (h && h.gearTier >= 0 && h.gearTier !== tier) crowd.setGear(c.index, KITS[this.looks[c.index].hoodie % KITS.length], tier);
    }
  }

  /**
   * v6: the captain's armband on each squad's leader: its first player still in (their first seat, the party's
   * leader; Treasure Hunt's uploader is chosen the same way). Solo players wear none.
   */
  private captains(m: Match): void {
    const crowd = this.host.crowd;
    const lead = new Map<number, number>();
    const size = new Map<number, number>();
    for (const c of m.contestants) {
      const sq = m.squads[c.index];
      size.set(sq, (size.get(sq) ?? 0) + 1);
      if (c.status === "alive" && !lead.has(sq)) lead.set(sq, c.index);
    }
    for (const c of m.contestants) {
      const sq = m.squads[c.index];
      crowd.human(c.index)?.setCaptain((size.get(sq) ?? 0) > 1 && lead.get(sq) === c.index);
    }
  }

  /**
   * 7 Dec 2026 (B19, the owner: "separate colours ... like CODM, the red team has a red badge on their clothes ...
   * easily identified from a far distance"): with squads, your squad wears blue, the next red, then the rest of
   * PALETTE, on the body (Human.setTeam) and as a chevron over the head and a ring at the feet (TeamMarks). Solo
   * matches wear none. A camouflaged rival wears the colour they're showing.
   */
  private teamFrame(dt: number, m: Match, me: Contestant): void {
    const crowd = this.host.crowd;
    const sizes = m.squadSizes();
    let squads = false;
    for (const n of sizes.values()) if (n > 1) squads = true;
    if (!squads) {
      if (this.teams) {
        this.teams.dispose();
        this.teams = null;
        for (const c of m.contestants) crowd.human(c.index)?.setTeam?.(null);
      }
      return;
    }
    if (!this.teams) this.teams = new TeamMarks(this.ms.group);
    const gd = m.module<GadgetsModule>("gadgets");
    const mine = m.squads[me.index];
    const slotOf = new Map<number, number>([[mine, 0]]);
    for (const c of m.contestants) {
      const sq = m.squads[c.index];
      if (!slotOf.has(sq)) slotOf.set(sq, slotOf.size);
    }
    const bodies = this.teamBodies;
    bodies.length = 0;
    const cam = this.host.camera;
    const space = m.world.space;
    for (const c of m.contestants) {
      const shown = gd ? gd.shownSquad(m, c.index) : m.squads[c.index];
      const slot = slotOf.get(shown) ?? slotOf.get(m.squads[c.index]) ?? 1;
      const hu = crowd.human(c.index);
      hu?.setTeam?.(PALETTE[slot % PALETTE.length]);
      let x = c.x;
      let y = c.h + c.y;
      let z = c.z;
      if (hu) {
        const e = hu.mesh.matrixWorld.elements;
        x = e[12];
        y = e[13];
        z = e[14];
      }
      const alive = c.status === "alive" && !m.seated(c) && !(gd && gd.hidden(m, c.index) && c !== me);
      bodies.push({ x, y, z, slot, mine: m.squads[c.index] === mine, alive, me: c === me });
    }
    const seen = this.teamSeen;
    const t = m.elapsed;
    this.teams.update(dt, bodies, cam, this.host.renderer?.domElement.clientHeight ?? innerHeight, (b) => {
      const i = bodies.indexOf(b);
      const s = (seen[i] ??= { at: -1, on: false });
      if (t - s.at < 0.2 && t >= s.at) return s.on;
      // in plain view: nothing solid between the lens and their chest
      const o = cam.position;
      const dx = b.x - o.x;
      const dy = b.y + 1.3 - o.y;
      const dz = b.z - o.z;
      const d = Math.hypot(dx, dy, dz);
      s.on = d < 1 || space.ray(o.x, o.y, o.z, dx / d, dy / d, dz / d, d) >= d - 0.6;
      s.at = t;
      return s.on;
    });
  }

  /** Guns, each frame: the camera down the sights, the guns drawn, the gun HUD, a dry click. */
  private gunFrame(dt: number, m: Match, me: Contestant, kc: KillCamFrame | null): void {
    const h = this.host;
    const g = m.module<GunsModule>("guns")!;
    const c = h.controls;
    const i = me.index;
    const live = me.status === "alive" && m.phase === "play" && !m.seated(me);
    const s = g.slot[i];
    const kind = GUN_KINDS[g.gun[i][s]] ?? "pistol";
    const K = GUNS.kinds[kind];
    h.rig.adsWant = live && c.ads ? 1 : 0;
    // v11 (row 16): up to the sights, a gun swapped: their cloth-and-metal sounds.
    if (live && c.ads && !this.adsWas) h.sound.cine("ads");
    this.adsWas = live && c.ads;
    if (live && this.slotWas >= 0 && s !== this.slotWas) h.sound.cine("swap");
    this.slotWas = live ? s : -1;
    // v6: one-thumb portrait keeps you in the middle of the view (down the sights goes back over the shoulder; the
    // kill cam too, or the killer hides you).
    h.rig.centre = c.thumbMode && !c.ads && !this.killCam?.busy ? 1 : 0;
    // v6: the sprint's widening view and bob (the burst more).
    h.rig.sprint = live && me.sprinting ? (me.tac > 0 ? 1 : 0.6) : 0;
    // v6 max: the burst's start: a rush of air and a sharp breath in.
    const tacNow = live && me.tac > 0;
    if (tacNow && !this.wasTac) h.sound.tacSprint();
    this.wasTac = tacNow;
    // Aiming or firing, you face the aim (the server turns your body the same way).
    if (live && (c.ads || c.trigger || m.elapsed - g.aimedAt[i] < 0.8)) me.heading = this.aimYawNow + Math.PI;
    h.rig.adsZoom = K.zoom;
    this.gunsView!.myPitch = this.aimPitchNow;
    // F9: first person's view model.
    {
      const fp = this.gunsView!.fp;
      fp.on = h.rig.firstPerson && !kc;
      fp.ads = h.rig.ads;
      fp.move += (Math.min(1, Math.hypot(me.vx, me.vz) / 6) - fp.move) * Math.min(1, dt * 8);
      fp.sprint += ((live && me.sprinting && !c.ads ? 1 : 0) - fp.sprint) * Math.min(1, dt * 7);
    }
    this.gunsView!.myAiming = live && (c.ads || c.trigger);
    if (kc?.fires.length) this.gunsView!.events(kc.fires, m, h.camera.position);
    this.gunsView!.update(kc ? dt * kc.k : dt, m, h.camera, kc ? { people: kc.people, gunUp: kc.gunUp } : undefined);
    // The trigger on nothing at all: a dry click now and then.
    if (live && c.trigger && g.mag[i][s] <= 0 && g.res[i][s] <= 0 && m.elapsed - this.dryAt > 0.4) {
      this.dryAt = m.elapsed;
      h.sound.dryFire();
    }
    const cb = this.combat!;
    cb.show(live || (me.status === "alive" && m.phase === "countdown"));
    // The crosshair's gap: the spread now (as the rules work it out), on screen.
    const moving = Math.hypot(me.vx, me.vz) > 0.6;
    const spread = (c.ads ? K.ads : K.hip) * (me.stance === 1 ? 0.8 : me.stance === 2 ? 0.6 : 1) + (moving ? K.move : 0) + (me.y > 0.05 ? K.move * 2 : 0) + g.bloom[i];
    const halfFov = ((h.camera.fov / 2) * Math.PI) / 180;
    const gap = (Math.tan(spread) / Math.tan(halfFov)) * (gameSize().h / 2);
    const ra = g.reloadAt[i];
    cb.update({
      hp: g.hp[i],
      hpMax: GUNS.hp,
      armour: g.armour[i],
      armourMax: GUNS.armour.max,
      kind,
      rarity: g.rarity[i][s],
      mag: Math.max(0, g.mag[i][s]),
      magMax: gunStats(kind, g.rarity[i][s]).mag,
      res: g.res[i][s],
      reload: ra >= 0 ? Math.max(0, Math.min(1, 1 - (ra - m.elapsed) / K.reload)) : -1,
      gap,
      ads: h.rig.ads > 0.5,
      two: g.gun[i][1] >= 0,
    });
    const vt = this.vitals;
    if (vt) {
      vt.show(live || (me.status === "alive" && m.phase === "countdown"));
      let alive = 0;
      for (const o of m.contestants) if (o.status === "alive") alive++;
      vt.update({ name: me.name, hp: g.hp[i], hpMax: GUNS.hp, armour: g.armour[i], armourMax: GUNS.armour.max, alive, kills: this.kills });
    }
  }

  /**
   * A Map Print (v5): while it lasts, the map shows everyone (named), every
   * item on the ground, the crates, and what the mode hides (Treasure Hunt's
   * chests, and which hold a treasure). It closes the full map it opened.
   */
  private printFrame(m: Match, me: Contestant): void {
    const map = this.host.hud.map;
    const left = me.status === "alive" ? (m.effects(me).find((e) => e.key === "print")?.left ?? 0) : 0;
    map.print = left;
    if (left <= 0) {
      if (this.printOpened) {
        this.printOpened = false;
        map.expand(false);
      }
      return;
    }
    const gd = m.module<GadgetsModule>("gadgets");
    for (const c of m.contestants) {
      if (c === me || c.status !== "alive") continue;
      // v6 max: camouflage keeps a rival off the print too.
      if (gd?.camo(c.index) && !m.sameSquad(c, me)) continue;
      this.marks.push({ x: c.x, z: c.z, kind: m.sameSquad(c, me) ? "mate" : "rival", label: c.name });
    }
    const items = m.module<ItemsModule>("items");
    if (items) for (const it of items.items) if (!it.taken) this.marks.push({ x: it.x, z: it.z, kind: "loot" });
    this.treasure?.printMarks(m, this.marks);
  }

  /** A rival took you out: the kill cam a beat later, and what its tag says (who, with what, how far, their health). */
  private killedBy(m: Match, me: Contestant, e: Extract<MatchEvent, { type: "kill" }>): void {
    const kc = this.killCam;
    const by = e.by ? m.get(e.by) : null;
    if (!kc || !by || kc.busy) return;
    const g = m.module<GunsModule>("guns");
    const what = [
      e.how === "blast" ? t("Blast") : e.how === "melee" ? t("Melee") : t(GUN_NAMES[e.how] ?? "Shot"),
      e.head ? t("Head shot") : "",
      `${Math.round(Math.hypot(by.x - me.x, by.z - me.z))} m`,
      g ? `${Math.max(1, Math.ceil(g.hp[by.index]))} ${t("HP left")}` : "",
    ].filter(Boolean);
    this.kcCard = { who: by.name || t("A rival"), what: what.join(" · ") };
    kc.begin(m, by, me);
  }

  /**
   * v11 (the owner: "the operator walks into the portal (make it like a scene play)"): while your Glyph Portal opens
   * the camera swings round to a three-quarter view from the side (you, the gate and the far end inside it); you
   * walk in; through, it comes out with you on the far side and eases back behind you.
   */
  private portalCam(dt: number): void {
    const h = this.host;
    const w = this.ms.myWalk();
    // 7 Dec 2026 (B6, the owner: "make the portal more cinematic"): the walk is a scene: cinema bars in, the HUD
    // faded back, the lens pushing in as you go; through it, a flare of the portal's light (the "portal" event).
    this.portalScene(!!w && (w.phase === "in" || w.u < 0.75));
    if (!w) {
      // The walk done: the last of the way back behind you (or you turn it yourself), then let go.
      if (this.pcamYaw === null) return;
      const d = Math.atan2(Math.sin(this.pcamYaw - h.rig.yaw), Math.cos(this.pcamYaw - h.rig.yaw));
      if (Math.abs(d) < 0.03 || h.controls.looking) this.pcamYaw = null;
      else h.rig.yaw += d * (1 - Math.exp(-dt * 4));
      return;
    }
    this.pcamYaw ??= h.rig.yaw;
    // (The rig's yaw looks along (−sin, −cos): behind a body facing `yaw` is yaw + π; a three-quarter view off its
    // right shoulder, a radian round from there.)
    // Out the far side: held there while you step out of the gate, then back behind you.
    const want = w.phase === "in" || w.u < 0.75 ? w.yaw + Math.PI + 1.0 : this.pcamYaw;
    const d = Math.atan2(Math.sin(want - h.rig.yaw), Math.cos(want - h.rig.yaw));
    h.rig.yaw += d * (1 - Math.exp(-dt * (w.phase === "in" ? 3.2 : 4)));
    h.rig.pitch += (0.1 - h.rig.pitch) * (1 - Math.exp(-dt * 3));
    h.rig.adsWant = 0;
  }

  private pcine: HTMLElement | null = null;
  private pcineOn = false;

  private portalScene(on: boolean): void {
    if (on === this.pcineOn) return;
    this.pcineOn = on;
    const h = this.host;
    if (!this.pcine) {
      this.pcine = document.createElement("div");
      this.pcine.className = "pcine";
      this.pcine.innerHTML = `<i class="pc-flash"></i>`;
      h.ui.appendChild(this.pcine);
    }
    this.pcine.classList.toggle("on", on);
    for (const r of [this.play.root, this.fk.root]) {
      r.style.transition = "opacity 0.45s";
      r.style.opacity = on ? "0.12" : "";
    }
    if (on) h.rig.push(0.84, 2.6);
  }

  /** B6: through the gate: the flare. */
  private portalFlare(): void {
    const el = this.pcine;
    if (!el) return;
    el.classList.remove("flare");
    void el.offsetWidth;
    el.classList.add("flare");
  }

  /** A kill cam frame: the screen given over to it, the lens behind the killer, turned towards you. */
  private killCamFrame(kc: KillCamFrame): Contestant {
    const h = this.host;
    const k = kc.killer;
    const dx = kc.victim.x - k.x;
    const dz = kc.victim.z - k.z;
    const d = Math.hypot(dx, dz);
    const first = !this.kcOn;
    this.kcShow(true);
    h.rig.eyeValid = false;
    h.rig.adsWant = 0;
    // Facing you (too close to tell, the way they face).
    const yaw = d > 1.5 ? Math.atan2(-dx, -dz) : k.heading - Math.PI;
    if (first) h.rig.follow(true, { x: k.x, z: k.z, y: k.y, stance: k.stance, ground: k.h }, yaw, 0.08);
    else {
      h.rig.yaw = yaw;
      h.rig.pitch = 0.08;
    }
    if (kc.slowStart) h.rig.push(d > 25 ? 0.5 : d > 8 ? 0.65 : 0.85, 1.4);
    this.kcUi!.progress(kc.u);
    return k;
  }

  /** The kill cam on screen or off: the HUD and the buttons hidden under it, your own head seen (first person hides it). */
  private kcShow(on: boolean): void {
    if (this.kcOn === on) return;
    this.kcOn = on;
    const h = this.host;
    if (on) this.kcUi!.show("killcam", this.kcCard.who, this.kcCard.what);
    else this.kcUi?.hide();
    if (!this.over) h.hud.show(!on);
    h.ui.classList.toggle("kc-on", on);
    this.play.root.style.visibility = on ? "hidden" : "";
    this.fk.root.style.visibility = on ? "hidden" : "";
    h.crowd.hideMyHead = !on && h.rig.firstPerson;
    h.rig.clearZoom();
  }

  /** The kill cam over (played out, skipped, cut short by a respawn or the end): the bodies back, the screen back. */
  private endKillCam(): void {
    this.killCam?.stop(this.src.match);
    this.kcShow(false);
  }

  /** v5: you left before the end: that's a defeat, and you see it (the owner never saw the end screens). */
  forfeit(): void {
    if (!this.over) this.finish();
  }

  /** The match is over: the result, for the session's results screen. */
  private finish(): void {
    const m = this.src.match;
    const me = this.src.me!;
    this.over = true;
    this.host.controls.enabled = false;
    this.host.controls.showActions(false);
    this.play.openPack(false);
    const st = m.standings();
    // Online, the server's measures; practice, the match's own.
    const measures = this.src.measures;
    const r: ModeResult = {
      def: this.src.def,
      standings: st.map((s) => {
        const c = m.get(s.id)!;
        return { ...s, objective: measures ? (measures[c.index] ?? s.objective) : s.objective, name: c.name, me: c === me, look: this.looks[c.index] };
      }),
      won: !!m.winner && m.winner.squad === m.squads[me.index],
      online: !!this.online,
      seconds: m.elapsed,
      measure: measureName(m),
      kills: this.kills,
      cash: m.module<GunsModule>("guns")?.cash[me.index] ?? 0,
      ...(this.bounties ? { bounties: this.bounties } : {}),
      stats: {
        damage: Math.round(this.stat.damage),
        survived: this.stat.downAt >= 0 ? this.stat.downAt : m.elapsed,
        armour: Math.min(4, Math.ceil(this.stat.armour / 25 - 0.01)),
        ...(this.stat.killer ? { killer: this.stat.killer } : {}),
      },
      feats: {
        mode: this.src.def.id,
        online: !!this.online,
        ranked: false,
        won: !!m.winner && m.winner.squad === m.squads[me.index],
        place: st.find((s) => s.id === me.id)?.place ?? 0,
        sides: new Set(st.map((s) => s.squad)).size,
        seconds: m.elapsed,
        kills: this.kills,
        heads: this.feats.heads,
        deaths: this.feats.deaths,
        treasures: this.feats.treasures,
        uploads: this.feats.uploads,
        crates: this.feats.crates,
        items: this.feats.items,
        boosters: this.feats.boosters,
        downs: this.feats.downs,
        helps: this.feats.helps,
        swum: Math.round(this.feats.swum),
        hour: new Date().getHours(),
      },
      ...(this.best.text ? { play: this.best.text } : {}),
      trail: this.trail,
    };
    this.sendBoards();
    // F17: no "you lose": a player who lost knows it.
    if (r.won) this.host.sound.voice.say("victory", true);
    this.host.onEnd(r);
  }

  /** The billboards' seconds on screen, once (at the end, or on leaving early). */
  private sendBoards(): void {
    if (this.boardsSent || !this.boards) return;
    this.boardsSent = true;
    this.host.boardsSeen(this.boardFeed, this.boards.seen());
  }

  dispose(): void {
    const h = this.host;
    this.boostChip.remove();
    this.dryChip.remove();
    this.hideIntro();
    h.rig.arm = 1;
    h.setTimeScale?.(1);
    h.sound.muffle(0);
    h.sound.nightBed(false);
    this.world.onThunder = null;
    if (this.birds) {
      h.scene.remove(this.birds.group);
      this.birds.dispose();
    }
    if (this.vultures) {
      h.scene.remove(this.vultures.group);
      this.vultures.dispose();
    }
    this.sendBoards();
    this.gone = true;
    h.controls.chatBtn.hidden = true;
    this.endKillCam();
    this.kcUi?.dispose();
    if (this.boards) {
      h.scene.remove(this.boards.group);
      this.boards.dispose();
    }
    this.src.dispose();
    h.scene.remove(this.world.group, this.ms.group, this.view.group);
    this.ms.dispose();
    this.view.dispose();
    this.cars?.dispose();
    this.gadgets.dispose();
    if (this.gunsView) {
      h.scene.remove(this.gunsView.group);
      this.gunsView.dispose();
    }
    if (this.spiders) {
      h.scene.remove(this.spiders.group);
      this.spiders.dispose();
    }
    this.combat?.root.remove();
    this.vitals?.root.remove();
    this.vitals?.count.remove();
    this.fk.dispose();
    this.juice.dispose();
    this.flash.clear();
    this.teams?.dispose();
    this.teams = null;
    this.pcine?.remove();
    this.pcine = null;
    this.worldSound.dispose();
    h.scene.remove(this.scenery.group);
    this.scenery.dispose();
    for (let i = 0; i < this.src.match.contestants.length; i++) h.crowd.setGear(i, null);
    h.hud.setFieldKit(false);
    h.rig.adsWant = 0;
    h.controls.setGuns(false);
    this.modes6.dispose(this.src.match);
    if (this.treasure) {
      h.scene.remove(this.treasure.group);
      this.treasure.dispose();
    }
    if (this.runView) {
      h.scene.remove(this.runView.group);
      this.runView.dispose();
    }
    h.sound.voice.hush();
    h.scene.remove(this.growth.group);
    this.growth.dispose(this.src.match);
    this.power.dispose(this.src.match);
    this.water.dispose();
    h.hud.map.print = 0;
    if (this.dimmed) this.world.setDim(0);
    if (this.dustSet) this.world.setDust(0, HARMATTAN.see);
    h.sound.engine(0, 0);
    h.sound.carRadio(null);
    h.rig.arm = 1;
    h.rig.lift = 0;
    this.play.root.remove();
    h.controls.extraRoots.length = 0;
    this.voteEl.remove();
    const c = h.controls;
    c.layout = "rlgl";
    c.onInteract = c.onPack = c.onRadio = null;
    c.setDriving(null, false);
    c.onSlot = null;
    c.reset();
    c.setNear(false, false);
    h.crowd.setPacks(false);
    h.hud.map.zone = null;
    h.hud.map.hints = [];
    h.hud.setCountdown(0, 0);
    h.rig.near = null;
    h.rig.ground = null;
  }
}

/** The weekly mutators' names (§10.13). */
export { MUTATOR_NAME };

/** What the mode's measure is called on the results ("" when it has none). */
function measureName(m: Match): string {
  const f = m.module<FlagsModule>("flags");
  if (m.module("tag")) return "Seconds human";
  if (m.module("blackout")) return "Seconds unfound";
  if (m.module("economy")) return "Owo banked";
  if (m.module("rooms")) return "Points";
  if (m.module("treasure")) return "Treasures";
  if (m.module<CaptureModule>("capture")) return "Seconds in the rally point";
  if (!f) return "";
  if (f.claimHold > 0) return "Longest hold (s)";
  if (f.extractAt > 0 || f.ping > 0) return "Seconds held";
  return "Deliveries";
}
