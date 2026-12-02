// Mocap poses (v4 rework R3): the CC0 Universal Animation Library's clips
// (op.ts) as the body's base, in place of the procedural gait, for operators
// and zombies. The layers over it (emotes, lobby poses, melee actions, hits,
// the gun hold's IK, the face) stay as animator.ts has them.
//
//   locomotion  idle → walk → jog → sprint by speed, each loop at the phase its
//               left heel lands, so blends never cross feet; the legs' swing
//               stretched a little at the game's run and sprint speeds (the
//               clips are a jog and a short sprint) so the feet slide less
//   crouch      crouch idle / crouch walk, blended by stance
//   air         the jump loop in the air; the landing's settle after
//   slide       the slide loop; in a car: the driving loop
//   undead      the zombie idle and walk (a lunge walks it faster)
//   weapon      the upper body: a pistol's low ready (idle) or its aim (up,
//               level or down by the aim's pitch), the shot's kick, the
//               reload; a long gun takes the same torso and hold.ts puts the
//               arms on it; a torch: the torch idle
//   strafe      aiming while moving, the hips turn toward the way you go
//               (backwards plays the walk in reverse) and the chest turns back

import { Euler, Quaternion, Vector3 } from "three";

import type { AnimState, Pose } from "./animator";
import { CLIPS, carried, operatorsReady, sampleClip, type MocapClip } from "./op";
import { BONES, BONE_INDEX, type BoneName } from "./skeleton";
import { EMOTE_SECONDS, MOCAP_DANCES, type EmoteId } from "../../social/emotes";

/**
 * 2 Dec 2026 (the owner: the Black Spider "must use the new skeleton design and bone and all these poses"): a body's
 * own clips, baked from its own file under "<name>@<set>" (tools/anim/operator.mjs: his walk and his walk backwards,
 * set "m"); the body plays those in place of the shared ones wherever it has them. Set per body by index.ts.
 */
const SETS = new WeakMap<AnimState, string>();
export function setClipSet(a: AnimState, set: string | null): void {
  if (set) SETS.set(a, set);
  else SETS.delete(a);
}
/** The body being posed now: its clip set, and whether it walks backwards (its own walk back, where it has one). */
let cur: string | undefined;
let curBack = false;
function begin(a: AnimState): void {
  cur = SETS.get(a);
  curBack = Math.abs(a.moveYaw) > 1.95;
}
/** Its own walk backwards plays forwards (the shared walk plays reversed). */
const ownBack = (name: string) => !!cur && curBack && name === "walk" && !!CLIPS[`back@${cur}`];
function clipOf(name: string): MocapClip | undefined {
  if (!cur) return CLIPS[name];
  return CLIPS[`${ownBack(name) ? "back" : name}@${cur}`] ?? CLIPS[name];
}

const NB = BONES.length;
const QB = new Float32Array(NB * 4);
const QU = new Float32Array(NB * 4);
const QX = new Float32Array(NB * 4);
const HB = new Vector3();
const HU = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _y = new Quaternion();
const _e = new Euler(0, 0, 0, "ZYX");
const UP = new Vector3(0, 1, 0);
const QR = new Float32Array(NB * 4);
const HIPS_ONLY = new Uint8Array(NB);
HIPS_ONLY[BONE_INDEX.hips] = 1;
const _fwd = new Vector3();

/**
 * v9: a whole-body clip facing where the body stands: the turn its hips have made since its first frame (the sword
 * combo swings round) taken off, so the lobby's idles and the MVP's moves play facing the camera.
 */
function faceFront(c: MocapClip, q: Float32Array): void {
  QR.fill(0);
  sampleClip(c, 0, 1, QR, null, HIPS_ONLY);
  const o = BONE_INDEX.hips * 4;
  _q.set(QR[o], QR[o + 1], QR[o + 2], QR[o + 3]).normalize().invert();
  _q2.set(q[o], q[o + 1], q[o + 2], q[o + 3]).normalize();
  _q.premultiply(_q2);
  _fwd.set(0, 0, 1).applyQuaternion(_q);
  _y.setFromAxisAngle(UP, -Math.atan2(_fwd.x, _fwd.z));
  _q2.premultiply(_y);
  q[o] = _q2.x;
  q[o + 1] = _q2.y;
  q[o + 2] = _q2.z;
  q[o + 3] = _q2.w;
}

/** Each bone's other side (L ↔ R), for a mirrored clip. */
const MIRROR = BONES.map((b, i) => {
  const m = /^(.*)([LR])$/.exec(b);
  if (!m) return i;
  const other = BONE_INDEX[`${m[1]}${m[2] === "L" ? "R" : "L"}` as BoneName];
  return other ?? i;
});

const UPPER_NAMES: BoneName[] = [
  "spine", "chest", "neck", "head", "clavL", "clavR", "upperArmL", "upperArmR", "foreArmL", "foreArmR", "handL", "handR",
  "thumb1L", "thumb2L", "thumb3L", "index1L", "index2L", "index3L", "middle1L", "middle2L", "middle3L", "ring1L", "ring2L", "ring3L", "pinky1L", "pinky2L", "pinky3L",
  "thumb1R", "thumb2R", "thumb3R", "index1R", "index2R", "index3R", "middle1R", "middle2R", "middle3R", "ring1R", "ring2R", "ring3R", "pinky1R", "pinky2R", "pinky3R",
];
const UPPER = new Uint8Array(NB);
for (const b of UPPER_NAMES) UPPER[BONE_INDEX[b]] = 1;
const LEGS = ["thighL", "thighR", "shinL", "shinR", "footL", "footR", "toeL", "toeR"].map((b) => BONE_INDEX[b as BoneName]);

/** Speeds (m/s) each loop stands for, and how far its playback may speed up. */
const KNOTS: [clip: string, speed: number][] = [
  ["idle", 0],
  ["walk", 1.8],
  ["jog", 5.2],
  ["sprint", 8.4],
];
const CROUCH_KNOTS: [string, number][] = [
  ["crouch", 0],
  ["crouchWalk", 1.5],
];
const ZOMBIE_KNOTS: [string, number][] = [
  ["zIdle", 0],
  ["zWalk", 1.2],
];
// v7 (the owner: the run's stride "too long", the knee "too low to the ground", the screen shaking): the clips may
// play faster (v6: 1.55×) so the game's run and sprint come from quicker steps, not longer ones, and the legs'
// swing stretches at most 10% (v6: 35%). A long stretched stride spread the feet and dropped the body (the ground
// solver puts the lowest foot on the ground) and bobbed it with every step.
const MAX_RATE = 1.9;
const MAX_STRETCH = 1.1;

/** Weights of the knots for a speed (piecewise linear). */
function knotWeights(knots: [string, number][], speed: number, out: number[]): void {
  out.fill(0);
  if (speed <= knots[0][1]) {
    out[0] = 1;
    return;
  }
  for (let k = 1; k < knots.length; k++) {
    if (speed <= knots[k][1]) {
      const u = (speed - knots[k - 1][1]) / (knots[k][1] - knots[k - 1][1]);
      out[k - 1] = 1 - u;
      out[k] = u;
      return;
    }
  }
  out[knots.length - 1] = 1;
}

/** A loop's own speed (m/s) when played at 1×. */
const clipSpeed = (c: MocapClip) => (c.stride > 0.05 ? c.stride / c.dur : 0);

const _w = [0, 0, 0, 0];

/** How many loops a second at this speed, and how much to stretch the legs' swing. */
function rateFor(knots: [string, number][], speed: number): { rate: number; stretch: number } {
  knotWeights(knots, speed, _w);
  let rate = 0;
  let stretch = 0;
  let moving = 0;
  for (let k = 0; k < knots.length; k++) {
    const c = clipOf(knots[k][0]);
    if (!c || _w[k] <= 0) continue;
    const cs = clipSpeed(c);
    if (cs <= 0) continue;
    const want = Math.max(speed, 0.4) / cs;
    const r = Math.min(MAX_RATE, Math.max(0.75, want));
    rate += (_w[k] * r) / c.dur;
    // What the playback rate can't cover, the stride takes (up to MAX_STRETCH).
    stretch += _w[k] * Math.min(MAX_STRETCH, Math.max(1, want / r));
    moving += _w[k];
  }
  return { rate, stretch: moving > 0 ? stretch / moving : 1 };
}

/** Advance the mocap clocks (animator.ts stepGait calls this for mocap bodies). */
export function stepMocap(a: AnimState, speed: number, dt: number): void {
  begin(a);
  const knots = a.undead ? ZOMBIE_KNOTS : a.stance > 0.5 ? CROUCH_KNOTS : KNOTS;
  const { rate } = rateFor(knots, speed);
  a.mSpeed += (speed - a.mSpeed) * (1 - Math.exp(-dt * 10));
  // v7: walking backwards plays the walk in reverse whether aiming or not (the backpedal faces the camera).
  const back = Math.abs(a.moveYaw) > 1.95;
  a.mPhase += rate * dt * (back ? -1 : 1);
  a.mPhase -= Math.floor(a.mPhase);
  // Air and landing.
  if (a.air > 0.5 && !a.mAir) {
    a.mAir = true;
    a.mAirT = 0;
  } else if (a.air < 0.3 && a.mAir) {
    a.mAir = false;
    a.mLandT = 0;
  }
  a.mAirT += dt;
  a.mLandT += dt;
  stepWeight(a, speed, dt);
  a.aimW += (a.aimWant - a.aimW) * (1 - Math.exp(-dt * 14));
  a.shotT += dt;
  if (a.reloadT >= 0) {
    a.reloadT += dt;
    if (a.reloadT > a.reloadLen) a.reloadT = -1;
  }
}

/**
 * v8 (B10): the run's weight (the owner: "the weight and feel of COD Mobile"). The pace's change leans the body:
 * into a start, back against a hard stop, and a spring under it lets the stop's lean swing on through forward
 * and settle (the plant); a curve banks it into the turn. Worked out here, put on the pose in weightPose.
 */
function stepWeight(a: AnimState, speed: number, dt: number): void {
  if (dt <= 0) return;
  const acc = Math.max(-30, Math.min(30, (speed - a.wPrev) / dt));
  a.wPrev = speed;
  a.wAcc += (acc - a.wAcc) * (1 - Math.exp(-dt * 10));
  let dy = a.travel - a.wTravel;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  a.wTravel = a.travel;
  // (Not while getting up to speed: the first steps' direction settling is not a curve.)
  const turn = speed > 2.5 ? Math.max(-5, Math.min(5, dy / dt)) * Math.min(1, (speed - 2.5) / 2) : 0;
  a.wBank += (Math.max(-0.17, Math.min(0.17, -turn * speed * 0.011)) - a.wBank) * (1 - Math.exp(-dt * 7));
  // Under-damped (ζ ≈ 0.3): a stop's lean back swings once on through forward (the plant) and settles.
  const want = Math.max(-0.15, Math.min(0.13, a.wAcc * 0.018));
  const h = Math.min(dt, 1 / 30);
  for (let t = 0; t < dt - 1e-6; t += h) {
    const s = Math.min(h, dt - t);
    a.wLeanV += ((want - a.wLean) * 110 - a.wLeanV * 6.3) * s;
    a.wLean += a.wLeanV * s;
  }
  a.wLean = Math.max(-0.22, Math.min(0.2, a.wLean));
}

/**
 * v8 (B10): the weight on the pose: the momentum lean and the bank (the head kept level and looking ahead), and
 * each footfall taken in: the hips sink and the chest gives a little as the heel lands, and drive up off it.
 * Less of it aiming (the gun stays steady) and none in the air, sliding, seated or undead.
 */
function weightPose(a: AnimState, out: Pose, speed: number, air: number, crouch: number): void {
  if (a.undead) return;
  const k = (1 - air) * (1 - a.slide) * (1 - a.sit) * (1 - 0.6 * a.aimW);
  if (k < 0.01) return;
  const R = out.rot;
  const B = BONE_INDEX;
  // (In the clips' angles a forward pitch is negative; a positive roll tips the body to its right.)
  const lean = a.wLean * k;
  R[B.spine * 3] -= lean * 0.55;
  R[B.chest * 3] -= lean * 0.45;
  R[B.neck * 3] += lean * 0.4;
  R[B.head * 3] += lean * 0.45;
  const bank = a.wBank * k * (1 - crouch * 0.5);
  R[B.spine * 3 + 2] += bank * 0.6;
  R[B.chest * 3 + 2] += bank * 0.4;
  R[B.neck * 3 + 2] -= bank * 0.45;
  R[B.head * 3 + 2] -= bank * 0.5;
  // Each heel strike (the loops land the left heel at 0 and the right at ½): a quick give, a slower drive up.
  const run = Math.max(0, Math.min(1, (speed - 2.2) / 3.5)) * k * (1 - crouch);
  if (run > 0.01) {
    const u = a.mPhase * 2 - Math.floor(a.mPhase * 2);
    const give = u < 0.1 ? u / 0.1 : Math.exp(-(u - 0.1) * 6.5);
    out.hipsY -= give * 0.018 * run;
    R[B.spine * 3] -= give * 0.035 * run;
    R[B.chest * 3] -= give * 0.02 * run;
    R[B.head * 3] += give * 0.04 * run;
  }
}

function loop(name: string, phase: number, w: number, q: Float32Array, h: Vector3 | null, mask: Uint8Array | null = null): void {
  const c = clipOf(name);
  if (!c || w <= 0) return;
  const p = c.phase0 + (ownBack(name) ? -phase : phase);
  sampleClip(c, (p - Math.floor(p)) * c.dur, w, q, h, mask);
}

function once(name: string, time: number, w: number, q: Float32Array, h: Vector3 | null, mask: Uint8Array | null = null): void {
  const c = clipOf(name);
  if (!c || w <= 0) return;
  sampleClip(c, time, w, q, h, mask);
}

/** Normalise every quaternion in q (after a weighted sum); identity where nothing was added. */
function normalise(q: Float32Array): void {
  for (let i = 0; i < NB; i++) {
    const o = i * 4;
    const l = Math.hypot(q[o], q[o + 1], q[o + 2], q[o + 3]);
    if (l < 1e-6) {
      q[o] = q[o + 1] = q[o + 2] = 0;
      q[o + 3] = 1;
    } else for (let k = 0; k < 4; k++) q[o + k] /= l;
  }
}

/** a ← nlerp(a, b, w) for the bones in mask. */
function mix(a: Float32Array, b: Float32Array, w: number, mask: Uint8Array | null): void {
  if (w <= 0) return;
  for (let i = 0; i < NB; i++) {
    if (mask && !mask[i]) continue;
    const o = i * 4;
    const d = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3];
    const s = d < 0 ? -1 : 1;
    for (let k = 0; k < 4; k++) a[o + k] += (b[o + k] * s - a[o + k]) * w;
    const l = Math.hypot(a[o], a[o + 1], a[o + 2], a[o + 3]) || 1;
    for (let k = 0; k < 4; k++) a[o + k] /= l;
  }
}

/** Stretch a bone's rotation away from rest by k (k > 1 swings a leg further). */
function stretchBone(q: Float32Array, i: number, k: number): void {
  const o = i * 4;
  _q.set(q[o], q[o + 1], q[o + 2], q[o + 3]);
  const w = Math.max(-1, Math.min(1, _q.w));
  const ang = 2 * Math.acos(Math.abs(w));
  if (ang < 1e-4) return;
  const s = Math.sin(ang / 2) || 1;
  const sg = w < 0 ? -1 : 1;
  const ax = (_q.x * sg) / s;
  const ay = (_q.y * sg) / s;
  const az = (_q.z * sg) / s;
  const na = ang * k;
  const ns = Math.sin(na / 2);
  q[o] = ax * ns;
  q[o + 1] = ay * ns;
  q[o + 2] = az * ns;
  q[o + 3] = Math.cos(na / 2);
}

/** Turn a bone about the vertical (its parent's frame) by yaw. */
function yawBone(q: Float32Array, i: number, yaw: number): void {
  const o = i * 4;
  _y.setFromAxisAngle(UP, yaw);
  _q.set(q[o], q[o + 1], q[o + 2], q[o + 3]);
  _q2.multiplyQuaternions(_y, _q);
  q[o] = _q2.x;
  q[o + 1] = _q2.y;
  q[o + 2] = _q2.z;
  q[o + 3] = _q2.w;
}

const _kw = [0, 0, 0, 0];

/**
 * The body's base pose from the clips, into `out` (Euler, as the rest of the
 * animator works). Returns false when it can't (no clips yet, or lying prone:
 * the procedural crawl does that).
 */
/**
 * v5: dying (the owner: "the COD-style dying pose"). The mocap death clip, not a
 * tumble: the hit from the last pose, the knees go, down, and limp. Half the
 * bodies mirrored and each at its own pace, so a street of them isn't one fall.
 * False if the clip isn't here (a scan without clips falls the old way).
 */
export function deathPose(a: AnimState, out: Pose): boolean {
  const c = CLIPS.death;
  if (!operatorsReady() || !c) return false;
  const pace = 0.92 + ((a.seed * 7.3) % 1) * 0.2;
  QB.fill(0);
  HB.set(0, 0, 0);
  sampleClip(c, a.dead * pace, 1, QB, HB);
  normalise(QB);
  const flip = ((a.seed * 13.7) % 2) < 1;
  for (let i = 1; i < NB; i++) {
    if (!carried(i)) continue;
    const from = (flip ? MIRROR[i] : i) * 4;
    _q.set(QB[from], QB[from + 1], QB[from + 2], QB[from + 3]);
    _e.setFromQuaternion(_q, "ZYX");
    out.rot[i * 3] = _e.x;
    out.rot[i * 3 + 1] = flip ? -_e.y : _e.y;
    out.rot[i * 3 + 2] = flip ? -_e.z : _e.z;
  }
  out.hipsX = flip ? -HB.x : HB.x;
  out.hipsY = HB.y;
  out.hipsZ = HB.z;
  out.fingers = true;
  return true;
}

const HX = new Vector3();

/** v6 max (3.9): how long an emote lasts: a dance a few times round (or once, a one-off), the rest EMOTE_SECONDS. */
export function emoteLength(id: EmoteId | null): number {
  const name = id ? MOCAP_DANCES[id] : undefined;
  const c = name ? CLIPS[name] : undefined;
  if (!c) return EMOTE_SECONDS;
  return c.loop ? c.dur * Math.max(1, Math.round(6.5 / c.dur)) : c.dur;
}

/** v6 max (3.9): this emote is a mocap dance whose clip has arrived. */
export function danceReady(id: EmoteId | null): boolean {
  const name = id ? MOCAP_DANCES[id] : undefined;
  return !!name && !!CLIPS[name] && operatorsReady();
}

/** v9: how much of its whole-body clip the body takes now: in over 0.35 s, out over the last 0.45 s (0: none). */
export function clipWeight(a: AnimState): number {
  if (!a.clip || !CLIPS[a.clip] || !operatorsReady() || a.sit > 0.1 || a.slide > 0.1 || a.dead >= 0) return 0;
  const t = a.clipT;
  return Math.max(0, Math.min(1, t / 0.35, (a.clipLen - t) / 0.45));
}

/** v6 max (3.9): how much of a dance's clip the body takes now (0 when there's none to play). */
export function danceWeight(a: AnimState, speed: number, air = 0, crouch = 0): number {
  const name = a.emote ? MOCAP_DANCES[a.emote] : undefined;
  if (!name || !CLIPS[name] || a.sit > 0.1 || a.slide > 0.1) return 0;
  const len = emoteLength(a.emote);
  const t = a.emoteT;
  const ramp = Math.max(0, Math.min(1, t / 0.3, (len - t) / 0.45));
  return ramp * (1 - Math.min(1, speed / 1.2)) * (1 - air) * (1 - crouch);
}

export function mocapPose(a: AnimState, out: Pose): boolean {
  if (!operatorsReady() || a.stance > 1.05) return false;
  begin(a);
  QB.fill(0);
  HB.set(0, 0, 0);
  const speed = a.mSpeed;
  const ph = a.mPhase;
  const crouch = Math.min(1, a.stance);
  const stand = 1 - crouch;
  // Feet: standing set and crouching set by stance.
  const sets: [[string, number][], number][] = a.undead ? [[ZOMBIE_KNOTS, 1]] : [[KNOTS, stand], [CROUCH_KNOTS, crouch]];
  let stretch = 1;
  for (const [knots, sw] of sets) {
    if (sw <= 0) continue;
    knotWeights(knots, speed, _kw);
    for (let k = 0; k < knots.length; k++) loop(knots[k][0], ph, _kw[k] * sw, QB, HB);
    stretch += (rateFor(knots, speed).stretch - 1) * sw;
  }
  normalise(QB);
  if (stretch > 1.001) for (const i of LEGS) stretchBone(QB, i, i === LEGS[4] || i === LEGS[5] ? 1 + (stretch - 1) * 0.5 : stretch);
  // v7 (the owner: "her knee is too low to the ground ... take it up a little when she runs"): the jog and sprint
  // clips run crouched, the head a quarter of a metre under a walker's. Running, the legs bend less (knees 30%,
  // hips 12%, ankles 20%), so she runs tall, as a real runner does, and the body bobs less with each step.
  const tall = a.undead ? 0 : stand * Math.max(0, Math.min(1, (speed - 2.2) / 2.8));
  if (tall > 0.01) {
    stretchBone(QB, LEGS[0], 1 - 0.12 * tall);
    stretchBone(QB, LEGS[1], 1 - 0.12 * tall);
    stretchBone(QB, LEGS[2], 1 - 0.3 * tall);
    stretchBone(QB, LEGS[3], 1 - 0.3 * tall);
    stretchBone(QB, LEGS[4], 1 - 0.2 * tall);
    stretchBone(QB, LEGS[5], 1 - 0.2 * tall);
  }

  // In the air, then the landing's settle (less of it on the move).
  const air = a.mAir ? Math.min(1, a.mAirT / 0.12) : 0;
  if (air > 0) {
    QX.fill(0);
    loop("jumpLoop", a.mAirT / (CLIPS.jumpLoop?.dur ?? 1), 1, QX, null);
    normalise(QX);
    mix(QB, QX, air, null);
  } else if (a.mLandT < 0.5 && !a.undead) {
    QX.fill(0);
    once("jumpLand", 0.08 + a.mLandT * 0.9, 1, QX, null);
    normalise(QX);
    mix(QB, QX, (1 - a.mLandT / 0.5) * (1 - Math.min(1, speed / 4) * 0.7), null);
  }
  if (a.slide > 0.01) {
    QX.fill(0);
    loop("slide", a.time * 0.4, 1, QX, null);
    normalise(QX);
    mix(QB, QX, a.slide, null);
  }
  if (a.sit > 0.01) {
    QX.fill(0);
    loop("drive", a.time / (CLIPS.drive?.dur ?? 1), 1, QX, null);
    normalise(QX);
    mix(QB, QX, a.sit, null);
  }

  // v6 max (3.9): a motion-captured dance over the whole body: standing (or nearly), on the ground, not in a car.
  // On the move it fades out (the legs run, the dance stops).
  const dw = danceWeight(a, speed, air, crouch);
  if (dw > 0) {
    const c = CLIPS[MOCAP_DANCES[a.emote!]!]!;
    QX.fill(0);
    HX.set(0, 0, 0);
    sampleClip(c, a.emoteT, 1, QX, HX);
    normalise(QX);
    mix(QB, QX, dw, null);
    HB.lerp(HX, dw);
  }
  // v9: a whole-body clip (the lobby's idles, the MVP's moves), standing still.
  const cw = clipWeight(a) * (1 - Math.min(1, speed / 1.2)) * (1 - air) * (1 - crouch);
  if (cw > 0) {
    const c = CLIPS[a.clip!]!;
    QX.fill(0);
    HX.set(0, 0, 0);
    sampleClip(c, a.clipT, 1, QX, HX);
    normalise(QX);
    faceFront(c, QX);
    mix(QB, QX, cw, null);
    // In place: the clip's own travel (a combo steps forward) left out; its rise and fall kept.
    HX.x = HB.x;
    HX.z = HB.z;
    HB.lerp(HX, cw);
  }

  // The upper body with a weapon (or a torch); a dance has the arms.
  if (a.weapon && a.sit < 0.5 && a.slide < 0.5 && dw < 0.99) {
    QU.fill(0);
    HU.set(0, 0, 0);
    const pitch = Math.max(-1, Math.min(1, a.aimPitch / 0.75));
    if (a.weapon === 3) loop("torch", a.time / (CLIPS.torch?.dur ?? 1), 1, QU, null, UPPER);
    else {
      loop("pistolIdle", a.time / (CLIPS.pistolIdle?.dur ?? 1), 1 - a.aimW, QU, null, UPPER);
      const up = Math.max(0, -pitch);
      const down = Math.max(0, pitch);
      once("pistolAim", 0, a.aimW * (1 - up - down), QU, null, UPPER);
      once("pistolAimUp", 0, a.aimW * up, QU, null, UPPER);
      once("pistolAimDown", 0, a.aimW * down, QU, null, UPPER);
    }
    normalise(QU);
    // The shot's kick: the pistol's shoot clip from just before its peak, fading.
    if (a.weapon !== 3 && a.shotT < 0.35) {
      QX.fill(0);
      once("pistolShoot", 0.04 + a.shotT * 0.8, 1, QX, null, UPPER);
      normalise(QX);
      mix(QU, QX, (1 - a.shotT / 0.35) * 0.85, UPPER);
    }
    if (a.reloadT >= 0) {
      QX.fill(0);
      const rc = CLIPS.pistolReload;
      once("pistolReload", rc ? (a.reloadT / a.reloadLen) * rc.dur : 0, 1, QX, null, UPPER);
      normalise(QX);
      const r = a.reloadT / a.reloadLen;
      mix(QU, QX, Math.min(1, r * 6, (1 - r) * 6), UPPER);
    }
    // At a sprint the arms run (hold.ts carries the gun across the chest); otherwise the weapon's torso.
    const runArms = a.aimW < 0.5 ? Math.max(0, Math.min(1, (speed - 6.5) / 1.5)) : 0;
    mix(QB, QU, (1 - runArms) * (1 - air * 0.5) * (1 - dw), UPPER);
  }

  // Strafing while aiming: the hips toward the way you go, the chest back to the aim. v8 (A14): the same for any
  // sideways move the body faces away from (the COD strafe: the torso and face stay forward), aiming or not.
  let rel = a.moveYaw;
  if (Math.abs(rel) > 1.95) rel = rel > 0 ? rel - Math.PI : rel + Math.PI;
  const sw = Math.max(a.aimW, Math.max(0, Math.min(1, (Math.abs(rel) - 0.35) / 0.35)));
  if (sw > 0.05 && speed > 0.4) {
    const yaw = Math.max(-1.1, Math.min(1.1, rel)) * sw * Math.min(1, speed / 1.2);
    yawBone(QB, BONE_INDEX.hips, yaw);
    yawBone(QB, BONE_INDEX.spine, -yaw * 0.45);
    yawBone(QB, BONE_INDEX.chest, -yaw * 0.55);
  }

  // Into the pose, as Euler angles.
  for (let i = 1; i < NB; i++) {
    if (!carried(i)) continue;
    const o = i * 4;
    _q.set(QB[o], QB[o + 1], QB[o + 2], QB[o + 3]);
    _e.setFromQuaternion(_q, "ZYX");
    out.rot[i * 3] = _e.x;
    out.rot[i * 3 + 1] = _e.y;
    out.rot[i * 3 + 2] = _e.z;
  }
  // v6 max (2.3): the tactical sprint, COD-style, over the sprint clip: the body pitched into it from the hips,
  // the head kept up and looking ahead, the arms driving harder (a bigger swing, elbows nearer 90°, flat
  // "blade" hands) and the knees coming up higher. Not while aiming, sliding or in the air.
  const tk = a.tac * (1 - a.aimW) * (1 - a.slide) * (1 - air);
  if (tk > 0.01) {
    const R = out.rot;
    const B = BONE_INDEX;
    // (In the clips' angles a forward pitch is negative.)
    R[B.spine * 3] -= 0.13 * tk;
    R[B.chest * 3] -= 0.09 * tk;
    R[B.neck * 3] += 0.09 * tk;
    R[B.head * 3] += 0.12 * tk;
    for (const s of ["L", "R"] as const) {
      const ua = B[`upperArm${s}` as BoneName] * 3;
      const fa = B[`foreArm${s}` as BoneName] * 3;
      const th = B[`thigh${s}` as BoneName] * 3;
      R[ua] *= 1 + 0.38 * tk;
      R[fa] += (Math.min(R[fa], -1.45) - R[fa]) * 0.6 * tk;
      R[th] *= 1 + 0.08 * tk;
    }
    out.curlL = out.curlR = 0.05 + (out.curlL - 0.05) * (1 - tk);
  }
  // The clips' hips height is the body's own; the ground solver keeps the feet down.
  out.hipsX = HB.x;
  out.hipsY = HB.y;
  out.hipsZ = HB.z;
  weightPose(a, out, speed, air, crouch);
  // Looking about (the head over the clip).
  out.rot[BONE_INDEX.head * 3] += a.lookPitch;
  out.rot[BONE_INDEX.head * 3 + 1] += a.lookYaw;
  out.fingers = true;
  return true;
}
