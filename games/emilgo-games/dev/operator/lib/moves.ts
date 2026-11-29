// Dev only: the archer's moves. Two sources, one rig:
//   1. the game's motion-captured clips (src/world/human/op/*.bin, read here, not changed): her core
//      bones were posed into the game's rest (no rest rotations), so a clip's local rotations drive
//      them as they are; the game's single spine/chest/neck bones are split over her two each.
//   2. warrior moves keyed here by hand: stances, Zulu indlamu stomps, war cries, lunges, leaps,
//      flips and cartwheels, salutes, kicks — joint angles in the game's convention
//      (about X: −swings a hanging limb forward / +bends the spine forward; about Z: + to her left).
// Then secondary motion: the dreadlock and skirt chains (and the breasts) lag and swing as springs.
import { Euler, Quaternion, Vector3, type Bone } from "three";
import urlClips from "../../../src/world/human/op/op-clips.bin?url";
import urlDances from "../../../src/world/human/op/op-dances.bin?url";
import { BONES } from "../../../src/world/human/skeleton";

export interface Clip { name: string; group: string; dur: number; loop: boolean; sample: (t: number, out: Pose) => void }
export interface Pose { q: Map<string, Quaternion>; hips: Vector3; rootRot: Quaternion }

// ── Game clips ───────────────────────────────────────────────────────────────
function unpack(v: number, out: Quaternion): Quaternion {
  const big = v & 3, c = [0, 0, 0, 0];
  let sh = 2, s = 0;
  for (let k = 0; k < 4; k++) {
    if (k === big) continue;
    const u = (((v >>> sh) & 1023) / 1023 - 0.5) * 2 * Math.SQRT1_2;
    c[k] = u; s += u * u; sh += 10;
  }
  c[big] = Math.sqrt(Math.max(0, 1 - s));
  return out.set(c[0], c[1], c[2], c[3]);
}
// game bone → hers (a split bone takes half the rotation on each)
const MAP: Record<string, string[]> = {
  hips: ["pelvis"], spine: ["spine01", "spine02"], chest: ["spine03", "chest"], neck: ["neck01", "neck02"], head: ["head"], jaw: ["jaw"],
  clavL: ["clavicle_l"], clavR: ["clavicle_r"], upperArmL: ["upperarm_l"], upperArmR: ["upperarm_r"], foreArmL: ["lowerarm_l"], foreArmR: ["lowerarm_r"],
  handL: ["hand_l"], handR: ["hand_r"], thighL: ["thigh_l"], thighR: ["thigh_r"], shinL: ["calf_l"], shinR: ["calf_r"], footL: ["foot_l"], footR: ["foot_r"], toeL: ["ball_l"], toeR: ["ball_r"],
};
const NICE: Record<string, [string, string]> = {
  idle: ["Idle", "Base"], walk: ["Walk", "Locomotion"], jog: ["Jog", "Locomotion"], sprint: ["Sprint", "Locomotion"], crouch: ["Crouch", "Locomotion"], crouchWalk: ["Crouch walk", "Locomotion"],
  jumpStart: ["Jump take-off", "Locomotion"], jumpLoop: ["Jump airborne", "Locomotion"], jumpLand: ["Jump landing", "Locomotion"], roll: ["Combat roll", "Stunts"], slide: ["Power slide", "Stunts"],
  jab: ["Jab", "Combat"], cross: ["Cross", "Combat"], hook: ["Hook", "Combat"], swordIdle: ["Blade guard", "Combat"], swordA: ["Blade slash", "Combat"], swordCombo: ["Blade combo", "Combat"],
  throw: ["Throw", "Combat"], knockback: ["Knocked back", "Reactions"], hitChest: ["Hit (body)", "Reactions"], hitHead: ["Hit (head)", "Reactions"], death: ["Death", "Reactions"],
  heroLand: ["Hero landing", "Stunts"], foldArms: ["Arms folded", "Base"], talkIdle: ["Talking", "Base"], pickup: ["Pick up", "Base"], interact: ["Interact", "Base"],
  breaking: ["Breakdance", "Dances"], charleston: ["Charleston", "Dances"], twist: ["Twist", "Dances"], salsa: ["Salsa", "Dances"], lambada: ["Lambada", "Dances"], kazachok: ["Kazachok", "Dances"], ballet: ["Ballet", "Dances"],
};
async function loadBin(url: string): Promise<Clip[]> {
  // the progress site serves no .bin files: there they ship as base64 JSON (tools/operator/site.ts)
  const buf = url.endsWith(".json")
    ? await fetch(url).then((r) => r.json()).then((j: { b64: string }) => Uint8Array.from(atob(j.b64), (c) => c.charCodeAt(0)).buffer)
    : await fetch(url).then((r) => r.arrayBuffer());
  const dv = new DataView(buf);
  const len = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  const pad4 = (n: number) => n + ((4 - (n % 4)) % 4);
  let o = 8 + pad4(len);
  const keep: number[] = head.keep;
  const K = keep.length;
  const out: Clip[] = [];
  const qa = new Quaternion(), qb = new Quaternion(), half = new Quaternion();
  for (const c of head.clips as { name: string; fps: number; n: number; dur: number; loop: boolean }[]) {
    const q = new Uint32Array(buf, o, c.n * K);
    o += pad4(q.byteLength);
    const hips = new Int16Array(buf, o, c.n * 3);
    o += pad4(hips.byteLength);
    const nice = NICE[c.name];
    if (!nice || ["pistolIdle", "pistolAim", "torch", "drive"].includes(c.name)) continue;
    out.push({
      name: nice[0], group: nice[1], dur: c.dur, loop: c.loop,
      sample: (t, pose) => {
        let f = t * c.fps;
        if (c.loop) { const n = c.n - 1; f = ((f % n) + n) % n; } else f = Math.max(0, Math.min(c.n - 1, f));
        const f0 = Math.floor(f), f1 = Math.min(c.n - 1, f0 + 1), u = f - f0;
        for (let j = 0; j < K; j++) {
          const gb = BONES[keep[j]];
          const to = MAP[gb];
          if (!to) continue;
          unpack(q[f0 * K + j], qa);
          unpack(q[f1 * K + j], qb);
          qa.slerp(qb, u);
          if (to.length === 1) pose.q.get(to[0])?.copy(qa);
          else { half.identity().slerp(qa, 0.5); for (const b of to) pose.q.get(b)?.copy(half); }
        }
        const h0 = f0 * 3, h1 = f1 * 3;
        pose.hips.set(
          (hips[h0] + (hips[h1] - hips[h0]) * u) / 10000,
          (hips[h0 + 1] + (hips[h1 + 1] - hips[h0 + 1]) * u) / 10000,
          (hips[h0 + 2] + (hips[h1 + 2] - hips[h0 + 2]) * u) / 10000,
        );
      },
    });
  }
  return out;
}

// ── Hand-keyed warrior moves ─────────────────────────────────────────────────
type E = [number, number, number];
interface Key { t: number; b: Record<string, E>; hips?: E; rot?: E; ease?: "io" | "in" | "out" | "lin" }
const D = Math.PI / 180;
const e = (x: number, y = 0, z = 0): E => [x * D, y * D, z * D];
/** A symmetric helper: the same angles on both sides, Z (and Y) mirrored. */
const both = (n: string, x: number, y = 0, z = 0): Record<string, E> => ({ [`${n}_l`]: e(x, y, z), [`${n}_r`]: e(x, -y, -z) });

// shared stances
const GUARD: Record<string, E> = {
  ...both("thigh", -22, 0, 9), ...both("calf", 38), ...both("foot", -14),
  spine01: e(8), spine02: e(6), chest: e(-4), head: e(-6),
  upperarm_l: e(-35, 0, 22), lowerarm_l: e(-95, 0, 0), hand_l: e(0, 0, -10),
  upperarm_r: e(-55, 0, -18), lowerarm_r: e(-100), hand_r: e(0, 0, 10),
};
const WIDE: Record<string, E> = { ...both("thigh", -30, 0, 22), ...both("calf", 55), ...both("foot", -20, 0, -12) };

const KEYED: { name: string; group: string; loop?: boolean; keys: Key[] }[] = [
  {
    name: "Warrior stance", group: "Stances", loop: true,
    keys: [
      { t: 0, b: GUARD, hips: [0, -0.06, 0] },
      { t: 1.2, b: { ...GUARD, chest: e(-7), spine02: e(4), head: e(-8, 4) }, hips: [0, -0.07, 0] },
      { t: 2.4, b: GUARD, hips: [0, -0.06, 0] },
    ],
  },
  {
    name: "Low lion stance", group: "Stances", loop: true,
    keys: [
      { t: 0, b: { ...WIDE, spine01: e(18), spine02: e(10), chest: e(-6), head: e(-18), ...both("upperarm", -20, 0, 45), ...both("lowerarm", -60), ...both("hand", -10) }, hips: [0, -0.2, 0] },
      { t: 1.4, b: { ...WIDE, spine01: e(20), spine02: e(12), chest: e(-8), head: e(-20, 10), ...both("upperarm", -24, 0, 48), ...both("lowerarm", -64), ...both("hand", -10) }, hips: [0, -0.21, 0] },
      { t: 2.8, b: { ...WIDE, spine01: e(18), spine02: e(10), chest: e(-6), head: e(-18), ...both("upperarm", -20, 0, 45), ...both("lowerarm", -60), ...both("hand", -10) }, hips: [0, -0.2, 0] },
    ],
  },
  {
    name: "Regal stand (fist on chest)", group: "Stances", loop: true,
    keys: [
      { t: 0, b: { chest: e(-6), head: e(-4), upperarm_r: e(-30, 0, -28), lowerarm_r: e(-128, -30), hand_r: e(0, 0, 15), upperarm_l: e(0, 0, 8), thigh_l: e(0, 0, 6), thigh_r: e(0, 0, -6) } },
      { t: 2, b: { chest: e(-8), head: e(-6, -6), upperarm_r: e(-30, 0, -28), lowerarm_r: e(-128, -30), hand_r: e(0, 0, 15), upperarm_l: e(0, 0, 8), thigh_l: e(0, 0, 6), thigh_r: e(0, 0, -6) } },
      { t: 4, b: { chest: e(-6), head: e(-4), upperarm_r: e(-30, 0, -28), lowerarm_r: e(-128, -30), hand_r: e(0, 0, 15), upperarm_l: e(0, 0, 8), thigh_l: e(0, 0, 6), thigh_r: e(0, 0, -6) } },
    ],
  },
  {
    name: "War cry", group: "Taunts",
    keys: [
      { t: 0, b: {} },
      { t: 0.35, b: { ...both("thigh", -12, 0, 10), ...both("calf", 22), spine01: e(14), spine02: e(10), chest: e(8), head: e(18), ...both("upperarm", -10, 0, 18), ...both("lowerarm", -110) }, hips: [0, -0.04, 0], ease: "in" },
      { t: 0.7, b: { ...both("thigh", -4, 0, 12), ...both("calf", 8), spine01: e(-8), spine02: e(-10), chest: e(-14), head: e(-32), neck01: e(-8), jaw: e(18), ...both("upperarm", -160, 0, 30), ...both("lowerarm", -20), ...both("hand", 0, 0, 0) }, hips: [0, 0.01, 0], ease: "out" },
      { t: 1.9, b: { ...both("thigh", -4, 0, 12), ...both("calf", 8), spine01: e(-9), spine02: e(-11), chest: e(-16), head: e(-34, 6), neck01: e(-8), jaw: e(20), ...both("upperarm", -165, 0, 32), ...both("lowerarm", -15) }, hips: [0, 0.015, 0] },
      { t: 2.6, b: {} },
    ],
  },
  {
    name: "Chest beat taunt", group: "Taunts",
    keys: (() => {
      const base = { ...both("thigh", -10, 0, 12), ...both("calf", 18), chest: e(-10), head: e(-10) };
      const beat = (r: boolean): Record<string, E> => ({
        ...base,
        upperarm_l: e(r ? -30 : -45, 0, r ? 25 : 20), lowerarm_l: e(r ? -100 : -130, r ? 0 : 40),
        upperarm_r: e(r ? -45 : -30, 0, r ? -20 : -25), lowerarm_r: e(r ? -130 : -100, r ? -40 : 0),
      });
      const ks: Key[] = [{ t: 0, b: {} }];
      for (let i = 0; i < 6; i++) ks.push({ t: 0.3 + i * 0.28, b: beat(i % 2 === 0), hips: [0, -0.03, 0] });
      ks.push({ t: 2.3, b: { ...base, ...both("upperarm", -10, 0, 30), ...both("lowerarm", -40), head: e(-24), chest: e(-14) } });
      ks.push({ t: 3.1, b: {} });
      return ks;
    })(),
  },
  {
    name: "Indlamu stomp (high kick)", group: "Warrior dance",
    keys: [
      { t: 0, b: GUARD, hips: [0, -0.05, 0] },
      { t: 0.35, b: { thigh_l: e(-30, 0, 6), calf_l: e(40), thigh_r: e(-8, 0, -40), calf_r: e(15), spine01: e(4, 0, 12), chest: e(0, 0, 8), upperarm_l: e(-20, 0, 70), upperarm_r: e(-90, 0, -40), lowerarm_r: e(-40), lowerarm_l: e(-30) }, hips: [0.04, -0.05, 0] },
      // the leg swings up high to the side, nearly vertical
      { t: 0.75, b: { thigh_l: e(-12, 0, 8), calf_l: e(25), foot_l: e(-10), thigh_r: e(-60, 0, -105), calf_r: e(5), foot_r: e(30), spine01: e(-4, 0, 26), spine02: e(0, 0, 10), chest: e(0, 0, 6), head: e(0, 0, -18), upperarm_l: e(-10, 0, 80), lowerarm_l: e(-20), upperarm_r: e(-150, 0, -30), lowerarm_r: e(-30) }, hips: [0.07, 0.02, 0], ease: "out" },
      { t: 0.95, b: { thigh_l: e(-12, 0, 8), calf_l: e(25), thigh_r: e(-62, 0, -108), calf_r: e(5), spine01: e(-4, 0, 27), spine02: e(0, 0, 10), upperarm_l: e(-10, 0, 82), upperarm_r: e(-152, 0, -30) }, hips: [0.07, 0.03, 0] },
      // stamp!
      { t: 1.18, b: { ...both("thigh", -40, 0, 14), ...both("calf", 70), ...both("foot", -25), spine01: e(26), spine02: e(12), head: e(-20), ...both("upperarm", -40, 0, 50), ...both("lowerarm", -70) }, hips: [0, -0.2, 0.02], ease: "in" },
      { t: 1.5, b: { ...both("thigh", -36, 0, 14), ...both("calf", 62), ...both("foot", -22), spine01: e(22), spine02: e(10), head: e(-16), ...both("upperarm", -36, 0, 48), ...both("lowerarm", -64) }, hips: [0, -0.18, 0.02] },
      { t: 2.1, b: GUARD, hips: [0, -0.05, 0] },
    ],
  },
  {
    name: "Ancestral drum dance", group: "Warrior dance", loop: true,
    keys: (() => {
      const ks: Key[] = [];
      for (let i = 0; i <= 4; i++) {
        const L = i % 2 === 0;
        ks.push({
          t: i * 0.45,
          b: {
            thigh_l: e(L ? -55 : -18, 0, 10), calf_l: e(L ? 70 : 30), foot_l: e(L ? 10 : -12),
            thigh_r: e(L ? -18 : -55, 0, -10), calf_r: e(L ? 30 : 70), foot_r: e(L ? -12 : 10),
            spine01: e(16, L ? 10 : -10), chest: e(-4, L ? 8 : -8), head: e(-10, L ? -10 : 10),
            upperarm_l: e(L ? -70 : -20, 0, 40), lowerarm_l: e(L ? -60 : -90), upperarm_r: e(L ? -20 : -70, 0, -40), lowerarm_r: e(L ? -90 : -60),
          },
          hips: [L ? 0.03 : -0.03, L ? -0.07 : -0.11, 0],
        });
      }
      return ks;
    })(),
  },
  {
    name: "Spear thrust lunge", group: "Combat",
    keys: [
      { t: 0, b: GUARD, hips: [0, -0.06, 0] },
      { t: 0.3, b: { ...GUARD, spine01: e(4, 25), chest: e(0, 15), upperarm_r: e(-30, 0, -10), lowerarm_r: e(-130), upperarm_l: e(-70, 0, 10), lowerarm_l: e(-30) }, hips: [0, -0.08, -0.06], ease: "in" },
      { t: 0.5, b: { thigh_l: e(-75, 0, 4), calf_l: e(80), foot_l: e(-5), thigh_r: e(25, 0, -4), calf_r: e(10), foot_r: e(15), spine01: e(18, -25), spine02: e(8, -10), chest: e(-4, -10), head: e(-12, 18), upperarm_r: e(-95, 0, 0), lowerarm_r: e(-5), hand_r: e(0), upperarm_l: e(-10, 0, 45), lowerarm_l: e(-40) }, hips: [0, -0.2, 0.32], ease: "out" },
      { t: 0.85, b: { thigh_l: e(-75, 0, 4), calf_l: e(80), thigh_r: e(25, 0, -4), calf_r: e(10), foot_r: e(15), spine01: e(18, -25), spine02: e(8, -10), head: e(-12, 18), upperarm_r: e(-95), lowerarm_r: e(-5), upperarm_l: e(-10, 0, 45), lowerarm_l: e(-40) }, hips: [0, -0.2, 0.32] },
      { t: 1.4, b: GUARD, hips: [0, -0.06, 0] },
    ],
  },
  {
    name: "Leaping strike", group: "Stunts",
    keys: [
      { t: 0, b: GUARD, hips: [0, -0.06, 0] },
      { t: 0.3, b: { ...both("thigh", -60, 0, 8), ...both("calf", 100), ...both("foot", -30), spine01: e(30), spine02: e(10), ...both("upperarm", 30, 0, 20), ...both("lowerarm", -40) }, hips: [0, -0.32, -0.05], ease: "in" },
      { t: 0.62, b: { ...both("thigh", -70, 0, 10), ...both("calf", 110), ...both("foot", 20), spine01: e(-14), spine02: e(-10), chest: e(-10), head: e(-10), ...both("upperarm", -170, 0, 10), ...both("lowerarm", -20) }, hips: [0, 0.55, 0.3], ease: "out" },
      { t: 0.85, b: { ...both("thigh", -60, 0, 10), ...both("calf", 90), spine01: e(-10), ...both("upperarm", -175, 0, 5), ...both("lowerarm", -10) }, hips: [0, 0.5, 0.55] },
      { t: 1.05, b: { thigh_l: e(-95, 0, 10), calf_l: e(120), foot_l: e(-20), thigh_r: e(-10, 0, -15), calf_r: e(130), foot_r: e(-40), spine01: e(45), spine02: e(20), chest: e(10), head: e(-30), ...both("upperarm", -60, 0, 10), ...both("lowerarm", -10) }, hips: [0, -0.42, 0.75], ease: "in" },
      { t: 1.6, b: { thigh_l: e(-95, 0, 10), calf_l: e(120), thigh_r: e(-10, 0, -15), calf_r: e(130), foot_r: e(-40), spine01: e(40), spine02: e(18), head: e(-28), ...both("upperarm", -55, 0, 12), ...both("lowerarm", -12) }, hips: [0, -0.42, 0.75] },
      { t: 2.3, b: GUARD, hips: [0, -0.06, 0.75] },
    ],
  },
  {
    name: "Backflip", group: "Stunts",
    keys: [
      { t: 0, b: {} },
      { t: 0.28, b: { ...both("thigh", -55, 0, 6), ...both("calf", 95), ...both("foot", -28), spine01: e(28), ...both("upperarm", 40, 0, 10), ...both("lowerarm", -30) }, hips: [0, -0.3, 0], ease: "in" },
      { t: 0.5, b: { ...both("thigh", 5), ...both("calf", 5), spine01: e(-10), chest: e(-10), head: e(-25), ...both("upperarm", -175, 0, 10) }, hips: [0, 0.35, -0.05], rot: e(-70), ease: "out" },
      { t: 0.75, b: { ...both("thigh", -110, 0, 8), ...both("calf", 140), spine01: e(30), spine02: e(15), head: e(20), ...both("upperarm", -60, 0, 8), ...both("lowerarm", -110) }, hips: [0, 0.55, -0.15], rot: e(-200), ease: "lin" },
      { t: 0.98, b: { ...both("thigh", -60, 0, 6), ...both("calf", 70), spine01: e(5), ...both("upperarm", -100, 0, 45), ...both("lowerarm", -10) }, hips: [0, 0.25, -0.25], rot: e(-320), ease: "lin" },
      { t: 1.18, b: { ...both("thigh", -60, 0, 8), ...both("calf", 100), ...both("foot", -30), spine01: e(30), ...both("upperarm", -60, 0, 50), ...both("lowerarm", -20) }, hips: [0, -0.3, -0.3], rot: e(-360), ease: "out" },
      { t: 1.8, b: {}, hips: [0, 0, -0.3], rot: e(-360) },
    ],
  },
  {
    name: "Cartwheel", group: "Stunts",
    keys: [
      { t: 0, b: {} },
      { t: 0.3, b: { ...both("upperarm", -10, 0, 160), thigh_l: e(-20, 0, 10), calf_l: e(20), thigh_r: e(0, 0, -10) }, hips: [0, -0.03, 0] },
      { t: 0.6, b: { ...both("upperarm", 0, 0, 170), ...both("thigh", 0, 0, 45) }, hips: [0.4, 0.15, 0], rot: e(0, 0, 90), ease: "lin" },
      { t: 0.9, b: { ...both("upperarm", 0, 0, 170), ...both("thigh", 0, 0, 40) }, hips: [0.8, 0.2, 0], rot: e(0, 0, 180), ease: "lin" },
      { t: 1.2, b: { ...both("upperarm", 0, 0, 150), ...both("thigh", 0, 0, 30) }, hips: [1.2, 0.1, 0], rot: e(0, 0, 270), ease: "lin" },
      { t: 1.5, b: { ...both("upperarm", -10, 0, 100), thigh_l: e(-20, 0, 15), calf_l: e(30), thigh_r: e(-5, 0, -12) }, hips: [1.5, -0.04, 0], rot: e(0, 0, 360), ease: "out" },
      { t: 2.1, b: {}, hips: [1.5, 0, 0], rot: e(0, 0, 360) },
    ],
  },
  {
    name: "Spinning roundhouse kick", group: "Combat",
    keys: [
      { t: 0, b: GUARD, hips: [0, -0.06, 0] },
      { t: 0.25, b: { ...GUARD, spine01: e(8, -30) }, hips: [0, -0.08, 0], rot: e(0, -60), ease: "in" },
      { t: 0.55, b: { thigh_l: e(-10, 0, 6), calf_l: e(20), thigh_r: e(-80, 0, -70), calf_r: e(10), foot_r: e(20), spine01: e(-4, 0, 30), spine02: e(0, 0, 12), head: e(0, 0, -20), upperarm_l: e(-20, 0, 70), lowerarm_l: e(-60), upperarm_r: e(-40, 0, -60), lowerarm_r: e(-80) }, hips: [0, 0.0, 0], rot: e(0, -240), ease: "lin" },
      { t: 0.8, b: { thigh_l: e(-10, 0, 6), calf_l: e(20), thigh_r: e(-60, 0, -40), calf_r: e(60), spine01: e(0, 0, 15) }, hips: [0, -0.03, 0], rot: e(0, -330), ease: "out" },
      { t: 1.3, b: GUARD, hips: [0, -0.06, 0], rot: e(0, -360) },
    ],
  },
  {
    name: "Kneeling salute", group: "Ceremony",
    keys: [
      { t: 0, b: {} },
      { t: 0.7, b: { thigh_l: e(-85, 0, 4), calf_l: e(85), foot_l: e(0), thigh_r: e(8, 0, -4), calf_r: e(100), foot_r: e(35), ball_r: e(-40), spine01: e(8), head: e(18), upperarm_r: e(-35, 0, -30), lowerarm_r: e(-128, -30), hand_r: e(0, 0, 15), upperarm_l: e(-20, 0, 10), lowerarm_l: e(-40) }, hips: [0, -0.5, -0.05] },
      { t: 2.5, b: { thigh_l: e(-85, 0, 4), calf_l: e(85), thigh_r: e(8, 0, -4), calf_r: e(100), foot_r: e(35), ball_r: e(-40), spine01: e(12), head: e(28), upperarm_r: e(-35, 0, -30), lowerarm_r: e(-128, -30), hand_r: e(0, 0, 15), upperarm_l: e(-20, 0, 10), lowerarm_l: e(-40) }, hips: [0, -0.51, -0.05] },
      { t: 3.3, b: {} },
    ],
  },
  {
    name: "Victory (fist to the sky)", group: "Ceremony",
    keys: [
      { t: 0, b: {} },
      { t: 0.4, b: { ...both("thigh", -6, 0, 10), ...both("calf", 10), chest: e(-12), head: e(-20), upperarm_r: e(-175, 0, -8), lowerarm_r: e(-10), upperarm_l: e(-25, 0, 30), lowerarm_l: e(-110, 60), hand_l: e(0, 0, -20) }, hips: [0, 0.01, 0], ease: "out" },
      { t: 2.6, b: { ...both("thigh", -6, 0, 10), ...both("calf", 10), chest: e(-14), head: e(-24, -10), upperarm_r: e(-178, 0, -6), lowerarm_r: e(-8), upperarm_l: e(-25, 0, 30), lowerarm_l: e(-110, 60), hand_l: e(0, 0, -20) } },
      { t: 3.2, b: {} },
    ],
  },
  {
    name: "Dodge (side-step)", group: "Combat",
    keys: [
      { t: 0, b: GUARD, hips: [0, -0.06, 0] },
      { t: 0.22, b: { thigh_l: e(-30, 0, 30), calf_l: e(60), thigh_r: e(-10, 0, -5), calf_r: e(20), spine01: e(10, 0, -25), chest: e(0, 0, -10), head: e(0, 0, 20), upperarm_l: e(-40, 0, 60), lowerarm_l: e(-60), upperarm_r: e(-50, 0, -20), lowerarm_r: e(-110) }, hips: [0.42, -0.18, 0], ease: "out" },
      { t: 0.55, b: { thigh_l: e(-30, 0, 30), calf_l: e(60), thigh_r: e(-10, 0, -5), calf_r: e(20), spine01: e(10, 0, -25), head: e(0, 0, 20), upperarm_l: e(-40, 0, 60), upperarm_r: e(-50, 0, -20), lowerarm_r: e(-110) }, hips: [0.42, -0.18, 0] },
      { t: 0.95, b: GUARD, hips: [0.42, -0.06, 0] },
    ],
  },
];

const easeF = { io: (u: number) => u * u * (3 - 2 * u), in: (u: number) => u * u, out: (u: number) => 1 - (1 - u) * (1 - u), lin: (u: number) => u };
function keyed(def: (typeof KEYED)[number]): Clip {
  const names = new Set<string>();
  for (const k of def.keys) for (const n of Object.keys(k.b)) names.add(n);
  const kq = def.keys.map((k) => {
    const m = new Map<string, Quaternion>();
    for (const n of names) {
      const a = k.b[n];
      m.set(n, a ? new Quaternion().setFromEuler(new Euler(a[0], a[1], a[2], "XYZ")) : new Quaternion());
    }
    return m;
  });
  const dur = def.keys.at(-1)!.t;
  const tq = new Quaternion(), ta = new Quaternion(), tb = new Quaternion();
  return {
    name: def.name, group: def.group, dur, loop: !!def.loop,
    sample: (t, pose) => {
      const tt = def.loop ? ((t % dur) + dur) % dur : Math.min(dur, Math.max(0, t));
      let i = 0;
      while (i < def.keys.length - 2 && def.keys[i + 1].t <= tt) i++;
      const A = def.keys[i], B = def.keys[i + 1] ?? A;
      const u0 = B.t > A.t ? (tt - A.t) / (B.t - A.t) : 0;
      const u = easeF[B.ease ?? "io"](Math.min(1, Math.max(0, u0)));
      for (const n of names) pose.q.get(n)?.copy(tq.copy(kq[i].get(n)!).slerp(kq[Math.min(def.keys.length - 1, i + 1)].get(n)!, u));
      const ha = A.hips ?? [0, 0, 0], hb = B.hips ?? [0, 0, 0];
      pose.hips.set(ha[0] + (hb[0] - ha[0]) * u, ha[1] + (hb[1] - ha[1]) * u, ha[2] + (hb[2] - ha[2]) * u);
      // whole-body spins: the angle itself interpolates (so 0 → 360° turns all the way round)
      const ra = A.rot ?? [0, 0, 0], rb = B.rot ?? [0, 0, 0];
      pose.rootRot.setFromEuler(new Euler(ra[0] + (rb[0] - ra[0]) * u, ra[1] + (rb[1] - ra[1]) * u, ra[2] + (rb[2] - ra[2]) * u, "YXZ"));
      void ta; void tb;
    },
  };
}

export async function loadMoves(): Promise<Clip[]> {
  const [a, b] = await Promise.all([loadBin(urlClips), loadBin(urlDances).catch(() => [] as Clip[])]);
  const order = ["Stances", "Taunts", "Warrior dance", "Combat", "Stunts", "Ceremony", "Base", "Locomotion", "Reactions", "Dances"];
  return [...KEYED.map(keyed), ...a, ...b].sort((x, y) => order.indexOf(x.group) - order.indexOf(y.group));
}

// ── Secondary motion: spring chains ──────────────────────────────────────────
interface Link { bone: Bone; tip: Vector3; prev: Vector3; len: number; restDir: Vector3; stiff: number; drag: number; grav: number }
export class Springs {
  private links: Link[] = [];
  constructor(bones: Bone[], kinds: Record<string, string>, tails: Record<string, Vector3>) {
    for (const b of bones) {
      const k = kinds[b.name];
      if (!["hair", "cloth", "soft"].includes(k) || b.name === "hair_root") continue;
      const t = tails[b.name];
      if (!t) continue;
      const restDir = t.clone().normalize();
      const p = k === "hair" ? [0.08, 0.86, 1.0] : k === "cloth" ? [0.14, 0.82, 0.7] : [0.5, 0.75, 0];
      this.links.push({ bone: b, tip: new Vector3(), prev: new Vector3(), len: t.length(), restDir, stiff: p[0], drag: p[1], grav: p[2] });
    }
    this.reset();
  }
  reset(): void {
    for (const l of this.links) { l.bone.updateWorldMatrix(true, false); l.tip.copy(this.goal(l)); l.prev.copy(l.tip); }
  }
  private _v = new Vector3(); private _w = new Vector3(); private _q = new Quaternion(); private _pq = new Quaternion();
  private goal(l: Link): Vector3 {
    return this._v.copy(l.restDir).multiplyScalar(l.len).applyMatrix4(l.bone.matrixWorld);
  }
  /** After the animated pose: each link's tip moves as a damped point pulled toward where the pose puts it. */
  step(dt: number): void {
    const g = 9.8 * dt * dt;
    for (const l of this.links) {
      l.bone.quaternion.identity();
      l.bone.updateWorldMatrix(true, false);
      const head = this._w.setFromMatrixPosition(l.bone.matrixWorld);
      const goal = this.goal(l).clone();
      const vel = l.tip.clone().sub(l.prev).multiplyScalar(l.drag);
      l.prev.copy(l.tip);
      l.tip.add(vel).addScaledVector(goal.clone().sub(l.tip), l.stiff);
      l.tip.y -= g * l.grav * 0.5;
      // keep the length
      const d = l.tip.clone().sub(head);
      l.tip.copy(head).addScaledVector(d.normalize(), l.len);
      // turn the bone toward the tip, in its parent's space
      l.bone.parent!.getWorldQuaternion(this._pq);
      const want = l.tip.clone().sub(head).applyQuaternion(this._pq.clone().invert()).normalize();
      this._q.setFromUnitVectors(l.restDir, want);
      l.bone.quaternion.copy(this._q);
      l.bone.updateWorldMatrix(false, false);
    }
  }
}
