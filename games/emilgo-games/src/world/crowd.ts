// The contestants: one generated, skinned person each (world/human).
//
// The referee moves contestants; this only dresses and animates them. Walk,
// run and sprint come from how fast each one actually moved; a sudden stop
// holds the stride for a moment (the statue look); a catch is a fall away from
// Mama, and the body stays where it fell until the match ends; crossing the
// line is a cheer. Everything here is presentation — the
// referee never reads it.

import { MythicFx } from "./mythicFx";
import { CircleGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from "three";

import type { Contestant } from "../game/core/body";
import type { EmoteId } from "../social/emotes";
import { Human, lodLevels, warmBodies, type ActionId, type Look, type Tier } from "./human";
import { FALL_TIME, skyFall } from "./human/ragdoll";
import type { AnimState } from "./human/animator";
import { HOODIE_COLORS } from "./human/wardrobe";

export type { Look } from "./human";

/**
 * Distance LOD (SPEC-V2 §5.2, §8): the whole crowd shares a triangle budget
 * per tier, so twenty people bunched at the start line never push a frame past
 * 100,000 triangles. Nearest first: each gets the best detail its distance
 * allows that still leaves the rest room at the far level.
 */
const CROWD_BUDGET = [28000, 32000, 32000] as const;
const NEAR_M = 20;
const MID_M = 45;
/**
 * Real shadows only from the nearest few: the shadow pass draws them again, and
 * those triangles count against the frame's 100K too. The rest keep a blob.
 */
const SHADOW_MAX = [0, 3, 2] as const;
/**
 * Animation LOD per tier: a body not at the nearest detail is posed every
 * this many frames (Low runs at 30 fps, so 10 poses a second far away).
 */
const ANIM_STRIDE = [3, 2, 2] as const;

const _m = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const ZERO = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);

/** The colour that stands for a look on the HUD track and minimap: their hoodie's. */
export function accentOf(look: Look): string {
  return HOODIE_COLORS[look.hoodie]?.hex ?? "#0a8a4a";
}

export class Crowd {
  readonly group = new Group();
  /** v9: the mythic operators' cape and dark flames (stage 3), for the tier the round was set up at. */
  private fx: MythicFx | null = null;
  private people: (Human | null)[] = [];
  private readonly shadows: InstancedMesh;
  private hidden: boolean[] = [];
  /** Seated in a car: how far above the floor the body is drawn. */
  private seatLift: number[] = [];
  /** Each body's last ground (x, floor height, z) and the slope it's running on (rise over run along its path). */
  private slope: { x: number; h: number; z: number; g: number }[] = [];
  /** v11 (the Glyph Portal's scene): a body drawn off its place (dx, dz), facing yaw, walking or not; null: as it is. */
  private visual: ({ dx: number; dz: number; yaw: number; walk: boolean } | null)[] = [];
  private slowBy: number[] = [];
  private slowLeft: number[] = [];
  private n = 0;
  /** Index of the local player (full-size texture, first-person hiding), or -1. */
  featured = -1;
  /** Graphics tier for the next setup(). */
  tier: Tier = 1;
  /** Blob shadows (off when the renderer draws real shadows). */
  blobShadows = true;
  /** Hide the local player's head (first person). */
  hideMyHead = false;
  private lodClock = 0;
  private readonly order: number[] = [];
  private readonly dist: number[] = [];
  /** Animation LOD: time owed to each body since it was last posed, and a frame counter. */
  private readonly animDt: number[] = [];
  private frameNo = 0;

  /** The tier's top body detail (bodies at it are posed every frame). */
  private get nearLevel(): number {
    return lodLevels(this.tier)[0];
  }

  constructor(private readonly max: number) {
    const shadowGeo = new CircleGeometry(0.42, 14);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadows = new InstancedMesh(shadowGeo, new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false }), max);
    this.shadows.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.count = 0;
    this.shadows.renderOrder = 1;
    this.group.add(this.shadows);
  }

  /** New round: who is in it and what they wear. */
  setup(looks: Look[], featured = this.featured): void {
    for (const p of this.people) p?.dispose();
    if (this.fx) {
      this.group.remove(this.fx.group);
      this.fx.dispose();
    }
    this.fx = new MythicFx(this.tier);
    this.group.add(this.fx.group);
    this.featured = featured;
    this.n = Math.min(looks.length, this.max);
    // NaN: never posed yet (posed on the first frame, whatever the stride).
    this.animDt.length = 0;
    for (let i = 0; i < this.n; i++) this.animDt.push(Number.NaN);
    this.people = looks.slice(0, this.n).map((l, i) => {
      warmBodies(l, this.tier);
      const h = new Human(l, this.tier, { featured: i === featured, seed: i * 1.37 + 0.5 });
      h.castShadows(!this.blobShadows);
      this.group.add(h.mesh);
      return h;
    });
    this.hidden = new Array(this.n).fill(false);
    this.seatLift = new Array(this.n).fill(0);
    this.slope = Array.from({ length: this.n }, () => ({ x: Number.NaN, h: 0, z: 0, g: 0 }));
    this.visual = new Array(this.n).fill(null);
    this.packs = new Array(this.n).fill(false);
    this.slowBy = new Array(this.n).fill(1);
    this.slowLeft = new Array(this.n).fill(0);
    this.shadows.count = this.n;
  }

  setShadows(real: boolean): void {
    this.blobShadows = !real;
    for (const p of this.people) if (p) p.castShadows(real);
    this.shadows.count = this.n;
  }

  human(i: number): Human | null {
    return this.people[i] ?? null;
  }

  /** Start the fall: away from the doll at (dollX, dollZ). */
  kill(i: number, c: Contestant, dollX: number, dollZ: number): void {
    const h = this.people[i];
    if (!h) return;
    const away = Math.atan2(c.x - dollX, c.z - dollZ);
    h.kill(away - c.heading);
  }

  /**
   * Down by the sky laser (SPEC-V3 §7): the fall from the beam's angle and
   * the body's stance. `fromYaw` is the compass direction towards the beam's
   * source, `lean` its slant off vertical.
   */
  strike(i: number, c: Contestant, fromYaw: number, lean: number): void {
    const h = this.people[i];
    if (!h) return;
    const f = skyFall(fromYaw, lean, c.heading, c.stance);
    h.kill(f.dir, f.kind);
  }

  /** Open worlds: backpacks on (everyone), or off. */
  private packs: boolean[] = [];
  setPacks(on: boolean): void {
    for (let i = 0; i < this.n; i++) this.setPack(i, on);
  }

  /** Body i wears its backpack, or not (it drops as a loot bag when they're out). */
  setPack(i: number, on: boolean): void {
    const h = this.people[i];
    if (!h) return;
    this.packs[i] = on;
    if (on || h.wearsPack) h.wearPack(on);
  }

  /** Up again where the body now stands (an open-world respawn). */
  /** Hide a body (Dead Streets' zombies asleep in the pool), or show it again. */
  setHidden(i: number, on: boolean): void {
    if (this.hidden[i] === on) return;
    this.hidden[i] = on;
    const h = this.people[i];
    if (h) h.mesh.visible = !on;
    if (on) {
      this.shadows.setMatrixAt(i, ZERO);
      this.shadows.instanceMatrix.needsUpdate = true;
    }
  }

  /** v11: draw a body `dx, dz` off where it is, facing `yaw`, walking (its legs going) or standing; null: as it is. */
  setVisual(i: number, v: { dx: number; dz: number; yaw: number; walk: boolean } | null): void {
    this.visual[i] = v;
  }

  /** Raise or sink a body this far (a zombie rising out of the ground). */
  setLift(i: number, lift: number): void {
    this.seatLift[i] = lift;
  }

  revive(i: number): void {
    this.people[i]?.revive();
    this.slowLeft[i] = 0;
  }

  /** Every body's animation state: a replay borrows the bodies, then gives them back. */
  saveAnims(): (AnimState | null)[] {
    return this.people.map((h) => (h ? { ...h.anim } : null));
  }

  loadAnims(saved: readonly (AnimState | null)[]): void {
    this.people.forEach((h, i) => {
      const s = saved[i];
      if (h && s) Object.assign(h.anim, s);
    });
  }

  /** Contestant i's animation state (the replay sets who is down, who is up). */
  anim(i: number): AnimState | null {
    return this.people[i]?.anim ?? null;
  }

  /** Play contestant i's animation at `factor` speed for `seconds` (a slow-motion fall). */
  slowFall(i: number, factor: number, seconds: number): void {
    if (i < 0 || i >= this.n) return;
    this.slowBy[i] = factor;
    this.slowLeft[i] = seconds;
  }

  /** Play an emote on contestant i (upper body only — the feet never move). */
  emote(i: number, id: EmoteId): void {
    const h = this.people[i];
    if (!h || this.hidden[i]) return;
    h.emote(id);
  }

  /** A chat line from them: their mouth moves for about as long as it takes to say. */
  talk(i: number, text: string): void {
    this.people[i]?.talk(Math.min(3, 0.7 + text.length * 0.06));
  }

  finish(i: number): void {
    this.people[i]?.finish();
  }

  /** Fist, slap, push or a pick-up. */
  act(i: number, id: ActionId): void {
    if (!this.hidden[i]) this.people[i]?.act(id);
  }

  /** A colour over body i (an Ojuju, a streak's glow), or null. */
  setTint(i: number, color: number | null, glow = 0x000000): void {
    this.people[i]?.tint(color, glow);
  }

  /** v5 growth: how fierce body i looks (0 … 3). */
  setFierce(i: number, level: number): void {
    this.people[i]?.setFierce(level);
  }

  /** Body i's kit (shop/kit.ts), or the plain mannequin. */
  setKit(i: number, worn: import("../shop/kit").Worn, mannequin = false): void {
    this.people[i]?.setKit(worn, mannequin);
  }

  /** v6 max: body i's suit effects (Human.setFx). */
  setFx(i: number, camo: number, kind: number, r: number, g: number, b: number, a: number, time: number): void {
    this.people[i]?.setFx(camo, kind, r, g, b, a, time);
  }

  /** In a car (vehicles): seated `lift` metres above the body's floor, the driver's hands on the wheel; null: standing. */
  setSeat(i: number, seat: { lift: number; driver: boolean } | null): void {
    const h = this.people[i];
    this.seatLift[i] = seat ? seat.lift : 0;
    if (!h) return;
    h.anim.sitWant = seat ? 1 : 0;
    h.anim.steer = !!seat?.driver;
  }

  /** The operator's dress and armour tier (v4), or null. */
  setGear(i: number, kit: import("./human/gear").Kit | null, tier = 0): void {
    this.people[i]?.setGear(kit, tier);
  }

  /** A zombie's rot and pieces (v4 Phase 5), or null. */
  setZombie(i: number, kind: string | null, blood = false): void {
    this.people[i]?.setZombie(kind, blood);
  }

  setCarry(i: number, on: boolean): void {
    this.people[i]?.setCarry(on);
  }

  /** Hit or shoved from world direction (dx, dz): stagger, turned by the blow. */
  hit(i: number, c: Contestant, dx: number, dz: number): void {
    // Which side the blow lands on, relative to where they face.
    const side = Math.sin(Math.atan2(dx, dz) - c.heading);
    this.people[i]?.hit(side);
  }

  /** Where a carried ball sits (in both hands, or tucked under the arm on the move). */
  hands(i: number, out: Vector3): Vector3 | null {
    const h = this.people[i];
    if (!h || this.hidden[i]) return null;
    return h.carryPoint(out);
  }

  /** Where a contestant's chest is now, following the fall (effects, camera). */
  chest(c: Contestant, out: Vector3): Vector3 {
    const h = this.people[c.index];
    if (!h) return out.set(c.x, 1.25, c.z);
    h.mesh.updateWorldMatrix(true, true);
    return h.bone("chest").getWorldPosition(out);
  }

  /** Eye position of contestant i (first-person camera). */
  eye(i: number, out: Vector3): Vector3 | null {
    const h = this.people[i];
    if (!h) return null;
    h.mesh.updateWorldMatrix(true, true);
    return h.bone("head").localToWorld(out.set(0, 0.11, 0.06));
  }

  /**
   * Who gets how much detail: the NEAR_MAX nearest within NEAR_M metres get the
   * tier's full body, the rest within MID_M one step down, the far field the
   * light one. You always get full detail. A couple of metres of hysteresis
   * stop anyone flickering between levels at a boundary.
   */
  private updateLod(cam: Vector3): void {
    const [near, mid, far] = lodLevels(this.tier);
    this.order.length = 0;
    for (let i = 0; i < this.n; i++) {
      const h = this.people[i];
      if (!h || this.hidden[i]) continue;
      this.dist[i] = h.mesh.position.distanceTo(cam);
      this.order.push(i);
    }
    // You first, then nearest first.
    this.order.sort((a, b) => (a === this.featured ? -1 : b === this.featured ? 1 : this.dist[a] - this.dist[b]));
    let left: number = CROWD_BUDGET[this.tier];
    let rest = 0;
    for (const i of this.order) rest += this.people[i]!.trianglesAt(far);
    this.order.forEach((i, rank) => {
      const h = this.people[i]!;
      const d = this.dist[i];
      const pad = (lvl: number) => (h.detail >= lvl ? 2 : 0);
      const want = i === this.featured || d < NEAR_M + pad(near) ? near : d < MID_M + pad(mid) ? mid : far;
      rest -= h.trianglesAt(far);
      // The best level allowed by distance that still leaves everyone after this one their far level.
      let lvl = far;
      for (const l of [near, mid, far]) {
        if (l > want) continue;
        if (i === this.featured || h.trianglesAt(l) + rest <= left) {
          lvl = l;
          break;
        }
      }
      h.setDetail(lvl);
      left -= h.trianglesAt(lvl);
      // A backpack is a draw of its own: only on the bodies near enough to see it.
      if (this.packs[i]) h.showPack(i === this.featured || d < MID_M);
      if (!this.blobShadows) h.castShadows(rank < SHADOW_MAX[this.tier]);
    });
  }

  update(dt: number, list: readonly Contestant[], cam?: Vector3): void {
    this.frameNo++;
    if (cam && (this.lodClock -= dt) <= 0) {
      this.lodClock = 0.25;
      this.updateLod(cam);
    }
    for (let i = 0; i < this.n; i++) {
      const c = list[i];
      const h = this.people[i];
      if (!c || !h) continue;
      if (this.hidden[i]) continue;

      // Speed from actual travel (the referee's velocity can lag a frame).
      const vis = this.visual[i];
      const speed = vis ? (vis.walk ? 1.45 : 0) : Math.hypot(c.vx, c.vz);
      // Standing on its floor (a roof, the stairs, a gutter in the open worlds; 0 on the field).
      const floor = c.h ?? 0;
      h.mesh.position.set(c.x + (vis?.dx ?? 0), floor + (c.y ?? 0) + this.seatLift[i], c.z + (vis?.dz ?? 0));
      h.mesh.quaternion.setFromAxisAngle(UP, vis ? vis.yaw : c.heading);
      // v11 row 11: the slope under its feet along the way it's going (uphill > 0), for the run's lean. On the ground
      // only, from its floor's height (the hills in the open worlds); a jump, a ride or a jump in place reads none.
      const sl = this.slope[i];
      if (sl) {
        const d = Math.hypot(c.x - sl.x, c.z - sl.z);
        const onGround = (c.y ?? 0) < 0.03 && !vis;
        if (!(d < 3) || !onGround) {
          sl.x = c.x;
          sl.z = c.z;
          sl.h = floor;
          sl.g *= Math.exp(-dt * 6);
        } else if (d > 0.25) {
          const g = Math.max(-1, Math.min(1, (floor - sl.h) / d));
          sl.g += (g - sl.g) * Math.min(1, d / 1.2);
          sl.x = c.x;
          sl.z = c.z;
          sl.h = floor;
        } else if (speed < 0.3) sl.g *= Math.exp(-dt * 4);
        h.grade = sl.g;
      }
      // A fall in slow motion runs on its own, slower clock (the zoom, the kill cam).
      let k = 1;
      if (this.slowLeft[i] > 0) {
        this.slowLeft[i] -= dt;
        k = this.slowBy[i];
      }
      // Animation LOD: beyond the nearest few, a body is posed every `stride`
      // frames (its time adds up meanwhile), staggered so each frame poses a
      // share. Falls and slow motion are always smooth.
      const fresh = Number.isNaN(this.animDt[i]);
      this.animDt[i] = (fresh ? 0 : this.animDt[i]) + dt * k;
      const stride = i === this.featured || h.detail === this.nearLevel || k !== 1 || (h.anim.dead >= 0 && h.anim.dead < FALL_TIME + 0.2) ? 1 : ANIM_STRIDE[this.tier];
      if (fresh || (this.frameNo + i) % stride === 0) {
        // Which way it moves against where it faces (the mocap's strafe and backpedal).
        const mv = speed > 0.3 && !vis ? Math.atan2(c.vx, c.vz) - c.heading : 0;
        // v6 max: the tactical sprint's pose: the body's own burst where it's known (yours, the referee's), else its pace.
        // v8 (B10): which way it travels (the run's bank into a turn).
        if (speed > 0.3) h.anim.travel = vis ? vis.yaw : Math.atan2(c.vx, c.vz);
        h.anim.tacWant = c.sprinting && ((c as { tac?: number }).tac ?? 0) > 0 ? 1 : Math.max(0, Math.min(1, (speed - 9.3) / 0.8));
        h.update(this.animDt[i], speed, c.stance ?? 0, (c.y ?? 0) > 0.03 ? 1 : 0, c.slide > 0 ? 1 : 0, Math.atan2(Math.sin(mv), Math.cos(mv)));
        this.animDt[i] = 0;
      }

      // First person: no head in front of the lens.
      if (i === this.featured) {
        h.hideHead(this.hideMyHead);
        // F9: in first person your body isn't drawn at all (the spear on your back, the headdress, the shoulders came
        // into the lens): the view model's arms hold your gun instead.
        h.mesh.visible = !this.hideMyHead && !this.hidden[i];
      }

      // The fallen stay where they fell until the match ends (SPEC-V2 §2.6 step 10).
      const a = h.anim;

      // A blob for everyone not casting a real shadow (Low, and all but the nearest few).
      if (this.blobShadows || !h.castsShadow) {
        const lie = a.dead >= 0 ? a.fall : 0;
        const dir = c.heading + a.fallDir;
        _q.setFromAxisAngle(UP, dir);
        _s.set(1 + lie * 0.2, 1, 1 + lie * 1.6);
        const off = lie * 0.8;
        const lift = Math.max(0, c.y ?? 0);
        _s.multiplyScalar(1 / (1 + lift * 1.5));
        _v.set(c.x + Math.sin(dir) * off, floor + 0.018, c.z + Math.cos(dir) * off);
        _m.compose(_v, _q, _s);
        this.shadows.setMatrixAt(i, _m);
      } else {
        this.shadows.setMatrixAt(i, ZERO);
      }
    }
    this.shadows.instanceMatrix.needsUpdate = true;
    if (this.fx && cam) this.fx.update(dt, this.people, cam);
  }

  get triangles(): number {
    let t = 0;
    for (const p of this.people) if (p) t += p.triangles;
    return t;
  }

  dispose(): void {
    for (const p of this.people) p?.dispose();
    if (this.fx) {
      this.group.remove(this.fx.group);
      this.fx.dispose();
      this.fx = null;
    }
    this.people = [];
    this.n = 0;
    this.shadows.count = 0;
  }
}
