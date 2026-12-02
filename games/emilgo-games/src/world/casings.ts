// v11 (row 12, the owner: "bullets falling to the ground and making sound when the player is shooting, bullet remain
// is their position after falling to the ground a certain period of time and then disappears"): spent cases.
//
//   out      each shot near you (25 m) throws a case from the gun's ejection port: out to the right, up and a little
//            back, spinning; a shotgun's is a red hull, the rest brass (a pistol's short, a rifle's long)
//   fall     gravity, a bounce or two on whatever's under it (the world's floor), a tink on each hard landing near
//            you (the recorded ones: tools/audio/sfx.mjs "casing"), then it lies still on its side
//   linger   LINGER[tier] seconds where it lay, then it sinks away in half a second; the oldest gives way when the
//            pool is full
//
// One instanced draw; only the moving and fading ones are rewritten each frame.

import { CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, Color, type Group } from "three";

import type { Sound } from "../audio/sound";
import type { GunKind } from "../config";
import type { Space } from "../game/core/space";
import type { Tier } from "../graphics/tiers";

const POOL = [24, 64, 128] as const;
const LINGER = [4, 9, 14] as const;
/** Cases are thrown only for shots this near the camera (m), and tink only this near. */
export const CASE_NEAR = 25;
const TINK_NEAR = 14;
const G = 9.8;

/** Length and radius (m) by gun: a pistol's 9 mm, a rifle's 5.56/7.62, a shotgun's 12-gauge hull. */
const SIZE: Record<GunKind, [number, number]> = {
  pistol: [0.019, 0.0049],
  smg: [0.019, 0.0049],
  rifle: [0.045, 0.0056],
  dmr: [0.051, 0.006],
  lmg: [0.051, 0.006],
  shotgun: [0.07, 0.0105],
};
const BRASS = new Color(0xc9a14a);
const HULL = new Color(0xa3241c);

interface Case {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Spin (rad/s) about its own axis set at the throw, and the turn so far. */
  spin: number;
  turn: number;
  ax: Vector3;
  len: number;
  r: number;
  hops: number;
  /** Lying still since (s), or −1 in the air. */
  still: number;
  born: number;
  /** Where it settled: its resting turn about the vertical. */
  yaw: number;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _x = new Vector3(1, 0, 0);
const _y = new Vector3(0, 1, 0);
const _z = new Vector3(0, 0, 1);

export class Casings {
  private readonly mesh: InstancedMesh;
  private readonly list: Case[] = [];
  private readonly cap: number;
  private readonly linger: number;
  private time = 0;

  constructor(
    tier: Tier,
    group: Group,
    private readonly sound: Sound,
  ) {
    this.cap = POOL[tier];
    this.linger = LINGER[tier];
    // A unit case (1 m long, 1 m across) scaled per case: a closed cylinder along +y.
    const geo = new CylinderGeometry(0.5, 0.5, 1, tier === 0 ? 6 : 10, 1, false);
    const mat = new MeshStandardMaterial({ color: 0xffffff, metalness: 0.85, roughness: 0.32 });
    this.mesh = new InstancedMesh(geo, mat, this.cap);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, BRASS);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = tier > 0;
    group.add(this.mesh);
  }

  /**
   * A case out of a gun: `port` its ejection port (world), `right` the gun's right and `back` its rear (unit, world),
   * `vel` the shooter's own velocity (the case keeps it).
   */
  eject(kind: GunKind, port: Vector3, right: Vector3, back: Vector3, vel: { x: number; z: number }): void {
    if (this.list.length >= this.cap) this.list.shift();
    const [len, r] = SIZE[kind];
    const out = 1.0 + Math.random() * 0.6;
    const up = 1.1 + Math.random() * 0.6;
    const rear = 0.3 + Math.random() * 0.4;
    this.list.push({
      x: port.x,
      y: port.y,
      z: port.z,
      vx: right.x * out + back.x * rear + vel.x,
      vy: up + right.y * out,
      vz: right.z * out + back.z * rear + vel.z,
      spin: 14 + Math.random() * 18,
      turn: 0,
      ax: new Vector3(back.x, back.y, back.z).addScaledVector(right, 0.3).normalize(),
      len,
      r,
      hops: 0,
      still: -1,
      born: this.time,
      yaw: Math.random() * Math.PI * 2,
    });
  }

  update(dt: number, space: Space, cam: Vector3): void {
    this.time += dt;
    const L = this.list;
    // Gone: the ones that have lain long enough and sunk.
    for (let i = L.length - 1; i >= 0; i--) if (L[i].still >= 0 && this.time - L[i].still > this.linger + 0.5) L.splice(i, 1);
    const kind = (c: Case) => (c.r > 0.009 ? HULL : BRASS);
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (c.still < 0) {
        c.vy -= G * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        c.turn += c.spin * dt;
        const floor = space.floorAt(c.x, c.z, c.y + 0.3).h + c.r;
        if (c.y <= floor && c.vy < 0) {
          c.y = floor;
          const hit = -c.vy;
          if (hit > 0.6 && Math.hypot(c.x - cam.x, c.z - cam.z) < TINK_NEAR) {
            this.sound.casing(Math.max(0, 1 - Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z) / TINK_NEAR) * Math.min(1, hit / 3), c.r > 0.009);
          }
          c.hops++;
          if (c.hops >= 3 || hit < 0.9 || this.time - c.born > 3) {
            c.still = this.time;
            c.yaw = Math.atan2(c.vx, c.vz) + (Math.random() - 0.5) * 1.2;
          } else {
            c.vy = hit * 0.32;
            c.vx *= 0.45;
            c.vz *= 0.45;
            c.spin *= 0.5;
          }
        }
      }
      // Pose: in the air, tumbling about its axis; still, on its side (the case's +y laid along the ground).
      if (c.still < 0) {
        _q.setFromAxisAngle(c.ax, c.turn).multiply(_q2.setFromAxisAngle(_z, Math.PI / 2));
      } else {
        _q.setFromAxisAngle(_y, c.yaw).multiply(_q2.setFromAxisAngle(_x, Math.PI / 2));
      }
      const sink = c.still >= 0 ? Math.max(0, Math.min(1, (this.time - c.still - this.linger) / 0.5)) : 0;
      _p.set(c.x, c.y - sink * c.r * 2.2, c.z);
      _s.set(c.r * 2, c.len, c.r * 2).multiplyScalar(1 - sink * 0.6);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
      this.mesh.setColorAt(i, kind(c));
    }
    this.mesh.count = L.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshStandardMaterial).dispose();
    this.mesh.dispose();
  }
}
