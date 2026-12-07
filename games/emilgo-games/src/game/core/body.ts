// The body every mode shares (SPEC-V3 §1.1): a person's movement state and
// the one movement kernel that moves them for a fixed step — walk, run,
// sprint and stamina, jump, crouch, prone, the slide, stun, solid walls. The
// referees (server and Solo) and the online client's prediction all call
// moveContestant, so a body moves identically everywhere. Judging, finishing
// and collisions between people stay with each mode's referee.
//
// Moved out of rules.ts unchanged (Phase 1); rules.ts re-exports all of it.

import { DEFAULT_COURSE, FIELD, MOVE, RULES, type Course, type Stance } from "../../config";
import { modsOf, NO_BOOST, type BoostMods } from "../../shop/boosts";
import type { ActKind } from "../combat";
import { collideWalls } from "../pens";
import type { Space } from "./space";

/** v8 (A14): pushing more than this far (radians) to the side of where the camera looks is a strafe. */
const STRAFE_AT = 0.5;

/** 7 Dec 2026: how long a jump press waits for the body to be able to jump (s). */
const JUMP_BUFFER = 0.35;
/** 7 Dec 2026: how far above the floor (m), just off an edge and falling slowly, a jump still takes. */
const COYOTE = 0.3;

export type Status = "alive" | "finished" | "eliminated";
/**
 * moved: caught by the doll; time: the clock ran out; noball: every ball was
 * banked without yours. Open worlds (SPEC-V3): zone: the sky laser, your
 * exposure full; hazard: a live wire, a fire. v4: shot (guns, a blow), blast (a drum, a car).
 */
export type Cause = "moved" | "time" | "noball" | "zone" | "hazard" | "found" | "shot" | "blast";

export interface Contestant {
  readonly id: string;
  readonly name: string;
  readonly bot: boolean;
  readonly index: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Facing angle: the body faces (sin h, cos h) in x/z. */
  heading: number;
  /** v7: where a player's camera looks (world yaw the body would face), for the backpedal; unset for bots. */
  face?: number;
  status: Status;
  /** Seconds of play when they crossed, or -1. */
  finishTime: number;
  place: number;
  /** Seconds of play when they were caught, or -1. */
  eliminatedAt: number;
  cause: Cause | null;
  /** Requested movement in WORLD space, length 0..1 (1 = full run). */
  inX: number;
  inZ: number;
  /** Height above the floor under you (a jump, a fall) and vertical speed. */
  y: number;
  vy: number;
  /**
   * The floor's own height under you (SPEC-V3 open worlds: a roof, the
   * stairs, a gutter). Always 0 on the flat Red Light, Green Light field.
   */
  h: number;
  /** Current stance (0 stand, 1 crouch, 2 prone) and the one asked for. */
  stance: Stance;
  inStance: Stance;
  /** Seconds left of a stance change in progress (counts as moving). */
  stanceT: number;
  /** Sprint held, and whether actually sprinting now. */
  inSprint: boolean;
  sprinting: boolean;
  /** v6: seconds left of the tactical sprint's opening burst (0: none). */
  tac: number;
  /** v6 max (3.5): swimming (Space.resolve sets it). */
  swim: boolean;
  /** v9: the last dry spot stood on (Space.resolve keeps you out of the water with it). Local, never sent. */
  dry?: { x: number; z: number; h: number };
  /** v6 max: the tactical sprint asked for (a double push of sprint), and whether this sprint has had its burst. */
  inTac: boolean;
  tacDone: boolean;
  /** 0..1. Sprinting spends it; it refills after a short rest. */
  stamina: number;
  /** Seconds since the last sprint (refill delay). */
  rested: number;
  /** Jump requests: a counter, so a repeated or lost message can't double or drop one. */
  inJump: number;
  jumpSeen: number;
  /** 7 Dec 2026: seconds a jump press is still waiting to be taken (pressed in the air, or standing up). */
  jumpBuf: number;
  /** Attack requests: (counter << 2) | kind (1 fist, 2 slap, 3 push). Grab requests: a counter. */
  inAttack: number;
  attackSeen: number;
  inGrab: number;
  grabSeen: number;
  /** The ball held (index), or −1. */
  ball: number;
  /** Seconds left: stunned (can't steer), forgiven by the doll, mid-action, before attacking again. */
  stun: number;
  forgive: number;
  act: number;
  cool: number;
  /** What the current action is (animation). */
  actKind: ActKind;
  /** Seconds left of a slide (sprint, then crouch). */
  slide: number;
  /** v9: jumps chained so far (bunny-hop), and seconds on the ground since the last landing. */
  hop: number;
  ground: number;
  /** Furthest distance past the start line, metres. */
  progress: number;
  /**
   * Extra seconds before movement counts against THIS contestant once she is
   * watching. Online, the server sets it to the player's measured round trip
   * (capped): they saw her turn late and their "stop" arrived late, so they get
   * exactly that time back. Always 0 offline.
   */
  graceBonus: number;
  /** CP boosts this round (shop/boosts.ts): NO_BOOST in staked matches and for CPUs. */
  bst: Readonly<BoostMods>;
  /** Iron Grip: hits left this round that won't knock the ball loose. */
  grip: number;
}

/** A fresh contestant's movement state (shared by the referee and the online client). */
type Motion = "bst" | "grip" | "y" | "vy" | "h" | "stance" | "inStance" | "stanceT" | "inSprint" | "sprinting" | "tac" | "inTac" | "tacDone" | "swim" | "stamina" | "rested" | "inJump" | "jumpSeen" | "jumpBuf" | "inAttack" | "attackSeen" | "inGrab" | "grabSeen" | "ball" | "stun" | "forgive" | "act" | "cool" | "actKind" | "slide" | "hop" | "ground";

export function freshMotion(): Pick<Contestant, Motion> {
  return {
    bst: NO_BOOST, grip: 0, y: 0, vy: 0, h: 0, stance: 0, inStance: 0, stanceT: 0, inSprint: false, sprinting: false, tac: 0, inTac: false, tacDone: false, swim: false, stamina: 1, rested: 9, inJump: 0, jumpSeen: 0, jumpBuf: 0,
    inAttack: 0, attackSeen: 0, inGrab: 0, grabSeen: 0, ball: -1, stun: 0, forgive: 0, act: 0, cool: 0, actKind: "", slide: 0, hop: 0, ground: 9,
  };
}

/** A contestant's CP boosts for the round (the referee's, the online client's, the replay's copy alike). */
export function setBoosts(c: Contestant, ids: readonly string[] | undefined): void {
  c.bst = modsOf(ids);
  c.grip = c.bst.grip;
}

/** Moving, as the eye sees it: on the move, in the air, changing stance, swinging or picking up. */
export function isMoving(c: Contestant): boolean {
  return Math.hypot(c.vx, c.vz) > RULES.tolerance || c.y > 0.02 || c.stanceT > 0 || c.act > 0;
}

/**
 * One contestant's movement for one fixed step: stick and buttons → speed →
 * velocity → position, clamped to the street, facing where they go. Shared by
 * the referee and by the online client's prediction, so both move a runner
 * identically. Finishing, collisions and judging are NOT here — only the
 * referee does those.
 */
/**
 * The ground and the air this match (a weekly mutator, SPEC-V3 §10.13):
 * `grav` × gravity (Juju Day: lower, so jumps go higher and hang), `slip` ×
 * how fast you speed up and slow down (Rainy Season: less, so you slide).
 */
export interface MoveEnv {
  grav: number;
  slip: number;
  /** v6: the tactical sprint's burst (Free For All). */
  tac?: boolean;
}
export const NORMAL_ENV: Readonly<MoveEnv> = { grav: 1, slip: 1 };

/**
 * `laden` (v7 H4, Treasure Hunt's heavy loot): too much carried to sprint or
 * slide this step; walking and running as usual (the speed share is the bst's).
 */
export function moveContestant(c: Contestant, dt: number, course: Course = DEFAULT_COURSE, space: Space | null = null, env: Readonly<MoveEnv> = NORMAL_ENV, laden = false): void {
  if (c.status === "eliminated") return;

  if (c.stun > 0) c.stun = Math.max(0, c.stun - dt);
  if (c.forgive > 0) c.forgive = Math.max(0, c.forgive - dt);
  if (c.act > 0) {
    c.act = Math.max(0, c.act - dt);
    if (c.act === 0) c.actKind = "";
  }
  if (c.cool > 0) c.cool = Math.max(0, c.cool - dt);

  let ix = c.inX;
  let iz = c.inZ;
  let wantStance = c.inStance;
  let wantSprint = c.inSprint && !laden;
  if (c.status === "finished") {
    // Walk on into the safe zone, then stand still. Input is ignored.
    ix = 0;
    iz = c.z > course.safeZ ? -0.5 : 0;
    wantStance = 0;
    wantSprint = false;
    c.jumpSeen = c.inJump;
    c.jumpBuf = 0;
  } else if (c.stun > 0) {
    // Hit or shoved: sliding, not steering. Requests made now are dropped.
    ix = iz = 0;
    wantStance = c.stance;
    wantSprint = false;
    c.jumpSeen = c.inJump;
    c.jumpBuf = 0;
  }
  const grounded = c.y <= 0 && c.vy <= 0;

  // ── Slide: crouching out of a sprint carries you on, low, for a moment ──
  if (c.slide > 0) {
    c.slide = Math.max(0, c.slide - dt);
    const sp = Math.hypot(c.vx, c.vz);
    // Slowing evenly from where it started to a crouch's pace; no steering.
    const want = MOVE.crouch + (MOVE.sprint * MOVE.slideBoost - MOVE.crouch) * (c.slide / MOVE.slideTime);
    if (sp > 1e-3) {
      c.vx *= want / sp;
      c.vz *= want / sp;
    }
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    bound(c, course, space);
    c.progress = Math.max(c.progress, FIELD.startZ - c.z);
    if (c.stanceT > 0) c.stanceT = Math.max(0, c.stanceT - dt);
    return;
  }
  if (c.status === "alive" && c.sprinting && !laden && grounded && c.stance === 0 && wantStance > 0 && c.stanceT === 0 && Math.hypot(c.vx, c.vz) > MOVE.run) {
    c.slide = MOVE.slideTime;
    c.sprinting = false;
    c.stance = 1;
    c.stanceT = MOVE.stanceTime;
    return;
  }

  // ── Stance: one step at a time (prone ↔ crouch ↔ stand), never in the air ──
  if (c.stanceT > 0) c.stanceT = Math.max(0, c.stanceT - dt);
  if (c.stanceT === 0 && grounded && wantStance !== c.stance) {
    c.stance = (c.stance + (wantStance > c.stance ? 1 : -1)) as Stance;
    c.stanceT = MOVE.stanceTime;
  }

  // ── Jump: standing, on the ground, once per request ──
  // 7 Dec 2026 (the owner: "The jump button bearly work just works once in a while"): a press used to count only on
  // the very step it arrived, standing still on the ground: pressed in the air (the jump lasts 0.67 s), a moment
  // before landing, or while standing up from a crouch, it was thrown away. Now a press waits up to JUMP_BUFFER s
  // for the body to be able to jump, and walking off an edge leaves COYOTE m in which a jump still takes.
  if (c.inJump !== c.jumpSeen) {
    c.jumpSeen = c.inJump;
    c.jumpBuf = JUMP_BUFFER;
  }
  const footed = grounded || (c.y < COYOTE && c.vy <= 0 && c.vy > -5);
  if (c.jumpBuf > 0) {
    // (v6 max: not swimming.)
    if (footed && c.stance === 0 && !c.swim) {
      c.jumpBuf = 0;
      // v9 (the owner: "tap the jump button repeatedly while moving forward ... gaining a little more height with
      // each successive tap up to a cap"): a jump taken within MOVE.hopWindow of landing, at a run or faster,
      // chains; each link adds MOVE.hopGain of the height, up to MOVE.hopMax links.
      const chain = c.ground <= MOVE.hopWindow && Math.hypot(c.vx, c.vz) >= MOVE.run * 0.9;
      c.hop = chain ? Math.min(MOVE.hopMax, c.hop + 1) : 0;
      c.vy = Math.sqrt(2 * MOVE.gravity * MOVE.jumpHeight * (1 + MOVE.hopGain * c.hop));
    } else c.jumpBuf = Math.max(0, c.jumpBuf - dt);
  }
  if (c.y > 0 || c.vy > 0) {
    // Exact for constant gravity, so the peak is the same at any step size.
    const g = MOVE.gravity * env.grav;
    c.y += c.vy * dt - 0.5 * g * dt * dt;
    c.vy -= g * dt;
    if (c.y <= 0) {
      c.y = 0;
      c.vy = 0;
      c.ground = 0;
    }
  } else if (c.ground < 9) c.ground += dt;

  // ── Speed from the stick, the stance and the sprint ──
  const m = Math.hypot(ix, iz);
  // v7: pushing back from where the camera looks: a backpedal, still facing it (COD-style), slower, no sprint.
  let back = false;
  // v8 (A14), the COD strafe: pushing sideways from where the camera looks keeps the torso and face forward (the
  // legs carry it sideways). A sprint still turns the body to where it runs.
  let strafe = false;
  if (c.face !== undefined && m > 0.1 && c.stance < 2) {
    const d = Math.atan2(ix, iz) - c.face;
    const a = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    back = a > MOVE.backAt;
    if (back) wantSprint = false;
    strafe = !back && a > STRAFE_AT && !wantSprint;
  }
  const bst = c.bst;
  let top: number = c.stance === 2 ? MOVE.prone * bst.crouch : c.stance === 1 ? MOVE.crouch * bst.crouch : (m < MOVE.runAt ? MOVE.walk * (m / MOVE.runAt) : MOVE.run) * bst.speed;
  if (c.stance === 0 && m >= MOVE.runAt) {
    const can = c.sprinting ? c.stamina > 0 : c.stamina >= MOVE.sprintMin;
    const was = c.sprinting;
    c.sprinting = wantSprint && can;
    // v6 max (2.3, COD-style): a double push of sprint (inTac) opens the tactical burst, once a sprint, with stamina to spare.
    void was;
    if (env.tac && c.sprinting && c.inTac && !c.tacDone && c.stamina >= MOVE.tacFrom) {
      c.tac = MOVE.tacFor;
      c.tacDone = true;
    }
    if (c.sprinting) top = (c.tac > 0 ? MOVE.tac : MOVE.sprint) * bst.sprint;
  } else {
    c.sprinting = false;
  }
  if (!c.sprinting) {
    c.tac = 0;
    c.tacDone = false;
  }
  else if (c.tac > 0) c.tac = Math.max(0, c.tac - dt);
  if (c.stance > 0 && m > 1e-3) top *= Math.min(1, m / MOVE.runAt + 0.3);
  if (back) top *= MOVE.back;
  if (c.sprinting) {
    c.stamina = Math.max(0, c.stamina - dt / (MOVE.sprintFor * bst.stamina));
    c.rested = 0;
  } else {
    c.rested += dt;
    if (c.rested >= MOVE.refillDelay) c.stamina = Math.min(1, c.stamina + (dt * bst.refill) / MOVE.refillIn);
  }
  const speed = m < 1e-3 ? 0 : top;
  const tx = m < 1e-3 ? 0 : (ix / m) * speed;
  const tz = m < 1e-3 ? 0 : (iz / m) * speed;

  let dvx = tx - c.vx;
  let dvz = tz - c.vz;
  const dv = Math.hypot(dvx, dvz);
  const current = Math.hypot(c.vx, c.vz);
  const rate = (c.y > 0 ? MOVE.airAccel : speed >= current ? MOVE.accel : MOVE.decel) * env.slip * dt;
  if (dv > rate) {
    dvx *= rate / dv;
    dvz *= rate / dv;
  }
  c.vx += dvx;
  c.vz += dvz;
  if (Math.hypot(c.vx, c.vz) < 1e-3) {
    c.vx = 0;
    c.vz = 0;
  }

  c.x += c.vx * dt;
  c.z += c.vz * dt;
  bound(c, course, space);

  // Face where you are going; keep the last facing when standing still (or knocked back). Backpedalling, face the camera's way.
  const sp = Math.hypot(c.vx, c.vz);
  if (sp > 0.3 && c.stun <= 0) {
    const want = back || (strafe && !c.sprinting) ? c.face! : Math.atan2(c.vx, c.vz);
    let d = want - c.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const maxTurn = MOVE.turnRate * dt;
    c.heading += Math.max(-maxTurn, Math.min(maxTurn, d));
  }

  c.progress = Math.max(c.progress, FIELD.startZ - c.z);
}

/**
 * Keep a body where it may be: on the Red Light, Green Light field, its
 * corridor and the pens' walls; in an open world, its Space (walls, floors,
 * stairs, ledges, water, the edge of the world).
 */
function bound(c: Contestant, course: Course, space: Space | null): void {
  if (space) {
    // v9: a body keeps its last dry spot (Space.resolve: nobody walks into water), from its first dry step.
    if (!c.dry && !space.floorAt(c.x, c.z, c.h).deep) c.dry = { x: c.x, z: c.z, h: c.h };
    space.resolve(c, MOVE.radius);
    return;
  }
  clampToField(c, course);
  if (course.walls.length) collideWalls(c, course.walls, MOVE.radius);
}

export function clampToField(c: Contestant, course: Course = DEFAULT_COURSE): void {
  const lim = course.halfWidth - MOVE.radius;
  if (c.x > lim) { c.x = lim; c.vx = Math.min(0, c.vx); }
  if (c.x < -lim) { c.x = -lim; c.vx = Math.max(0, c.vx); }
  if (c.z > course.backLimitZ) { c.z = course.backLimitZ; c.vz = Math.min(0, c.vz); }
  if (c.z < course.safeZ - 2) { c.z = course.safeZ - 2; c.vz = Math.max(0, c.vz); }
}
