// v10 (row 4, the owner: "enhance the aim to be concentrated on the subject … add stability to the aim when
// shooting"): CODM-style aim assist, on the phone only (the server still referees every shot from the aim it's sent).
//
//   slowdown   with an enemy under the crosshair, your look input is slowed (down to 55% at the centre of the
//              body), so a flick doesn't fly past them
//   tracking   while you aim down the sights or fire, the view follows the target's motion across your screen (its
//              run, and your own strafe), at up to TRACK_MAX radians a second: it never snaps, and it lets go the
//              moment they leave the cone or a wall comes between you
//   steadiness while tracking, the gun's sideways kick is cut (STEADY_SIDE) and its climb a little (STEADY_UP)
//
// Only enemies in sight and in range; never someone in smoke or a rival in your colours (the caller filters).
// Settings → Controls → Aim assist turns it off. Nothing allocated per frame.

/** The cone (radians) round a target where the assist acts, from its angular size: at least, at most. */
const CONE_MIN = 0.035;
const CONE_MAX = 0.12;
/** How wide a body counts as (m), and how far the cone reaches past it (× its angular half-width). */
const BODY = 0.45;
const CONE_K = 2.2;
/** The slowdown at the centre of the cone (look input × this). */
const SLOW = 0.55;
/** Of the target's motion across the screen, how much the view follows; the fastest it may turn for it (rad/s). */
const TRACK = 0.6;
const TRACK_MAX = 1.2;
/** Recoil while tracking: × this sideways, × this up. */
export const STEADY_SIDE = 0.4;
export const STEADY_UP = 0.85;

export interface AssistTarget {
  /** Stable id (a body's index), so tracking follows one target frame to frame. */
  id: number;
  x: number;
  /** The aim point's height (the chest). */
  y: number;
  z: number;
}

export interface AssistOut {
  /** Look input × this. */
  scale: number;
  /** Turn the view by this much (rad; the rig's yaw and pitch conventions). */
  dYaw: number;
  dPitch: number;
  /** 0 … 1: how steady the gun is held (1: tracking a target). */
  steady: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class AimAssist {
  enabled = true;
  private lock = -1;
  private lastYaw = 0;
  private lastPitch = 0;
  private readonly out: AssistOut = { scale: 1, dYaw: 0, dPitch: 0, steady: 0 };

  /**
   * Every frame, before the look input is applied. `o`: the camera; `yaw`/`pitch`: where the crosshair points
   * (positive pitch looks down, yaw 0 looks along −z); `engaged`: firing or down the sights; `range`: the gun's;
   * `clear`: is the line from the camera to a point open.
   */
  update(
    dt: number,
    o: { x: number; y: number; z: number },
    yaw: number,
    pitch: number,
    targets: readonly AssistTarget[],
    engaged: boolean,
    range: number,
    clear: (x: number, y: number, z: number, d: number) => boolean,
  ): AssistOut {
    const out = this.out;
    out.scale = 1;
    out.dYaw = 0;
    out.dPitch = 0;
    out.steady = 0;
    if (!this.enabled) {
      this.lock = -1;
      return out;
    }
    let best: AssistTarget | null = null;
    let bestK = 1;
    let bestYaw = 0;
    let bestPitch = 0;
    for (const t of targets) {
      const px = t.x - o.x;
      const py = t.y - o.y;
      const pz = t.z - o.z;
      const d = Math.hypot(px, py, pz);
      if (d < 1 || d > range) continue;
      const ty = Math.atan2(-px, -pz);
      const tp = Math.asin(-py / d);
      const cone = Math.min(CONE_MAX, Math.max(CONE_MIN, Math.atan(BODY / d) * CONE_K));
      const k = Math.hypot(wrap(ty - yaw), tp - pitch) / cone;
      // The one nearest the crosshair (the locked one wins a tie), in sight.
      if (k < bestK || (k === bestK && t.id === this.lock)) {
        if (!clear(t.x, t.y, t.z, d)) continue;
        best = t;
        bestK = k;
        bestYaw = ty;
        bestPitch = tp;
      }
    }
    if (!best) {
      this.lock = -1;
      return out;
    }
    out.scale = SLOW + (1 - SLOW) * bestK;
    if (engaged && best.id === this.lock && dt > 0) {
      // Follow its motion across the screen since the last frame (theirs and yours), capped.
      const cap = TRACK_MAX * dt;
      out.dYaw = Math.max(-cap, Math.min(cap, wrap(bestYaw - this.lastYaw) * TRACK));
      out.dPitch = Math.max(-cap, Math.min(cap, (bestPitch - this.lastPitch) * TRACK));
      out.steady = 1 - bestK;
    }
    this.lock = best.id;
    this.lastYaw = bestYaw;
    this.lastPitch = bestPitch;
    return out;
  }
}
