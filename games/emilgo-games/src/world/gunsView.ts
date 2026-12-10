// Guns, drawn (v4 Phase 2): the guns in everyone's hands (the arms round them:
// human/hold.ts), the loot on the ground (a gun turning over a pillar in its
// rarity's colour, ammo boxes, armour plates), the crates and fuel drums, and
// the shots: a streak from the muzzle, a flash, a puff where it struck, a
// drum's blast. One instanced draw per kind of thing, only what is near.
//
// The guns are low-poly and coloured per vertex like the rest of the street;
// a rarity tints the body (instance colour) and lights its glow strips.

import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  type Material,
  Euler,
  Matrix4,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type Camera,
} from "three";

import type { Sound } from "../audio/sound";
import { GUN_KINDS, GUNS, type GunKind } from "../config";
import type { Contestant } from "../game/core/body";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import { HIT_KINDS, type GunsModule } from "../game/modules/guns";
import type { VehiclesModule } from "../game/modules/vehicles";
import type { Tier } from "../graphics/tiers";
import type { Crowd } from "./crowd";
import { merge, part } from "./geo";
import { cdnOn, modelFor } from "../assets/cdn";
import { newHold, type Hold } from "./human/hold";
import { FpArms } from "./human/fpArms";
import type { Human } from "./human";
import type { BoneName } from "./human/skeleton";
import { BulletMarks } from "./bulletMarks";
import { FINISH, realGunGeometry, realGunMaterial } from "./gunModels";
import { CASE_NEAR, Casings } from "./casings";
import { africaMesh } from "../assets/africa";
import { warmUp } from "../graphics/warm";

/** Rarity colours, Common → Mythic (the HUD's too). */
export const RARITY_HEX = [0xb9bcc2, 0x3ccf6e, 0x3a9bff, 0xb65cff, 0xffb020, 0xff3b30] as const;
export const RARITY_CSS = ["#b9bcc2", "#3ccf6e", "#3a9bff", "#b65cff", "#ffb020", "#ff3b30"] as const;
/** The muzzle in each gun's own space. */
// F9: the view model's scratch.
const _e3 = new Euler();
const _qv = new Quaternion();
const _pv = new Vector3();
const _sv = new Vector3();
const MUZZLE: Record<GunKind, [number, number, number]> = {
  pistol: [0, 0.11, 0.21],
  rifle: [0, 0.06, 0.99],
  smg: [0, 0.045, 0.6],
  shotgun: [0, 0.055, 0.93],
  dmr: [0, 0.045, 1.15],
  lmg: [0, 0.055, 0.98],
};
/** v11: the Mythic pistol model into the guns' frame (gunsView's mythic), and where its muzzle is then. */
const MYTHIC_FIX = new Matrix4().compose(new Vector3(0, -0.045, 0.13), new Quaternion(), new Vector3(1.15, 1.15, 1.15));
const MYTHIC_MUZZLE: [number, number, number] = [0, 0.035, 0.28];
/**
 * B21 (row 12): a Mythic rifle is the downloaded "Sci Fi Assault rifle laser blaster" (Artem Goyko, CC BY 4.0): its
 * muzzle along +z, the grip a little behind its middle; brought to the hand and the built rifle's barrel line.
 */
const MYTHIC_RIFLE_FIX = new Matrix4().compose(new Vector3(0, -0.3, 0.19), new Quaternion(), new Vector3(1.4, 1.4, 1.4));
const MYTHIC_RIFLE_MUZZLE: [number, number, number] = [0, 0.04, 0.82];
const _mf = new Matrix4();
/** Guns, loot and breakables are drawn this near, by tier (metres); people's guns a little further. */
const VIEW = [45, 60, 80] as const;
const HELD_VIEW = [50, 70, 90] as const;
const MAX_TRACERS = 96;
const MAX_FLASH = 48;
const MAX_PUFFS = 96;

/** A glow strip: drawn bright (its colour goes over 1 and the material lifts it). */
function glow(g: BufferGeometry): BufferGeometry {
  const c = g.attributes.color.array as Float32Array;
  for (let i = 0; i < c.length; i++) c[i] = 3;
  return g;
}

function ammoGeometry(): BufferGeometry {
  return merge([
    part(new BoxGeometry(0.42, 0.22, 0.24), 0x4b5a32, { p: [0, 0.11, 0] }),
    part(new BoxGeometry(0.44, 0.04, 0.26), 0x2e3820, { p: [0, 0.23, 0] }),
    part(new BoxGeometry(0.12, 0.03, 0.05), 0xd8b23a, { p: [0, 0.26, 0] }),
    part(new BoxGeometry(0.2, 0.1, 0.005), 0xe8d9a0, { p: [0, 0.12, 0.121] }),
  ]);
}

function plateGeometry(): BufferGeometry {
  return merge([
    part(new BoxGeometry(0.3, 0.38, 0.04), 0x5c6149, { p: [0, 0.2, 0], r: [-0.25, 0, 0] }),
    part(new BoxGeometry(0.32, 0.05, 0.05), 0x2b2d24, { p: [0, 0.39, -0.05], r: [-0.25, 0, 0] }),
    glow(part(new BoxGeometry(0.2, 0.012, 0.01), 0, { p: [0, 0.27, 0.035], r: [-0.25, 0, 0] })),
  ]);
}

/** v9: a stack of gold coins, a few spilled beside it. */
function coinGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) parts.push(part(new CylinderGeometry(0.075, 0.075, 0.018, 12), k % 2 ? 0xe2b33c : 0xd4a12e, { p: [Math.sin(k * 2.1) * 0.006, 0.009 + k * 0.019, Math.cos(k * 1.7) * 0.006] }));
  for (let k = 0; k < 4; k++) parts.push(part(new CylinderGeometry(0.075, 0.075, 0.018, 12), 0xe9bd48, { p: [0.12 + k * 0.03, 0.009 + k * 0.019, 0.05 - k * 0.012] }));
  parts.push(part(new CylinderGeometry(0.075, 0.075, 0.018, 12), 0xc99628, { p: [-0.11, 0.009, 0.09], r: [0, 0, 0] }));
  parts.push(part(new CylinderGeometry(0.075, 0.075, 0.018, 12), 0xdcaa36, { p: [0.02, 0.03, -0.13], r: [0.5, 0, 0.2] }));
  return merge(parts);
}

/** v9: banded bundles of notes, three on two. */
function cashGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const bundle = (x: number, y: number, z: number, yaw: number) => {
    parts.push(part(new BoxGeometry(0.3, 0.07, 0.14), 0x4f7a43, { p: [x, y + 0.035, z], r: [0, yaw, 0] }));
    parts.push(part(new BoxGeometry(0.296, 0.004, 0.136), 0x9bc489, { p: [x, y + 0.072, z], r: [0, yaw, 0] }));
    parts.push(part(new BoxGeometry(0.05, 0.075, 0.145), 0xefe6c8, { p: [x, y + 0.036, z], r: [0, yaw, 0] }));
  };
  bundle(-0.08, 0, 0, 0.1);
  bundle(0.08, 0, 0.02, -0.08);
  bundle(0, 0.074, 0.01, 0.35);
  return merge(parts);
}

function crateGeometry(): BufferGeometry {
  const h = GUNS.crate.half;
  return merge([
    part(new BoxGeometry(h * 2, h * 2, h * 2), 0x56623a, { p: [0, h, 0] }),
    part(new BoxGeometry(h * 2 + 0.03, 0.06, h * 2 + 0.03), 0x343b22, { p: [0, h * 2 - 0.03, 0] }),
    part(new BoxGeometry(h * 2 + 0.03, 0.06, h * 2 + 0.03), 0x343b22, { p: [0, 0.03, 0] }),
    part(new BoxGeometry(0.3, 0.12, 0.01), 0xe7d79a, { p: [0, h * 1.2, h + 0.01] }),
    part(new BoxGeometry(0.01, 0.12, 0.3), 0xe7d79a, { p: [h + 0.01, h * 1.2, 0] }),
  ]);
}

function drumGeometry(): BufferGeometry {
  const r = GUNS.drum.r;
  const t = GUNS.drum.tall;
  return merge([
    part(new CylinderGeometry(r, r, t, 10), 0xb3291f, { p: [0, t / 2, 0] }),
    part(new CylinderGeometry(r + 0.012, r + 0.012, 0.04, 10), 0x5c1510, { p: [0, t * 0.33, 0] }),
    part(new CylinderGeometry(r + 0.012, r + 0.012, 0.04, 10), 0x5c1510, { p: [0, t * 0.66, 0] }),
    part(new CylinderGeometry(r * 0.98, r, 0.02, 10), 0x6e1a12, { p: [0, t, 0] }),
    part(new BoxGeometry(0.16, 0.16, 0.01), 0xf2c230, { p: [0, t * 0.5, r + 0.004], r: [0, 0, Math.PI / 4] }),
  ]);
}

/** Vertex colours, lit; a colour over 1 glows (the rarity strips). */
export function gunMaterial(tier: Tier): Material {
  const m = tier === 0 ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance += max(vColor.rgb - 1.0, vec3(0.0)) * 0.6;\n#endif");
  };
  return m;
}

const PILLAR_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  vUv = uv;
  vC = instanceColor;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, position.y, 0.0, 1.0);
  // Facing the camera about the vertical: a soft column from any side.
  mv.x += position.x * length(instanceMatrix[0].xyz);
  gl_Position = projectionMatrix * mv;
}`;
const PILLAR_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  float side = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float k = pow(side, 2.2) * pow(1.0 - vUv.y, 1.4) * (0.35 + 0.65 * smoothstep(0.0, 0.08, vUv.y));
  gl_FragColor = vec4(vC * k, 1.0);
}`;

/** Camera-facing soft sprites (flashes and puffs): colour and fade in the instance colour. */
const SPRITE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  vUv = uv;
  vC = instanceColor;
  vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float s = length(instanceMatrix[0].xyz);
  mv.xy += position.xy * s;
  gl_Position = projectionMatrix * mv;
}`;
const FLASH_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float star = pow(max(0.0, cos(a * 3.0)), 6.0) * (1.0 - r) * 1.4;
  float k = max(0.0, 1.0 - r * 1.6) + star;
  gl_FragColor = vec4(vC * k, 1.0);
}`;
const PUFF_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  float k = smoothstep(1.0, 0.2, r);
  gl_FragColor = vec4(vC * k, 1.0);
}`;
/** A streak: bright core along x, fading at its tail (x = 0) and across. */
const TRACER_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  vUv = uv;
  vC = instanceColor;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const TRACER_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
  // (E2, 8 Dec 2026 night, the owner: "i want to see the bullets coming out from my gun"): a glowing streak with a
  // white-hot round at its head.
  float k = pow(across, 2.2) * (0.2 + 0.8 * vUv.x * vUv.x) + smoothstep(0.82, 1.0, vUv.x) * pow(across, 1.2) * 1.6;
  gl_FragColor = vec4(vC * k, 1.0);
}`;

function additive(vert: string, frag: string): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: AdditiveBlending });
}

interface Tracer {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  t: number;
  len: number;
  mine: boolean;
  /** a spark (10 Dec 2026): a hot fleck flying on its own velocity (b = its velocity), under gravity, for `len` s */
  spark?: boolean;
}
interface Spark {
  x: number; y: number; z: number;
  t: number;
  life: number;
  size: number;
  grow: number;
  r: number; g: number; b: number;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _v = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _c = new Color();
const _up = new Vector3(0, 1, 0);

// ── v11 (P11, the owner: "hold the gun on his hand and … put it back at his back and take it when he needs it"):
// a gun not in the hands is stowed (a long gun slung across the back, butt by the right hip and muzzle up past the
// left shoulder, the other way from the katana; a pistol in a holster on the right thigh), drawn to the hands in
// DRAW_S when it's wanted (aim, fire, reload) and put back in STOW_S after, along a short arc. The other slot's gun
// stays stowed where it goes. ──
const DRAW_S = 0.22;
const STOW_S = 0.3;
type Rest = Record<BoneName, { x: number; y: number; z: number }>;
/** Each body's stowed places (per its rest joints), in the bone's own space: the chest's (back), the right thigh's (hip). */
const STOW = new WeakMap<object, { back: Matrix4; hip: Matrix4 }>();
function stowOf(R: Rest): { back: Matrix4; hip: Matrix4 } {
  let st = STOW.get(R);
  if (st) return st;
  const right = Math.sign(R.upperArmR.x - R.upperArmL.x) || -1;
  const backZ = R.chest.z - 0.17;
  const bottom = new Vector3(R.upperArmR.x * 0.7, R.hips.y + 0.04, backZ - 0.02);
  const top = new Vector3(R.upperArmL.x * 0.55, R.neck.y + 0.06, backZ);
  const z = top.sub(bottom).normalize();
  // Its side flat on the back (the magazine to the side, not into the body).
  const y = new Vector3().crossVectors(z, new Vector3(0, 0, -1)).normalize();
  const x = new Vector3().crossVectors(y, z).normalize();
  // (The bones rest unturned: a bone's space at rest is the mesh's, moved to the joint.)
  const back = new Matrix4().makeBasis(x, y, z).setPosition(bottom.x - R.chest.x, bottom.y - R.chest.y, bottom.z - R.chest.z);
  const hz = new Vector3(0, -1, 0);
  const hy = new Vector3(0, 0, 1);
  const hip = new Matrix4().makeBasis(new Vector3().crossVectors(hy, hz), hy, hz).setPosition(right * 0.11, R.hips.y - 0.03 - R.thighR.y, -0.02);
  st = { back, hip };
  STOW.set(R, st);
  return st;
}
/** A bone's posed place in its mesh's space (works for both the game skeleton and native Mixamo rigs). */
function boneInMesh(h: Human, name: BoneName, out: Matrix4): Matrix4 {
  return h.boneMeshMatrix(name, out);
}
const _sm = new Matrix4();
const _pa = new Vector3();
const _pb = new Vector3();
const _qa = new Quaternion();
const _qb = new Quaternion();
const _sa = new Vector3();
const _sb = new Vector3();
const ZERO = new Matrix4().makeScale(0, 0, 0);

export interface GunsViewOpts {
  crowd: Crowd;
  sound: Sound;
  tier: Tier;
  me: number;
  blood: boolean;
  /** 10 Dec 2026: the creatures here are mannequins that bleed (no ichor puff on a hit). */
  fleshy?: () => boolean;
}

export class GunsView {
  readonly group = new Group();
  private readonly guns: InstancedMesh[];
  private readonly ammo: InstancedMesh;
  private readonly plates: InstancedMesh;
  private readonly coins: InstancedMesh;
  private readonly cash: InstancedMesh;
  private readonly crates: InstancedMesh;
  private readonly drums: InstancedMesh;
  private readonly pillars: InstancedMesh;
  private readonly tracers: InstancedMesh;
  private readonly flashes: InstancedMesh;
  private readonly puffs: InstancedMesh;
  private readonly light: PointLight | null;
  private lightT = 0;
  /** v9: the holes rounds leave and the drums' burns, for good. */
  private readonly marks: BulletMarks;
  /** v11 (row 12): the spent cases. */
  private readonly casings: Casings;
  /** Per gun kind, how many drawn this frame. */
  private readonly counts = new Array<number>(GUN_KINDS.length).fill(0);
  private readonly holds: (Hold | null)[] = [];
  /** v11 (P11): how far each body's gun is drawn (0 stowed … 1 in the hands). */
  private readonly drawn: number[] = [];
  private readonly tr: Tracer[] = [];
  private readonly fl: Spark[] = [];
  private readonly pf: Spark[] = [];
  private time = 0;
  /** Where your muzzle was last frame (your own streaks start there). */
  private readonly myMuzzle = new Vector3();
  private myMuzzleOk = false;
  /**
   * v11 (row 12, the owner: "mythic gun models for Mythic rarity"): a Mythic pistol is the downloaded "Drakefire
   * Pistol" (Teliri, CC BY 4.0), once it has come: one instanced draw per part; the built pistol until then.
   * MYTHIC_FIX puts it in the guns' frame (+z the muzzle, the grip in the hand), a little larger.
   */
  private mythic: InstancedMesh[] = [];
  private mythicN = 0;
  private mythicR: InstancedMesh[] = [];
  private mythicRN = 0;
  private dead = false;
  /** Your aim's pitch and whether you're aiming (the session's camera). */
  myPitch = 0;
  myAiming = false;
  /**
   * F9 (9 Dec 2026, the owner: "Work on that first person view … like CODM … make the model hold a gun perfectly"):
   * in first person your gun isn't the body's (seen from inside the head it pointed anywhere): it is held in front of
   * the lens, as a shooter's view model: low at the right at the hip, up to the sights centred when aiming, both
   * hands on it (forearms in, the right on the grip, the left under the handguard), swaying as you move, kicking as you
   * fire, lowered and turned across at a sprint. `ads` 0…1 (the rig's), `move` 0…1, `kick` set to 1 by a shot.
   */
  fp = { on: false, ads: 0, move: 0, sprint: 0, kick: 0, skin: 0xa06a45 };
  private fpArms: FpArms | null = null;
  private fpMat: Material | null = null;
  private fpT = 0;

  constructor(private readonly o: GunsViewOpts) {
    // v9: the modelled guns (gunModels.ts), in their rarity's finish.
    const mat = realGunMaterial(o.tier);
    this.guns = GUN_KINDS.map((k) => this.inst(realGunGeometry(k, o.tier), mat, 64, true));
    this.casings = new Casings(o.tier, this.group, o.sound);
    const mythicOf = (id: string, done: (ims: InstancedMesh[]) => void) =>
      void africaMesh(id, o.tier >= 2 ? 2 : o.tier === 1 ? 1 : 0, o.tier >= 1).then((m) => {
        if (!m || this.dead) return;
        const ims = m.parts.map((p) => {
          const im = new InstancedMesh(p.geometry, p.material, 16);
          im.instanceMatrix.setUsage(DynamicDrawUsage);
          im.count = 0;
          im.visible = false;
          im.frustumCulled = false;
          im.castShadow = o.tier > 0;
          return im;
        });
        this.group.add(...ims);
        void warmUp(ims).then(() => {
          if (!this.dead) done(ims);
        });
      });
    mythicOf("drakefire", (ims) => (this.mythic = ims));
    mythicOf("mythicrifle", (ims) => (this.mythicR = ims));
    const lit = o.tier === 0 ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.8 });
    this.ammo = this.inst(ammoGeometry(), lit, 48);
    // Its own material: the guns' carries instance colours, and one material on both kinds of mesh makes three.js re-pick its program every draw.
    this.plates = this.inst(plateGeometry(), gunMaterial(o.tier), 48);
    const gold = o.tier === 0 ? lit : new MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.35 });
    this.coins = this.inst(coinGeometry(), gold, 48);
    this.cash = this.inst(cashGeometry(), lit, 32);
    this.crates = this.inst(crateGeometry(), lit, 80);
    this.drums = this.inst(drumGeometry(), o.tier === 0 ? lit : new MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.45 }), 40);
    const pillar = new PlaneGeometry(0.7, 2.6);
    pillar.translate(0, 1.3, 0);
    this.pillars = this.inst(pillar, additive(PILLAR_VERT, PILLAR_FRAG), 96, true);
    const strip = new PlaneGeometry(1, 1);
    strip.translate(0.5, 0, 0);
    this.tracers = this.inst(strip, additive(TRACER_VERT, TRACER_FRAG), MAX_TRACERS, true);
    this.flashes = this.inst(new PlaneGeometry(1, 1), additive(SPRITE_VERT, FLASH_FRAG), MAX_FLASH, true);
    this.puffs = this.inst(new PlaneGeometry(1, 1), additive(SPRITE_VERT, PUFF_FRAG), MAX_PUFFS, true);
    for (const m of [this.pillars, this.tracers, this.flashes, this.puffs]) {
      m.renderOrder = 5;
      m.frustumCulled = false;
    }
    // With an asset CDN (v4 Phase 7): the scanned crate and drum take over from the low-poly ones.
    if (cdnOn() && o.tier >= 1) {
      for (const [use, mesh, fit] of [["crate", this.crates, GUNS.crate.half * 2], ["drum", this.drums, GUNS.drum.tall]] as const) {
        void modelFor(use, 1, o.tier).then((m) => {
          if (!m) return;
          m.geometry.computeBoundingBox();
          const bb = m.geometry.boundingBox!;
          const k = fit / Math.max(0.01, bb.max.y - bb.min.y);
          m.geometry.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
          m.geometry.scale(k, k, k);
          mesh.geometry = m.geometry;
          mesh.material = m.material;
        });
      }
    }
    this.marks = new BulletMarks(o.tier, this.group);
    // One muzzle light, always there (switching lights on and off rebuilds every shader).
    this.light = o.tier >= 1 ? new PointLight(0xffc477, 0, 9, 2) : null;
    if (this.light) this.group.add(this.light);
  }

  private inst(g: BufferGeometry, mat: Material, n: number, colour = false): InstancedMesh {
    const m = new InstancedMesh(g, mat, n);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.count = 0;
    m.frustumCulled = false;
    m.visible = false;
    if (colour) {
      m.setColorAt(0, _c.set(1, 1, 1));
      m.instanceColor!.setUsage(DynamicDrawUsage);
    }
    this.group.add(m);
    return m;
  }

  /** F9: the gun's world matrix as a view model (camera space: −z ahead, +x right, +y up). */
  private viewModel(camera: Camera, kind: GunKind, out: Matrix4): Matrix4 {
    const f = this.fp;
    const a = f.ads * f.ads * (3 - 2 * f.ads);
    const pistol = kind === "pistol";
    const sp = f.sprint * (1 - a);
    // Hip: low at the right, the butt back by the shoulder; the sights: centred on the eye line.
    const hip = pistol ? [0.13, -0.16, -0.38] : [0.17, -0.2, -0.22];
    const ads = pistol ? [0, -0.125, -0.34] : [0, -0.145, -0.16];
    const bob = f.move * (1 - 0.8 * a);
    const t = this.fpT;
    const x = hip[0] + (ads[0] - hip[0]) * a + Math.cos(t * 4.6) * 0.007 * bob - 0.05 * sp;
    const y = hip[1] + (ads[1] - hip[1]) * a + Math.abs(Math.sin(t * 4.6)) * 0.011 * bob - 0.06 * sp + Math.sin(t * 1.3) * 0.002 * (1 - a);
    const z = hip[2] + (ads[2] - hip[2]) * a + f.kick * (pistol ? 0.03 : 0.045);
    // Muzzle ahead (the guns are built along +z), a touch in towards the crosshair at the hip; across at a sprint.
    _e3.set(-0.02 * (1 - a) + f.kick * 0.05 + 0.25 * sp, Math.PI + 0.05 * (1 - a) - 0.55 * sp, 0.35 * sp, "YXZ");
    _qv.setFromEuler(_e3);
    out.compose(_pv.set(x, y, z), _qv, _sv.set(1, 1, 1));
    return out.premultiply(camera.matrixWorld);
  }

  /**
   * F9: the forearms and hands on the gun's grips (gun world matrix `gm`). 10 Dec 2026 (the owner: "use my operator
   * real hand"): the operator's own, cut from its mesh on a copy of its rig (fpArms.ts), in its own material.
   */
  private fpHands(camera: Camera, kind: GunKind, gm: Matrix4, h: Human): void {
    const rig = h.nativeRig;
    if (!rig) {
      if (this.fpArms) this.fpArms.root.visible = false;
      return;
    }
    if (!this.fpArms || this.fpArms.tmpl !== rig.tmpl || this.fpMat !== rig.material) {
      this.fpArms?.dispose();
      this.fpArms = new FpArms(rig.tmpl, rig.material);
      this.fpMat = rig.material;
      this.group.add(this.fpArms.root);
    }
    this.fpArms.root.visible = true;
    this.fpArms.update(camera, kind, gm);
  }

  // ── Events ──

  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const g = m.module<GunsModule>("guns");
    if (!g) return;
    for (const e of list) {
      if (e.type === "fire") {
        const c = m.get(e.id);
        if (!c) continue;
        const kind = GUN_KINDS[e.g] ?? "pistol";
        const mine = c.index === this.o.me;
        // The streak from the muzzle (yours: where your gun is now; theirs: their gun, or about their chest).
        const from = this.muzzleOf(c.index, kind, _a) ?? _a.set(c.x, c.h + c.y + 1.4, c.z);
        const d = from.distanceTo(_b.set(e.x, e.y, e.z));
        const near = Math.max(0, 1 - from.distanceTo(cam) / 140);
        this.o.sound.gunshot(kind, mine ? 1 : near, mine);
        // v8 (B10, "bullet whiz"): someone else's round passing close by your head (and not into you) snaps past,
        // from the side it went by.
        const me = m.contestants[this.o.me];
        if (!mine && me && me.status === "alive") {
          const hx = me.x;
          const hy = me.h + me.y + 1.6;
          const hz = me.z;
          const sx = e.x - from.x;
          const sy = e.y - from.y;
          const sz = e.z - from.z;
          const l2 = sx * sx + sy * sy + sz * sz;
          const u = l2 > 1e-6 ? ((hx - from.x) * sx + (hy - from.y) * sy + (hz - from.z) * sz) / l2 : -1;
          if (u > 0.05 && u < 1) {
            const px = from.x + sx * u - hx;
            const py = from.y + sy * u - hy;
            const pz = from.z + sz * u - hz;
            const miss = Math.hypot(px, py, pz);
            const into = Math.hypot(e.x - hx, e.y - hy, e.z - hz) < 1.1;
            if (miss < 2.6 && !into) {
              const fx = hx - cam.x;
              const fz = hz - cam.z;
              const fl = Math.hypot(fx, fz) || 1;
              this.o.sound.whiz(1 - miss / 2.6, ((px * -fz + pz * fx) / fl / (miss || 1)) * 0.9);
            }
          }
        }
        this.flash(from.x, from.y, from.z, kind === "shotgun" ? 0.55 : 0.38);
        // 10 Dec 2026 (the owner: "add more vfx on the bullet firing from the gun"): near the camera, the flash's
        // plume out along the barrel, white-hot flecks thrown forward, and a wisp of smoke left hanging.
        if (from.distanceTo(cam) < 45) {
          _z.set(e.x - from.x, e.y - from.y, e.z - from.z).normalize();
          const big = kind === "shotgun" ? 1.5 : kind === "dmr" ? 1.3 : 1;
          this.flash(from.x + _z.x * 0.15 * big, from.y + _z.y * 0.15 * big, from.z + _z.z * 0.15 * big, 0.3 * big, 2, 1.7, 1.2);
          this.flash(from.x + _z.x * 0.32 * big, from.y + _z.y * 0.32 * big, from.z + _z.z * 0.32 * big, 0.18 * big, 1.9, 1.3, 0.6);
          const nSp = kind === "shotgun" ? 6 : mine ? 4 : 2;
          for (let k = 0; k < nSp; k++) this.spark(from.x, from.y, from.z, _z.x * (5 + Math.random() * 7) + (Math.random() - 0.5) * 3, _z.y * (5 + Math.random() * 7) + Math.random() * 1.5, _z.z * (5 + Math.random() * 7) + (Math.random() - 0.5) * 3, 0.06 + Math.random() * 0.08);
          if (Math.random() < (mine ? 0.7 : 0.35)) this.puff(from.x + _z.x * 0.25, from.y + _z.y * 0.25, from.z + _z.z * 0.25, 0.1 * big, 0.55 + Math.random() * 0.3, 0.32, 0.3, 0.28);
        }
        // v11 (row 12): the spent case, out of the port of a gun in the hands near you.
        if (Math.hypot(c.x - cam.x, c.z - cam.z) < CASE_NEAR) this.eject(c, kind);
        const pellets = GUNS.kinds[kind].pellets;
        for (let p = 0; p < Math.min(pellets, 3); p++) {
          const jit = p === 0 ? 0 : 0.6;
          this.tracer(from, _v.set(e.x + (Math.random() - 0.5) * jit, e.y + (Math.random() - 0.5) * jit, e.z + (Math.random() - 0.5) * jit), mine);
        }
        const hit = HIT_KINDS[e.hit] ?? "none";
        if (hit !== "none") {
          const pv = Math.max(0, 1 - _b.distanceTo(cam) / 40);
          // (and where it lands, a quick white-hot flash; off hard things, sparks back toward the shooter)
          if (_b.distanceTo(cam) < 60) {
            this.flash(e.x, e.y, e.z, hit === "spider" || hit === "body" || hit === "head" || hit === "limb" ? 0.16 : 0.22, 1.8, 1.5, 1.1);
            if (hit === "wall" || hit === "car" || hit === "drum" || hit === "armour") {
              _z.set(from.x - e.x, from.y - e.y, from.z - e.z).normalize();
              for (let k = 0; k < 4; k++) this.spark(e.x, e.y, e.z, _z.x * 3 + (Math.random() - 0.5) * 5, _z.y * 3 + Math.random() * 3, _z.z * 3 + (Math.random() - 0.5) * 5, 0.12 + Math.random() * 0.15);
            }
          }
          if (hit === "body" || hit === "head" || hit === "limb" || hit === "armour") {
            if (hit === "head") {
              if (mine) this.o.sound.headshotPing();
              this.puff(e.x, e.y, e.z, 0.45, 0.8, 1.2, 0.9, 0.1);
            } else if (hit === "armour") {
              this.puff(e.x, e.y, e.z, 0.35, 0.5, 0.4, 0.8, 1.4);
              this.o.sound.impact(pv, "metal");
            } else {
              if (this.o.blood) this.puff(e.x, e.y, e.z, 0.35, 0.5, 0.55, 0.05, 0.04);
              else this.puff(e.x, e.y, e.z, 0.3, 0.45, 0.45, 0.42, 0.36);
            }
          } else if (hit === "spider") {
            // v10: a spider: dark green-black ichor (a mannequin bleeds instead: spidersView.ts bleed).
            if (!this.o.fleshy?.()) this.puff(e.x, e.y, e.z, 0.3, 0.45, 0.05, 0.08, 0.03);
            this.o.sound.impact(pv, "soil");
          } else if (hit === "car" || hit === "drum") {
            this.puff(e.x, e.y, e.z, 0.18, 0.18, 1.6, 1.1, 0.4);
            this.o.sound.impact(pv, "metal");
          } else if (hit === "wall") {
            // v9: a hole for good where it struck, and the dust, sparks or clods of what it struck.
            _z.set(e.x - from.x, e.y - from.y, e.z - from.z).normalize();
            const mark = this.marks.strike(m.world.space, e.x, e.y, e.z, _z.x, _z.y, _z.z, kind === "shotgun" ? 3 : 0);
            if (mark === "metal") this.puff(e.x, e.y, e.z, 0.12, 0.16, 1.7, 1.2, 0.5);
            else if (mark === "wood") this.puff(e.x, e.y, e.z, 0.28, 0.5, 0.5, 0.38, 0.24);
            else if (mark === "soil") this.puff(e.x, e.y, e.z, 0.34, 0.7, 0.42, 0.34, 0.24);
            else this.puff(e.x, e.y, e.z, 0.32, 0.6, 0.5, 0.45, 0.38);
            if (mark) this.o.sound.impact(pv, mark);
          } else {
            // A crate or a street prop: wood, mostly.
            this.puff(e.x, e.y, e.z, 0.32, 0.6, 0.5, 0.45, 0.38);
            this.o.sound.impact(pv, "wood");
          }
        }
        void d;
      } else if (e.type === "brk") {
        const b = g.breakables[e.b];
        if (!b) continue;
        const near = Math.max(0, 1 - Math.hypot(b.x - cam.x, b.z - cam.z) / 120);
        if (b.kind === "drum") {
          this.flash(b.x, b.h + 0.8, b.z, 4.5);
          this.marks.burn(b.x, b.h, b.z, 1.4);
          for (let k = 0; k < 10; k++) this.puff(b.x + (Math.random() - 0.5) * 2, b.h + 0.4 + Math.random() * 2, b.z + (Math.random() - 0.5) * 2, 1 + Math.random(), 1.6, 1.4, 0.5 + Math.random() * 0.3, 0.12);
          this.o.sound.explosion(near);
          this.lightT = 0.25;
          if (this.light) this.light.position.set(b.x, b.h + 1.5, b.z);
        } else {
          for (let k = 0; k < 5; k++) this.puff(b.x + (Math.random() - 0.5), b.h + 0.4 + Math.random() * 0.6, b.z + (Math.random() - 0.5), 0.5, 0.9, 0.5, 0.4, 0.28);
          this.o.sound.crash(near * 0.7);
        }
      } else if (e.type === "wreck" && e.state === 4) {
        // A car's blast: the vehicles view has its own fire; the flash is ours.
        const car = m.module<VehiclesModule>("vehicles")?.cars[e.car];
        if (car) this.flash(car.x, car.h + 1.2, car.z, 6);
      }
    }
  }

  private flash(x: number, y: number, z: number, size: number, r = 1.6, g = 1.15, b = 0.55): void {
    if (this.fl.length >= MAX_FLASH) this.fl.shift();
    this.fl.push({ x, y, z, t: 0, life: size > 2 ? 0.22 : 0.05, size, grow: size > 2 ? 1.6 : 0, r, g, b });
    if (this.light && size < 2) {
      this.light.position.set(x, y, z);
      this.lightT = Math.max(this.lightT, 0.05);
    }
  }

  private puff(x: number, y: number, z: number, size: number, life: number, r: number, g: number, b: number): void {
    if (this.pf.length >= MAX_PUFFS) this.pf.shift();
    this.pf.push({ x, y, z, t: 0, life, size, grow: size * 1.6, r, g, b });
  }

  /** A hot fleck from (x, y, z) at velocity (vx, vy, vz), for `life` s. */
  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    if (this.tr.length >= MAX_TRACERS) this.tr.shift();
    this.tr.push({ ax: x, ay: y, az: z, bx: vx, by: vy, bz: vz, t: 0, len: life, mine: false, spark: true });
  }

  private tracer(a: Vector3, b: Vector3, mine: boolean): void {
    if (this.tr.length >= MAX_TRACERS) this.tr.shift();
    this.tr.push({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, t: 0, len: a.distanceTo(b), mine });
  }

  /** A spent case out of body c's gun (when it's in the hands). */
  private eject(c: Contestant, kind: GunKind): void {
    const hold = this.holds[c.index];
    const h = this.o.crowd.human(c.index);
    if (!hold?.ready || !h || h.hold !== hold) return;
    _m.multiplyMatrices(h.mesh.matrixWorld, hold.local);
    const mz = MUZZLE[kind];
    // The port: on the right of the receiver, about a third of the way to the muzzle (a pistol's: its slide).
    // (A gun points along its +z with +y up: its right, as the shooter holds it, is its −x.)
    _p.set(-0.022, mz[1] * 0.6, kind === "pistol" ? mz[2] * 0.55 : mz[2] * 0.34).applyMatrix4(_m);
    _x.setFromMatrixColumn(_m, 0).normalize().negate();
    _z.setFromMatrixColumn(_m, 2).normalize().negate();
    this.casings.eject(kind, _p, _x, _z, { x: c.vx, z: c.vz });
  }

  /** Where a body's muzzle is now (null: its gun isn't drawn). */
  private muzzleOf(i: number, kind: GunKind, out: Vector3): Vector3 | null {
    const hold = this.holds[i];
    const h = this.o.crowd.human(i);
    if (i === this.o.me && this.myMuzzleOk) return out.copy(this.myMuzzle);
    if (!hold?.ready || !h || h.hold !== hold) return null;
    const mz = MUZZLE[kind];
    _m.multiplyMatrices(h.mesh.matrixWorld, hold.local);
    return out.set(mz[0], mz[1], mz[2]).applyMatrix4(_m);
  }

  // ── Frame ──

  /** `replay` (v6, the kill cam): the bodies as recorded and whose gun was raised, in place of the live match. */
  update(dt: number, m: Match, camera: Camera, replay?: { people: readonly Contestant[]; gunUp: readonly boolean[] }): void {
    this.time += dt;
    const g = m.module<GunsModule>("guns");
    if (!g) return;
    const cam = camera.position;
    const tier = this.o.tier;
    const crowd = this.o.crowd;
    // (One per gun kind: four here once left the marksman rifle and the machine gun undrawn.)
    const counts = this.counts.fill(0);
    let pillars = 0;
    const tintOf = (r: number) => _c.setRGB(...FINISH[Math.max(0, Math.min(5, r))]);

    // The guns in everyone's hands, and stowed (v11 P11).
    this.myMuzzleOk = false;
    this.fpT += dt;
    this.fp.kick = Math.max(0, this.fp.kick - dt * 9);
    let fpDrawn = false;
    this.mythicN = 0;
    this.mythicRN = 0;
    const put = (gi: number, rarity: number, w: Matrix4): void => {
      if (rarity >= 5 && GUN_KINDS[gi] === "rifle" && this.mythicR.length) {
        if (this.mythicRN >= 16) return;
        _mf.multiplyMatrices(w, MYTHIC_RIFLE_FIX);
        for (const im of this.mythicR) im.setMatrixAt(this.mythicRN, _mf);
        this.mythicRN++;
        return;
      }
      if (rarity >= 5 && GUN_KINDS[gi] === "pistol" && this.mythic.length) {
        if (this.mythicN >= 16) return;
        _mf.multiplyMatrices(w, MYTHIC_FIX);
        for (const im of this.mythic) im.setMatrixAt(this.mythicN, _mf);
        this.mythicN++;
        return;
      }
      const mesh = this.guns[gi];
      const n = counts[gi]++;
      if (n >= mesh.instanceMatrix.count) return;
      mesh.setMatrixAt(n, w);
      mesh.setColorAt(n, tintOf(rarity));
    };
    /** Where gun `gi` is stowed on body `h`, in the world (into `out`). */
    const stowed = (h: Human, gi: number, out: Matrix4): Matrix4 => {
      const st = stowOf(h.restJoints);
      const pistol = GUN_KINDS[gi] === "pistol";
      boneInMesh(h, pistol ? "thighR" : "chest", out);
      return out.premultiply(h.mesh.matrixWorld).multiply(pistol ? st.hip : st.back);
    };
    for (const c of replay?.people ?? m.contestants) {
      const i = c.index;
      const h = crowd.human(i);
      if (!h) continue;
      const slot = g.slot[i] ?? 0;
      const gi = g.gun[i]?.[slot] ?? -1;
      // F9: yours, in first person: the view model.
      if (this.fp.on && !replay && i === this.o.me && c.status === "alive" && !m.seated(c) && gi >= 0) {
        const kind = GUN_KINDS[gi];
        this.viewModel(camera, kind, _m);
        put(gi, g.rarity[i][slot], _m);
        this.fpHands(camera, kind, _m, h);
        fpDrawn = true;
        const myth = g.rarity[i][slot] >= 5;
        const mz = kind === "pistol" && myth && this.mythic.length ? MYTHIC_MUZZLE : kind === "rifle" && myth && this.mythicR.length ? MYTHIC_RIFLE_MUZZLE : MUZZLE[kind];
        this.myMuzzle.set(mz[0], mz[1], mz[2]).applyMatrix4(_m);
        this.myMuzzleOk = true;
        if (h.hold) h.hold = null;
        continue;
      }
      const near = Math.hypot(c.x - cam.x, c.z - cam.z) < HELD_VIEW[tier];
      const mine0 = i === this.o.me;
      // v5: no gun in the hands standing or running (the owner): it comes up to aim, fire or reload and goes away after.
      const up = replay ? !!replay.gunUp[i] : (mine0 && this.myAiming) || m.elapsed - g.aimedAt[i] < 1.2 || (g.reloadAt[i] ?? -1) >= 0;
      const there = c.status === "alive" && !m.seated(c) && near;
      const show = gi >= 0 && up && there && c.act <= 0 && c.stun <= 0.2;
      let t = this.drawn[i] ?? 0;
      t = show ? Math.min(1, t + dt / DRAW_S) : Math.max(0, t - dt / STOW_S);
      if (!there) t = 0;
      this.drawn[i] = t;
      if (!show && h.hold) h.hold = null;
      if (!there) continue;
      // The other slot's gun, stowed where it goes (not where the one in use is stowed, when that's put away there).
      const other = g.gun[i]?.[1 - slot] ?? -1;
      if (other >= 0 && (t > 0 || gi < 0 || (GUN_KINDS[other] === "pistol") !== (GUN_KINDS[gi] === "pistol"))) put(other, g.rarity[i][1 - slot], stowed(h, other, _sm));
      if (gi < 0) continue;
      const kind = GUN_KINDS[gi];
      let hold = this.holds[i];
      if (!hold || hold.kind !== kind) {
        hold = newHold(kind);
        this.holds[i] = hold;
      }
      if (show) {
        const mine = i === this.o.me;
        const aiming = replay ? !!replay.gunUp[i] : mine ? this.myAiming || m.elapsed - g.aimedAt[i] < 1.2 : m.elapsed - g.aimedAt[i] < 1.2;
        hold.mode = aiming ? 1 : c.sprinting ? 2 : 0;
        hold.pitch = mine && !replay ? this.myPitch : 0;
        // A changed hold is posed by the next animation step (the crowd's), never twice.
        h.hold = hold;
      }
      if (t <= 0 || !hold.ready) {
        put(gi, g.rarity[i][slot], stowed(h, gi, _sm));
        continue;
      }
      _m.multiplyMatrices(h.mesh.matrixWorld, hold.local);
      if (t < 1) {
        // On its way: from the holster to the hands (or back), eased, lifted on a short arc.
        stowed(h, gi, _sm).decompose(_pa, _qa, _sa);
        _m.decompose(_pb, _qb, _sb);
        const e = t * t * (3 - 2 * t);
        _pa.lerp(_pb, e);
        _pa.y += Math.sin(Math.PI * e) * 0.12 * _sb.y;
        _m.compose(_pa, _qa.slerp(_qb, e), _sa.lerp(_sb, e));
      }
      put(gi, g.rarity[i][slot], _m);
      if (i === this.o.me && t >= 1) {
        const myth = g.rarity[i][slot] >= 5;
        const mz = kind === "pistol" && myth && this.mythic.length ? MYTHIC_MUZZLE : kind === "rifle" && myth && this.mythicR.length ? MYTHIC_RIFLE_MUZZLE : MUZZLE[kind];
        this.myMuzzle.set(mz[0], mz[1], mz[2]).applyMatrix4(_m);
        this.myMuzzleOk = true;
      }
    }

    if (this.fpArms) this.fpArms.root.visible = fpDrawn && this.fpArms.root.visible;

    // Loot on the ground: guns turning (v9: no pillar of light); ammo and plates still.
    const view = VIEW[tier];
    let ammo = 0;
    let plates = 0;
    let coins = 0;
    let cash = 0;
    const spin = this.time * 0.9;
    for (const p of g.pickups) {
      if (p.taken) continue;
      const d = Math.hypot(p.x - cam.x, p.z - cam.z);
      if (d > view) continue;
      if (p.kind === "gun") {
        const mesh = this.guns[p.gun];
        const n = counts[p.gun]++;
        if (n >= mesh.instanceMatrix.count) continue;
        const bob = 0.45 + Math.sin(this.time * 2 + p.index) * 0.05;
        _q.setFromAxisAngle(_up, spin + p.index);
        _p.set(p.x, p.h + bob, p.z);
        // Centred on its middle as it turns.
        _v.set(0, 0, -0.4).applyQuaternion(_q);
        _p.add(_v);
        _m.compose(_p, _q, _s.set(1.15, 1.15, 1.15));
        mesh.setMatrixAt(n, _m);
        mesh.setColorAt(n, tintOf(p.rarity));
      } else if (p.kind === "cash") {
        // v9: money rests still on the ground.
        const mesh = p.rarity ? this.cash : this.coins;
        const n = p.rarity ? cash++ : coins++;
        if (n >= mesh.instanceMatrix.count) continue;
        _q.setFromAxisAngle(_up, p.index * 2.3);
        mesh.setMatrixAt(n, _m.compose(_p.set(p.x, p.h, p.z), _q, _s.set(1.25, 1.25, 1.25)));
      } else {
        const mesh = p.kind === "ammo" ? this.ammo : this.plates;
        const n = p.kind === "ammo" ? ammo++ : plates++;
        if (n >= mesh.instanceMatrix.count) continue;
        // v9: ammo and plates rest still, no light under them (guns still turn).
        _q.setFromAxisAngle(_up, p.index * 1.7);
        _m.compose(_p.set(p.x, p.h, p.z), _q, _s.set(1, 1, 1));
        mesh.setMatrixAt(n, _m);
      }
    }
    this.finish(this.ammo, ammo);
    this.finish(this.plates, plates);
    this.finish(this.coins, coins);
    this.finish(this.cash, cash);

    // Crates and drums.
    let crates = 0;
    let drums = 0;
    for (const b of g.breakables) {
      if (b.broken) continue;
      if (Math.hypot(b.x - cam.x, b.z - cam.z) > view + 15) continue;
      const mesh = b.kind === "crate" ? this.crates : this.drums;
      const n = b.kind === "crate" ? crates++ : drums++;
      if (n >= mesh.instanceMatrix.count) continue;
      // A hit crate leans a little (it's taking damage).
      const hurt = 1 - b.hp / (b.kind === "crate" ? GUNS.crate.hp : GUNS.drum.hp);
      _q.setFromAxisAngle(_up, b.index * 2.3 + hurt * 0.2);
      _m.compose(_p.set(b.x, b.h, b.z), _q, _s.set(1, 1 - hurt * 0.06, 1));
      mesh.setMatrixAt(n, _m);
    }
    this.finish(this.crates, crates);
    this.finish(this.drums, drums);
    for (let k = 0; k < this.guns.length; k++) this.finish(this.guns[k], counts[k], true);
    for (const im of this.mythic) this.finish(im, this.mythicN);
    for (const im of this.mythicR) this.finish(im, this.mythicRN);
    this.finish(this.pillars, pillars, true);

    // The shots.
    let n = 0;
    for (let k = this.tr.length - 1; k >= 0; k--) {
      const t = this.tr[k];
      t.t += dt;
      if (t.spark) {
        if (t.t > t.len) {
          this.tr.splice(k, 1);
          continue;
        }
        // (a fleck: moved on, falling, drawn as a short streak along its velocity)
        t.ax += t.bx * dt;
        t.ay += t.by * dt;
        t.az += t.bz * dt;
        t.by -= 9.8 * dt;
        const sp = Math.hypot(t.bx, t.by, t.bz) || 1;
        _z.set(t.bx / sp, t.by / sp, t.bz / sp);
        const from = _b.set(t.ax, t.ay, t.az).addScaledVector(_z, -Math.min(0.35, sp * 0.025));
        const len = Math.min(0.35, sp * 0.025);
        _y.subVectors(cam, from).cross(_z).normalize().multiplyScalar(0.012);
        _x.copy(_z).multiplyScalar(len);
        _v.crossVectors(_x, _y).normalize();
        _m.makeBasis(_x, _y, _v).setPosition(from);
        this.tracers.setMatrixAt(n, _m);
        const f = 1 - t.t / t.len;
        this.tracers.setColorAt(n++, _c.setRGB(3.2 * f, 2.2 * f, 1.0 * f));
        continue;
      }
      // (E2: flown at 170 m/s on screen, not the round's own ~400, so the eye catches it.)
      const dur = Math.max(0.07, t.len / 170);
      const u = t.t / dur;
      if (u > 1.15) {
        this.tr.splice(k, 1);
        continue;
      }
      const head = Math.min(1, u) * t.len;
      const tail = Math.max(0, head - Math.min(4.5, t.len * 0.5));
      _a.set(t.ax, t.ay, t.az);
      _z.set(t.bx - t.ax, t.by - t.ay, t.bz - t.az).normalize();
      const from = _b.copy(_a).addScaledVector(_z, tail);
      const len = Math.max(0.01, head - tail);
      // Width across the streak, facing the camera.
      _y.subVectors(cam, from).cross(_z).normalize().multiplyScalar(t.mine ? 0.065 : 0.05);
      _x.copy(_z).multiplyScalar(len);
      _v.crossVectors(_x, _y).normalize();
      _m.makeBasis(_x, _y, _v).setPosition(from);
      this.tracers.setMatrixAt(n, _m);
      const fade = u > 1 ? 1 - (u - 1) / 0.15 : 1;
      this.tracers.setColorAt(n++, _c.setRGB(3.0 * fade, 2.1 * fade, 0.85 * fade));
    }
    this.finish(this.tracers, n, true);
    n = 0;
    for (let k = this.fl.length - 1; k >= 0; k--) {
      const f = this.fl[k];
      f.t += dt;
      if (f.t > f.life) {
        this.fl.splice(k, 1);
        continue;
      }
      const u = f.t / f.life;
      const s = f.size * (1 + f.grow * u) * (0.85 + Math.random() * 0.3);
      _m.makeScale(s, s, s).setPosition(f.x, f.y, f.z);
      this.flashes.setMatrixAt(n, _m);
      const k2 = 1 - u;
      this.flashes.setColorAt(n++, _c.setRGB(f.r * k2, f.g * k2, f.b * k2));
    }
    this.finish(this.flashes, n, true);
    n = 0;
    for (let k = this.pf.length - 1; k >= 0; k--) {
      const f = this.pf[k];
      f.t += dt;
      if (f.t > f.life) {
        this.pf.splice(k, 1);
        continue;
      }
      const u = f.t / f.life;
      const s = f.size + f.grow * u;
      f.y += dt * 0.4;
      _m.makeScale(s, s, s).setPosition(f.x, f.y, f.z);
      this.puffs.setMatrixAt(n, _m);
      const k2 = (1 - u) * (1 - u) * 0.6;
      this.puffs.setColorAt(n++, _c.setRGB(f.r * k2, f.g * k2, f.b * k2));
    }
    this.finish(this.puffs, n, true);
    this.marks.update(dt);
    this.casings.update(dt, m.world.space, cam);
    if (this.light) {
      this.lightT -= dt;
      this.light.intensity = this.lightT > 0 ? (this.lightT > 0.1 ? 60 : 14) : 0;
    }
  }

  private finish(mesh: InstancedMesh, n: number, colour = false): void {
    for (let k = n; k < mesh.count; k++) mesh.setMatrixAt(k, ZERO);
    mesh.count = n;
    mesh.visible = n > 0;
    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (colour && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.dead = true;
    for (const im of this.mythic) im.removeFromParent();
    for (const im of this.mythicR) im.removeFromParent();
    // The crowd outlives the match: nobody keeps holding a gun in the lobby.
    for (let i = 0; i < 128; i++) {
      const h = this.o.crowd.human(i);
      if (h) h.hold = null;
    }
    this.marks.dispose();
    this.casings.dispose();
    this.group.traverse((o) => {
      const mm = o as InstancedMesh;
      if (mm.isInstancedMesh) {
        mm.geometry.dispose();
        (mm.material as Material).dispose();
        mm.dispose();
      }
    });
    this.group.clear();
  }
}
