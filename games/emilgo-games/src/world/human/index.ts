// A person in the world: one skinned mesh, its bones, its animation state.
//
// Geometry is cached by SHAPE (body, hair, skirt, shoes…) and detail level, and
// textures by PAINT (skin, outfit, colours…), so twenty players in one uniform
// cost a handful of bodies, not twenty. The local player gets the tier's full
// texture size; everyone else one step down.
//
// Feet on the ground (SPEC-V2 §5.1): after every pose, the ground solver finds
// the lowest point of the body — from a few dozen hull points fixed to the
// bones — and moves the root so that point sits exactly on the ground. Walking,
// running, crouching, lying down, falling: nothing floats, nothing sinks. Only
// a real jump (the referee's height) or the cheer's hop leaves the ground.

import {
  Bone,
  type BufferGeometry,
  DoubleSide,
  Matrix4,
  CanvasTexture,
  Color,
  DetachedBindMode,
  Euler,
  LinearMipmapLinearFilter,
  type Material,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Quaternion,
  SRGBColorSpace,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";

import { computePose, newAnimState, Pose, stepGait, type ActionId, type AnimState, type EmoteId, type PoseId } from "./animator";
import { shadowOnly } from "../../graphics/shadowOnly";
import { buildBody, nearDetail, type BuiltBody, type Detail, type Tier } from "./mesh";
import { paintLook, TEX_SIZE } from "./paint";
import { FALL_TIME, type FallKind } from "./ragdoll";
import { packMesh, refitPack } from "./pack";
import { armbandMesh, chestBadgeMesh } from "./armband";
import { BONES, PARENT, type BoneName, type V3 } from "./skeleton";
import { applyHold, type Hold } from "./hold";
import { dressedGeometry, growthGeometry, katanaRest, mythicGeometry, zombieGeometry, type Kit } from "./gear";
import { rot } from "./rot";
import { normalMapFor } from "./normals";
import { loadScanLevel, onScanLevel, scanReady, scanStamp } from "./scanbody";
import { OUTFIT_BY_ID, paintKey, scanPaintKey, shapeKey, type Look } from "./wardrobe";
import femaleSkeleton from "./op/female-skeleton.json";
import { charTemplate, CLIPS as OP_CLIPS, femaleOpTemplate, isChar, kitShift, loadChar, loadMannequin, MANNEQUIN_SPEC, mannequinTemplate, nativeOpTemplate, onOperatorsReady, operatorDyn, operatorNative, operatorsReady, operatorTextured } from "./op";
import { JbwDynamics } from "./jbwDyn";
import { jbwPaint, mythicClock, type PaintCtl } from "./jbwPaint";
import { TONE_INDEX, WAY_INDEX } from "./colourways";
import { KIT_BONE, kitMaterial, kitOn, loadKit } from "./kit";
import { type GamePose, WarriorNativeRig } from "./warriorNative";
import { KIT_BY_ID, KIT_DEFAULT, type Worn } from "../../shop/kit";
import { danceReady, setClipSet } from "./mocapPose";

export type { Look } from "./wardrobe";
export type { ActionId, EmoteId, PoseId } from "./animator";
export type { Detail, Tier } from "./mesh";
export { nearDetail } from "./mesh";
export { loadScans } from "./scanbody";
export { loadOperators, operatorsReady } from "./op";

// ── Caches ────────────────────────────────────────────────────────────────────

interface Body extends BuiltBody {
  /** Ground-solver hull: [bone, x, y, z] per point, bone-local (rest pose has no rotation). */
  contacts: Float32Array;
  /**
   * Lying down, with the fingers (the hands can be flat under it): four
   * [bone, weight, x, y, z] per point, skinned as the GPU does — rigid points
   * left a body on its back a centimetre off the ground.
   */
  contactsAll: Float32Array;
}

const bodies = new Map<string, Body>();
const textures = new Map<string, { tex: CanvasTexture; users: number; last: number }>();
let maxAniso = 4;

export function setMaxAnisotropy(n: number): void {
  maxAniso = Math.max(1, Math.min(8, n));
}


function bodyFor(look: Look, level: Detail): Body {
  // Scanned: one shape per body and level, and the levels loaded so far are in the key (one arriving makes new shapes).
  const key = scanReady() ? `${level}|scan|${look.body}|${scanStamp()}` : `${level}|${shapeKey(look)}`;
  let b = bodies.get(key);
  if (!b) {
    const built = buildBody(look, level);
    b = { ...built, contacts: hullOf(built, MAIN_BONES, DIRS), contactsAll: hullOf(built, BONES.length, DIRS_DOWN, true) };
    bodies.set(key, b);
    // Bodies are small (tens of KB): keep up to 128 (shape × detail).
    if (bodies.size > 128) {
      const first = bodies.keys().next().value!;
      bodies.get(first)!.geometry.dispose();
      bodies.delete(first);
    }
  }
  return b;
}

/** The operator's body (op.ts) at a level, with its ground hull: one per body and level. */
function opBodyFor(look: Look, level: Detail): Body {
  // (every operator is on its own rig now (warriorNative.ts): the game's hidden skeleton under it rests as the game's
  // own body does, the rest its clips and poses were made for; 9 Dec 2026, the old ÀṢẸ's body that stood in is gone)
  const b = bodyFor(look, level);
  if (look.body !== "f") return b;
  // 10 Dec 2026 (the owner: "for the female warrior, let her use the skeleton of the old female warrior but still keeping
  // her running animation"): the female's hidden skeleton is the old female warrior's own, joint for joint
  // (op/female-skeleton.json, from her deleted body): every pose she had plays on the new model as it played on her.
  let f = femaleBodies.get(b);
  if (!f) femaleBodies.set(b, (f = { ...b, rest: FEMALE_SKELETON }));
  return f;
}
const femaleBodies = new WeakMap<Body, Body>();
const FEMALE_SKELETON = Object.fromEntries(Object.entries(femaleSkeleton as unknown as Record<string, [number, number, number]>).map(([k, [x, y, z]]) => [k, { x, y, z }])) as Record<BoneName, { x: number; y: number; z: number }>;

function textureFor(look: Look, tier: Tier, size: number): CanvasTexture {
  const key = `${tier}|${size}|${scanReady() ? scanPaintKey(look) : paintKey(look)}`;
  let e = textures.get(key);
  if (!e) {
    const tex = new CanvasTexture(paintLook(look, tier, size));
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.anisotropy = Math.min(4, maxAniso);
    tex.flipY = true;
    e = { tex, users: 0, last: 0 };
    textures.set(key, e);
  }
  e.users++;
  e.last = performance.now();
  return e.tex;
}

function releaseTexture(tex: CanvasTexture): void {
  for (const [k, e] of textures) {
    if (e.tex !== tex) continue;
    e.users--;
    // Keep a few unused ones warm (next round's CPU players often repeat).
    if (e.users <= 0) {
      const idle = [...textures.entries()].filter(([, x]) => x.users <= 0).sort((a, b) => a[1].last - b[1].last);
      while (idle.length > 24) {
        const [ok, oe] = idle.shift()!;
        oe.tex.dispose();
        textures.delete(ok);
      }
    }
    void k;
    return;
  }
}

/** Main bones only: finger points move with the curl, the palm stands in for them. */
const MAIN_BONES = BONES.indexOf("footR") + 1;
/** Seconds after the shot when a fallen body has stopped moving (ragdoll.ts: the fall, then the settle). */
const REST_AT = FALL_TIME + 1.1;
/**
 * Directions (in each bone's rest frame) to take its extreme points along:
 * every face, edge and corner of a cube, so a bone lying at any angle — a body
 * on its back, its side, its face (ragdoll.ts) — has a point near its lowest.
 */
function cubeDirs(steps: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = -steps; i <= steps; i++)
    for (let j = -steps; j <= steps; j++)
      for (let k = -steps; k <= steps; k++) {
        // Only the cube's surface: one coordinate at the edge.
        if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== steps) continue;
        const l = Math.hypot(i, j, k);
        out.push([i / l, j / l, k / l]);
      }
  return out;
}
const DIRS = cubeDirs(1);
/** Lying down every surface faces the ground somewhere: sample it finer (98 directions). */
const DIRS_DOWN = cubeDirs(2);

/**
 * A few extreme points per bone (the first `bones`): whatever can touch the
 * ground first in any pose. `blend`: each point with its four skin weights
 * (Body.contactsAll), else on its dominant bone alone.
 */
function hullOf(b: BuiltBody, bones: number, dirs: readonly [number, number, number][], blend = false): Float32Array {
  const g = b.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const best: { i: number; d: number }[][] = Array.from({ length: bones }, () => dirs.map(() => ({ i: -1, d: -Infinity })));
  for (let i = 0; i < pos.count; i++) {
    // Dominant bone, if it holds most of the vertex.
    let bone = -1;
    let w = 0.5;
    for (let k = 0; k < 4; k++) {
      const wk = sw.getComponent(i, k);
      if (wk >= w) {
        w = wk;
        bone = si.getComponent(i, k);
      }
    }
    if (bone < 0 || bone >= bones) continue;
    const r = b.rest[BONES[bone]];
    const x = pos.getX(i) - r.x;
    const y = pos.getY(i) - r.y;
    const z = pos.getZ(i) - r.z;
    const row = best[bone];
    for (let d = 0; d < dirs.length; d++) {
      const v = x * dirs[d][0] + y * dirs[d][1] + z * dirs[d][2];
      if (v > row[d].d) row[d] = { i, d: v };
    }
  }
  const out: number[] = [];
  for (let bone = 0; bone < bones; bone++) {
    const seen = new Set<number>();
    for (const { i } of best[bone]) {
      if (i < 0 || seen.has(i)) continue;
      seen.add(i);
      if (!blend) {
        const r = b.rest[BONES[bone]];
        out.push(bone, pos.getX(i) - r.x, pos.getY(i) - r.y, pos.getZ(i) - r.z);
        continue;
      }
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += sw.getComponent(i, k);
      for (let k = 0; k < 4; k++) {
        const wk = sw.getComponent(i, k) / (sum || 1);
        const bk = si.getComponent(i, k);
        const r = b.rest[BONES[bk]];
        if (wk <= 0 || !r) out.push(0, 0, 0, 0, 0);
        else out.push(bk, wk, pos.getX(i) - r.x, pos.getY(i) - r.y, pos.getZ(i) - r.z);
      }
    }
  }
  return new Float32Array(out);
}

/** Everyone standing: a detail level arriving (scanbody.ts) switches them up. */
const people = new Set<Human>();
onScanLevel(() => {
  for (const h of people) h.refreshShape();
});
onOperatorsReady(() => {
  for (const h of people) h.upgradeToOp();
});

/** Fetch, in the background, the scanned detail levels this graphics tier draws (Low needs only what boot loaded). */
export function ensureScanLevels(tier: Tier): void {
  if (tier >= 1) loadScanLevel(2).catch(() => {});
  if (tier >= 2) loadScanLevel(3).catch(() => {});
}

/** Build every detail level a crowd member may switch to, ahead of the round. */
export function warmBodies(look: Look, tier: Tier): void {
  for (const l of lodLevels(tier)) bodyFor(look, l);
}

/** The levels distance LOD uses for a tier: near, middle, far. */
export function lodLevels(tier: Tier): [Detail, Detail, Detail] {
  const near = nearDetail(tier);
  return [near, Math.max(1, near - 1) as Detail, 0];
}

/** Paint ahead of time (idle moments), so a round start doesn't stall. */
export function warmLook(look: Look, tier: Tier, featured = false): void {
  bodyFor(look, nearDetail(tier));
  const size = featured ? TEX_SIZE[tier] : TEX_SIZE[Math.max(0, tier - 1)];
  releaseTexture(textureFor(look, tier, size));
}

// ── A person ──────────────────────────────────────────────────────────────────

const _e = new Euler(0, 0, 0, "ZYX");
/** Bodies heavier than this cast their shadow through a stand-in (castShadows). */
const STAND_IN_ABOVE = 8000;

/**
 * v6 max (3.7): growth's armour material, one for every body (per tier): machined gunmetal by vertex colour;
 * colours above 1 are light (the red visor, the reactor, the strips), so it glows without a real light.
 */
const armourMats: Partial<Record<number, Material>> = {};
function armourMaterial(tier: Tier): Material {
  const lit = tier === 0 ? 0 : 1;
  const have = armourMats[lit];
  if (have) return have;
  const mat = lit ? new MeshStandardMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.38 }) : new MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\nvec3 armourGlow = max(vColor.rgb - 1.0, 0.0);\ndiffuseColor.rgb = min(diffuseColor.rgb, vec3(1.0));")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += armourGlow * 0.55;");
  };
  mat.customProgramCacheKey = () => `armour1:${lit}`;
  armourMats[lit] = mat;
  return mat;
}
/** ÀṢẸ's cores, evolution and what a level has opened (1 Dec 2026: shop/mythic.ts; v9's stages were 1–3). */
export { earnedMythic, MYTHIC_CORES, MYTHIC_STAGES, mythicUnlocked } from "../../shop/mythic";
import { MYTHIC_CORES, MYTHIC_TOP } from "../../shop/mythic";

/** The clock the mythic light pulses on (one for every body: Human.update keeps it; jbwPaint.ts's). */
export { mythicClock };

const mythicMats = new Map<string, Material>();
/**
 * v9: the mythic armour's material: per vertex, its colour (white over 1: the core's light, tinted and glowing,
 * pulsing slowly as if breathing), metalness and roughness (cloth, plate, glass). Both faces (the hood's inside).
 */
function mythicMaterial(tier: Tier, core: number): Material {
  const lit = tier === 0 ? 0 : 1;
  const c = MYTHIC_CORES[Math.max(0, Math.min(MYTHIC_CORES.length - 1, core | 0))];
  const key = `${c.id}:${lit}`;
  const have = mythicMats.get(key);
  if (have) return have;
  const mat = lit ? new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1, side: DoubleSide }) : new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const glow = new Color(c.hex);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.coreC = { value: glow };
    sh.uniforms.coreT = mythicClock;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aMR;\nvarying vec2 vMR;\nvarying float vPulse;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMR = aMR;\nvPulse = position.y;");
    sh.fragmentShader = `uniform vec3 coreC;\nuniform float coreT;\nvarying vec2 vMR;\nvarying float vPulse;\n${sh.fragmentShader}`
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float myLight = max(max(vColor.r, vColor.g), vColor.b) - 1.0;
        // The light breathes, a wave running up the body.
        float myPulse = 0.82 + 0.18 * sin(coreT * 2.2 - vPulse * 5.0);
        vec3 armourGlow = myLight > 0.0 ? coreC * (myLight + 0.35) * myPulse : vec3(0.0);
        diffuseColor.rgb = myLight > 0.0 ? coreC * 0.5 : min(vColor.rgb, vec3(1.0));`,
      )
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vMR.x;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vMR.y;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += armourGlow * 0.7;");
  };
  mat.customProgramCacheKey = () => `mythic1:${lit}`;
  mythicMats.set(key, mat);
  return mat;
}

const _c1 = new Vector3();
const _c2 = new Vector3();
const _c3 = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _axis = new Vector3();
const _m = new Matrix4();
/** v8 (B11): the arm bones by side (the rig's shared moves: shareRig). */
const ARM = (["L", "R"] as const).map((s) => ({
  s: s === "L" ? 1 : -1,
  clav: BONES.indexOf(`clav${s}`),
  upper: BONES.indexOf(`upperArm${s}`),
  fore: BONES.indexOf(`foreArm${s}`),
  hand: BONES.indexOf(`hand${s}`),
}));
const Y = new Vector3(0, 1, 0);

const PARENT_INDEX = BONES.map((b) => (PARENT[b] ? BONES.indexOf(PARENT[b]!) : -1));
const opClip = (name: string) => OP_CLIPS[name];
const CHEST = BONES.indexOf("chest");
const HAND_R = BONES.indexOf("handR");
const JAW = BONES.indexOf("jaw");
const _km1 = new Matrix4();
const _km2 = new Matrix4();
const _kp1 = new Vector3();
const _kp2 = new Vector3();
const _kq1 = new Quaternion();
const _kq2 = new Quaternion();
const _ks = new Vector3();

/**
 * v9: the katana in the right hand, in rest space: the hilt's middle in the fist (just under the wrist, the arm
 * hanging), the blade out past the thumb (forward), the edge down.
 */
function katanaHold(rest: Record<BoneName, { x: number; y: number; z: number }>, body: BufferGeometry): Matrix4 {
  const k = katanaRest(rest as never, body);
  const fist = new Vector3(rest.handR.x - 0.012, rest.handR.y - 0.085, rest.handR.z + 0.012);
  const blade = k.axis.clone().negate();
  const q = new Quaternion().setFromUnitVectors(blade, new Vector3(0, 0.25, 1).normalize());
  return new Matrix4().makeTranslation(fist.x, fist.y, fist.z).multiply(new Matrix4().makeRotationFromQuaternion(q)).multiply(new Matrix4().makeTranslation(-k.grip.x, -k.grip.y, -k.grip.z));
}

/** A native body's template by nativeKey ("mann", "warrior", a character's id), if its file has come. */
function nativeTemplate(key: string): import("./op").NativeOpTemplate | null {
  return key === "mann" ? mannequinTemplate() : key === "warrior" ? nativeOpTemplate() : key === "female" ? femaleOpTemplate() : charTemplate(key);
}

export class Human {
  readonly mesh: SkinnedMesh;
  readonly bones: Bone[];
  readonly anim: AnimState;
  readonly pose = new Pose();
  readonly look: Look;
  readonly tier: Tier;
  private body: Body;
  private level: Detail;
  /** The detail level this body was last posed at, lying still (−1: not lying still). */
  private restedAt = -1;
  private readonly tex: CanvasTexture;
  private hipsRest: Vector3;
  private rootRest: Vector3;
  /** Wearing an operator's body (the African Warrior or ÀṢẸ) instead of the scan. */
  private op = false;
  /** Native-rig operator (the default African Warrior, using its own Mixamo skeleton and animations). */
  private native: WarriorNativeRig | null = null;
  /** The operator's own rig, when this body wears one (first person borrows its arms: fpArms.ts). */
  get nativeRig(): WarriorNativeRig | null {
    return this.native;
  }
  private headHidden = false;
  private opMat: Material | null = null;
  private baseMat: Material | null = null;
  /** Bone matrices in the mesh's own space (scratch: the ground solver, the skin). */
  private readonly local: Matrix4[] = Array.from({ length: BONES.length }, () => new Matrix4());
  /** Off the ground on purpose (the referee says it is jumping). */
  private airborne = false;
  /** v11 row 11: the slope it's running on, rise over run along its path (uphill > 0; crowd.ts measures it). */
  grade = 0;
  /** Casting a real shadow (crowd.ts / the lobby decide who). */
  private shadow = false;
  /** At the High level the shadow comes from a Low stand-in that only the sun's shadow camera sees. */
  private standIn: SkinnedMesh | null = null;
  /** v6 max (3.7): growth's armour (an operator's), on the body's bones; its level. */
  private armour: SkinnedMesh | null = null;
  private armourLv = 0;
  /** Growth's level (0 … 3) as last set, and the figurine worn (3.8): its armour shows at least its own level. */
  private growthLv = 0;
  /** The suit's effects as a booster last set them (setFx), and the figurine's own clock for its signature. */
  private readonly fxExt = { camo: 0, kind: 0, r: 0, g: 0, b: 0, a: 0, time: 0 };
  /** The backpack on the chest bone (open worlds), or null. */
  private pack: import("three").Mesh | null = null;
  /** v6: the captain's armband (the squad leader), and the body it was fitted to. */
  private band: import("three").Mesh | null = null;
  private bandFor: Body | WarriorNativeRig | null = null;
  /** v11 B19: the team's colour marks (a band round each upper arm, a chest badge), their colour and body. */
  private teamMarks: import("three").Mesh[] = [];
  private teamColor: number | null = null;
  private teamFor: Body | WarriorNativeRig | null = null;
  /** Posed since the skin last read the bones. */
  private skinDirty = true;
  /** v9: the katana drawn into the right hand (0 on the back … 1 in the hand), and the hand's hold on it (rest space). */
  katanaDraw = 0;
  private katanaD: Matrix4 | null = null;
  private katanaFor: object | null = null;

  constructor(look: Look, tier: Tier, opts: { featured?: boolean; seed?: number; lit?: "standard" | "lambert" } = {}) {
    this.look = look;
    this.tier = tier;
    this.level = nearDetail(tier);
    this.featured = !!opts.featured;
    this.body = bodyFor(look, this.level);
    const size = opts.featured ? TEX_SIZE[tier] : TEX_SIZE[Math.max(0, tier - 1)];
    this.tex = textureFor(look, tier, size);

    const rest = this.body.rest;
    this.bones = BONES.map((name) => {
      const b = new Bone();
      b.name = name;
      return b;
    });
    BONES.forEach((name, i) => {
      const parent = PARENT[name];
      const p = rest[name];
      if (parent) {
        const pp = rest[parent];
        this.bones[i].position.set(p.x - pp.x, p.y - pp.y, p.z - pp.z);
        this.bones[BONES.indexOf(parent)].add(this.bones[i]);
      } else {
        this.bones[i].position.set(p.x, p.y, p.z);
      }
    });
    this.hipsRest = this.bones[BONES.indexOf("hips")].position.clone();
    this.rootRest = this.bones[0].position.clone();
    // Bones' local matrices are rebuilt only when the body is posed (apply), not
    // by the renderer every frame: a body that isn't re-posed this frame (far
    // away, or down and still) costs no matrix work for its 40 bones.
    for (const b of this.bones) {
      b.matrixAutoUpdate = false;
      // Nobody reads a bone's Euler `rotation`: don't keep it in step with every
      // quaternion set (three.js would, at a matrix decomposition per bone per frame).
      b.quaternion._onChange(() => {});
      b.updateMatrix();
    }

    // Medium and High: a generated normal map adds weave, seams, folds and skin
    // detail without triangles (SPEC-V2 §5.2). Low: plain Lambert, cheapest.
    const scanned = !!this.body.geometry.attributes.color;
    const normalMap = tier > 0 && !scanned ? normalMapFor(look, TEX_SIZE[Math.max(0, tier - 1)]) : null;
    const mat: Material =
      (opts.lit ?? (tier === 0 ? "lambert" : "standard")) === "lambert"
        ? new MeshLambertMaterial({ map: this.tex, normalMap })
        : new MeshStandardMaterial({ map: this.tex, normalMap, roughness: 0.78, metalness: 0 });
    if (scanned) {
      // Hands and feet carry their colour per vertex; Low and Medium are faceted on purpose.
      (mat as MeshStandardMaterial).vertexColors = true;
      (mat as MeshStandardMaterial).flatShading = tier < 2;
    }
    const mesh = new SkinnedMesh(this.body.geometry, mat);
    mesh.add(this.bones[0]);
    mesh.bind(new Skeleton(this.bones));
    // The skin reads its bones in the mesh's own space, not the world's, so a
    // body that only moves keeps last frame's bone texture: three.js would
    // redo 40 matrix products and re-upload the texture every frame for every
    // body in view. Rebuilt only after a pose (updateSkin).
    mesh.bindMode = DetachedBindMode;
    mesh.skeleton.update = () => {
      this.updateSkin();
      this.stepDyn();
    };
    mesh.scale.setScalar(look.height);
    // Bound the whole reachable pose (arms up, lying down), not just the rest pose.
    mesh.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.6);
    this.mesh = mesh;
    this.anim = newAnimState(opts.seed ?? Math.random() * 100);
    people.add(this);
    const o = OUTFIT_BY_ID[look.outfit];
    this.anim.narrow = !scanned && o.bottom.kind === "skirt" && (o.bottom.flare ?? 0) < 0.1;
    if (scanned) this.anim.curlBias = 0.35;
    this.scanned = scanned;
  }
  private scanned = false;

  get triangles(): number {
    return this.trianglesAt(this.level);
  }

  /** The operator's kit and armour tier (v4), or null: as they are. */
  private gear: { kit: Kit; tier: number } | null = null;
  /** A zombie's kind (v4 Phase 5), or null. */
  private zkind: string | null = null;

  /** Rot the body as a zombie of `kind` (its pieces, the shuffle), or null: as they are. */
  setZombie(kind: string | null, blood = false): void {
    if (kind === this.zkind && (kind === null || (this.mesh.material as Material).userData.rotted === `rot:${blood}`)) return;
    this.zkind = kind;
    this.anim.undead = !!kind;
    // The zombies walk on the mocap clips too (the CC0 zombie idle and walk).
    this.anim.mocap = this.op || !!kind;
    rot(this.mesh.material as Material, !!kind, this.body.rest, blood);
    this.showGeometry();
  }

  /** Dress as a tactical operator (kit), with the armour tier's gear; null takes it all off. */
  setGear(kit: Kit | null, tier = 0): void {
    const same = this.gear && kit && this.gear.kit.id === kit.id && this.gear.tier === tier;
    if (same || (!kit && !this.gear)) return;
    this.gear = kit ? { kit, tier } : null;
    // 2 Dec 2026 (the owner: "remove all of them and they never show"): while the operators' files are still on
    // their way, nothing is drawn: never the old scanned body dressed in camo. It appears as the operator.
    this.applyOp(!!kit && operatorsReady());
    if (!this.op) (this.mesh.material as Material).visible = !kit;
    this.showGeometry();
  }

  /** The operators' files arrived after this body was dressed: put the operator's body on now. */
  upgradeToOp(): void {
    if (!this.gear || this.op || this.zkind) return;
    this.applyOp(true);
    this.showGeometry();
  }

  /** The lobby's own figure (or the line-up's first): shown at the operator's finest level on every tier. */
  private readonly featured: boolean;

  private applyOp(wantOp: boolean): void {
    if (wantOp !== this.op) {
      this.op = wantOp;
      if (wantOp && operatorNative(this.look.body)) {
        this.baseMat ??= this.mesh.material as Material;
        // The game's skeleton stays, hidden, on an operator's rest joints: the animator still poses it (the jump,
        // the crouch, the emotes) and his own skeleton takes those turns (warriorNative.ts).
        this.body = this.bodyAt(this.level);
        this.rebone();
        this.bones[0].removeFromParent();
        const key = this.nativeKey();
        const mt = nativeTemplate(key);
        this.nativeIs = mt ? key : "warrior";
        this.native = new WarriorNativeRig(mt ?? nativeOpTemplate()!, this.mesh, this.tier);
        // (one body, in the lobby: his finest; in a match, the crowd's level for his distance)
        if (this.featured) this.level = 3;
        this.native.setLevel(this.level);
        // (shown as the mannequin but its file not here yet: fetched, and swapped in when it comes)
        if (!mt) queueMicrotask(() => this.nativeFor());
        this.opMat = this.native.material;
        this.ctl = this.native.ctl;
        this.anim.mocap = true;
        setClipSet(this.anim, null);
        // (10 Dec 2026, the owner: "fix the fingers … in idle pose they tend to fold": the game's skeleton under him
        // rests with the scanned hands' knuckles already bent ~36°, and the game's curl went on top: a claw. The
        // curl starts from that rest instead; her old skeleton's hands rest open.)
        this.anim.curlBias = this.look.body === "f" ? 0 : 0.4;
        this.anim.even = this.look.body === "f";
        this.anim.relaxOut = this.look.body === "f" ? 0.14 : 0.06;
        this.anim.relaxWrist = 0.32;
        if (this.shadow) this.castShadows(true);
        this.armourLv = 0;
        if (this.armour) this.armour.visible = false;
        this.applyFx();
        queueMicrotask(() => this.showKit());
        return;
      }
      if (!wantOp && this.native) {
        this.native.dispose();
        this.native = null;
        this.opMat = null;
        this.ctl = null;
        this.mesh.add(this.bones[0]);
        this.mesh.bind(new Skeleton(this.bones), new Matrix4());
        this.mesh.bindMode = DetachedBindMode;
        this.mesh.skeleton.update = () => {
          this.updateSkin();
          this.stepDyn();
        };
      }
      // (one body, in the lobby: the operator's finest; the app's lite files stop at level 2)
      if (wantOp && this.featured) this.level = 3;
      this.body = this.bodyAt(this.level);
      this.rebone();
      if (wantOp) {
        this.baseMat ??= this.mesh.material as Material;
        this.opMat ??= this.warriorMaterial();
        this.mesh.material = this.opMat;
      } else if (this.baseMat) this.mesh.material = this.baseMat;
      this.anim.mocap = wantOp || !!this.zkind;
      setClipSet(this.anim, null);
      this.anim.curlBias = wantOp ? (this.look.body === "f" ? 0 : 0.4) : this.scanned ? 0.35 : 0;
      this.anim.even = wantOp && this.look.body === "f";
      this.anim.relaxOut = wantOp ? (this.look.body === "f" ? 0.14 : 0.06) : 0;
      this.anim.relaxWrist = wantOp ? 0.32 : 0;
      if (this.shadow) this.castShadows(true);
      // v6 max (3.8): armour and the suit's effects belong to the operator's body: on (or off) with it.
      this.armourLv = wantOp ? this.growthLv : 0;
      this.showArmour();
      this.applyFx();
    }
  }

  /** Her dynamics (jbwDyn.ts) while wearing her body, and the switch for her default hair. */
  private dyn: JbwDynamics | null = null;
  private ctl: PaintCtl | null = null;
  /** The kit worn (shop/kit.ts) and whether she shows as the plain mannequin (other players, lobby rooms). */
  private worn: Worn = { ...KIT_DEFAULT };
  private mannequin = false;
  private readonly items = new Map<"hair" | "face" | "back", { id: string; meshes: SkinnedMesh[] }>();
  private dynDt = 0;
  private readonly dynM: Matrix4[] = [];

  /**
   * The operator's material: ÀṢẸ's paint (jbwPaint.ts, body "f": from the Store) with her chains patched in.
   */
  private warriorMaterial(): Material {
    const d = operatorDyn(this.look.body)!;
    const base = this.tier === 0 ? new MeshLambertMaterial() : new MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
    const { mat, hook, ...ctl } = jbwPaint(new Matrix4().makeScale(1 / d.scale, 1 / d.scale, 1 / d.scale), base);
    // Her skirt, sash and cuffs are single sheets.
    mat.side = DoubleSide;
    this.ctl = ctl;
    const sk = this.mesh.skeleton;
    for (let j = 0; j < BONES.length; j++) this.dynM.push(new Matrix4());
    this.dyn = new JbwDynamics(d, {
      bone: (j) => this.dynM[j],
      ibm: (j) => sk.boneInverses[j],
      world: () => this.mesh.matrixWorld,
      bind: () => this.mesh.bindMatrix,
      index: (n) => BONES.indexOf(n as BoneName),
    });
    this.dyn.patch(mat, hook, `jbw${this.tier === 0 ? "L" : "S"}`);
    // ÀṢẸ's evolution and core (shop/mythic.ts), as the look has them
    ctl.evo!.value = this.mythicStage;
    ctl.core!.value.set(MYTHIC_CORES[Math.max(0, Math.min(MYTHIC_CORES.length - 1, this.look.core ?? 0))].hex);
    queueMicrotask(() => this.showKit());
    return mat;
  }

  /**
   * Wear a kit (shop/kit.ts: hair, mask, back weapon, colourway; the frame is the profile's), or show as the
   * plain mannequin: what other players look like in the lobby rooms (the owner, 1 Dec 2026).
   */
  setKit(worn: Worn, mannequin = false): void {
    this.worn = { ...worn };
    this.mannequin = mannequin;
    if (this.native) this.nativeFor();
    this.showKit();
  }

  /** Which native body is worn now: "warrior", "female", "mann" (nativeKey) or a character's id. */
  private nativeIs = "warrior";
  /** The one this body should wear: the mannequin (other players in the lobby rooms), a bought character, the Warrior. */
  private nativeKey(): string {
    return this.mannequin ? "mann" : isChar(this.worn.char) ? this.worn.char : this.look.body === "f" ? "female" : "warrior";
  }

  /**
   * 7 Dec 2026: the owner's rigged mannequin (op/mannequin.glb, its own skeleton and idle) for other players in the
   * lobby rooms, or back to the African Warrior; 8 Dec 2026: or a character bought in the store (op.ts CHARS). Until
   * its file has come (fetched the first time one is shown) the warrior stands in (for the mannequin, in clay grey).
   */
  private nativeFor(): void {
    if (!this.native) return;
    const key = this.nativeKey();
    if (key === this.nativeIs) return;
    const t = nativeTemplate(key);
    if (!t) {
      void (key === "mann" ? loadMannequin() : loadChar(key)).then(() => {
        if (this.native && this.nativeKey() === key) {
          this.nativeFor();
          this.showKit();
        }
      });
      return;
    }
    this.nativeIs = key;
    for (const it of this.items.values()) for (const m of it.meshes) { this.mesh.remove(m); (m.material as Material).dispose(); }
    this.items.clear();
    this.band?.removeFromParent();
    this.native.dispose();
    this.native = new WarriorNativeRig(t, this.mesh, this.tier);
    this.native.setLevel(this.level);
    this.opMat = this.native.material;
    this.ctl = this.native.ctl;
    if (this.shadow) this.castShadows(true);
    if (this.headHidden) this.hideHead(true);
  }

  private showKit(): void {
    const c = this.ctl;
    if (!c) return;
    const w = this.worn, mann = this.mannequin;
    // (the clay tint only on the warrior standing in for the mannequin while its file comes)
    c.mann.value = mann && this.native?.spec !== MANNEQUIN_SPEC ? 1 : 0;
    c.way.value = WAY_INDEX[w.skin] ?? 0;
    if (c.tone) c.tone.value = TONE_INDEX[w.tone] ?? 0;
    const covered = !!KIT_BY_ID[w.face]?.coversHair;
    c.hair.value = w.hair === KIT_DEFAULT.hair && !covered ? 1 : 0;
    c.spear.value = w.back === KIT_DEFAULT.back ? 1 : 0;
    // (his headdress: only when it's worn, and nothing covers the head)
    // (8 Dec 2026 night, E1, the owner: "bring back the head": his headdress is his own again, worn by default)
    this.native?.setHat(!covered && !mann);
    // The default African Warrior: has his own head/hair/mask on the model; back weapons ride on his back.
    const warrior = this.warrior;
    for (const slot of ["hair", "face", "back"] as const) {
      const id = mann || w[slot] === KIT_DEFAULT[slot] || (slot === "hair" && (covered || w.hair === "feathers")) || (warrior && slot !== "back") ? "" : w[slot];
      const cur = this.items.get(slot);
      if (cur?.id === id) continue;
      if (cur) for (const m of cur.meshes) { this.mesh.remove(m); (m.material as Material).dispose(); }
      this.items.delete(slot);
      if (!id) continue;
      const entry = { id, meshes: [] as SkinnedMesh[] };
      this.items.set(slot, entry);
      void loadKit(id).then((parts) => {
        if (!parts || this.items.get(slot) !== entry) return;
        const targetBone = this.bone(KIT_BONE[slot]);
        const bone = this.mesh.skeleton.bones.indexOf(targetBone);
        if (bone < 0) return;
        // (the items are fitted to the warrior: on another body, moved by the difference where they sit)
        const shift = kitShift(this.look.body, KIT_BONE[slot]);
        for (const p of parts) {
          const geo = kitOn(p.geometry, shift);
          const si = geo.getAttribute("skinIndex").array as Uint8Array;
          if (si[0] !== bone) for (let i = 0; i < si.length; i += 4) si[i] = bone;
          const m = new SkinnedMesh(geo, kitMaterial(p, this.tier));
          m.bind(this.mesh.skeleton, new Matrix4());
          m.bindMode = DetachedBindMode;
          m.frustumCulled = false;
          m.castShadow = this.shadow;
          this.mesh.add(m);
          entry.meshes.push(m);
        }
        if (this.native) this.native.markDirty();
        else this.skinDirty = true;
      });
    }
  }

  /** Step her chains (at render, after the skin has read the bones): near bodies only. */
  private stepDyn(): void {
    const dyn = this.dyn;
    if (!dyn) return;
    dyn.enabled = this.op && this.level >= 2;
    if (dyn.enabled) {
      this.mesh.updateWorldMatrix(true, false);
      for (let j = 0; j < this.dynM.length; j++) this.dynM[j].multiplyMatrices(this.mesh.matrixWorld, this.local[j]);
    }
    dyn.step(this.dynDt);
    this.dynDt = 0;
  }

  /** The body at a level: the operator's while dressed as one, else the look's own. */
  private bodyAt(level: Detail): Body {
    return this.op ? opBodyFor(this.look, level) : bodyFor(this.look, level);
  }

  /** Put the bones where this body's rest joints are (a body swap), and rebind. */
  private rebone(): void {
    const rest = this.body.rest;
    const sk = this.mesh.skeleton;
    BONES.forEach((name, i) => {
      const parent = PARENT[name];
      const p = rest[name];
      const b = this.bones[i];
      if (parent) {
        const pp = rest[parent];
        b.position.set(p.x - pp.x, p.y - pp.y, p.z - pp.z);
      } else b.position.set(p.x, p.y, p.z);
      b.quaternion.identity();
      b.updateMatrix();
      sk.boneInverses[i].makeTranslation(-p.x, -p.y, -p.z);
    });
    this.hipsRest = this.bones[BONES.indexOf("hips")].position.clone();
    this.rootRest = this.bones[0].position.clone();
    this.restedAt = -1;
    this.skinDirty = true;
  }

  get gearTier(): number {
    return this.gear ? this.gear.tier : -1;
  }

  /** The geometry for the body at this level: dressed with the gear, or bare. */
  private geometryFor(b: Body, level: Detail): BufferGeometry {
    if (this.op) return b.geometry;
    if (this.zkind) return zombieGeometry(b.geometry, b.rest, this.zkind, level);
    return this.gear ? dressedGeometry(b.geometry, b.rest, this.gear.tier, level, this.gear.kit) : b.geometry;
  }

  private showGeometry(): void {
    if (this.native) return;
    this.mesh.geometry = this.geometryFor(this.body, this.level);
    this.restedAt = -1;
    this.skinDirty = true;
  }

  /** Current geometry detail. */
  get detail(): Detail {
    return this.level;
  }

  /** Triangles this person would cost at a detail level (builds it if needed, cached). */
  trianglesAt(level: Detail): number {
    if (this.op && operatorNative(this.look.body)) return this.native?.trianglesAt(level) ?? nativeOpTemplate()?.trisAt[level] ?? 15529;
    const b = this.bodyAt(level);
    if (this.op) return b.triangles;
    if (!this.gear && !this.zkind) return b.triangles;
    return (this.geometryFor(b, level).index?.count ?? 0) / 3;
  }

  /** A better scanned level arrived: same bones, finer geometry. */
  refreshShape(): void {
    if (this.op) return;
    const b = bodyFor(this.look, this.level);
    if (b === this.body) return;
    this.body = b;
    this.showGeometry();
    this.castShadows(this.shadow);
  }

  /**
   * Cast a real shadow, or not. A frame's triangles count every pass and the
   * shadow pass draws its casters again (more than once on High), so at the
   * High level (about 20K triangles) the shadow comes from the Low level: a
   * stand-in on the same bones that draws nothing on screen.
   */
  get castsShadow(): boolean {
    return this.shadow;
  }

  castShadows(on: boolean): void {
    this.shadow = on;
    if (this.native) {
      this.mesh.castShadow = on;
      if (this.standIn) this.standIn.visible = false;
      return;
    }
    const stand = on && this.body.triangles > STAND_IN_ABOVE;
    this.mesh.castShadow = on && !stand;
    if (!stand) {
      if (this.standIn) this.standIn.visible = false;
      return;
    }
    const low = this.bodyAt(1);
    if (!this.standIn) {
      const s = shadowOnly(new SkinnedMesh(low.geometry));
      s.castShadow = true;
      s.bind(this.mesh.skeleton, new Matrix4());
      s.bindMode = DetachedBindMode;
      s.boundingSphere = this.mesh.boundingSphere?.clone() ?? null;
      this.mesh.add(s);
      this.standIn = s;
    }
    this.standIn.geometry = low.geometry;
    this.standIn.visible = true;
  }

  /** Swap to another detail level (distance LOD); same bones, same paint. */
  setDetail(level: Detail): void {
    if (level === this.level) return;
    this.level = level;
    if (this.native) {
      this.native.setLevel(level);
      return;
    }
    this.body = this.bodyAt(level);
    this.mesh.geometry = this.geometryFor(this.body, level);
    if (this.shadow) this.castShadows(true);
    if (this.armourLv > 0) this.showArmour();
  }

  /** Bone by name (camera eye, effects). */
  /** The gun held (v4 guns), or null: applied after each pose. */
  hold: Hold | null = null;
  /** A torch in the hand when nothing else is (Dead Streets). */
  torch = false;

  /** A shot just went off from this body's gun (the kick plays). */
  shot(): void {
    this.anim.shotT = 0;
  }

  /** A reload of `seconds` begins (the hands do it). */
  reload(seconds: number): void {
    this.anim.reloadT = 0;
    this.anim.reloadLen = Math.max(0.4, seconds);
  }

  bone(name: BoneName): Bone {
    return this.native ? this.native.bone(name) : this.bones[BONES.indexOf(name)];
  }

  /** Bone matrix in mesh space, matching rest-mesh attachments (stowed guns, etc.) on both skeletons. */
  boneMeshMatrix(name: BoneName, out: Matrix4): Matrix4 {
    if (this.native) {
      this.native.meshBoneMatrix(name, out);
      const r = this.native.rest[name];
      return out.multiply(_m.makeTranslation(r.x, r.y, r.z));
    }
    const chain: BoneName[] = [];
    for (let b: BoneName | null = name; b; b = PARENT[b]) chain.push(b);
    out.identity();
    for (let k = chain.length - 1; k >= 0; k--) out.multiply(this.bone(chain[k]).matrix);
    return out;
  }

  emote(id: EmoteId): void {
    if (this.anim.dead >= 0) return;
    this.anim.emote = id;
    this.anim.emoteT = 0;
  }

  setPose(id: PoseId | null): void {
    this.anim.pose = id;
  }

  /** Fist, slap, push or picking a ball up (plays once). */
  act(id: ActionId): void {
    if (this.anim.dead >= 0) return;
    this.anim.action = id;
    this.anim.actionT = 0;
  }

  /** Hands round a ball, or free. */
  setCarry(on: boolean): void {
    this.anim.carry = on;
  }

  /** Hit or shoved: stagger. `side` −1…1: which way the blow turned them. */
  hit(side: number): void {
    if (this.anim.dead >= 0) return;
    this.anim.hitT = 0.6;
    this.anim.hitSide = Math.max(-1, Math.min(1, side));
  }

  /** Down: a fall `fallDir` from the heading; `as` picks the fall (else the seed does). */
  kill(fallDir: number, as: FallKind | null = null): void {
    if (this.anim.dead >= 0) return;
    this.anim.dead = 0;
    this.anim.fall = 0;
    this.anim.fallDir = fallDir;
    this.anim.fallAs = as;
  }

  /** Up again (an open-world respawn): standing, no fall, nothing in hand. */
  revive(): void {
    const a = this.anim;
    a.dead = -1;
    a.fall = 0;
    a.fallAs = null;
    a.action = null;
    a.emote = null;
    a.hitT = 0;
    a.done = -1;
  }

  /**
   * Where a carried ball sits, in world space: between the palms when held
   * in both hands; tucked under the right arm (in the crook of the forearm,
   * against the ribs) on the move; part way between as it changes.
   */
  carryPoint(out: Vector3): Vector3 {
    this.mesh.updateWorldMatrix(true, true);
    const at = (b: BoneName, v: Vector3) => this.bone(b).getWorldPosition(v);
    // Palms: a little past the wrists, towards the knuckles.
    at("handL", _c1).lerp(at("middle1L", _c2), 0.6);
    at("handR", _c3).lerp(at("middle1R", _c2), 0.6);
    out.copy(_c1).add(_c3).multiplyScalar(0.5);
    const tuck = this.anim.carryTuck;
    if (tuck < 0.001) return out;
    // In the crook of the right arm, nudged in against the body.
    at("foreArmR", _c1).lerp(at("middle1R", _c2), 0.5);
    at("chest", _c2);
    _c1.x += (_c2.x - _c1.x) * 0.3;
    _c1.z += (_c2.z - _c1.z) * 0.3;
    _c1.y += 0.03 * this.look.height;
    return out.lerp(_c1, tuck);
  }

  /** Talk for a while (quick chat): the mouth moves. */
  talk(seconds: number): void {
    if (this.anim.dead >= 0) return;
    this.anim.talk = Math.max(this.anim.talk, seconds);
  }

  finish(): void {
    if (this.anim.done < 0) this.anim.done = 0;
  }

  /** Advance and pose. `speed` m/s on the ground; `stance` 0..2; `air` 0..1 (1: jumping); `slide` 0/1. */
  update(dt: number, speed: number, stance = 0, air = 0, slide = 0, moveYaw = 0): void {
    const a = this.anim;
    this.dynDt += dt;
    mythicClock.value = performance.now() / 1000;
    // v9: the whole-body clip runs its course.
    if (a.clip) {
      a.clipT += dt;
      if (a.clipT >= a.clipLen) a.clip = null;
    }
    a.moveYaw = moveYaw;
    // What the hands hold (v4 rework): the mocap's upper body follows it.
    const hd = this.hold;
    if (hd) {
      a.weapon = hd.kind === "pistol" ? 1 : 2;
      a.aimWant = hd.mode === 1 ? 1 : 0;
      a.aimPitch = hd.pitch;
    } else {
      a.weapon = this.torch ? 3 : 0;
      a.aimWant = 0;
    }
    // Down and still: the pose can't change any more, so it isn't worked out again
    // (twenty bodies on the field cost nothing). A new detail level re-poses once.
    if (a.dead > REST_AT && this.restedAt === this.level) {
      a.dead += dt;
      a.time += dt;
      return;
    }
    this.airborne = air > 0.5;
    a.slide += (slide - a.slide) * (1 - Math.exp(-dt * (slide > a.slide ? 18 : 8)));
    a.stance += (stance - a.stance) * (1 - Math.exp(-dt * 10));
    a.air += (air - a.air) * (1 - Math.exp(-dt * 14));
    a.sit += (a.sitWant - a.sit) * (1 - Math.exp(-dt * 12));
    if (this.native) {
      // The game's pose on its hidden skeleton, then his own rig (his clips, that pose where he has none, the gun).
      stepGait(a, a.sitWant > 0 ? 0 : speed, dt);
      computePose(a, this.pose);
      this.native.lean = this.slopeLean(a, speed, dt);
      this.apply();
      this.native.update(dt, a, speed, air, this.headHidden, this.gamePose(), () => {
        if (this.hold && a.dead < 0 && !danceReady(a.emote)) applyHold(this, this.hold);
      });
      this.restedAt = a.dead > REST_AT ? this.level : -1;
      return;
    }
    // Seated, the legs don't walk however fast the car goes.
    stepGait(a, a.sitWant > 0 ? 0 : speed, dt);
    computePose(a, this.pose);
    this.slopeLean(a, speed, dt);
    this.apply();
    // A gun in the hands (v4): the arms round it, after the pose (never while down or falling).
    // (v6 max, 3.9: a mocap dance has the arms: the gun's grip lets go while it lasts.)
    if (this.hold && a.dead < 0 && !(this.op && danceReady(a.emote))) applyHold(this, this.hold);
    this.restedAt = a.dead > REST_AT ? this.level : -1;
  }

  /**
   * v11 row 11 (the owner: uphill / downhill run poses), as shooters do it: up a slope the body leans into it from
   * the waist (about half the slope's angle, the head kept level to see ahead); down one it sits back a little,
   * braking. Only on foot and on the move (not in the air, down, seated, sliding, swimming or in a clip). Posed on the
   * game's skeleton; the lean (radians, forward > 0) is returned for a body on its own rig (warriorNative.ts).
   */
  private slopeLean(a: AnimState, speed: number, dt: number): number {
    const on = a.dead < 0 && !a.clip && !a.emote && !a.action ? Math.min(1, Math.max(0, (speed - 0.4) / 1.6)) * (1 - a.air) * (1 - a.sit) * (1 - a.slide) * (1 - a.swim) : 0;
    this.leanS += (on * Math.atan(Math.max(-0.7, Math.min(0.7, this.grade))) - this.leanS) * (1 - Math.exp(-dt * 6));
    const ang = this.leanS;
    if (Math.abs(ang) < 1e-3) return 0;
    const lean = ang > 0 ? 0.55 * ang : 0.32 * ang;
    const P = this.pose;
    P.add("spine", lean * 0.55, 0, 0);
    P.add("chest", lean * 0.45, 0, 0);
    P.add("neck", -lean * 0.4, 0, 0);
    P.add("head", -lean * 0.45, 0, 0);
    return lean;
  }
  private leanS = 0;

  private readonly gq = BONES.map(() => new Quaternion());
  private readonly gHips = new Vector3();
  /** The hidden game skeleton's pose, in its mesh's space (warriorNative.ts retargets it onto his joints). */
  private gamePose(): GamePose {
    const B = this.bones;
    const q = this.gq;
    q[0].copy(B[0].quaternion);
    for (let i = 1; i < B.length; i++) q[i].copy(q[PARENT_INDEX[i]]).multiply(B[i].quaternion);
    this.gHips.copy(B[1].position).applyQuaternion(B[0].quaternion).add(B[0].position);
    return { q, hips: this.gHips, rest: this.body.rest as Record<BoneName, V3> };
  }

  /** hold.ts: close a hand round a grip on his own rig (false: the game's skeleton, hold.ts does it). */
  gripHand(side: "L" | "R", amount: number): boolean {
    if (!this.native) return false;
    this.native.grip(side, amount);
    return true;
  }

  private apply(): void {
    const P = this.pose;
    const r = P.rot;
    for (let i = 1; i < this.bones.length; i++) {
      _e.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2], "ZYX");
      this.bones[i].quaternion.setFromEuler(_e);
    }
    this.shareRig();
    const hips = this.bones[1];
    hips.position.set(this.hipsRest.x + P.hipsX, this.hipsRest.y + P.hipsY, this.hipsRest.z + P.hipsZ);
    // Root: lift, then tip over about a horizontal axis at tiltYaw (falls, prone).
    const root = this.bones[0];
    root.position.set(this.rootRest.x, this.rootRest.y + P.rootY, this.rootRest.z);
    if (P.tilt !== 0) {
      _axis.set(Math.cos(P.tiltYaw), 0, -Math.sin(P.tiltYaw));
      _q.setFromAxisAngle(_axis, P.tilt);
      root.quaternion.copy(_q);
    } else {
      root.quaternion.identity();
    }
    const done = this.ground(P.lift / this.look.height);
    // The ground solver built the main bones' matrices; the root moved after, and the rest are left.
    const B = this.bones;
    B[0].updateMatrix();
    for (let i = done; i < B.length; i++) B[i].updateMatrix();
    this.skinDirty = true;
    void _q2;
    void Y;
  }

  /**
   * v8 (B11, the owner: "fully rig the arms, wrists, fingers and shoulders so the character can perform all moves
   * flawlessly"). What a real arm shares out, on any pose before it's drawn (the world hand and arm stay where the
   * pose put them):
   *   the wrist   half of the hand's turn about the forearm goes up the forearm (the radius rolling over the ulna),
   *               so a turned wrist doesn't pinch to a twisted ribbon;
   *   the shoulder an arm raised past 100° lifts its collarbone with it (a third of the rest of the way), so the
   *               shoulder rises into an overhead reach instead of the arm folding in under a fixed shoulder.
   */
  private shareRig(): void {
    const B = this.bones;
    for (const a of ARM) {
      const fa = B[a.fore];
      const hd = B[a.hand];
      if (!fa || !hd) continue;
      // The hand's twist about the forearm's own axis (its swing-twist split), half of it moved up.
      _axis.copy(hd.position).normalize();
      const q = hd.quaternion;
      const d = q.x * _axis.x + q.y * _axis.y + q.z * _axis.z;
      _q.set(_axis.x * d, _axis.y * d, _axis.z * d, q.w);
      if (_q.lengthSq() > 1e-8 && Math.abs(d) > 1e-4) {
        _q.normalize();
        if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
        _q2.identity().slerp(_q, 0.5);
        fa.quaternion.multiply(_q2);
        hd.quaternion.premultiply(_q2.invert());
      }
      // The collarbone following an overhead arm.
      const ua = B[a.upper];
      const cl = B[a.clav];
      if (!ua || !cl) continue;
      _c1.copy(fa.position).normalize().applyQuaternion(ua.quaternion);
      const lift = Math.max(0, Math.acos(Math.max(-1, Math.min(1, -_c1.y))) - 1.75) * 0.35;
      if (lift > 0.002) {
        _q.setFromAxisAngle(_axis.set(0, 0, 1), a.s * lift);
        cl.quaternion.multiply(_q);
        ua.quaternion.premultiply(_q.invert());
      }
    }
  }

  /** First person: no head in front of the lens. */
  /**
   * A colour over the whole body (multiplied) and a glow from it: an Ojuju's
   * ashen skin (Phase 6), a winning streak's glow. null: as they are.
   */
  tint(color: number | null, glow = 0x000000): void {
    const mat = this.mesh.material as MeshLambertMaterial;
    mat.color.setHex(color ?? 0xffffff);
    mat.emissive.setHex(glow);
  }

  /** v5 growth (0 … 3): the operator's suit shows it (burning eyes, red veins); the old dress, a red heat. */
  setFierce(level: number): void {
    const u = (this.opMat?.userData as { fierce?: { value: number } } | undefined)?.fierce;
    if (u) u.value = level;
    if (!this.op) this.tint(level > 0 ? 0xb8a8a8 : null, level > 0 ? 0x1a0402 * level : 0);
    // v6 max (3.7): and the robotic armour, more of it each level (a figurine's own, at least).
    this.growthLv = level;
    // (ÀṢẸ evolves as the serum takes hold)
    if (this.ctl?.evo) this.ctl.evo.value = this.mythicStage;
    this.armourLv = this.op ? level : 0;
    this.showArmour();
  }


  /**
   * ÀṢẸ's evolution shown (shop/mythic.ts): the look's (earned in the lobby), raised by growth in a match (Titan
   * Serum: she evolves as it takes hold), 1–5; 0: not her (the African Warrior, or not an operator).
   */
  /** Wearing an operator's body (the African Warrior or ÀṢẸ): the motion clips play on it (lobby idles, the MVP). */
  get operator(): boolean {
    return this.op;
  }

  /** The African Warrior's body (no katana on his back: his lobby and MVP moves are empty-handed). */
  get warrior(): boolean {
    return this.op && operatorTextured(this.look.body);
  }

  get mythicStage(): number {
    if (!this.op || operatorTextured(this.look.body)) return 0;
    return Math.max(1, Math.min(MYTHIC_TOP, Math.max(this.look.myth ?? 1, this.growthLv)));
  }

  /**
   * v9: play a motion clip over the whole body (op.ts CLIPS or native clips; a loop for `seconds`, a one-off once through). Returns
   * how long it plays (0: no such clip, or not an operator's body).
   */
  playClip(name: string, seconds = 0): number {
    if (!this.op) return 0;
    const c = opClip(name);
    if (!c) return 0;
    const a = this.anim;
    a.clip = name;
    a.clipT = 0;
    a.clipLen = c.loop ? Math.max(1, seconds || c.dur * 2) : c.dur;
    return a.clipLen;
  }

  /** v9: the clip playing now (or null) and how far into it. */
  get clipNow(): { name: string; t: number; len: number } | null {
    const a = this.anim;
    return a.clip ? { name: a.clip, t: a.clipT, len: a.clipLen } : null;
  }

  /** v9: the body's rest joints and geometry (the cape and the flames fit to them). */
  get restJoints(): Record<BoneName, { x: number; y: number; z: number }> {
    return (this.native ? this.native.rest : this.body.rest) as Record<BoneName, { x: number; y: number; z: number }>;
  }

  get bodyGeometry(): BufferGeometry {
    return this.native ? this.mesh.geometry : this.body.geometry;
  }

  /** v9: the look's toggles (Customize): 1 veins off, 2 cape off, 4 flames off. */
  mythicOff(bit: number): boolean {
    return ((this.look.mythOff ?? 0) & bit) !== 0;
  }

  /** v6 max (3.7): growth's armour for the body's level now (or none). v9: the mythic armour, unless a figurine. */
  private showArmour(): void {
    // 1 Dec 2026: the warrior wears her own kit: the robotic armour (growth's, the mythic stages') was cut
    // for the old mannequin operator and stays off her.
    if (this.op) {
      if (this.armour) this.armour.visible = false;
      return;
    }
    const myth = this.mythicStage;
    if (myth > 0) {
      // The veins switched off: the geometry without them (stage 1's), whatever the stage.
      const geo = mythicGeometry(this.body.geometry, this.body.rest, this.mythicOff(1) ? 1 : myth, this.level);
      const mat = mythicMaterial(this.tier, this.look.core ?? 0);
      if (!this.armour) this.makeArmour(geo, mat);
      this.armour!.geometry = geo;
      this.armour!.material = mat;
      this.armour!.visible = true;
      if (this.pack) this.pack.visible = false;
      // The veins through the suit too (stage 2 and up, unless switched off), in the core's colour.
      const u = this.opMat?.userData as { veinOn?: { value: number }; veinC?: { value: Color } } | undefined;
      if (u?.veinOn && u.veinC) {
        u.veinOn.value = myth >= 2 && !this.mythicOff(1) ? (myth >= 3 ? 1 : 0.75) : 0;
        u.veinC.value.set(MYTHIC_CORES[Math.max(0, Math.min(3, this.look.core ?? 0))].hex);
      }
      return;
    }
    const lv = this.armourLv;
    if (lv <= 0 || !this.op) {
      if (this.armour) this.armour.visible = false;
      return;
    }
    const geo = growthGeometry(this.body.geometry, this.body.rest, lv, this.level);
    if (this.armour) this.armour.material = armourMaterial(this.tier);
    if (!this.armour) {
      const s = new SkinnedMesh(geo, armourMaterial(this.tier));
      s.bind(this.mesh.skeleton, new Matrix4());
      s.bindMode = DetachedBindMode;
      s.frustumCulled = false;
      s.castShadow = false;
      this.mesh.add(s);
      this.armour = s;
    }
    this.armour.geometry = geo;
    this.armour.visible = true;
  }

  private makeArmour(geo: BufferGeometry, mat: Material): void {
    const s = new SkinnedMesh(geo, mat);
    s.bind(this.mesh.skeleton, new Matrix4());
    s.bindMode = DetachedBindMode;
    s.frustumCulled = false;
    s.castShadow = false;
    this.mesh.add(s);
    this.armour = s;
  }

  /**
   * v6 max: the suit's effects (suit.ts): camouflage 0 … 1; a booster's power (kind 1 strength, 2 speed; its
   * glow colour; strength 0 … 1); the clock their animation runs on. Operators only (the old dress ignores them).
   */
  setFx(camo: number, kind: number, r: number, g: number, b: number, a: number, time: number): void {
    Object.assign(this.fxExt, { camo, kind, r, g, b, a, time });
    this.applyFx();
  }

  /** What the suit shows: a booster's power while it lasts. */
  private applyFx(): void {
    const u = this.opMat?.userData as { camo?: { value: number }; fxTime?: { value: number }; power?: { value: { set(x: number, y: number, z: number, w: number): void } }; powerKind?: { value: number } } | undefined;
    if (!u?.camo) return;
    const e = this.fxExt;
    u.camo.value = e.camo;
    u.fxTime!.value = e.time;
    u.power!.value.set(e.r, e.g, e.b, e.a);
    u.powerKind!.value = e.kind;
  }

  hideHead(on: boolean): void {
    this.headHidden = on;
    const head = this.bone("head");
    const s = on ? 0.001 : 1;
    if (head.scale.x === s) return;
    head.scale.setScalar(s);
    head.updateMatrix();
    if (this.native) this.native.markDirty();
    else this.skinDirty = true;
  }

  /**
   * 2 Dec 2026 (the ÀṢẸ doc, level 4: the Leopard Step's afterimages): a frozen copy of the body as it stands now,
   * drawn in `mat`, placed in the world where the body is (put it straight into the scene: its matrix is set, not
   * updated). The caller removes it and disposes its skeleton (the geometry is the body's own).
   */
  ghost(mat: Material): SkinnedMesh {
    if (this.native) this.native.flushSkin();
    else {
      this.skinDirty = true;
      this.updateSkin();
    }
    const src = this.mesh.skeleton;
    const sk = new Skeleton(src.bones, src.boneInverses);
    sk.boneMatrices = src.boneMatrices.slice();
    sk.computeBoneTexture();
    sk.update = () => {};
    const g = new SkinnedMesh(this.mesh.geometry, mat);
    g.bindMode = DetachedBindMode;
    g.skeleton = sk;
    this.mesh.updateWorldMatrix(true, false);
    g.matrixAutoUpdate = false;
    g.matrix.copy(this.mesh.matrixWorld);
    g.matrixWorld.copy(this.mesh.matrixWorld);
    g.frustumCulled = false;
    return g;
  }

  /** The bone's world position (the footprints: where a foot came down). */
  boneWorld(name: BoneName, out: Vector3): Vector3 {
    return this.bone(name).getWorldPosition(out);
  }

  /** A bone was turned by hand: the skin follows at the next render. */
  posed(): void {
    if (this.native) this.native.markDirty();
    else this.skinDirty = true;
  }

  /**
   * The skeleton's update, called by the renderer for a body in view. Bone
   * matrices relative to the mesh (the bones hang from it, bound at identity),
   * only when the body was posed since the last time.
   */
  private updateSkin(): void {
    if (!this.skinDirty) return;
    this.skinDirty = false;
    const B = this.bones;
    const L = this.local;
    const sk = this.mesh.skeleton;
    // Read at call time: the renderer swaps in a bigger array when it makes the texture.
    const out = sk.boneMatrices;
    for (let i = 0; i < B.length; i++) {
      const p = PARENT_INDEX[i];
      if (p < 0) L[i].copy(B[i].matrix);
      else L[i].multiplyMatrices(L[p], B[i].matrix);
      _m.multiplyMatrices(L[i], sk.boneInverses[i]).toArray(out, i * 16);
    }
    // v9: the katana's socket (the jaw bone, which no operator vertex uses): on the back with the chest, or in the
    // right hand, or on its way between (lifted over the shoulder as it's drawn).
    if (this.mythicStage > 0) this.katanaSkin(out);
    if (sk.boneTexture) sk.boneTexture.needsUpdate = true;
  }

  private katanaSkin(out: Float32Array): void {
    const L = this.local;
    const sk = this.mesh.skeleton;
    _km1.multiplyMatrices(L[CHEST], sk.boneInverses[CHEST]);
    const d = this.katanaDraw;
    if (d > 0.001) {
      if (this.katanaFor !== this.body.rest) {
        this.katanaFor = this.body.rest;
        this.katanaD = katanaHold(this.body.rest, this.body.geometry);
      }
      _km2.multiplyMatrices(L[HAND_R], sk.boneInverses[HAND_R]).multiply(this.katanaD!);
      if (d >= 0.999) _km1.copy(_km2);
      else {
        _km1.decompose(_kp1, _kq1, _ks);
        _km2.decompose(_kp2, _kq2, _ks);
        _kp1.lerp(_kp2, d);
        // Up and out over the shoulder on the way, not through the body.
        _kp1.y += Math.sin(d * Math.PI) * 0.22;
        _kq1.slerp(_kq2, d);
        _km1.compose(_kp1, _kq1, _ks.set(1, 1, 1));
      }
    }
    _km1.toArray(out, JAW * 16);
  }

  /**
   * Put the lowest point of the body on the ground (y = 0 in the mesh's own
   * space: wherever the owner placed the mesh). In the air, only stop the feet
   * going through the floor. `lift` (local units) is a deliberate hop.
   * Returns how many bones (from the first) it rebuilt the local matrix of.
   */
  private ground(lift: number): number {
    const B = this.bones;
    const L = this.local;
    // Lying down, the hands can be under the body: their fingers count too.
    const down = this.anim.dead >= 0;
    const n = down ? B.length : MAIN_BONES;
    for (let i = 0; i < n; i++) {
      B[i].updateMatrix();
      const p = PARENT_INDEX[i];
      if (p < 0) L[i].copy(B[i].matrix);
      else L[i].multiplyMatrices(L[p], B[i].matrix);
    }
    let min = Infinity;
    if (down) {
      const c = this.body.contactsAll;
      for (let k = 0; k < c.length; k += 20) {
        let y = 0;
        for (let j = k; j < k + 20; j += 5) {
          if (c[j + 1] <= 0) continue;
          const e = L[c[j]].elements;
          y += c[j + 1] * (e[1] * c[j + 2] + e[5] * c[j + 3] + e[9] * c[j + 4] + e[13]);
        }
        if (y < min) min = y;
      }
    } else {
      const c = this.body.contacts;
      for (let k = 0; k < c.length; k += 4) {
        const e = L[c[k]].elements;
        const y = e[1] * c[k + 1] + e[5] * c[k + 2] + e[9] * c[k + 3] + e[13];
        if (y < min) min = y;
      }
    }
    if (!Number.isFinite(min)) return n;
    const root = B[0];
    if (this.airborne) {
      if (min < 0) root.position.y -= min;
    } else {
      root.position.y += lift - min;
    }
    return n;
  }

  /** Wear a backpack, or not (SPEC-V3 §3.3: worn, so everyone sees you carry one). */
  wearPack(on: boolean): void {
    // 2 Dec 2026 (the owner: "delete the bag on his back totally"): no backpack is drawn on anyone.
    on = false;
    if (on && !this.pack) {
      // v7 (2.11): its straps fitted to this body's shoulders.
      this.pack = packMesh(this.body);
      this.packRest = this.body.rest;
      this.bone("chest").add(this.pack);
    }
    this.showPack(on);
  }

  /** Is the backpack drawn (worn, and near enough to matter)? */
  showPack(on: boolean): void {
    if (!this.pack) return;
    // (2 Dec 2026: no backpack on anyone)
    on = false;
    this.pack.visible = on;
    // The body changed under it (the operator's suit, another look): straps fitted to the new one.
    if (on && this.packRest !== this.body.rest) {
      refitPack(this.pack, this.body);
      this.packRest = this.body.rest;
    }
  }
  /** The rest joints the pack's straps were fitted to. */
  private packRest: object | null = null;

  get wearsPack(): boolean {
    return !!this.pack;
  }

  /** v6: the captain's armband on the left upper arm (the squad's leader), or not. */
  setCaptain(on: boolean): void {
    const keyBody = this.native ?? this.body;
    if (on && this.band && this.bandFor !== keyBody) {
      // The body changed under it (the operator's body, a new look): fit a new one.
      this.band.removeFromParent();
      this.band.geometry.dispose();
      (this.band.material as Material).dispose();
      this.band = null;
    }
    if (on && !this.band) {
      const ual = this.bone("upperArmL");
      const bi = this.mesh.skeleton.bones.indexOf(ual);
      const inv = this.native && bi >= 0 ? this.mesh.skeleton.boneInverses[bi] : undefined;
      this.band = armbandMesh(this.bodyGeometry, this.restJoints, "L", bi >= 0 ? bi : undefined, inv);
      this.bandFor = keyBody;
      ual.add(this.band);
    }
    if (this.band) this.band.visible = on;
  }

  /**
   * v11 B19: the team's colour on this body (a band round both upper arms, a badge on the chest), or none (null).
   * Cheap to call every tick: it only builds when the colour or the body under it changes.
   */
  setTeam(color: number | null): void {
    const keyBody = this.native ?? this.body;
    if (color === this.teamColor && (color === null || this.teamFor === keyBody)) return;
    this.clearTeam();
    this.teamColor = color;
    if (color === null) return;
    this.teamFor = keyBody;
    const sk = this.mesh.skeleton;
    const on = (name: BoneName, make: (bi: number | undefined, inv: Matrix4 | undefined) => import("three").Mesh) => {
      const b = this.bone(name);
      const bi = sk.bones.indexOf(b);
      const m = make(bi >= 0 ? bi : undefined, this.native && bi >= 0 ? sk.boneInverses[bi] : undefined);
      b.add(m);
      this.teamMarks.push(m);
    };
    for (const s of ["L", "R"] as const)
      on(`upperArm${s}`, (bi, inv) => armbandMesh(this.bodyGeometry, this.restJoints, s, bi, inv, { color, along: 0.66 }));
    on("chest", (bi, inv) => chestBadgeMesh(this.bodyGeometry, this.restJoints, color, bi, inv));
  }

  private clearTeam(): void {
    for (const m of this.teamMarks) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as Material).dispose();
    }
    this.teamMarks = [];
    this.teamFor = null;
  }

  dispose(): void {
    this.clearTeam();
    this.pack?.removeFromParent();
    if (this.band) {
      this.band.removeFromParent();
      this.band.geometry.dispose();
      (this.band.material as Material).dispose();
    }
    people.delete(this);
    releaseTexture(this.tex);
    if (this.native) this.native.dispose();
    else {
      (this.mesh.material as Material).dispose();
      this.opMat?.dispose();
    }
    this.dyn?.tex.dispose();
    for (const it of this.items.values()) for (const m of it.meshes) (m.material as Material).dispose();
    this.baseMat?.dispose();
    this.mesh.skeleton.dispose();
    this.mesh.removeFromParent();
  }
}
