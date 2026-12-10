// The operator: the owner's warrior (1 Dec 2026: the only operator; the old mannequin bodies and their
// black suit are gone), baked onto the game's skeleton by tools/operator/jbw.ts → jbw-game.ts, and the
// CC0 Universal Animation Library's clips and the mocap dances (tools/anim/operator.mjs, dances.mjs),
// which play on any body on the game's skeleton (the zombies' scans too).
//
// Files (op/): african_warrior.glb and female_warrior.glb (the two operators, each on its own rig: warriorNative.ts),
// op-clips.bin and op-dances.bin (per frame, each game bone's local rotation and the
// hips' offset). Loaded at boot beside the scans.

import { type AnimationClip, AnimationMixer, BufferAttribute, BufferGeometry, type Group, Matrix4, Quaternion, type SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

import { BONES, type BoneName, type V3 } from "./skeleton";
import type { Body } from "./wardrobe";
import type { DynData } from "./jbwDyn";
import { PARENT } from "./skeleton";
import urlClips from "./op/op-clips.bin?url";
import urlDances from "./op/op-dances.bin?url";
import urlWarrior from "./op/african_warrior.glb?url";
import urlFemale from "./op/female_warrior.glb?url";

/**
 * The operators' files:
 *   "m"  the African Warrior (op/african_warrior.glb): wired with his own original Mixamo skeleton,
 *        animations and poses directly (never mapped onto the game's BONES).
 *   "f"  the female African warrior (op/female_warrior.glb, 9 Dec 2026: the owner's Meshy model, replacing ÀṢẸ):
 *        on her own 34-joint Mixamo rig, her own Running clip; every other pose the game's, retargeted
 *        (tools/operator/female.ts, FEMALE_SPEC).
 */

/** Native operator template for "m" (African Warrior): original scene, skeleton, clips and rest positions. */
export interface NativeOpTemplate {
  spec: NativeSpec;
  scene: Group;
  clips: Record<string, AnimationClip>;
  triangles: number;
  /** His geometry per detail level (0 far … 3 the file's own; tools/operator/african.ts), all on the same skin. */
  levels: BufferGeometry[];
  /** The same levels without his headdress, his bald crown instead (splitHat). */
  bare: BufferGeometry[];
  trisAt: number[];
  rest: Record<BoneName, V3>;
  /** Each locomotion clip's own ground speed (m/s), measured from its feet: the rate it is played at for a speed. */
  speedOf: Record<string, number>;
  /** Each clip's average turn of the hips about the vertical (his Idle stands bladed ~45° off): taken back out. */
  yawOf: Record<string, number>;
  clone: () => Group;
}

/** The game's bones → his joints (GLTFLoader drops the ":" from Mixamo's names: "mixamorig:Hips" loads as "mixamorigHips"). */
export const NATIVE_BONE_MAP: Partial<Record<BoneName, string>> = {
  hips: "mixamorigHips",
  spine: "mixamorigSpine",
  chest: "mixamorigSpine2",
  neck: "mixamorigNeck",
  head: "mixamorigHead",
  clavL: "mixamorigLeftShoulder",
  clavR: "mixamorigRightShoulder",
  upperArmL: "mixamorigLeftArm",
  upperArmR: "mixamorigRightArm",
  foreArmL: "mixamorigLeftForeArm",
  foreArmR: "mixamorigRightForeArm",
  handL: "mixamorigLeftHand",
  handR: "mixamorigRightHand",
  thighL: "mixamorigLeftUpLeg",
  thighR: "mixamorigRightUpLeg",
  shinL: "mixamorigLeftLeg",
  shinR: "mixamorigRightLeg",
  footL: "mixamorigLeftFoot",
  footR: "mixamorigRightFoot",
  toeL: "mixamorigLeftToeBase",
  toeR: "mixamorigRightToeBase",
  thumb1L: "mixamorigLeftHandThumb1",
  thumb2L: "mixamorigLeftHandThumb2",
  thumb3L: "mixamorigLeftHandThumb3",
  index1L: "mixamorigLeftHandIndex1",
  index2L: "mixamorigLeftHandIndex2",
  index3L: "mixamorigLeftHandIndex3",
  middle1L: "mixamorigLeftHandMiddle1",
  middle2L: "mixamorigLeftHandMiddle2",
  middle3L: "mixamorigLeftHandMiddle3",
  ring1L: "mixamorigLeftHandRing1",
  ring2L: "mixamorigLeftHandRing2",
  ring3L: "mixamorigLeftHandRing3",
  pinky1L: "mixamorigLeftHandPinky1",
  pinky2L: "mixamorigLeftHandPinky2",
  pinky3L: "mixamorigLeftHandPinky3",
  thumb1R: "mixamorigRightHandThumb1",
  thumb2R: "mixamorigRightHandThumb2",
  thumb3R: "mixamorigRightHandThumb3",
  index1R: "mixamorigRightHandIndex1",
  index2R: "mixamorigRightHandIndex2",
  index3R: "mixamorigRightHandIndex3",
  middle1R: "mixamorigRightHandMiddle1",
  middle2R: "mixamorigRightHandMiddle2",
  middle3R: "mixamorigRightHandMiddle3",
  ring1R: "mixamorigRightHandRing1",
  ring2R: "mixamorigRightHandRing2",
  ring3R: "mixamorigRightHandRing3",
  pinky1R: "mixamorigRightHandPinky1",
  pinky2R: "mixamorigRightHandPinky2",
  pinky3R: "mixamorigRightHandPinky3",
};

let nativeOp: NativeOpTemplate | null = null;
let femaleOp: NativeOpTemplate | null = null;


/** Her dynamics (jbwDyn.ts) on the game's bones, and her paint's frame: positions ÷ scale = as sculpted. */
export interface OpDyn extends DynData {
  scale: number;
  sockets: { name: string; bone: BoneName; at: [number, number, number] }[];
}

export interface MocapClip {
  name: string;
  fps: number;
  n: number;
  dur: number;
  loop: boolean;
  /** Where the left heel lands (0..1 of the loop) and the metres a loop covers. */
  phase0: number;
  stride: number;
  /** Packed rotations: n × keep. */
  q: Uint32Array;
  /** The hips' offset, 1/10000 m: n × 3. */
  hips: Int16Array;
}

export const CLIPS: Record<string, MocapClip> = {};
/** Game bone index for each packed bone. */
let KEEP: number[] = [];
/** For each game bone, its place in a frame (−1: not carried). */
const SLOT = new Int16Array(BONES.length).fill(-1);
let ready = false;

async function fetchBin(url: string): Promise<{ head: any; buf: ArrayBuffer; at: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = await r.arrayBuffer();
  const dv = new DataView(buf);
  const len = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  return { head, buf, at: 8 + len + ((4 - (len % 4)) % 4) };
}

const pad4 = (n: number) => n + ((4 - (n % 4)) % 4);

/** The game's bones → the owner's mannequin's (an Unreal-style skeleton: tools/operator/mannequin.ts). */
export const UE_BONE_MAP: Partial<Record<BoneName, string>> = (() => {
  const m: Partial<Record<BoneName, string>> = { hips: "pelvis", spine: "spine_01", chest: "spine_03", neck: "neck_01", head: "head" };
  for (const [s, u] of [["L", "l"], ["R", "r"]] as const) {
    Object.assign(m, {
      [`clav${s}`]: `clavicle_${u}`, [`upperArm${s}`]: `upperarm_${u}`, [`foreArm${s}`]: `lowerarm_${u}`, [`hand${s}`]: `hand_${u}`,
      [`thigh${s}`]: `thigh_${u}`, [`shin${s}`]: `calf_${u}`, [`foot${s}`]: `foot_${u}`, [`toe${s}`]: `ball_${u}`,
    });
    for (const f of ["thumb", "index", "middle", "ring", "pinky"] as const) for (const k of [1, 2, 3]) m[`${f}${k}${s}` as BoneName] = `${f}_0${k}_${u}`;
  }
  return m;
})();

/** A rigged body on its own skeleton (warriorNative.ts): its bones' names and which of its clips is which. */
export interface NativeSpec {
  map: Partial<Record<BoneName, string>>;
  /** the skeleton's top joint (mounted on the body's mesh), the hips, the head */
  root: string;
  hips: string;
  head: string;
  /** what stands on the ground; lying down, what else can be lowest */
  feet: string[];
  ground: string[];
  /** the file's clip for each part (a missing one: the game's pose instead) */
  clips: Partial<Record<"Idle" | "Walking" | "Running" | "Run_03" | "Dead" | "Arise", string>>;
  /** false: its own texture as painted (no skin tones, no colourway dye: a bought character, CHARS) */
  paint?: boolean | "female";
  /** its eyes (eyes.ts): where they are in the bind pose; none: as painted */
  eyes?: import("./eyes").EyeSpec;
}
const mx = (n: string[]) => n.map((x) => `mixamorig${x}`);
export const WARRIOR_SPEC: NativeSpec = {
  map: NATIVE_BONE_MAP,
  root: "mixamorigHips",
  hips: "mixamorigHips",
  head: "mixamorigHead",
  feet: mx(["LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase", "LeftToe_End", "RightToe_End"]),
  ground: mx(["Hips", "Head", "LeftHand", "RightHand", "LeftForeArm", "RightForeArm", "Spine2"]),
  clips: { Idle: "Idle", Walking: "Walking", Running: "Running", Run_03: "Run_03", Dead: "Dead", Arise: "Arise" },
  // (his own painted eyes, found on his face: the scan's face sits a little off centre)
  eyes: { l: [0.021, 1.5748, 0.0985], r: [-0.0335, 1.5772, 0.0962], radius: 0.011, lidsOnly: true, lidWide: 1.25, upper: 0.5, lower: 0.6 },
};
/** 9 Dec 2026: the female warrior (op/female_warrior.glb): Mixamo names, two fingers a hand (middle, thumb), her one
 *  clip "Running" for the run and the sprint; the rest of her poses are the game's (retargeted). */
export const FEMALE_SPEC: NativeSpec = {
  map: NATIVE_BONE_MAP,
  root: "mixamorigHips",
  hips: "mixamorigHips",
  head: "mixamorigHead",
  feet: mx(["LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"]),
  ground: mx(["Hips", "Head", "LeftHand", "RightHand", "LeftForeArm", "RightForeArm", "Spine2"]),
  clips: { Running: "Running", Run_03: "Running" },
  paint: "female",
  eyes: { l: [0.0435, 1.6075, 0.0835], r: [-0.0225, 1.6075, 0.0835], radius: 0.0118 },
};
export const MANNEQUIN_SPEC: NativeSpec = {
  map: UE_BONE_MAP,
  root: "root",
  hips: "pelvis",
  head: "head",
  feet: ["foot_l", "foot_r", "ball_l", "ball_r", "ball_leaf_l", "ball_leaf_r"],
  ground: ["pelvis", "head", "hand_l", "hand_r", "lowerarm_l", "lowerarm_r", "spine_03"],
  clips: { Idle: "Idle_A" },
};

/**
 * 8 Dec 2026: his headdress and his bald crown (_hat 1 and 2, tools/operator/african.ts). A level is split in two on
 * the same vertex buffers (only the index lists differ): with the headdress (the level itself, its crown left out),
 * and bare (no headdress, the crown in), for a body that doesn't wear it (WarriorNativeRig.setHat). A file without
 * them: the level itself, twice.
 */
function splitHat(g: BufferGeometry): BufferGeometry {
  const hat = g.getAttribute("_hat");
  const ix = g.index;
  if (!hat || !ix) return g;
  const a = ix.array;
  const kind = (t: number) => Math.round(Math.min(hat.getX(a[t]), hat.getX(a[t + 1]), hat.getX(a[t + 2])));
  const worn: number[] = [];
  const bare: number[] = [];
  for (let t = 0; t < a.length; t += 3) {
    const k = kind(t);
    if (k !== 2) worn.push(a[t], a[t + 1], a[t + 2]);
    if (k !== 1) bare.push(a[t], a[t + 1], a[t + 2]);
  }
  const typed = (v: number[]) => (a instanceof Uint32Array ? Uint32Array.from(v) : Uint16Array.from(v));
  g.setIndex(new BufferAttribute(typed(worn), 1));
  const out = new BufferGeometry();
  for (const [name, at] of Object.entries(g.attributes)) out.setAttribute(name, at);
  out.setIndex(new BufferAttribute(typed(bare), 1));
  out.boundingSphere = g.boundingSphere;
  out.boundingBox = g.boundingBox;
  return out;
}

function buildNativeTemplate(scene: Group, animations: AnimationClip[], spec: NativeSpec): NativeOpTemplate {
  const meshes: SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
  });
  const tri = (g: BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  meshes.sort((a, b) => tri(b.geometry) - tri(a.geometry));
  const sm = meshes[0];
  if (!sm) throw new Error("a native body's file has no SkinnedMesh");
  const sk = sm.skeleton;
  const triangles = tri(sm.geometry);
  // (the lighter levels, lightest first, then his own; a file without them uses his own at every level)
  const levels = [...meshes.slice(1).reverse().map((m) => m.geometry), sm.geometry];
  while (levels.length < 4) levels.unshift(levels[0]);
  const split = new Map<BufferGeometry, BufferGeometry>();
  const bare = levels.map((g) => split.get(g) ?? split.set(g, splitHat(g)).get(g)!);
  const trisAt = levels.map(tri);
  const posByJoint = new Map<string, V3>();
  const m = new Matrix4();
  const v = new Vector3();
  sk.bones.forEach((b, i) => {
    m.copy(sk.boneInverses[i]).invert();
    v.setFromMatrixPosition(m);
    posByJoint.set(b.name, { x: v.x, y: v.y, z: v.z });
  });
  const rest = {} as Record<BoneName, V3>;
  for (const b of BONES) {
    const jn = spec.map[b];
    const p = jn ? posByJoint.get(jn) : undefined;
    rest[b] = p ? { ...p } : { x: 0, y: 0, z: 0 };
  }
  for (const fb of ["jaw", "eyeL", "eyeR", "lidL", "lidR"] as const) rest[fb] = { ...rest.head };
  // (a game bone the rig has no joint for, a finger she lacks: at its parent's joint, never at the origin)
  for (const b of BONES) {
    const p = PARENT[b];
    if (p && !(spec.map[b] && posByJoint.has(spec.map[b]!))) rest[b] = { ...rest[p] };
  }
  // (by the part each plays: Idle, Walking, Running, Run_03, Dead, Arise)
  const clips: Record<string, AnimationClip> = {};
  for (const [part, name] of Object.entries(spec.clips)) {
    const a = animations.find((x) => x.name === name);
    // (one clip in two parts, her run as the sprint too: its own copy, so each part has its own action)
    if (a) clips[part] = Object.values(clips).includes(a) ? a.clone() : a;
  }
  // A clip's speed: in place, the planted foot slides back a step per half cycle (two steps a cycle).
  const speedOf: Record<string, number> = { Idle: 0, Walking: 1.4, Running: 4.2, Run_03: 6.5 };
  const probe = SkeletonUtils.clone(scene) as Group;
  const mixer = new AnimationMixer(probe);
  const foot = probe.getObjectByName(spec.feet[0]);
  const hips = probe.getObjectByName(spec.hips);
  for (const n of ["Walking", "Running", "Run_03"]) {
    const c = clips[n];
    if (!c || !foot || !hips) continue;
    mixer.stopAllAction();
    const act = mixer.clipAction(c);
    act.play();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k <= 40; k++) {
      mixer.setTime((c.duration * k) / 40);
      probe.updateMatrixWorld(true);
      const z = foot.getWorldPosition(v).z - hips.getWorldPosition(new Vector3()).z;
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    act.stop();
    if (hi - lo > 0.1) speedOf[n] = (2 * (hi - lo)) / c.duration;
  }
  mixer.uncacheRoot(probe);
  // (Played faster than about 1.45× a stride looks frantic: the run and the sprint never count as slower than this.)
  speedOf.Running = Math.max(speedOf.Running, 4.2);
  speedOf.Run_03 = Math.max(speedOf.Run_03, 6.2);
  const yawOf: Record<string, number> = {};
  for (const [n, c] of Object.entries(clips)) {
    const tr = c.tracks.find((t) => t.name === `${spec.hips}.quaternion`);
    let sum = 0;
    let k = 0;
    if (tr) for (let i = 0; i < tr.values.length; i += 4, k++) sum += 2 * Math.atan2(tr.values[i + 1], tr.values[i + 3]);
    yawOf[n] = k ? sum / k : 0;
  }
  return { spec, scene, clips, triangles, levels, bare, trisAt, rest, speedOf, yawOf, clone: () => SkeletonUtils.clone(scene) as Group };
}

/**
 * 8 Dec 2026: the characters bought in the store (shop/kit.ts slot "char"; tools/operator/chars.ts), worn in the
 * African Warrior's place on their own Mixamo rigs and clips, painted as they come. Each file is fetched the first
 * time one is shown (0.7–1 MB).
 */
export const CHAR_SPEC: NativeSpec = {
  ...WARRIOR_SPEC,
  clips: { Idle: "Idle", Walking: "Walk", Running: "Run", Run_03: "Run" },
  paint: false,
};
const CHAR_URLS: Record<string, () => Promise<{ default: string }>> = {
  soldier: () => import("./op/char_soldier.glb?url"),
  viking: () => import("./op/char_viking.glb?url"),
};
const chars = new Map<string, NativeOpTemplate>();
const charLoading = new Map<string, Promise<NativeOpTemplate | null>>();
/** Is this kit id a character with a file (CHARS)? */
export function isChar(id: string): boolean {
  return id in CHAR_URLS;
}
export function loadChar(id: string): Promise<NativeOpTemplate | null> {
  let p = charLoading.get(id);
  if (!p) {
    const url = CHAR_URLS[id];
    p = url
      ? Promise.all([import("three/examples/jsm/libs/meshopt_decoder.module.js"), url()])
          .then(([{ MeshoptDecoder }, u]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(u.default))
          .then((gltf) => {
            const t = buildNativeTemplate(gltf.scene, gltf.animations, CHAR_SPEC);
            chars.set(id, t);
            return t;
          })
          .catch((e) => {
            console.warn("character", id, e);
            charLoading.delete(id);
            return null;
          })
      : Promise.resolve(null);
    charLoading.set(id, p);
  }
  return p;
}
export function charTemplate(id: string): NativeOpTemplate | null {
  return chars.get(id) ?? null;
}

let mannequin: NativeOpTemplate | null = null;
let mannLoading: Promise<NativeOpTemplate | null> | null = null;
/** The owner's mannequin (other players in the lobby rooms), fetched the first time one is shown (0.4 MB). */
export function loadMannequin(): Promise<NativeOpTemplate | null> {
  mannLoading ??= Promise.all([import("three/examples/jsm/libs/meshopt_decoder.module.js"), import("./op/mannequin.glb?url")])
    .then(([{ MeshoptDecoder }, url]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url.default))
    .then((gltf) => (mannequin = buildNativeTemplate(gltf.scene, gltf.animations, MANNEQUIN_SPEC)))
    .catch((e) => {
      console.warn("mannequin", e);
      return null;
    });
  return mannLoading;
}
export function mannequinTemplate(): NativeOpTemplate | null {
  return mannequin;
}

let loading: Promise<void> | null = null;
/** The operators' files and the clips. Safe to call more than once. */
export function loadOperators(): Promise<void> {
  loading ??= Promise.all([
    import("three/examples/jsm/libs/meshopt_decoder.module.js").then(({ MeshoptDecoder }) =>
      Promise.all([
        new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(urlWarrior).then((gltf) => {
          nativeOp = buildNativeTemplate(gltf.scene, gltf.animations, WARRIOR_SPEC);
        }),
        new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(urlFemale).then((gltf) => {
          femaleOp = buildNativeTemplate(gltf.scene, gltf.animations, FEMALE_SPEC);
        }),
      ]),
    ),
    fetchBin(urlClips).then(({ head, buf, at }) => {
      KEEP = head.keep;
      KEEP.forEach((b, j) => (SLOT[b] = j));
      let o = at;
      for (const c of head.clips as Omit<MocapClip, "q" | "hips">[]) {
        const q = new Uint32Array(buf, o, c.n * KEEP.length);
        o += pad4(q.byteLength);
        const hips = new Int16Array(buf, o, c.n * 3);
        o += pad4(hips.byteLength);
        CLIPS[c.name] = { ...c, q, hips };
      }
    }),
  ]).then(() => {
    ready = true;
    for (const fn of readyFns) fn();
    // v6 max (3.9): the dances, after (137 KB nobody needs before the first emote).
    void loadDances();
  });
  return loading;
}

let dancing: Promise<void> | null = null;
/** v6 max (3.9): the motion-captured dances (tools/anim/dances.mjs), into CLIPS beside the others. */
export function loadDances(): Promise<void> {
  dancing ??= fetchBin(urlDances)
    .then(({ head, buf, at }) => {
      // The same bones in the same order as the clips (both bakes keep every bone but the root and the face).
      if (head.keep.length !== KEEP.length) return;
      let o = at;
      for (const c of head.clips as Omit<MocapClip, "q" | "hips">[]) {
        const q = new Uint32Array(buf, o, c.n * KEEP.length);
        o += pad4(q.byteLength);
        const hips = new Int16Array(buf, o, c.n * 3);
        o += pad4(hips.byteLength);
        CLIPS[c.name] = { ...c, q, hips };
      }
    })
    .catch(() => {
      dancing = null;
    });
  return dancing;
}

const readyFns: (() => void)[] = [];
/** Called once when the bodies and clips have arrived. */
export function onOperatorsReady(fn: () => void): void {
  if (ready) fn();
  else readyFns.push(fn);
}

export function operatorsReady(): boolean {
  return ready;
}

/** The old ÀṢẸ's dynamics (gone with her, 9 Dec 2026): no body has any now. */
export function operatorDyn(_body: Body): OpDyn | null {
  return null;
}

export function nativeOpTemplate(): NativeOpTemplate | null {
  return nativeOp;
}

/** The female warrior's template (body "f"), once loaded. */
export function femaleOpTemplate(): NativeOpTemplate | null {
  return femaleOp;
}

/** A body's own template: "f" the female warrior, else the African Warrior. */
function templateOf(body: Body): NativeOpTemplate | null {
  return body === "f" ? femaleOp : nativeOp;
}

/** Does this body use its own native GLTF skeleton and animations instead of the game's BONES? */
export function operatorNative(body: Body): boolean {
  return !!templateOf(body);
}

/**
 * Where the kit's items were fitted (tools/operator/kit.ts: on the old ÀṢẸ, 1 Dec 2026): her head and chest joints and
 * the depth of her back at the chest (m), kept as numbers when her body was deleted (9 Dec 2026).
 */
const KIT_REF: Partial<Record<BoneName, V3>> = { head: { x: -0.00386, y: 1.49116, z: 0.03348 }, chest: { x: -0.00386, y: 1.14772, z: 0.04207 } };
const KIT_REF_BACK = -0.08383;

const shifts = new Map<string, [number, number, number]>();
/**
 * The kit's items are fitted to the old warrior (tools/operator/kit.ts): on a body, how far to move one that rides
 * `bone` (the head or the chest) so it sits on that body's surface as it sat on hers: the bone's rest height, and for
 * the chest the back's depth.
 */
export function kitShift(body: Body, bone: BoneName): [number, number, number] {
  const key = `${body}|${bone}`;
  let s = shifts.get(key);
  if (s) return s;
  const t = templateOf(body);
  const ref = KIT_REF[bone];
  if (!t || !ref) {
    s = [0, 0, 0];
  } else {
    const rest = t.rest;
    let backZ = rest[bone].z;
    if (bone === "chest") {
      let sm: SkinnedMesh | null = null;
      t.scene.traverse((o) => {
        if (!sm && (o as SkinnedMesh).isSkinnedMesh) sm = o as SkinnedMesh;
      });
      const pos = sm ? (sm as SkinnedMesh).geometry.attributes.position : null;
      if (pos) {
        const y = rest[bone].y;
        let z = Infinity;
        for (let k = 0; k < pos.count; k++) if (Math.abs(pos.getX(k)) < 0.06 && Math.abs(pos.getY(k) - y) < 0.06) z = Math.min(z, pos.getZ(k));
        if (z !== Infinity) backZ = z;
      }
    }
    s = [rest[bone].x - ref.x, rest[bone].y - ref.y, bone === "chest" ? backZ - KIT_REF_BACK : rest[bone].z - ref.z];
  }
  shifts.set(key, s);
  return s;
}

/** Is this body textured (a native operator) rather than painted by part? Every operator is now. */
export function operatorTextured(_body: Body): boolean {
  return true;
}

// ── Clips ───────────────────────────────────────────────────────────────────

const _a = new Quaternion();
const _b = new Quaternion();

function unpack(v: number, out: Quaternion): Quaternion {
  const big = v & 3;
  const c = [0, 0, 0, 0];
  let sh = 2;
  let s = 0;
  for (let k = 0; k < 4; k++) {
    if (k === big) continue;
    const u = (((v >>> sh) & 1023) / 1023 - 0.5) * 2 * Math.SQRT1_2;
    c[k] = u;
    s += u * u;
    sh += 10;
  }
  c[big] = Math.sqrt(Math.max(0, 1 - s));
  return out.set(c[0], c[1], c[2], c[3]);
}

/**
 * Sample a clip at `time` (looping clips wrap; others hold their ends) into
 * per-bone quaternions (`q`: BONES.length × 4) and the hips' offset, added in by
 * weight `w` (blend several clips by calling with weights summing to 1, then
 * normalise: mocapNormalise). Only bones in `mask` (or all when null).
 */
export function sampleClip(c: MocapClip, time: number, w: number, q: Float32Array, hips: Vector3 | null, mask: Uint8Array | null = null): void {
  if (w <= 0) return;
  let f = time * c.fps;
  if (c.loop) {
    const n = c.n - 1;
    f = ((f % n) + n) % n;
  } else f = Math.max(0, Math.min(c.n - 1, f));
  const f0 = Math.floor(f);
  const f1 = Math.min(c.n - 1, f0 + 1);
  const u = f - f0;
  const K = KEEP.length;
  for (let j = 0; j < K; j++) {
    const bi = KEEP[j];
    if (mask && !mask[bi]) continue;
    unpack(c.q[f0 * K + j], _a);
    unpack(c.q[f1 * K + j], _b);
    _a.slerp(_b, u);
    const o = bi * 4;
    // Keep every addition in one hemisphere so the blend doesn't cancel out.
    const d = q[o] * _a.x + q[o + 1] * _a.y + q[o + 2] * _a.z + q[o + 3] * _a.w;
    const s = d < 0 ? -w : w;
    q[o] += _a.x * s;
    q[o + 1] += _a.y * s;
    q[o + 2] += _a.z * s;
    q[o + 3] += _a.w * s;
  }
  if (hips) {
    const h0 = f0 * 3;
    const h1 = f1 * 3;
    hips.x += ((c.hips[h0] + (c.hips[h1] - c.hips[h0]) * u) / 10000) * w;
    hips.y += ((c.hips[h0 + 1] + (c.hips[h1 + 1] - c.hips[h0 + 1]) * u) / 10000) * w;
    hips.z += ((c.hips[h0 + 2] + (c.hips[h1 + 2] - c.hips[h0 + 2]) * u) / 10000) * w;
  }
}

/** Does this game bone come from the clips? */
export function carried(bi: number): boolean {
  return SLOT[bi] >= 0;
}
