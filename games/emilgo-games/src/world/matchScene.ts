// The shared gameplay on screen (SPEC-V3 §7, Phase 3): one match's zone,
// items, Airfall and deaths, drawn, heard and shown on the HUD. Free For All
// and Dead Streets both use it (from Phase 4, through the GameMode seam); the
// dev page `dev/open.html?play=1` plays it on Naija World today.
//
//   events  the sky laser coming down, the fall it picks, respawns, pick-ups,
//           flares, crates, a full backpack: sounds, the feed, the bodies
//   state   every frame: the zone's curtain, the items near you, the crates,
//           your footprints, the HUD (zone, exposure, interact, backpack,
//           effects), the compass's item diamond, the zone on the map, the
//           heartbeat outside the circle

import { StrangePortals } from "./strangePortal";
import { ZONE } from "../config";
import { type Fog, Group, type MeshBasicMaterial, type Scene, Vector3 } from "three";

import { DOME, ITEM_DEFS, WARD } from "../content/items";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import type { AirfallModule } from "../game/modules/airfall";
import type { ItemsModule } from "../game/modules/items";
import type { ZoneModule } from "../game/modules/zone";
import type { Tier } from "../graphics/tiers";
import type { Sound } from "../audio/sound";
import type { Hud, ItemPin, MapMark } from "../ui/hud";
import { itemName, type PlayHud, type PlayHudState } from "../ui/play";
import { t } from "../ui/i18n";
import type { Crowd } from "./crowd";
import { Footprints, type Ground } from "./footprints";
import { Glyphs } from "./glyphs";
import { RUN, type RunModule } from "../game/modules/run";
/** The terminal run's glyph arrows: hidden this long (s) of each cycle, then shown to its end. */
const RUN_ARROW_WAIT = 4;
const RUN_ARROW_CYCLE = 10;
import { AbilityFx } from "./abilityFx";
import type { AbilitiesModule } from "../game/modules/abilities";
import type { Contestant } from "../game/core/body";
import { EdgeVeil } from "./edgeVeil";
import { EDGE_BAND, type EdgeModule } from "../game/modules/edge";
import { ItemsView, type ItemsState } from "./items";
import { PickupFx } from "./pickupFx";
import { SkyLaser } from "./skyLaser";
import { ZoneWall } from "./zone";
import { DustSnap } from "./dustSnap";
import { FALL_TIME } from "./human/ragdoll";
import { HOODIE_COLORS } from "./human/wardrobe";
import { Color } from "three";
import type { VehiclesModule } from "../game/modules/vehicles";
import type { SpidersModule } from "../game/modules/spiders";

/** The compass shows the nearest thing within this distance, metres. */
const PIN_RANGE = 180;

export interface MatchSceneOptions {
  tier: Tier;
  /** The tier's view distance (the zone's curtain fades before the haze). */
  view: number;
  ground: Ground;
  crowd: Crowd;
  hud: Hud;
  play: PlayHud;
  sound: Sound | null;
  /** Your body's index. */
  me: number;
  /** What a footstep lands on at a point (prints only where they'd show). */
  printsAt?: (x: number, z: number, feet: number) => boolean;
  /** v10: the ground's height (the glyphs and their arrows lie on it). */
  groundAt?: (x: number, z: number) => number;
  /** v10 (row 15): hold the dust-snaps a while (a kill cam is coming or playing: it borrows the bodies). */
  holdSnaps?: () => boolean;
}

/** v11: the Strange gate stands this far before the body (m); the walk into it takes its last WALK_IN s. */
const GATE_AHEAD = 1.5;
const WALK_IN = 1.05;
/** Out of the far gate: it stands GATE_OUT behind where the body lands, the walk out takes WALK_OUT s. */
const GATE_OUT = 1.3;
const WALK_OUT = 1.3;

/** v10: glyphs further than this from the camera aren't cast (nobody would see them). */
const GLYPH_RANGE = 90;

/** v10 (row 3): where a body's Glyph Shield stands: a step in front, at the raised forearm, facing where they face. */
function shieldAt(c: { x: number; z: number; h: number; y: number; heading: number }, out: { x: number; y: number; z: number; yaw: number }): void {
  out.x = c.x + Math.sin(c.heading) * 0.55;
  out.z = c.z + Math.cos(c.heading) * 0.55;
  out.y = c.h + c.y + 1.45;
  out.yaw = c.heading;
}
const _disc = { x: 0, y: 0, z: 0, yaw: 0 };
const _foot = new Vector3();

const _cloth = new Color();
const near0 = (dx: number, dz: number) => Math.hypot(dx, dz);

export class MatchScene {
  readonly group = new Group();
  readonly laser: SkyLaser;
  readonly wall: ZoneWall;
  readonly items: ItemsView;
  readonly prints: Footprints;
  /** Which half of your stride cycle you're in (her glyph footprints: one each time it changes). */
  private stepHalf = -1;
  /** v6: the pickup light round whoever picks something up. */
  readonly pickFx: PickupFx;
  /** v10 (row 2): the glyph reveals and the guide arrows. */
  readonly glyphs: Glyphs;
  /** The terminal run's arrow cycle's clock (s). */
  private runArrowT = 0;
  /** 1 Dec 2026: the mythic abilities on screen (the spear in flight, the bolt). */
  readonly abl: AbilityFx;
  /** v10 (row 15): the dust-snap: bodies out crumble once fallen; who's waiting for it (index → seconds left). */
  private readonly dust: DustSnap;
  private readonly snaps = new Map<number, number>();
  /** v10 (row 5): the big world's dust edge (made on the first frame, when the world's bounds are known). */
  private veil: EdgeVeil | null = null;
  private veilChecked = false;
  private readonly inward = { x: 0, z: 0 };
  private readonly o: MatchSceneOptions;
  /** v8 (B6): the match last drawn (the pickup FX's pose hook reads its bodies). */
  private lastMatch: Match | null = null;
  /** Each body's beam, from its laser event to its fall. */
  private readonly beams = new Map<string, { fromYaw: number; lean: number }>();
  private beat = 0;
  private closingSaid = -1;
  /** v11 (row 16): where the camera last was (the glyphs' sounds are heard from here). */
  private readonly ear = { x: 0, z: 0 };
  /** v11: the Strange gates, and each body's walk through one ("in": towards it until `end`; "out": out of the far one). */
  readonly gates: StrangePortals;
  private readonly walks = new Map<number, { phase: "in" | "out"; yaw: number; end: number; k: number }>();
  private readonly state: { elapsed: number; items: ItemsState["items"]; bags: ItemsState["bags"]; crates: ItemsState["crates"] } = { elapsed: 0, items: [], bags: [], crates: [] };

  constructor(o: MatchSceneOptions) {
    this.o = o;
    this.laser = new SkyLaser(o.tier);
    this.wall = new ZoneWall(o.view, o.tier === 0 ? 64 : 96, o.groundAt);
    this.items = new ItemsView(o.tier);
    this.prints = new Footprints(o.ground);
    this.pickFx = new PickupFx(o.tier);
    this.glyphs = new Glyphs(o.tier, o.groundAt);
    // v11 (row 16): each glyph's sorcery heard where it burns (the camera's ears), sparks too.
    const hear = (x: number, z: number, r: number) => Math.max(0, 1 - Math.hypot(x - this.ear.x, z - this.ear.z) / r);
    this.glyphs.onCast = (k, x, _y, z, sc, d) => {
      o.sound?.glyphOpen(hear(x, z, GLYPH_RANGE), d);
      o.sound?.glyph(k, hear(x, z, GLYPH_RANGE), sc, d);
    };
    this.glyphs.onBurst = (x, _y, z) => o.sound?.glyphSpark(hear(x, z, 40));
    this.glyphs.onClose = (k, x, _y, z) => o.sound?.glyphClose(k, hear(x, z, GLYPH_RANGE));
    this.abl = new AbilityFx(this.glyphs);
    this.gates = new StrangePortals(o.tier, this.group);
    this.dust = new DustSnap(o.tier);
    // v8 (B6): the orbit's absorption pose, once the scoop is done (standing still only: a running body keeps its
    // stride); the fire skin through the suit's cracks.
    this.pickFx.onAbsorb = (who) => {
      const c = this.lastMatch?.contestants[who];
      if (c && c.status === "alive" && Math.hypot(c.vx, c.vz) < 1.2) o.crowd.human(who)?.act("powerup");
    };
    this.pickFx.onSkin = (who, a, rgb, time) => o.crowd.setFx(who, 0, 1, rgb[0] * 1.4, rgb[1] * 1.4, rgb[2] * 1.4, a, time);
    // v5: no footprints (the owner: "remove foot prints that traces any player"). `prints` stays for its callers' wipes.
    this.group.add(this.laser.group, this.wall.mesh, this.items.group, this.pickFx.group, this.glyphs.group, this.abl.group, this.dust.points);
    this.laser.setViewport(innerHeight);
    // Everyone alive wears their backpack.
    o.crowd.setPacks(true);
  }

  /** The match's events since the last frame. */
  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const me = m.contestants[this.o.me];
    this.ear.x = cam.x;
    this.ear.z = cam.z;
    const near = (x: number, z: number, range: number) => Math.max(0, 1 - Math.hypot(x - cam.x, z - cam.z) / range);
    for (const e of list) {
      switch (e.type) {
        case "zone":
          this.o.hud.pushFeed(t("Next circle on the map"));
          break;
        case "laser": {
          const c = m.get(e.id);
          if (!c) break;
          // A car too fast for the sky: the laser comes down where it was, and misses.
          const cars = m.module<VehiclesModule>("vehicles");
          const target = () => (c.status === "alive" && !cars?.hidden(m, c) ? { x: c.x, y: c.h, z: c.z } : null);
          const ang = this.laser.strike(`${e.id}@${e.hitAt.toFixed(2)}`, target, e.hitAt - m.elapsed);
          this.beams.set(e.id, ang);
          this.o.sound?.skyWarn(e.hitAt - m.elapsed, near(c.x, c.z, 120));
          break;
        }
        case "eliminated": {
          const c = m.get(e.id);
          if (!c) break;
          const beam = this.beams.get(e.id);
          if (e.cause === "zone" && beam) {
            this.o.crowd.strike(c.index, c, beam.fromYaw, beam.lean);
            this.o.sound?.skyHit(near(e.x, e.z, 150));
          } else this.o.crowd.kill(c.index, c, c.x - Math.sin(c.heading), c.z - Math.cos(c.heading));
          this.beams.delete(e.id);
          // v10: once fallen, to dust. F11 (9 Dec 2026, the owner: "when he falls to the ground he suddenly disappear too
          // quick even before finishing the death pose"): the fall plays out and the body lies a while first.
          this.snaps.set(c.index, FALL_TIME + 3.2);
          // The backpack drops as a loot bag (or empty, stays behind): it's off the back.
          this.o.crowd.setPack(c.index, false);
          if (c === me) {
            if (e.cause === "zone") this.o.hud.pushFeed(t("The sky laser got you"), "out");
            this.o.play.openPack(false);
          }
          break;
        }
        case "respawn": {
          const c = m.get(e.id);
          if (!c) break;
          this.snaps.delete(c.index);
          this.o.crowd.setHidden(c.index, false);
          this.o.crowd.revive(c.index);
          this.o.crowd.setPack(c.index, true);
          // v10: every drop-in lands on the Ancestral war-circle (v11: the owner keeps every glyph).
          if (near(e.x, e.z, GLYPH_RANGE) > 0) {
            const gy = this.groundY(e.x, e.z, c.h);
            this.glyphs.cast(3, e.x, gy, e.z);
            // v10 (row 15): the glyph portal drop-in: a Celestial ring opens in the sky and the body falls out of it.
            this.glyphs.cast(2, e.x, gy + 17, e.z, { scale: 0.55, life: 2.8 });
          }
          if (c === me) this.prints.wipe();
          break;
        }
        case "take":
        case "loot": {
          // v6: everyone who picks something up bends for it (the COD-style scoop on the move).
          const who = m.get(e.id);
          if (who) {
            this.o.crowd.human(who.index)?.act("grab");
            // (v11, the owner: no lights round the operator: a pickup's streaks are gone; a booster's rise keeps its
            // vortex, power.ts.)
          }
          if (e.id === me.id) {
            this.o.sound?.pickup();
            if (e.type === "take") this.o.hud.pushFeed(`+ ${itemName(e.kind)}`, "safe");
            else this.o.hud.pushFeed(`+ ${e.kinds.map(itemName).join(", ")}`, "safe");
          }
          break;
        }
        case "use":
          if (e.id === me.id && !ITEM_DEFS[e.kind].instant) this.o.sound?.useItem(e.kind);
          // v10 (row 3): the Glyph Shield: the gesture and the block pose, the Mandala disc before the raised arm.
          if (e.kind === "glyph-shield") this.wardFx(m, m.get(e.id), near);
          break;
        case "abl": {
          // 1 Dec 2026: the mythic abilities (world/abilityFx.ts); the Ancestral Ward is the Glyph Shield's own disc.
          const c = m.get(e.id) ?? null;
          // 2 Dec 2026: the Ward is the doc's all-round dome now (abilityFx.ts), not the Glyph Shield's disc.
          if (e.ab === "ward") {
            if (c && near(c.x, c.z, GLYPH_RANGE) > 0) {
              this.o.crowd.human(c.index)?.act("powerup");
              this.abl.dome((out) => {
                if (c.status !== "alive" || m.effect(c, "dome") <= 0) return false;
                out.set(c.x, this.groundY(c.x, c.z, c.h), c.z);
                return true;
              });
              this.o.sound?.crack(c === me);
            }
          } else {
            // (her level 4 and up: the Leopard Step leaves afterimages, frozen copies of her)
            const hm = c ? this.o.crowd.human(c.index) : null;
            const ghost = hm && hm.mythicStage >= 4 ? (mat: MeshBasicMaterial) => (hm.mesh.visible ? hm.ghost(mat) : null) : null;
            this.abl.onEvent(e, c, near, (x, z, h) => this.groundY(x, z, h), (k) => c && this.o.crowd.human(c.index)?.act(k), this.o.sound ?? null, c === me, ghost);
          }
          break;
        }
        case "spnest": {
          // v10 (row 16): an egg sac shot to nothing: a small glyph flash where it stood.
          const n = m.module<SpidersModule>("spiders")?.nests[e.n];
          if (e.on === 2 && n && near(n.sx, n.sz, GLYPH_RANGE) > 0) {
            this.glyphs.burst(n.sx, n.sh + 0.4, n.sz, 1);
            this.glyphs.cast(1, n.sx, this.groundY(n.sx, n.sz, n.sh), n.sz, { scale: 0.35, life: 3.2 });
          }
          break;
        }
        case "portal": {
          // v11 (the owner: "Doctor Strange's portal ... the inside of the portal looks kind of dark showing the place
          // that the person is moving to and the operator walks into the portal (make it like a scene play) and once
          // the portal closes it closes gradually shrinking"): a sling-ring gate (strangePortal.ts) stands a step in
          // front; yours shows the far end inside. Its last WALK_IN s the body walks into it and is gone; through, it
          // steps out of a gate at the far end; each gate shrinks shut after. A small Celestial ring still marks the
          // ground where it comes out.
          const c = m.get(e.id);
          if (!c) break;
          const i = c.index;
          if (e.at >= 0) {
            const yaw = c.heading;
            const gx = c.x + Math.sin(yaw) * GATE_AHEAD;
            const gz = c.z + Math.cos(yaw) * GATE_AHEAD;
            if (near(c.x, c.z, GLYPH_RANGE) > 0 || c === me) {
              this.gates.open(`${i}:in`, gx, this.groundY(gx, gz, c.h), gz, yaw, c === me ? { x: e.x, y: this.groundY(e.x, e.z, e.h), z: e.z } : null);
              this.o.sound?.useItem("glyph-portal");
            }
            this.walks.set(i, { phase: "in", yaw, end: e.at, k: 0 });
            if (near(e.x, e.z, GLYPH_RANGE) > 0) this.glyphs.cast(2, e.x, this.groundY(e.x, e.z, e.h), e.z, { scale: 0.7, life: Math.max(0.4, e.at - m.elapsed) + 1.5 });
            if (c === me) this.o.hud.pushFeed(t("The portal is opening"), "safe");
          } else if (e.at === -1) {
            const w = this.walks.get(i);
            const yaw = w?.yaw ?? c.heading;
            this.gates.close(`${i}:in`);
            this.o.crowd.setHidden(i, false);
            // Out of a gate a step behind where it lands, walking on.
            const bx = e.x - Math.sin(yaw) * GATE_OUT;
            const bz = e.z - Math.cos(yaw) * GATE_OUT;
            if (near(e.x, e.z, GLYPH_RANGE) > 0 || c === me) {
              this.gates.open(`${i}:out`, bx, this.groundY(bx, bz, e.h), bz, yaw, null);
              this.glyphs.burst(bx, this.groundY(bx, bz, e.h) + 1.1, bz, 2);
            }
            this.walks.set(i, { phase: "out", yaw, end: 0, k: 0 });
            if (c === me) {
              this.prints.wipe();
              this.o.sound?.crack(true);
            }
          } else {
            // Called off (out, or seated, meanwhile).
            this.gates.close(`${i}:in`);
            this.walks.delete(i);
            this.o.crowd.setVisual(i, null);
            if (c.status === "alive") this.o.crowd.setHidden(i, false);
          }
          break;
        }
        case "edge":
          // Put back inside at zero: the Shatter where you land, the crack of it.
          if (e.x !== undefined && e.z !== undefined && near(e.x, e.z, GLYPH_RANGE) > 0) {
            this.glyphs.cast(4, e.x, this.groundY(e.x, e.z, me.h), e.z, { scale: 0.6 });
            if (e.id === me.id) this.o.sound?.crack(true);
          }
          break;
        case "warded": {
          // A shot stopped by a Glyph Shield: sparks off the disc, the crack of it.
          const c = m.get(e.tg);
          if (!c || near(c.x, c.z, GLYPH_RANGE) <= 0) break;
          // (2 Dec 2026: on an Ancestral Ward's dome: where the round meets it, on the shooter's side)
          const by = m.get(e.by);
          const dome = by && m.effect(c, "ward") <= 0 ? m.contestants.find((d) => d.status === "alive" && m.effect(d, "dome") > 0 && Math.hypot(c.x - d.x, c.z - d.z) <= DOME.r) : undefined;
          if (dome && by) {
            const dx = by.x - dome.x, dz = by.z - dome.z, l = Math.hypot(dx, dz) || 1;
            this.glyphs.burst(dome.x + (dx / l) * DOME.r * 0.92, this.groundY(dome.x, dome.z, dome.h) + 1.0, dome.z + (dz / l) * DOME.r * 0.92);
          } else {
            shieldAt(c, _disc);
            this.glyphs.burst(_disc.x, _disc.y, _disc.z);
          }
          this.o.sound?.crack(near(c.x, c.z, 60) > 0.5);
          break;
        }
        case "full":
          if (e.id === me.id) {
            this.o.sound?.full();
            this.o.hud.pushFeed(t("Your backpack is full"));
          }
          break;
        case "flare":
          this.o.sound?.flare(near(e.x, e.z, 200));
          this.o.hud.pushFeed(t("Airfall: look for the red flare"));
          break;
        case "landed":
          this.o.hud.pushFeed(t("Airfall has landed"));
          break;
        case "open":
          if (e.id === me.id) this.o.sound?.crate();
          break;
        // v10: a treasure rising out of its chest wakes the Celestial circle; the winner stands in the Shatter.
        case "tre":
          if (e.how === "find" && near(e.x, e.z, GLYPH_RANGE) > 0) this.glyphs.cast(2, e.x, e.h, e.z);
          break;
        case "won": {
          const w = e.id ? m.get(e.id) : null;
          // (10 Dec 2026, the owner: "i do not want to see the glyph that currently appears when i reach the uploading
          // terminal": not in the terminal run)
          if (w && w.status === "alive" && !m.module("run")) this.glyphs.cast(4, w.x, this.groundY(w.x, w.z, w.h), w.z);
          break;
        }
        default:
          break;
      }
    }
  }

  /**
   * Every frame, after the match has stepped. `extra`: what a mode adds to
   * the HUD (Free For All: a stash to search or a prop to pick up, at its
   * distance — the nearest thing wins the interact prompt, as on the server;
   * and the objective line).
   */
  /** Bodies gone to dust (shown again when the scene goes). */
  private readonly snapped = new Set<number>();

  /** v10: the dust-snaps due: the body hidden, its dust let go (near enough to see; far off it just goes). */
  private snapStep(dt: number, m: Match, cam: Vector3): void {
    this.dust.update(dt);
    if (!this.snaps.size || this.o.holdSnaps?.()) return;
    for (const [i, left] of this.snaps) {
      if (left - dt > 0) {
        this.snaps.set(i, left - dt);
        continue;
      }
      this.snaps.delete(i);
      const c = m.contestants[i];
      if (!c || c.status === "alive") continue;
      const h = this.o.crowd.human(i);
      if (h && h.mesh.visible && Math.hypot(c.x - cam.x, c.z - cam.z) < 120) {
        h.mesh.updateMatrixWorld(true);
        this.dust.snap(h.bones, _cloth.set(HOODIE_COLORS[h.look.hoodie]?.hex ?? "#5a5048"));
        if (near0(c.x - cam.x, c.z - cam.z) < 60) this.o.sound?.dustSnap();
      }
      this.o.crowd.setHidden(i, true);
      this.snapped.add(i);
    }
  }

  update(dt: number, m: Match, cam: Vector3, marks: MapMark[], extra?: { target: (NonNullable<PlayHudState["target"]> & { d: number }) | null; objective: string; car?: PlayHudState["car"]; smoke?: boolean }): { pin: ItemPin | null } {
    this.ear.x = cam.x;
    this.ear.z = cam.z;
    this.lastMatch = m;
    const zone = m.module<ZoneModule>("zone");
    const items = m.module<ItemsModule>("items");
    const air = m.module<AirfallModule>("airfall");
    const me = m.contestants[this.o.me];
    const i = me.index;
    const alive = me.status === "alive";

    // ── The world ──
    this.portalWalks(dt, m);
    this.gates.update(dt);
    this.wall.set(zone ? zone.now : null);
    this.wall.update(dt);
    this.state.elapsed = m.elapsed;
    this.state.items = items?.items ?? [];
    this.state.bags = items?.bags ?? [];
    this.state.crates = air?.crates ?? [];
    this.items.update(dt, this.state, cam);
    this.pickFx.update(dt, (who, out) => {
      const c = m.contestants[who];
      if (!c || c.status !== "alive") return false;
      this.o.crowd.chest(c, out);
      return true;
    });
    this.laser.update(dt, cam);
    // v10 (row 5): the edge's restricted band: the dust, the ribbon's countdown, the arrows back in (before the zone's).
    const edge = m.module<EdgeModule>("edge");
    if (!this.veilChecked) {
      this.veilChecked = true;
      if (edge?.on) {
        this.veil = new EdgeVeil(m.world.space.bounds);
        this.group.add(this.veil.mesh);
      }
    }
    const run = m.module<RunModule>("run");
    let edgeHud: PlayHudState["edge"] = null;
    let depth = Infinity;
    if (edge?.on && alive) {
      depth = edge.depth(m, me.x, me.z, this.inward);
      if (depth < EDGE_BAND.band) {
        const until = edge.until[i];
        edgeHud = { left: until >= 0 ? Math.max(0, until - m.elapsed) : EDGE_BAND.grace, signal: Math.max(0, Math.min(1, depth / EDGE_BAND.band)) };
      }
    }
    const fog = ((this.group.parent as Scene | null)?.fog as Fog | null) ?? null;
    this.veil?.update(dt, cam, fog ? fog.color : null, edgeHud ? 1 - edgeHud.signal * 0.5 : 0);
    // v10: glyph arrows on the ground point the way back in: from the edge first, else into the zone.
    if (edgeHud) this.glyphs.arrows(me, { x: me.x + this.inward.x * 30, z: me.z + this.inward.z * 30 });
    else if (run) {
      // 10 Dec 2026 (the owner: "the arrows directing the player should constantly appear and dissapers with cool
      // transition (the way it has been doing before, one arrow coming in one at a time with glyph light effect), but
      // it appear after some time"): the terminal run's way shown by the glyph arrows, a while hidden, then laid
      // again where you are (each arrow coming in in turn), then gone, and so on.
      this.runArrowT += dt;
      const cyc = this.runArrowT % RUN_ARROW_CYCLE;
      const on = alive && m.phase === "play" && cyc >= RUN_ARROW_WAIT && run.left(me) > RUN.reach + 3;
      this.glyphs.arrows(on ? me : null, run.terminal);
    } else {
      const back = zone && alive && !zone.inside(me.x, me.z) ? zone.now : null;
      this.glyphs.arrows(back ? me : null, back);
    }
    this.glyphs.update(dt);
    this.abl.update(dt, cam);
    // 2 Dec 2026 (the ÀṢẸ doc, level 4): her glyph footprints, on your own operator only (no footprints that trace a
    // player for anyone else: the owner's v5 rule). A loop lands the left heel at phase 0, the right at ½.
    const hm = alive ? this.o.crowd.human(i) : null;
    if (hm && hm.mythicStage >= 4 && me.y < 0.05 && Math.hypot(me.vx, me.vz) > 1.2) {
      const half = Math.floor(hm.anim.mPhase * 2);
      if (half !== this.stepHalf) {
        this.stepHalf = half;
        hm.boneWorld(half === 0 ? "footL" : "footR", _foot);
        this.abl.print(_foot.x, this.groundY(_foot.x, _foot.z, me.h), _foot.z, me.heading);
      }
    }
    this.snapStep(dt, m, cam);

    // ── The zone on the HUD ──
    let zoneHud: PlayHudState["zone"] = null;
    let outside = false;
    if (zone) {
      const next = zone.next(m.elapsed);
      const final = zone.shown >= zone.phases.length && !next;
      zoneHud = next ? { closesIn: Math.max(0, next.at - m.elapsed), closing: m.elapsed >= next.at, final } : { closesIn: -1, closing: false, final };
      if (next && m.elapsed >= next.at && this.closingSaid !== next.at) {
        this.closingSaid = next.at;
        this.o.sound?.zoneAlert();
        if (alive && Math.hypot(me.x - next.c.x, me.z - next.c.z) > next.c.r) this.o.hud.pushFeed(t("The zone is closing: get inside"));
      }
      outside = alive && !zone.inside(me.x, me.z);
      this.o.hud.map.zone = { now: zone.now, next: next ? next.c : null };
    }
    const exposure = zone ? zone.exposureOf(i) : 0;
    const doomed = zone ? zone.doomed(i) : false;

    // The heartbeat outside: only near the end of the grace (minutes of it would wear on anyone), faster and harder as the meter fills.
    if (alive && (outside || doomed) && exposure > (zone?.slow ? 0.85 : 0)) {
      this.beat -= dt;
      if (this.beat <= 0) {
        this.o.sound?.heartbeat(exposure);
        this.beat = 0.95 - 0.55 * exposure;
      }
    } else this.beat = 0;

    // ── What interact would do ──
    let target: PlayHudState["target"] = null;
    if (alive && extra?.target && extra.target.d < 0) {
      // In a car: the only thing in reach is the door.
      target = extra.target;
    } else if (alive) {
      const crate = air?.nearest(me) ?? null;
      if (crate) target = { kind: "crate", progress: air!.opening(i) };
      else {
        const tg = items?.target(me) ?? null;
        let d = Infinity;
        if (tg?.item) {
          target = { kind: "item", item: tg.item.kind, progress: 0 };
          d = Math.hypot(tg.item.x - me.x, tg.item.z - me.z);
        } else if (tg?.bag) {
          target = { kind: "bag", left: tg.bag.kinds.length, progress: 0 };
          d = Math.hypot(tg.bag.x - me.x, tg.bag.z - me.z);
        }
        if (extra?.target && extra.target.d < d) target = extra.target;
      }
    }

    const respawn = alive ? -2 : m.respawnIn(me);
    this.o.play.update({
      zone: zoneHud,
      exposure,
      outside,
      doomed,
      ...(zone?.slow ? { graceLeft: (1 - exposure) * ZONE.grace } : {}),
      pack: items?.packs[i] ?? [],
      wards: items?.wards[i] ?? 0,
      portals: items?.portals[i] ?? 0,
      abl: m.module<AbilitiesModule>("abilities")?.hud(m, i),
      edge: edgeHud,
      target,
      effects: m.effects(me),
      respawn,
      heat: this.laser.heat,
      objective: extra?.objective ?? "",
      car: extra?.car ?? null,
      smoke: extra?.smoke ?? false,
    });

    // ── The compass's diamond and the map's crates ──
    let pin: ItemPin | null = null;
    let best = PIN_RANGE;
    const consider = (x: number, z: number, kind: ItemPin["kind"]) => {
      const d = Math.hypot(x - me.x, z - me.z);
      if (d < best) {
        best = d;
        pin = { x, z, kind };
      }
    };
    if (items) {
      for (const it of items.items) {
        if (it.taken || items.carries(i, it.kind)) continue;
        consider(it.x, it.z, ITEM_DEFS[it.kind].rare ? "rare" : "item");
      }
      for (const b of items.bags) if (b.kinds.length && m.elapsed - b.at < 60) consider(b.x, b.z, "bag");
    }
    if (air) {
      for (const k of air.crates) {
        if (k.opened) continue;
        marks.push({ x: k.x, z: k.z, kind: "crate" });
        consider(k.x, k.z, "crate");
      }
    }
    return { pin };
  }

  /** The ground under a point: the terrain if the world has one, else the body's own height. */
  private groundY(x: number, z: number, h: number): number {
    return this.o.groundAt ? this.o.groundAt(x, z) : h;
  }

  /** The Glyph Shield's (and the Ancestral Ward's) gesture and block pose, the Mandala disc before the raised arm. */
  private wardFx(m: Match, c: Contestant | null | undefined, near: (x: number, z: number, r: number) => number): void {
    if (!c || near(c.x, c.z, GLYPH_RANGE) <= 0) return;
    this.o.crowd.human(c.index)?.act("ward");
    this.glyphs.cast(1, c.x, c.h + 1.5, c.z, {
      stand: c.heading,
      scale: 1.5,
      life: WARD.s,
      delay: WARD.gesture,
      follow: (out) => {
        if (c.status !== "alive" || m.effect(c, "ward") <= 0) return false;
        shieldAt(c, out);
        return true;
      },
    });
  }

  /** v11: where your own walk through a gate is ("in" 0–1 towards it, "out" 0–1 out of the far one), for the camera. */
  myWalk(): { phase: "in" | "out"; yaw: number; u: number } | null {
    const w = this.walks.get(this.o.me);
    const m = this.lastMatch;
    if (!w || !m) return null;
    return { phase: w.phase, yaw: w.yaw, u: w.phase === "in" ? Math.max(0, Math.min(1, (m.elapsed - (w.end - WALK_IN)) / WALK_IN)) : w.k };
  }

  /** The bodies walking into their gates (and gone through the ring), and out of the far ones. */
  private portalWalks(dt: number, m: Match): void {
    for (const [i, w] of this.walks) {
      const crowd = this.o.crowd;
      if (w.phase === "in") {
        const u = Math.max(0, Math.min(1, (m.elapsed - (w.end - WALK_IN)) / WALK_IN));
        const off = u * (GATE_AHEAD + 0.45);
        crowd.setVisual(i, { dx: Math.sin(w.yaw) * off, dz: Math.cos(w.yaw) * off, yaw: w.yaw, walk: u > 0 && u < 1 });
        if (off > GATE_AHEAD + 0.15) crowd.setHidden(i, true);
        // (Never through: the far end's event lost; let it go.)
        if (m.elapsed > w.end + 1.5) {
          crowd.setVisual(i, null);
          crowd.setHidden(i, false);
          this.gates.close(`${i}:in`);
          this.walks.delete(i);
        }
      } else {
        w.k = Math.min(1, w.k + dt / WALK_OUT);
        const off = -GATE_OUT * (1 - w.k);
        crowd.setVisual(i, w.k < 1 ? { dx: Math.sin(w.yaw) * off, dz: Math.cos(w.yaw) * off, yaw: w.yaw, walk: true } : null);
        if (w.k >= 1) {
          this.gates.close(`${i}:out`);
          this.walks.delete(i);
        }
      }
    }
  }

  dispose(): void {
    this.gates.dispose();
    for (const i of this.walks.keys()) this.o.crowd.setVisual(i, null);
    this.abl.dispose();
    this.veil?.dispose();
    this.glyphs.dispose();
    this.dust.dispose();
    for (const i of this.snapped) this.o.crowd.setHidden(i, false);
    this.laser.dispose();
    this.wall.dispose();
    this.items.dispose();
    this.pickFx.dispose();
    this.prints.dispose();
  }
}

