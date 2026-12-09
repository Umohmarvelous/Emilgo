// Touch, mouse and keyboard.
//
// Sticks (SPEC-V2 §3.3, §4: 1 px solid white, a centre dot, no text, a 10%
// dead zone; size and opacity in Settings):
//   move   left half — appears wherever the thumb lands, gone when it lifts;
//          a small push walks, a full push runs; LET GO = FREEZE; a quick
//          double-tap of the stick starts a sprint
//   look   right half — a touchpad (v4 Phase 1): the camera turns by how far
//          the thumb travels, faster for a quick flick (an acceleration
//          curve), after a small dead zone so a tap stays a tap. Nothing is
//          drawn unless "show touch point" is on; nothing snaps back or
//          re-centres; a drag that starts on FIRE also aims.
//   v4: the move stick sits fixed in the corner (1 px white outline), or
//   floats where the thumb lands (Settings).
// "Swap sticks" mirrors the halves and the buttons.
//
// Buttons, icons only (SPEC-V2 §3.1): sprint above the move stick, with your
// stamina round it (toggle, hold or auto, in Settings); bottom right jump,
// crouch (tap; hold for prone; while sprinting: a slide), emote (hold for the
// wheel), chat and quick chat. Bottom centre, only when they apply (§2.4):
// fist, slap and push with someone within 2 m; grab with a free ball in reach.
//
// Keyboard: WASD/arrows move, Shift sprint, Space jump, C crouch (hold: prone),
// V first person, Q/E look, T chat, G emotes, Y quick chat, 1/2/3 fist/slap/
// push, F grab, Tab scoreboard (hold), M map, K kill feed, Esc/P pause.
// Nothing is hover-only (Lagos Life review checklist §03).
//
// Free For All (layout "ffa", SPEC-V3 §4): the bottom-centre buttons are
// always there in play — fist, slap, push, grab and brace (held); while you
// hold someone in a clinch, fist, slap and push become Throw, Trip and Drag.
// Keys: F fist, R slap, X push, Q grab, Ctrl brace (held), E interact (hold
// to open a crate), B the backpack, 1–0 use a slot (Shift: drop it); with
// the mouse taken, left click a fist and right click a brace (held).
//
// In a car (vehicles, Phase 5): the stick drives; jump is the horn (Space);
// sprint, crouch and the emotes go; a radio button (N) changes the station;
// slap (R) shows only while someone is pulling at your door.

import { gameSize, toGame } from "../ui/rotate";
import { ATTACK_KINDS, MOVE, type AttackKind, type Stance } from "../config";
import { hudIcon, icon } from "../ui/icons";
import { applySpots, placeClusters, type CtlId, type CtlSpot } from "./layout";

export interface Vec2 {
  x: number;
  y: number;
}

const SIZES = { small: 100, medium: 120, large: 144 } as const;
const DEAD = 0.1;
/** Touch look: radians per px of thumb travel at sensitivity 1 with a slow thumb (0.12°). */
const PAD_BASE = (0.12 * Math.PI) / 180;
/** Thumb speed (px per ms): below V0 no boost, from V1 the full boost (smoothstep between). */
const PAD_V0 = 0.15;
const PAD_V1 = 1.2;
/** E3 (8 Dec 2026 night, the owner: "turn to my back easily ... while i run just like CODM"): a flick's boost, × the
 *  acceleration setting (classic 1.4 → ×3.7 for a quick flick: half a turn in ~400 px, one thumb sweep). */
const PAD_FLICK = 1.9;
/** The turn-around button: half a turn in this long (s). */
const TURN_S = 0.16;

/** One finger on the touchpad. */
interface PadTouch {
  x: number;
  y: number;
  t: number;
  /** Travel so far while still inside the dead zone. */
  travelled: number;
  live: boolean;
}
const DOUBLE_TAP_MS = 320;
const PRONE_HOLD_MS = 420;

interface StickState {
  id: number | null;
  ox: number;
  oy: number;
  x: number;
  y: number;
  el: HTMLElement;
  knob: HTMLElement;
}

export class Controls {
  private on = false;
  /** Controls answer only in play; turning them off also gives the mouse back. */
  get enabled(): boolean {
    return this.on;
  }
  set enabled(on: boolean) {
    this.on = on;
    if (!on) this.unlockPointer();
    this.placeMoveHome();
  }
  /**
   * Desktop mouse (SPEC-V3): "lock" takes the pointer on a click (the cursor
   * hides, the mouse turns the camera, Esc gives it back); "stick" makes a
   * mouse drag on the look side a virtual right stick, exactly as a thumb.
   */
  mouseMode: "lock" | "stick" = "lock";
  /** Called when the pointer is taken or given back. */
  onPointerLock: ((locked: boolean) => void) | null = null;
  leftHanded = false;
  /**
   * v5 (3.3, the owner: "one hand on portrait"): held upright, one stick both
   * walks and turns the view (its sideways push turns the camera as you go),
   * and it sits on the side of the hand that holds the phone (the right, or
   * the left with left-handed on): the layout is the mirror of two-thumb
   * portrait. Landscape keeps the two sides: stick left, look right.
   */
  oneThumb = true;
  /** One-thumb mode is on now (on, and the game area is upright). */
  get thumbMode(): boolean {
    const g = gameSize();
    return this.oneThumb && g.h > g.w;
  }
  /** Mirrored now: left-handed, or (exclusive) one-thumb portrait. */
  get lefty(): boolean {
    return this.leftHanded !== this.thumbMode;
  }
  /** One-thumb: full radians a second the camera turns with the stick pushed fully sideways (v6: 2.1 → 2.6, sooner). */
  thumbTurn = 2.6;
  private thumbAt = 0;
  /**
   * v11 (the owner: "I need the camera view moving at the same time the player controls the joystick ... applied in
   * all devices including desktop ... landscape or portrait"): the move stick's sideways push (or A/D, or a pad's
   * stick) turns the view that way on every device and either way up, so the camera swings round behind you as you
   * go and keeps you in sight. On by default; Settings → Controls → "Camera follows the stick".
   */
  stickTurn = true;
  /** Touch look: sensitivity (both axes, and each), acceleration, dead zone (px), the touch point, aim from FIRE. */
  readonly pad = { sens: 1, h: 1, v: 1, accel: 1.4, dead: 3, dot: false, fireAim: true };
  /** The move stick sits fixed in the corner, or floats where the thumb lands. */
  moveFixed = true;
  readonly move: Vec2 = { x: 0, y: 0 };
  readonly look: Vec2 = { x: 0, y: 0 };
  /** Sprint toggled on (button, double-tap or Shift). */
  sprint = false;
  /**
   * v6 max (2.3, COD-style): the tactical sprint, asked for by a double push: sprint pressed twice quickly (button
   * or Shift), a second double-tap of the stick while sprinting, or (auto-sprint) the stick pushed full twice.
   * Ends with the sprint.
   */
  tac = false;
  private sprintPressAt = 0;
  private fullAt = 0;
  private wasFull = false;
  /** The stance asked for. */
  stance: Stance = 0;
  /** Bumped on every jump press. */
  jumps = 0;
  /** Attack requests: (count << 2) | kind (1 fist, 2 slap, 3 push). Grab requests: a count. */
  attacks = 0;
  grabs = 0;
  /** Which game the buttons and keys are for. */
  layout: "rlgl" | "ffa" = "rlgl";
  /** Free For All: brace held (button, Ctrl or the right mouse button). */
  get brace(): boolean {
    return this.braceKey || this.braceTouch || this.braceMouse || this.padHeld.brace;
  }
  private braceKey = false;
  private braceTouch = false;
  private braceMouse = false;
  private finisher = false;
  /** Guns (v4): the trigger held (FIRE buttons, the left mouse button), aiming down the sights, the reload and swap counters. */
  get trigger(): boolean {
    return this.fireTouch > 0 || this.fireMouse || this.firePad || this.fireKey || this.autoTrigger;
  }
  /** F10: the fire key held. */
  private fireKey = false;
  /** F10: the player's keys (input/keymap.ts keyCanon): pressed key → the default key of its action. */
  private canonKeys = new Map<string, string>();
  setKeys(canon: Map<string, string>): void {
    this.canonKeys = canon;
    this.keys.clear();
  }
  /** F10: Settings waiting for a key to bind (the next key pressed goes here, nothing else). */
  captureKey: ((k: string) => void) | null = null;
  private canon(e: KeyboardEvent): string {
    const raw = e.key.toLowerCase();
    return this.canonKeys.get(raw) ?? raw;
  }
  /** v8 (A16): a gamepad's right trigger held, its aim trigger, its buttons last frame, and when it was last read. */
  private firePad = false;
  private adsPad = false;
  private padPrev: boolean[] = [];
  private readonly gpMove = { x: 0, y: 0 };
  private readonly padLook = { x: 0, y: 0 };
  private padHeld = { sprint: false, crouchAt: 0, interact: false, board: false, brace: false };
  /** v8 (A16): a gamepad was used (the session says so once). */
  onGamepad: ((name: string) => void) | null = null;
  private padNamed = "";
  /** v5: auto-shoot, set by the mode each frame (the crosshair is on an enemy and the setting is on). */
  autoTrigger = false;
  ads = false;
  reloads = 0;
  swaps = 0;
  private fireTouch = 0;
  private fireMouse = false;
  private adsMouse = false;
  /** Free For All with guns: the FIRE buttons, ADS and reload. */
  readonly gunpad: HTMLDivElement;
  private readonly fireBtn: HTMLButtonElement;
  private readonly fireLBtn: HTMLButtonElement;
  private readonly adsBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private guns = false;
  /** Free For All: interact pressed and released (E). */
  onInteract: ((down: boolean) => void) | null = null;
  /** Free For All: the backpack (B), and a slot used or dropped (1–0, Shift). */
  onPack: (() => void) | null = null;
  onSlot: ((slot: number, drop: boolean) => void) | null = null;
  readonly actions: HTMLDivElement;
  /** Above the move stick: sprint, with your stamina round it (SPEC-V2 §3.2). */
  readonly moveSide: HTMLDivElement;
  /** The bottom-centre buttons (fist, slap, push, grab), shown only when they apply. */
  readonly vitals: HTMLDivElement;
  private readonly attackBtns: HTMLButtonElement[] = [];
  private readonly grabBtn: HTMLButtonElement;
  private readonly braceBtn: HTMLButtonElement;
  readonly chatBtn: HTMLButtonElement;
  private readonly jumpBtn: HTMLButtonElement;
  private readonly crouchBtn: HTMLButtonElement;
  private readonly sprintBtn: HTMLButtonElement;
  private readonly emoteBtn: HTMLButtonElement;
  private readonly radioBtn: HTMLButtonElement;
  private driving: "driver" | "rider" | null = null;
  /** In a car: the radio's next station. */
  onRadio: (() => void) | null = null;
  readonly quickBtn: HTMLButtonElement;
  private readonly stamRing: SVGCircleElement;
  /** The stick's radius in px (Settings: small, medium, large). */
  private radius = 60;
  private sprintMode: "toggle" | "hold" | "auto" = "toggle";
  /** v11: sprint turned on standing still: it holds until the next run starts (then a stop ends it as before). */
  private sprintArmed = false;
  private autoSprint = false;
  private readonly keys = new Set<string>();
  private readonly sticks: { move: StickState; look: StickState };
  private firstInput: (() => void) | null = null;
  private lastMoveTap = 0;
  private shiftSprint = false;
  private crouchDownAt = 0;
  private crouchTimer = 0;
  private mouseLook: { id: number; x: number; y: number } | null = null;
  /** Fingers on the touchpad, and the turn they've made since the last frame (radians). */
  private readonly pads = new Map<number, PadTouch>();
  private padYaw = 0;
  /** The turn-around button's turn still to make (radians). */
  private turnLeft = 0;
  private readonly turnBtn: HTMLButtonElement;
  private padPitch = 0;
  private padAt = -1e9;
  onPauseKey: (() => void) | null = null;
  onFirstPerson: (() => void) | null = null;
  onChat: (() => void) | null = null;
  onQuick: (() => void) | null = null;
  onScoreboard: ((open: boolean) => void) | null = null;
  onMap: (() => void) | null = null;
  onFeed: (() => void) | null = null;
  /** Emote wheel: open (with the pointer id) and closed. */
  onWheel: ((open: boolean, x: number, y: number) => void) | null = null;
  onWheelMove: ((x: number, y: number) => void) | null = null;

  constructor(
    private readonly surface: HTMLElement,
    moveEl: HTMLElement,
    lookEl: HTMLElement,
  ) {
    const make = (el: HTMLElement): StickState => ({ id: null, ox: 0, oy: 0, x: 0, y: 0, el, knob: el.querySelector(".knob") as HTMLElement });
    this.sticks = { move: make(moveEl), look: make(lookEl) };

    // Action buttons.
    this.actions = document.createElement("div");
    this.actions.className = "actions";
    const btn = (cls: string, ico: string, aria: string) => {
      const b = document.createElement("button");
      b.className = `abtn ${cls}`;
      b.dataset.ui = "1";
      b.setAttribute("aria-label", aria);
      // Icons only: no words on the game screen (SPEC-V2 §3.6).
      b.innerHTML = icon(ico, "", cls === "jump" ? 24 : 22);
      this.actions.append(b);
      return b;
    };
    this.sprintBtn = btn("sprint", "c-sprint", "Sprint");
    this.emoteBtn = btn("emote", "c-emote", "Emotes (hold)");
    this.chatBtn = btn("chat", "c-chat", "Chat");
    this.quickBtn = btn("quick", "c-ping", "Quick chat");
    this.chatBtn.insertAdjacentHTML("beforeend", `<i class="dot-badge"></i>`);
    this.crouchBtn = btn("crouch", "c-crouch", "Crouch (hold to lie down)");
    this.jumpBtn = btn("jump", "c-jump", "Jump");
    this.chatBtn.hidden = true;
    // v4 rework: every control is placed by the layout (layout.ts), boxes and circles.
    const tag = (b: HTMLElement, id: CtlId) => (b.dataset.ctl = id);
    tag(this.sprintBtn, "sprint");
    tag(this.emoteBtn, "emote");
    tag(this.chatBtn, "chat");
    tag(this.quickBtn, "quick");
    tag(this.crouchBtn, "crouch");
    tag(this.jumpBtn, "jump");
    // Your stamina, round the sprint button.
    // v10 (row 8): the filled HUD icons (CODM's style, our own drawing).
    this.sprintBtn.innerHTML = hudIcon("sprint", 30);
    this.crouchBtn.innerHTML = hudIcon("crouch", 32);
    this.jumpBtn.innerHTML = hudIcon("jump", 32);
    this.sprintBtn.insertAdjacentHTML("beforeend", `<svg class="stam-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" /></svg>`);
    this.stamRing = this.sprintBtn.querySelector("circle")!;
    this.moveSide = document.createElement("div");
    this.moveSide.className = "mside";
    this.moveSide.append(this.sprintBtn);

    this.vitals = document.createElement("div");
    this.vitals.className = "vitals";
    const vbtn = (ico: string, aria: string) => {
      const b = document.createElement("button");
      b.className = "abtn vbtn";
      b.dataset.ui = "1";
      b.setAttribute("aria-label", aria);
      b.innerHTML = icon(ico, "", 24);
      b.hidden = true;
      this.vitals.append(b);
      return b;
    };
    for (const k of ATTACK_KINDS) this.attackBtns.push(vbtn(k, k[0].toUpperCase() + k.slice(1)));
    this.grabBtn = vbtn("grab", "Grab the ball");
    this.braceBtn = vbtn("brace", "Brace (hold)");
    this.radioBtn = vbtn("radio", "Radio");
    ATTACK_KINDS.forEach((k, i) => (this.attackBtns[i].dataset.ctl = k));
    this.grabBtn.dataset.ctl = "grab";
    this.braceBtn.dataset.ctl = "brace";
    this.radioBtn.dataset.ctl = "radio";

    // Guns (v4): FIRE where the right thumb rests (a drag from it also aims), a second on the left, ADS, reload.
    this.gunpad = document.createElement("div");
    this.gunpad.className = "gunpad";
    this.gunpad.hidden = true;
    const gbtn = (cls: string, ico: string, aria: string, size: number) => {
      const b = document.createElement("button");
      b.className = `abtn ${cls}`;
      b.dataset.ui = "1";
      b.setAttribute("aria-label", aria);
      b.innerHTML = icon(ico, "", size);
      this.gunpad.append(b);
      return b;
    };
    this.fireBtn = gbtn("fire", "c-fire", "Fire", 30);
    this.fireLBtn = gbtn("fireL", "c-fire", "Fire", 22);
    this.adsBtn = gbtn("ads", "c-ads", "Aim down the sights", 24);
    this.reloadBtn = gbtn("reload", "c-reload", "Reload", 20);
    this.fireBtn.dataset.ctl = "fire";
    this.fireLBtn.dataset.ctl = "fireL";
    this.adsBtn.dataset.ctl = "ads";
    this.reloadBtn.dataset.ctl = "reload";
    this.turnBtn = gbtn("turn", "refresh", "Turn around", 22);
    this.turnBtn.dataset.ctl = "turn";
    for (const c of [this.actions, this.moveSide, this.vitals, this.gunpad]) c.classList.add("arranged");
    this.aimFrom(this.fireBtn);
    this.aimFrom(this.fireLBtn);

    const press = (b: HTMLElement, down: (e: PointerEvent) => void, up?: (e: PointerEvent) => void) => {
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.touched();
        if (!this.enabled) return;
        b.classList.add("down");
        try {
          b.setPointerCapture(e.pointerId);
        } catch {
          /* fine */
        }
        // FIRE (and the gun): a drag that starts here also aims.
        if (b.dataset.aim === "1" && this.pad.fireAim) this.padStart(e.pointerId, toGame(e.clientX, e.clientY));
        down(e);
      });
      b.addEventListener("pointermove", (e) => {
        if (this.pads.has(e.pointerId)) this.padMove(e.pointerId, toGame(e.clientX, e.clientY));
      });
      const end = (e: PointerEvent) => {
        b.classList.remove("down");
        this.padEnd(e.pointerId);
        up?.(e);
      };
      b.addEventListener("pointerup", end);
      b.addEventListener("pointercancel", end);
    };
    press(this.jumpBtn, () => this.jump());
    for (const b of [this.fireBtn, this.fireLBtn]) {
      press(
        b,
        () => this.fireTouch++,
        () => (this.fireTouch = Math.max(0, this.fireTouch - 1)),
      );
    }
    press(this.adsBtn, () => this.setAds(!this.ads));
    press(this.turnBtn, () => {
      if (this.enabled && this.turnLeft <= 0) this.turnLeft = Math.PI;
    });
    press(this.reloadBtn, () => this.reload());
    press(this.radioBtn, () => this.onRadio?.());
    ATTACK_KINDS.forEach((k, i) => press(this.attackBtns[i], () => this.attack(k)));
    press(this.grabBtn, () => this.grab());
    press(
      this.braceBtn,
      () => (this.braceTouch = true),
      () => (this.braceTouch = false),
    );
    press(
      this.sprintBtn,
      () => {
        const t = performance.now();
        const dbl = t - this.sprintPressAt < DOUBLE_TAP_MS;
        this.sprintPressAt = t;
        // v9 (the owner: "pressing that same sprint/slide input again while sprinting should trigger a smooth,
        // low tactical slide"): sprinting, sprint again is the slide (hold mode: a quick second press).
        if (this.sprint && this.sprintMode !== "hold" && this.slideFromSprint()) return;
        if (dbl && this.sprintMode === "hold" && this.stance === 0) {
          this.setSprint(true);
          this.slideFromSprint();
        } else if (this.sprintMode === "hold") this.setSprint(true);
        else this.setSprint(!this.sprint);
        // v11 (P2, the owner: "sprint is not working"): the button sits above the move stick, so the thumb that
        // presses it has just left the stick, and the stop below ended the sprint the next frame: it never stayed on.
        // A sprint turned on standing still waits (lit) for the next run.
        this.sprintArmed = this.sprint && !this.move.x && !this.move.y;
      },
      () => this.sprintMode === "hold" && this.setSprint(false),
    );
    this.quickBtn.addEventListener("click", () => this.onQuick?.());
    press(
      this.crouchBtn,
      () => {
        // v7: sprinting, the crouch button is the slide: at once, on the press.
        if (this.slideFromSprint()) return;
        this.crouchDownAt = performance.now();
        clearTimeout(this.crouchTimer);
        // Hold: lie down.
        this.crouchTimer = window.setTimeout(() => this.setStance(2), PRONE_HOLD_MS);
      },
      () => {
        if (this.slid) return void (this.slid = false);
        clearTimeout(this.crouchTimer);
        if (performance.now() - this.crouchDownAt < PRONE_HOLD_MS) this.setStance(this.stance === 0 ? 1 : 0);
      },
    );
    press(
      this.emoteBtn,
      (e) => {
        const p = toGame(e.clientX, e.clientY);
        this.onWheel?.(true, p.x, p.y);
      },
      (e) => {
        const p = toGame(e.clientX, e.clientY);
        this.onWheel?.(false, p.x, p.y);
      },
    );
    this.emoteBtn.addEventListener("pointermove", (e) => {
      const p = toGame(e.clientX, e.clientY);
      this.onWheelMove?.(p.x, p.y);
    });
    this.chatBtn.addEventListener("click", () => this.onChat?.());

    surface.addEventListener("pointerdown", this.down, { passive: false });
    surface.addEventListener("pointermove", this.moveEv, { passive: false });
    surface.addEventListener("pointerup", this.up);
    surface.addEventListener("pointercancel", this.up);
    surface.addEventListener("lostpointercapture", this.up);
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", () => this.reset());
    // A turn of the phone can switch one-thumb on or off: the sides, the boxes and the stick follow.
    window.addEventListener("resize", () => {
      this.setLayout(this.leftHanded, this.moveFixed);
      this.gunpad.classList.toggle("lefty", this.lefty);
    });
    surface.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("mousemove", this.lockedMove);
    // Free For All with the mouse taken: left click a fist, right click a brace.
    // With guns (v4): left fires (held), right aims down the sights (held), the wheel swaps.
    document.addEventListener("mousedown", (e) => {
      if (!this.locked || !this.on || this.layout !== "ffa") return;
      if (this.guns) {
        if (e.button === 0) this.fireMouse = true;
        else if (e.button === 2) {
          this.adsMouse = true;
          this.setAds(true);
        }
        return;
      }
      if (e.button === 0) this.attack("fist");
      else if (e.button === 2) this.braceMouse = true;
    });
    document.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.fireMouse = false;
      if (e.button === 2) {
        this.braceMouse = false;
        if (this.adsMouse) {
          this.adsMouse = false;
          this.setAds(false);
        }
      }
    });
    document.addEventListener("wheel", (e) => {
      if (this.locked && this.on && this.guns && Math.abs(e.deltaY) > 4) this.swap();
    });
    document.addEventListener("pointerlockchange", () => this.onPointerLock?.(this.locked));
  }

  /** The mouse is ours (pointer lock on the game surface). */
  get locked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.surface;
  }

  /**
   * Take the pointer. Raw movement where the browser offers it, so the OS's
   * acceleration never changes how the camera feels; otherwise plain lock.
   */
  private lockPointer(): void {
    const el = this.surface as HTMLElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
    if (!el.requestPointerLock || this.locked) return;
    const plain = (): void => {
      try {
        const r = el.requestPointerLock();
        if (r && typeof r.catch === "function") r.catch(() => {});
      } catch {
        /* the host forbids it: the mouse stays a drag */
      }
    };
    try {
      const r = el.requestPointerLock({ unadjustedMovement: true });
      if (r && typeof r.catch === "function") r.catch(plain);
    } catch {
      plain();
    }
  }

  /** Give the mouse back (the pause menu needs a cursor). */
  releasePointer(): void {
    this.unlockPointer();
  }

  private unlockPointer(): void {
    if (this.locked) {
      try {
        document.exitPointerLock();
      } catch {
        /* fine */
      }
    }
  }

  /** While locked, every mouse movement turns the camera (same path, sensitivity and smoothing as a drag). */
  private lockedMove = (e: MouseEvent): void => {
    if (!this.locked || !this.on) return;
    // Turn a screen delta into the game's own axes when the game is turned on its side.
    const a = toGame(0, 0);
    const b = toGame(e.movementX, e.movementY);
    this.mdx += b.x - a.x;
    this.mdy += b.y - a.y;
  };

  /** Called once, on the very first touch/key — used to unlock audio. */
  onFirstInput(fn: () => void): void {
    this.firstInput = fn;
  }

  /** True while a move stick or move key is held. */
  get moving(): boolean {
    return Math.hypot(this.move.x, this.move.y) > 0.01;
  }

  setLayout(leftHanded: boolean, moveFixed: boolean, ctlLayout = this.ctlLayout): void {
    this.leftHanded = leftHanded;
    this.moveFixed = moveFixed;
    this.ctlLayout = ctlLayout;
    this.actions.classList.toggle("lefty", this.lefty);
    this.moveSide.classList.toggle("lefty", this.lefty);
    this.arrange();
    this.placeMoveHome();
  }

  /** The player's arrangement (settings.ctlLayout), and the spots worked out from it for this screen. */
  private ctlLayout = "";
  private spots: Record<CtlId, CtlSpot> | null = null;
  /** Other HUD parts that carry data-ctl (the interact prompt, the backpack, the weapon panel). */
  readonly extraRoots: HTMLElement[] = [];

  /** Put every control where the layout says (after a resize, a rotation, or a new arrangement). */
  arrange(): void {
    const roots = [this.actions, this.moveSide, this.vitals, this.gunpad, ...this.extraRoots];
    for (const r of roots) this.spots = applySpots(r, this.ctlLayout, this.lefty);
    // v8 (B7): the side clusters, round where FIRE and aim really are (once laid out).
    requestAnimationFrame(() => placeClusters(roots, this.ctlLayout, this.lefty));
  }

  /** The touch look's feel (Settings): sensitivity × each axis, acceleration, dead zone px, the touch point, aim from FIRE. */
  setPad(sens: number, h: number, v: number, accel: number, dead: number, dot: boolean, fireAim: boolean): void {
    Object.assign(this.pad, { sens, h, v, accel, dead, dot, fireAim });
    this.sticks.look.el.classList.add("pad");
  }

  /** Mark a button whose drag also aims (FIRE, the gun). */
  aimFrom(b: HTMLElement): void {
    b.dataset.aim = "1";
  }

  /** Turn per px for a thumb moving at v px/ms: flat for slow aim, rising for a flick. */
  padGain(v: number): number {
    const t = Math.min(1, Math.max(0, (v - PAD_V0) / (PAD_V1 - PAD_V0)));
    return PAD_BASE * this.pad.sens * (1 + PAD_FLICK * this.pad.accel * t * t * (3 - 2 * t));
  }

  /** The touchpad's turn since the last call (radians: x sideways, + right; y, + down). One-thumb: the stick's turn too. */
  consumePad(): Vec2 {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this.thumbAt) / 1000));
    this.thumbAt = now;
    // One-thumb: the sideways part of the stick (past a small dead zone, so walking ahead doesn't drift) turns the
    // view that way, so the camera swings round behind you as you go (v6: from a lighter push, more at once).
    if (this.enabled && (this.thumbMode ? this.sticks.move.id !== null : this.stickTurn && this.move.x !== 0)) {
      const x = this.move.x;
      const k = Math.min(1, Math.max(0, (Math.abs(x) - 0.12) / 0.88));
      this.padYaw += Math.sign(x) * Math.pow(k, 1.35) * this.thumbTurn * this.pad.sens * dt;
    }
    if (this.turnLeft > 0) {
      const step = Math.min(this.turnLeft, (Math.PI / TURN_S) * dt);
      this.padYaw += step;
      this.turnLeft -= step;
    }
    const d = { x: this.padYaw, y: this.padPitch };
    this.padYaw = this.padPitch = 0;
    return d;
  }

  /** Someone is turning the camera: a finger on the touchpad, a look key, or the touchpad's last move under 0.6 s ago. */
  get looking(): boolean {
    return this.pads.size > 0 || Math.abs(this.look.x) > 0.05 || Math.abs(this.look.y) > 0.05 || performance.now() - this.padAt < 600;
  }

  private padStart(id: number, p: Vec2): void {
    if (this.pads.has(id)) return;
    this.pads.set(id, { x: p.x, y: p.y, t: performance.now(), travelled: 0, live: this.pad.dead <= 0 });
    this.showDot(p);
  }

  private padMove(id: number, p: Vec2): void {
    const f = this.pads.get(id);
    if (!f) return;
    const now = performance.now();
    const dx = p.x - f.x;
    const dy = p.y - f.y;
    const dt = Math.max(1, now - f.t);
    f.x = p.x;
    f.y = p.y;
    f.t = now;
    const step = Math.hypot(dx, dy);
    // The dead zone swallows the first few px (a tap stays a tap); the rest of the step that crosses it counts.
    let part = 1;
    if (!f.live) {
      f.travelled += step;
      if (f.travelled < this.pad.dead) return;
      f.live = true;
      part = step > 0 ? (f.travelled - this.pad.dead) / step : 0;
    }
    if (!this.enabled) return;
    const k = this.padGain(step / dt) * part;
    this.padYaw += dx * k * this.pad.h;
    this.padPitch += dy * k * this.pad.v;
    this.padAt = now;
    this.showDot(p);
  }

  private padEnd(id: number): void {
    if (!this.pads.delete(id)) return;
    if (this.pads.size === 0) this.sticks.look.el.classList.remove("on");
  }

  /** The faint touch point (only with "show touch point" on). */
  private showDot(p: Vec2): void {
    const l = this.sticks.look;
    if (!this.pad.dot) return;
    l.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    l.el.classList.add("on");
  }

  /** Stick size and opacity (Settings), and how sprint works. */
  setStyle(size: keyof typeof SIZES, opacity: number, sprintMode: "toggle" | "hold" | "auto"): void {
    const px = SIZES[size];
    this.radius = px / 2;
    for (const s of [this.sticks.move, this.sticks.look]) {
      s.el.style.setProperty("--stick", `${px}px`);
      s.el.style.setProperty("--stick-o", String(opacity));
    }
    this.sprintMode = sprintMode;
    this.autoSprint = sprintMode === "auto";
  }

  /** v7 (H4): carrying too much to sprint or slide: the sprint button greys, with a weight on it. */
  setLaden(on: boolean): void {
    if (this.sprintBtn.classList.contains("laden") === on) return;
    this.sprintBtn.classList.toggle("laden", on);
    this.sprintBtn.setAttribute("aria-label", on ? "Sprint: too heavy" : "Sprint");
  }

  /** Stamina 0…1: the ring round the sprint button and the bar above the move stick. */
  setStamina(v: number, sprinting: boolean): void {
    const c = 188.5; // 2π × 30
    this.stamRing.style.strokeDashoffset = String(c * (1 - v));
    this.sprintBtn.style.setProperty("--stam", v.toFixed(3));
    this.sprintBtn.classList.toggle("low", v < 0.2);
    const bar = this.sticks.move.el.querySelector<HTMLElement>(".bar");
    if (bar) {
      bar.style.setProperty("--v", String(v));
      bar.classList.toggle("show", sprinting || v < 0.999);
    }
  }

  /** Show or hide the in-play buttons (they never show on menus). */
  showActions(on: boolean): void {
    // v10 (row 17): called every frame in a match; the clusters are placed only when the buttons come on (placing
    // reads the layout back: every frame it cost a forced layout or two).
    const was = this.actionsOn;
    this.actionsOn = on;
    this.actions.hidden = !on;
    // Off, the chat button may still stand alone (rooms, results): .play marks the full set.
    this.actions.classList.toggle("play", on);
    this.moveSide.hidden = !on;
    this.vitals.hidden = !on;
    this.gunpad.hidden = !on || !this.guns || !!this.driving;
    if (!on) this.setNear(false, false);
    this.placeMoveHome();
    // v8 (B7): shown, the side clusters can measure where FIRE is.
    if (on && !was) requestAnimationFrame(() => placeClusters([this.actions, this.moveSide, this.vitals, this.gunpad, ...this.extraRoots], this.ctlLayout, this.lefty));
  }
  private actionsOn = false;

  /** Which bottom-centre buttons apply right now: someone in reach to attack, a ball to grab (Free For All: brace with the attacks). */
  setNear(attack: boolean, grab: boolean): void {
    for (const b of this.attackBtns) if (b.hidden === attack) b.hidden = !attack;
    if (this.grabBtn.hidden === grab) this.grabBtn.hidden = !grab;
    const brace = attack && this.layout === "ffa";
    if (this.braceBtn.hidden === brace) this.braceBtn.hidden = !brace;
    this.grabBtn.setAttribute("aria-label", this.layout === "ffa" ? "Grab (clinch)" : "Grab the ball");
  }

  /**
   * In a car (or out: null). The driver's jump is the horn; a rider has no
   * jump; sprint, crouch and the emotes go; the radio comes. `slap`: someone
   * is pulling at your door, so the slap shows.
   */
  setDriving(mode: "driver" | "rider" | null, slap: boolean): void {
    if (mode !== this.driving) {
      this.driving = mode;
      this.jumpBtn.innerHTML = mode === "driver" ? icon("horn", "", 26) : hudIcon("jump", 32);
      this.jumpBtn.setAttribute("aria-label", mode === "driver" ? "Horn" : "Jump");
      this.jumpBtn.hidden = mode === "rider";
      this.crouchBtn.hidden = !!mode;
      this.sprintBtn.hidden = !!mode;
      this.emoteBtn.hidden = !!mode;
      if (mode) {
        this.setSprint(false);
        this.setStance(0);
      }
    }
    if (this.radioBtn.hidden === !!mode) this.radioBtn.hidden = !mode;
    if (mode && !this.gunpad.hidden) this.gunpad.hidden = true;
    if (mode) {
      this.attackBtns.forEach((b, i) => {
        const on = slap && ATTACK_KINDS[i] === "slap";
        if (b.hidden === on) b.hidden = !on;
      });
      if (!this.grabBtn.hidden) this.grabBtn.hidden = true;
      if (!this.braceBtn.hidden) this.braceBtn.hidden = true;
    }
  }

  /** Free For All: holding someone, the attacks finish the clinch (fist Throw, slap Trip, push Drag). */
  setFinisher(on: boolean): void {
    if (on === this.finisher) return;
    this.finisher = on;
    const names = on ? (["throw", "trip", "drag"] as const) : ATTACK_KINDS;
    this.attackBtns.forEach((b, i) => {
      const k = names[i];
      b.innerHTML = icon(k, "", 24);
      b.setAttribute("aria-label", k[0].toUpperCase() + k.slice(1));
      b.classList.toggle("finish", on);
    });
  }

  /** Guns on (Free For All's shooter modes): the gun buttons and keys. */
  setGuns(on: boolean): void {
    this.guns = on;
    if (!on) {
      this.fireTouch = 0;
      this.fireMouse = false;
      this.setAds(false);
    }
    this.gunpad.hidden = !on || this.actions.hidden || !!this.driving;
    this.gunpad.classList.toggle("lefty", this.lefty);
  }

  setAds(on: boolean): void {
    this.ads = on;
    this.adsBtn.classList.toggle("on", on);
  }

  reload(): void {
    this.reloads = (this.reloads + 1) & 15;
  }

  swap(): void {
    this.swaps = (this.swaps + 1) & 15;
  }

  attack(kind: AttackKind): void {
    const n = ((this.attacks >> 2) + 1) & 63;
    this.attacks = (n << 2) | (ATTACK_KINDS.indexOf(kind) + 1);
  }

  grab(): void {
    this.grabs = (this.grabs + 1) & 255;
  }

  setSprint(on: boolean): void {
    this.sprint = on;
    if (!on) this.sprintArmed = false;
    if (!on) this.tac = false;
    this.sprintBtn.classList.toggle("on", on);
    this.sprintBtn.classList.toggle("tac", on && this.tac);
    this.crouchIcon();
  }

  /**
   * v7: a crouch out of a sprint is the slide (the body kernel slides you on, low, MOVE.slideTime); then, as in
   * the runner, you're back on your feet and sprinting. False: not sprinting, an ordinary crouch.
   */
  private slideFromSprint(): boolean {
    if (!this.sprint || this.stance !== 0) return false;
    this.slid = true;
    clearTimeout(this.crouchTimer);
    clearTimeout(this.slideTimer);
    this.setStance(1);
    this.slideTimer = window.setTimeout(() => {
      if (this.stance !== 1) return;
      this.setStance(0);
      this.setSprint(true);
    }, MOVE.slideTime * 1000 + 120);
    return true;
  }
  private slid = false;
  private slideTimer = 0;

  /** The crouch button's face: the slide while sprinting on your feet, else crouch or prone. */
  private crouchIcon(): void {
    const slide = this.sprint && this.stance === 0;
    this.crouchBtn.classList.toggle("slide", slide);
    this.crouchBtn.innerHTML = slide || this.stance === 2 ? icon(slide ? "c-slide" : "prone", "", 26) : hudIcon("crouch", 32);
    this.crouchBtn.setAttribute("aria-label", slide ? "Slide" : this.stance === 2 ? "Lying down (tap to stand)" : "Crouch (hold to lie down)");
  }

  /** v6 max: the double push: sprinting, tactically. */
  private goTac(): void {
    this.tac = true;
    this.setSprint(true);
  }

  setStance(s: Stance): void {
    this.stance = s;
    if (s > 0) this.setSprint(false);
    this.crouchBtn.classList.toggle("on", s > 0);
    this.crouchIcon();
  }

  jump(): void {
    if (this.stance > 0) {
      // Jump from a crouch stands you up instead (COD does the same).
      this.setStance(0);
      return;
    }
    this.jumps = (this.jumps + 1) & 255;
  }

  reset(): void {
    for (const s of [this.sticks.move, this.sticks.look]) {
      s.id = null;
      s.x = s.y = 0;
      s.el.classList.remove("on", "run", "sprint");
    }
    this.mouseLook = null;
    this.pads.clear();
    this.padYaw = this.padPitch = 0;
    this.turnLeft = 0;
    this.keys.clear();
    this.shiftSprint = false;
    this.braceKey = this.braceTouch = this.braceMouse = false;
    this.fireTouch = 0;
    this.fireMouse = this.adsMouse = false;
    this.setAds(false);
    this.setFinisher(false);
    this.setSprint(false);
    this.setStance(0);
    this.placeMoveHome();
    this.update();
  }

  /** Recompute move/look from sticks and keys. Call once per frame. */
  update(): void {
    this.pollPad();
    const m = this.sticks.move;
    let mx = m.x;
    let my = m.y;
    const kx = (this.key("d", "arrowright") ? 1 : 0) - (this.key("a", "arrowleft") ? 1 : 0);
    const ky = (this.key("w", "arrowup") ? 1 : 0) - (this.key("s", "arrowdown") ? 1 : 0);
    if (kx || ky) {
      const len = Math.hypot(kx, ky);
      const mag = this.keys.has("alt") ? 0.6 : 1;
      mx = (kx / len) * mag;
      my = (ky / len) * mag;
    }
    // v8 (A16): a gamepad's left stick, when pushed.
    if (this.gpMove.x || this.gpMove.y) {
      mx = this.gpMove.x;
      my = this.gpMove.y;
    }
    if (!this.enabled) mx = my = 0;
    this.move.x = mx;
    this.move.y = my;
    // Auto-sprint: a full push sprints while stamina lasts (the button still toggles it).
    if (this.autoSprint && this.stance === 0) {
      const full = Math.hypot(mx, my) > 0.95;
      // Pushed full twice in a moment: the tactical sprint.
      if (full && !this.wasFull) {
        const t = performance.now();
        if (t - this.fullAt < DOUBLE_TAP_MS * 1.5) this.tac = true;
        this.fullAt = t;
      }
      this.wasFull = full;
      if (full !== this.sprint && !this.shiftSprint && !this.sprintArmed) this.setSprint(full);
      else if (full && this.tac) this.setSprint(true);
    }
    // A stop ends a sprint: the next run starts as a run (v11: not one armed standing still, until it has run).
    if ((mx || my) && this.sprintArmed && Math.hypot(mx, my) > 0.3) this.sprintArmed = false;
    if (!mx && !my && this.sprint && !this.shiftSprint && !this.sprintArmed) this.setSprint(false);
    m.el.classList.toggle("sprint", this.sprint && m.id !== null);

    // Q and E turn the camera in Red Light, Green Light; Free For All gives them to grab and interact.
    // (Touch look is the touchpad: consumePad.)
    const kl = this.layout === "ffa" ? 0 : (this.key("e") ? 1 : 0) - (this.key("q") ? 1 : 0);
    this.look.x = this.enabled ? kl + this.padLook.x : 0;
    this.look.y = this.enabled ? this.padLook.y : 0;
  }

  /**
   * v8 (A16): a gamepad (PlayStation, Xbox: the browser's standard mapping; the app's WebView has the same API).
   * Left stick moves, right stick looks; RT/R2 fires (a fist without guns), LT/L2 aims (a brace without guns); A/×
   * jumps; X/□ interacts (held); B/○ crouches (held: prone; while sprinting: a slide); L3 sprints (twice: the
   * tactical sprint); Y/△ the backpack; RB/R1 reloads; LB/L1 swaps; R3 a melee hit; Start/Options pauses;
   * Back/Share the scoreboard (held); the D-pad up the map, down the emote wheel.
   */
  private pollPad(): void {
    const list = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const g of list) if (g && g.connected && (g.mapping === "standard" || !gp)) gp = g;
    const now = performance.now();
    this.gpMove.x = this.gpMove.y = this.padLook.x = this.padLook.y = 0;
    if (!gp) {
      if (this.firePad || this.adsPad) this.padRelease();
      return;
    }
    const b = (i: number) => !!gp!.buttons[i]?.pressed;
    const v = (i: number) => gp!.buttons[i]?.value ?? 0;
    const prev = this.padPrev;
    const down = (i: number) => b(i) && !prev[i];
    const up = (i: number) => !b(i) && !!prev[i];
    const dz = (x: number) => (Math.abs(x) < 0.18 ? 0 : Math.sign(x) * ((Math.abs(x) - 0.18) / 0.82));
    const lx = dz(gp.axes[0] ?? 0);
    const ly = dz(gp.axes[1] ?? 0);
    const rx = dz(gp.axes[2] ?? 0);
    const ry = dz(gp.axes[3] ?? 0);
    const any = lx || ly || rx || ry || gp.buttons.some((x) => x.pressed);
    if (any && this.padNamed !== gp.id) {
      this.padNamed = gp.id;
      this.touched();
      this.onGamepad?.(gp.id);
    }
    // Start pauses even in a menu.
    if (down(9)) this.onPauseKey?.();
    if (this.enabled) {
      // The left stick, when pushed, takes over from the touch stick and the keys (update() reads it).
      if (lx || ly) {
        const len = Math.min(1, Math.hypot(lx, ly));
        const a = Math.atan2(lx, -ly);
        this.gpMove.x = Math.sin(a) * len;
        this.gpMove.y = Math.cos(a) * len;
      }
      // The right stick looks, on a curve (fine near the middle).
      if (rx || ry) {
        const c = (x: number) => Math.sign(x) * x * x;
        this.padLook.x = c(rx) * 1.15;
        this.padLook.y = -c(ry) * 0.85;
      }
      if (this.layout === "ffa") {
        const rt = v(7) > 0.4;
        const lt = v(6) > 0.4;
        if (this.guns) {
          this.firePad = rt;
          if (lt !== this.adsPad) {
            this.adsPad = lt;
            if (!this.adsMouse) this.setAds(lt);
          }
        } else {
          if (rt && !prev[7]) this.attack("fist");
          this.padHeld.brace = lt;
        }
        if (down(2)) {
          this.padHeld.interact = true;
          this.onInteract?.(true);
        } else if (up(2) && this.padHeld.interact) {
          this.padHeld.interact = false;
          this.onInteract?.(false);
        }
        if (down(3)) this.onPack?.();
        if (down(5) && this.guns) this.reload();
        if (down(4) && this.guns) this.swap();
        if (down(11)) this.attack(this.guns ? "fist" : "slap");
        if (down(14)) this.onSlot?.(0, false);
      }
      if (down(0)) this.jump();
      // L3: sprint (a second click soon after: the tactical sprint); it ends when the stick stops.
      if (down(10) && this.stance === 0) {
        this.sprintPressAt = now;
        // v9: sprinting, a second click is the slide.
        if (!(this.sprint && this.slideFromSprint())) this.setSprint(true);
      }
      // B / ○: crouch on release (held: prone); while sprinting, a slide.
      if (down(1)) {
        if (this.slideFromSprint()) this.padHeld.crouchAt = -1;
        else this.padHeld.crouchAt = now;
      } else if (b(1) && this.padHeld.crouchAt > 0 && now - this.padHeld.crouchAt >= PRONE_HOLD_MS) {
        this.setStance(2);
        this.padHeld.crouchAt = -1;
      } else if (up(1)) {
        if (this.padHeld.crouchAt > 0) this.setStance(this.stance === 0 ? 1 : 0);
        this.padHeld.crouchAt = 0;
      }
      if (down(12)) this.onMap?.();
      if (down(13)) this.onWheel?.(true, gameSize().w / 2, gameSize().h / 2);
    }
    if (b(8) !== this.padHeld.board) {
      this.padHeld.board = b(8);
      this.onScoreboard?.(b(8));
    }
    this.padPrev = gp.buttons.map((x) => x.pressed);
  }

  private padRelease(): void {
    this.firePad = false;
    if (this.adsPad) {
      this.adsPad = false;
      if (!this.adsMouse) this.setAds(false);
    }
    if (this.padHeld.interact) this.onInteract?.(false);
    this.padHeld.interact = false;
    this.padHeld.brace = false;
    this.padPrev = [];
  }

  /** Mouse drag on desktop: pixels moved since the last frame (added to the look rate). */
  consumeMouse(): Vec2 {
    const d = { x: this.mdx, y: this.mdy };
    this.mdx = this.mdy = 0;
    return d;
  }
  private mdx = 0;
  private mdy = 0;

  private key(...names: string[]): boolean {
    for (const n of names) if (this.keys.has(n)) return true;
    return false;
  }

  private touched(): void {
    if (this.firstInput) {
      const fn = this.firstInput;
      this.firstInput = null;
      fn();
    }
  }

  /** The fixed move stick's centre (game px): the bottom corner, mirrored for left hands. */
  private moveHome(): Vec2 {
    const g = gameSize();
    const portrait = g.h > g.w;
    const sp = this.spots?.move;
    if (sp) return { x: (this.lefty ? 1 - sp.x : sp.x) * g.w, y: sp.y * g.h };
    const x = 40 + this.radius;
    const y = g.h - (portrait ? 150 : 40) - this.radius;
    return { x: this.lefty ? g.w - x : x, y };
  }

  /** The move stick at rest: drawn at home when fixed (in play), hidden when floating. */
  private placeMoveHome(): void {
    const m = this.sticks.move;
    if (m.id !== null) return;
    const show = this.enabled && this.moveFixed && !this.actions.hidden;
    m.el.classList.toggle("idle", show);
    m.knob.style.transform = "translate(-50%, -50%)";
    if (!show) return;
    const h = this.moveHome();
    m.ox = h.x;
    m.oy = h.y;
    m.el.style.transform = `translate(${h.x}px, ${h.y}px)`;
  }

  private down = (e: PointerEvent): void => {
    this.touched();
    if (!this.enabled) return;
    if ((e.target as HTMLElement).closest("button, a, input, .sheet, [data-ui]")) return;
    // Locked: the mouse is the camera, and its buttons don't make sticks.
    if (e.pointerType === "mouse" && this.locked) return;
    // Game coordinates: the same as the screen's unless the game is turned on its side.
    const p = toGame(e.clientX, e.clientY);
    const leftSide = p.x < gameSize().w / 2;
    const isMove = this.lefty ? !leftSide : leftSide;
    // Pointer lock (the default on a computer): a click on the game takes the mouse.
    if (e.pointerType === "mouse" && this.mouseMode === "lock") {
      e.preventDefault();
      this.lockPointer();
      return;
    }
    // "stick": a mouse drag on the look side is the touchpad, exactly as a thumb (below).
    if (e.pointerType === "mouse" && !isMove && this.mouseMode !== "stick") {
      this.mouseLook = { id: e.pointerId, x: p.x, y: p.y };
      try {
        this.surface.setPointerCapture(e.pointerId);
      } catch {
        /* fine */
      }
      return;
    }
    if (!isMove) {
      // The touchpad: any number of fingers, each one turns the camera by its own travel.
      e.preventDefault();
      try {
        this.surface.setPointerCapture(e.pointerId);
      } catch {
        /* fine */
      }
      this.padStart(e.pointerId, p);
      return;
    }
    const s = this.sticks.move;
    if (s.id !== null) return;
    e.preventDefault();
    s.id = e.pointerId;
    // Fixed: the stick stays home and the thumb pushes it from there; a thumb
    // landing well away from it (or the floating stick) puts the base under the thumb.
    const home = this.moveHome();
    const far = Math.hypot(p.x - home.x, p.y - home.y) > this.radius * 2;
    const base = this.moveFixed && !far ? home : p;
    s.ox = base.x;
    s.oy = base.y;
    s.x = s.y = 0;
    try {
      this.surface.setPointerCapture(e.pointerId);
    } catch {
      /* fine */
    }
    s.el.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
    s.knob.style.transform = "translate(-50%, -50%)";
    s.el.classList.remove("idle");
    s.el.classList.add("on");
    const t = performance.now();
    if (t - this.lastMoveTap < DOUBLE_TAP_MS && this.stance === 0) {
      // Already sprinting: the second double-tap is the tactical sprint.
      if (this.sprint) this.goTac();
      else this.setSprint(true);
    }
    this.lastMoveTap = t;
    if (base !== p) this.moveEv(e);
  };

  private moveEv = (e: PointerEvent): void => {
    const p = toGame(e.clientX, e.clientY);
    if (this.mouseLook && e.pointerId === this.mouseLook.id) {
      this.mdx += p.x - this.mouseLook.x;
      this.mdy += p.y - this.mouseLook.y;
      this.mouseLook.x = p.x;
      this.mouseLook.y = p.y;
      return;
    }
    if (this.pads.has(e.pointerId)) {
      e.preventDefault();
      this.padMove(e.pointerId, p);
      return;
    }
    for (const s of [this.sticks.move]) {
      if (s.id !== e.pointerId) continue;
      e.preventDefault();
      let dx = p.x - s.ox;
      let dy = p.y - s.oy;
      const d = Math.hypot(dx, dy);
      const R = this.radius;
      if (d > R && this.moveFixed) {
        // Fixed: the knob stops at the rim (the stick never wanders off).
        dx *= R / d;
        dy *= R / d;
      } else if (d > R) {
        // Floating: drag the base along, so the thumb never runs out of stick.
        const pull = d - R;
        s.ox += (dx / d) * pull;
        s.oy += (dy / d) * pull;
        dx = p.x - s.ox;
        dy = p.y - s.oy;
        s.el.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
      }
      const nx = dx / R;
      const ny = -dy / R; // screen up = forward
      const mag = Math.min(1, Math.hypot(nx, ny));
      if (mag < DEAD) {
        s.x = s.y = 0;
      } else {
        const k = (mag - DEAD) / (1 - DEAD) / mag;
        s.x = nx * k;
        s.y = ny * k;
      }
      s.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      s.el.classList.toggle("run", s === this.sticks.move && Math.hypot(s.x, s.y) > 0.72);
    }
  };

  private up = (e: PointerEvent): void => {
    if (this.mouseLook && e.pointerId === this.mouseLook.id) {
      this.mouseLook = null;
      return;
    }
    this.padEnd(e.pointerId);
    const s = this.sticks.move;
    if (s.id === e.pointerId) {
      s.id = null;
      s.x = s.y = 0;
      s.el.classList.remove("on", "run", "sprint");
    }
    this.placeMoveHome();
  };

  private keyDown = (e: KeyboardEvent): void => {
    this.touched();
    if (this.captureKey) {
      e.preventDefault();
      const cb = this.captureKey;
      this.captureKey = null;
      cb(e.key.toLowerCase());
      return;
    }
    // Typing a room code is typing, not playing.
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea")) return;
    const raw = e.key.toLowerCase();
    if (raw === "escape" || raw === "p") {
      this.onPauseKey?.();
      return;
    }
    const k = this.canon(e);
    if (!k) return;
    if (!this.enabled) return;
    // F10: fire (held) and aim (a toggle: Caps Lock reports no release on every keyboard) on the keyboard.
    if (this.guns && k === "enter") {
      e.preventDefault();
      this.fireKey = true;
      return;
    }
    if (this.guns && k === "capslock") {
      if (!e.repeat) this.setAds(!this.ads);
      return;
    }
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    if (e.repeat) return;
    if (this.layout === "ffa" && this.ffaKey(e, k, true)) {
      this.keys.add(k);
      return;
    }
    if (k === " ") this.jump();
    else if (k === "shift") {
      this.shiftSprint = true;
      const t = performance.now();
      const dbl = t - this.sprintPressAt < DOUBLE_TAP_MS;
      this.sprintPressAt = t;
      if (this.stance === 0) {
        // v9: Shift tapped twice while running: the slide.
        if (dbl && this.slideFromSprint()) return;
        this.setSprint(true);
      }
    } else if (k === "c") {
      if (e.repeat || this.slideFromSprint()) return;
      this.crouchDownAt = performance.now();
      clearTimeout(this.crouchTimer);
      this.crouchTimer = window.setTimeout(() => this.setStance(2), PRONE_HOLD_MS);
    } else if (k === "z") this.setStance(this.stance === 2 ? 0 : 2);
    else if (k === "v") this.onFirstPerson?.();
    else if (k === "t") this.onChat?.();
    else if (k === "g") this.onWheel?.(true, gameSize().w / 2, gameSize().h / 2);
    else if (k === "1" || k === "2" || k === "3") this.attack(ATTACK_KINDS[Number(k) - 1]);
    else if (k === "f") this.grab();
    else if (k === "y") this.onQuick?.();
    else if (k === "m") this.onMap?.();
    else if (k === "k") this.onFeed?.();
    else if (k === "tab") {
      e.preventDefault();
      this.onScoreboard?.(true);
    }
    this.keys.add(k);
  };

  private keyUp = (e: KeyboardEvent): void => {
    const k = this.canon(e);
    this.keys.delete(k);
    if (k === "enter") this.fireKey = false;
    if (!this.enabled) return;
    if (this.layout === "ffa") this.ffaKey(e, k, false);
    if (k === "tab") this.onScoreboard?.(false);
    if (k === "shift") {
      this.shiftSprint = false;
      this.setSprint(false);
    } else if (k === "c") {
      if (this.slid) return void (this.slid = false);
      clearTimeout(this.crouchTimer);
      if (performance.now() - this.crouchDownAt < PRONE_HOLD_MS) this.setStance(this.stance === 0 ? 1 : 0);
    }
  };

  /** Free For All's own keys (true: taken). */
  private ffaKey(e: KeyboardEvent, k: string, down: boolean): boolean {
    if (k === "control") {
      this.braceKey = down;
      return true;
    }
    if (k === "e") {
      this.onInteract?.(down);
      return true;
    }
    if (!down) return false;
    // With guns (v4): R reloads, Q swaps; the slap moves to Z, the grab to G (the emote wheel to J).
    if (this.guns && k === "r") this.reload();
    else if (this.guns && k === "q") this.swap();
    else if (this.guns && k === "z") this.attack("slap");
    else if (this.guns && k === "g") this.grab();
    else if (this.guns && k === "j") this.onWheel?.(true, gameSize().w / 2, gameSize().h / 2);
    else if (k === "f") this.attack("fist");
    else if (k === "r") this.attack("slap");
    else if (k === "x") this.attack("push");
    else if (k === "q") this.grab();
    else if (k === "b") this.onPack?.();
    // v10 (row 3): H raises the Glyph Shield (the backpack's reserved action).
    else if (k === "h") this.onSlot?.(15, false);
    // 1 Dec 2026: the mythic abilities (game/modules/abilities.ts codes): L Leopard Step, I Drums of War, ; the
    // Ancestral Ward, O Ògún's Judgement.
    else if (k === "l") this.onSlot?.(12, false);
    else if (k === "i") this.onSlot?.(11, false);
    else if (k === ";") this.onSlot?.(10, false);
    else if (k === "o") this.onSlot?.(13, false);
    // v10 (row 15): U opens a Glyph Portal (the map to pick where).
    else if (k === "u") this.onSlot?.(14, false);
    else if (k === "n" && this.driving) this.onRadio?.();
    else if (/^digit\d$/.test(e.code.toLowerCase())) {
      const d = Number(e.code.slice(5));
      this.onSlot?.(d === 0 ? 9 : d - 1, e.shiftKey);
    } else return false;
    return true;
  }
}
