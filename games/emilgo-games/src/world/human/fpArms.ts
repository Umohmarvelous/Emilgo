// First person (10 Dec 2026, the owner: "in the first person view, the hand is not my default operator's hand … use my
// operator real hand so it looks realistic"): the operator's OWN forearms and hands in front of the lens, holding the
// view model's gun. Cut from the operator's own mesh (its skin, its texture, its bangles; the same material as the
// body, so the skin tone and colourway are the ones worn), on a copy of its own rig. Each frame:
//   1. the copy stands with its shoulders just under and behind the eye, turned with the camera;
//   2. two-bone IK (hold.ts reach) puts each wrist on the gun's grip (hold.ts GRIPS), the elbows out and down;
//   3. each hand is turned onto its grip (the right round the pistol grip, the left under the forend), its fingers
//      closed round it.
// Nothing above the elbow is drawn (the upper arm is cut a hand's width above it), so the cut is never seen.

import { type Bone, BufferAttribute, BufferGeometry, type Camera, type Group, type Material, Matrix4, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

import type { GunKind } from "../../config";
import { GRIPS, reach, turnWorld } from "./hold";
import type { NativeOpTemplate } from "./op";
import type { BoneName } from "./skeleton";

/** Where the neck sits from the eye (camera space, m): a little under and behind it. */
const NECK = new Vector3(0, -0.24, -0.3);
/** Kept of the upper arm above the elbow (m). */
const KEEP_UPPER = 0.03;
/** The left wrist from the gun's left grip, in first person (gun space, m). */
const FP_L: [number, number, number] = [0.045, -0.07, -0.05];
/** Elbow poles (camera space): the right out and down, the left down and in. */
const POLE_R = new Vector3(0.55, -0.7, 0.15);
const POLE_L = new Vector3(-0.3, -1.1, 0.05);
/** Each hand on its grip, in gun space (+z the muzzle, +y up): the line from the wrist to the knuckles (d) and the
 *  palm's facing (n), as the third-person hold has them (measured off the warrior aiming, dev/humans.html set=warrior):
 *  the same grip in both views. */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z).normalize();
const HAND_LONG = { R: { d: V(0.161, 0.748, 0.644), n: V(0.65, 0.41, -0.64) }, L: { d: V(0.371, 0.113, 0.921), n: V(-0.531, 0.84, 0.11) } };
const HAND_PISTOL = { R: { d: V(0.225, 0.556, 0.8), n: V(0.671, 0.507, -0.541) }, L: { d: V(0.327, 0.253, 0.91), n: V(-0.245, 0.953, -0.177) } };
const FINGERS = ["index", "middle", "ring", "pinky"] as const;
/** Dev: turn the hands onto HAND (off: as the forearm carries them, as the third-person hold does). */
const HAND_TURN = true;

const _m = new Matrix4();
const _m2 = new Matrix4();
const _v = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _n = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _flip = new Matrix4().makeRotationY(Math.PI);

export class FpArms {
  readonly tmpl: NativeOpTemplate;
  readonly root: Object3D;
  private readonly mesh: SkinnedMesh;
  private readonly byGame = new Map<BoneName, Bone>();
  private readonly bones: Bone[];
  private readonly restQ: Quaternion[];
  private readonly restP: Vector3[];
  private readonly neck: Vector3;

  constructor(tmpl: NativeOpTemplate, material: Material) {
    this.tmpl = tmpl;
    const clone = SkeletonUtils.clone(tmpl.scene) as Group;
    const full = tmpl.levels[3];
    let sm: SkinnedMesh | null = null;
    const others: SkinnedMesh[] = [];
    clone.traverse((o) => {
      const s = o as SkinnedMesh;
      if (!s.isSkinnedMesh) return;
      if (!sm && s.geometry === full) sm = s;
      else others.push(s);
    });
    sm ??= others.shift() ?? null;
    if (!sm) throw new Error("fpArms: no skinned mesh");
    for (const o of others) o.visible = false;
    this.mesh = sm;
    const sk = this.mesh.skeleton;
    this.bones = sk.bones;
    const byName = new Map(sk.bones.map((b) => [b.name, b] as const));
    for (const [g, j] of Object.entries(tmpl.spec.map) as [BoneName, string][]) {
      const b = byName.get(j);
      if (b) this.byGame.set(g, b);
    }
    this.mesh.geometry = this.armsOf(full, sk.bones.map((b) => b.name));
    this.mesh.material = material;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.restQ = this.bones.map((b) => b.quaternion.clone());
    this.restP = this.bones.map((b) => b.position.clone());
    const r = tmpl.rest.neck;
    this.neck = new Vector3(r.x, r.y, r.z);
    clone.matrixAutoUpdate = false;
    this.root = clone;
  }

  /** The forearms and hands (and a hand's width of the upper arm): the triangles all of whose corners ride them. */
  private armsOf(g: BufferGeometry, names: string[]): BufferGeometry {
    const map = this.tmpl.spec.map;
    const lower = new Set<string>();
    const upper = new Map<string, Vector3>();
    for (const s of ["L", "R"] as const) {
      for (const b of [`foreArm${s}`, `hand${s}`, ...FINGERS.flatMap((f) => [1, 2, 3].map((k) => `${f}${k}${s}`)), `thumb1${s}`, `thumb2${s}`, `thumb3${s}`]) {
        const j = map[b as BoneName];
        if (j) lower.add(j);
      }
      const up = map[`upperArm${s}` as BoneName];
      const el = this.tmpl.rest[`foreArm${s}` as BoneName];
      if (up) upper.set(up, new Vector3(el.x, el.y, el.z));
    }
    // (a joint the game has no bone for, a finger's tip: lower arm if any joint above it is)
    const lowerIdx = new Set<number>();
    const upperIdx = new Map<number, Vector3>();
    names.forEach((n, i) => {
      for (let o: Object3D | null = this.mesh.skeleton.bones[i]; o; o = o.parent)
        if (lower.has(o.name)) {
          lowerIdx.add(i);
          break;
        }
      const e = upper.get(n);
      if (e) upperIdx.set(i, e);
    });
    const pos = g.attributes.position;
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const ok = new Uint8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const j = si.getComponent(i, k);
        const wk = sw.getComponent(i, k);
        if (lowerIdx.has(j)) w += wk;
        else {
          const e = upperIdx.get(j);
          if (e && _v.fromBufferAttribute(pos, i).distanceTo(e) < KEEP_UPPER) w += wk;
        }
      }
      ok[i] = w >= 0.5 ? 1 : 0;
    }
    const src = g.index ? g.index.array : Uint32Array.from({ length: pos.count }, (_, i) => i);
    const keep: number[] = [];
    for (let t = 0; t < src.length; t += 3) if (ok[src[t]] && ok[src[t + 1]] && ok[src[t + 2]]) keep.push(src[t], src[t + 1], src[t + 2]);
    const out = new BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) out.setAttribute(name, at);
    out.setIndex(new BufferAttribute(pos.count > 65535 ? Uint32Array.from(keep) : Uint16Array.from(keep), 1));
    return out;
  }

  private bone(n: BoneName): Bone {
    const b = this.byGame.get(n);
    if (!b) throw new Error(`fpArms: no ${n}`);
    return b;
  }

  /** Pose the arms on the gun (`gun`: the view model's world matrix) for this camera. */
  update(camera: Camera, kind: GunKind, gun: Matrix4): void {
    for (let i = 0; i < this.bones.length; i++) {
      this.bones[i].quaternion.copy(this.restQ[i]);
      this.bones[i].position.copy(this.restP[i]);
    }
    // 1. The body: its neck at NECK from the eye, facing where the camera looks (its +z → the camera's −z).
    _m.makeTranslation(NECK.x, NECK.y, NECK.z).multiply(_flip).multiply(_m2.makeTranslation(-this.neck.x, -this.neck.y, -this.neck.z));
    this.root.matrix.multiplyMatrices(camera.matrixWorld, _m);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.updateMatrixWorld(true);
    // 2. The wrists on the grips.
    const G = GRIPS[kind];
    const holder = { mesh: this.root, bone: (n: BoneName) => this.bone(n) };
    _a.set(G.r[0], G.r[1], G.r[2]).applyMatrix4(gun);
    _b.copy(POLE_R).applyMatrix4(camera.matrixWorld);
    reach(holder, "R", _a, _b);
    // (the left wrist a little lower, out and back than the third-person grip: the palm under the forend, not beside it)
    _a.set(G.l[0] + FP_L[0], G.l[1] + FP_L[1], G.l[2] + FP_L[2]).applyMatrix4(gun);
    _b.copy(POLE_L).applyMatrix4(camera.matrixWorld);
    reach(holder, "L", _a, _b);
    // 3. The hands onto the grips, the fingers round them.
    _q2.setFromRotationMatrix(_m.extractRotation(gun));
    for (const s of ["R", "L"] as const) {
      const H = (kind === "pistol" ? HAND_PISTOL : HAND_LONG)[s];
      if (HAND_TURN) this.handOn(s, _c.copy(H.d).applyQuaternion(_q2), _n.copy(H.n).applyQuaternion(_q2));
      this.curl(s, 1);
    }
  }

  /** A hand's line (wrist → knuckles) and its palm's facing, now (world). */
  private handFrame(s: "L" | "R", d: Vector3, n: Vector3): boolean {
    const hand = this.byGame.get(`hand${s}`);
    const mid = this.byGame.get(`middle1${s}`);
    if (!hand || !mid) return false;
    hand.updateWorldMatrix(true, true);
    const h = hand.getWorldPosition(_v);
    d.copy(mid.getWorldPosition(new Vector3())).sub(h).normalize();
    // Across the palm, index side to little finger side (a hand with only a thumb and a middle finger: thumb to middle).
    const idx = this.byGame.get(`index1${s}`);
    const pin = this.byGame.get(`pinky1${s}`);
    const th = this.byGame.get(`thumb1${s}`);
    const across = idx && pin ? idx.getWorldPosition(new Vector3()).sub(pin.getWorldPosition(new Vector3())) : th ? th.getWorldPosition(new Vector3()).sub(mid.getWorldPosition(new Vector3())) : null;
    if (!across) return false;
    across.addScaledVector(d, -across.dot(d)).normalize();
    // (into the palm: for the right hand across × d, the left d × across; warriorNative.ts grip)
    if (s === "R") n.crossVectors(across, d);
    else n.crossVectors(d, across);
    n.normalize();
    return true;
  }

  /** Turn hand `s` so its line is `d` and its palm faces `n` (world). */
  private handOn(s: "L" | "R", d: Vector3, n: Vector3): void {
    const cd = new Vector3();
    const cn = new Vector3();
    if (!this.handFrame(s, cd, cn)) return;
    const basis = (x: Vector3, y: Vector3, out: Quaternion) => {
      const z = new Vector3().crossVectors(x, y).normalize();
      const yy = new Vector3().crossVectors(z, x).normalize();
      return out.setFromRotationMatrix(new Matrix4().makeBasis(x.clone().normalize(), yy, z));
    };
    const from = basis(cd, cn, new Quaternion());
    const to = basis(d, n, new Quaternion());
    turnWorld(this.bone(`hand${s}`), _q.copy(to).multiply(from.invert()));
  }

  /** Close hand `s`'s fingers round its grip (the trigger finger less), the thumb round the far side. */
  private curl(s: "L" | "R", amount: number): void {
    const d = new Vector3();
    const n = new Vector3();
    if (!this.handFrame(s, d, n)) return;
    const axis = new Vector3().crossVectors(d, n).normalize();
    for (const f of FINGERS) {
      const trig = s === "R" && f === "index";
      const ang = [trig ? 0.5 : 0.95, trig ? 0.65 : 1.2, trig ? 0.35 : 0.8];
      for (const k of [1, 2, 3] as const) {
        const b = this.byGame.get(`${f}${k}${s}` as BoneName);
        if (b) turnWorld(b, _q.setFromAxisAngle(axis, ang[k - 1] * amount));
      }
    }
    // (the thumb: across the palm toward the fingers)
    const th = this.byGame.get(`thumb1${s}`);
    if (th) turnWorld(th, _q.setFromAxisAngle(d, (s === "R" ? -1 : 1) * 0.5 * amount));
  }

  /** (its geometry shares the body's buffers: never disposed here, or the body would lose them too) */
  dispose(): void {
    this.root.removeFromParent();
  }
}
