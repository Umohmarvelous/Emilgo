


// The lobby: your character on a Lagos street at golden hour.
//
// v8: the ground under the character is gone — the paver disc has been removed.
// The model stands "on nothing" over the blurred backdrop and only its shadows
// are visible (a soft contact shadow + a ShadowMaterial catcher that shows real
// shadow-map shadows). Everything else is unchanged.
//
// Depth of field without a post-processing chain: the set behind you is drawn
// once into a small texture, blurred, and shown as the backdrop; only the
// character, its shadows and the air in front are drawn every frame. The
// backdrop is redrawn only when the camera moves (zoom, a side panel).
//
// Modes: lobby (you), squad (the waiting room: everyone in a circle, you at
// the front; flow/waitingRoom.ts), podium (the winner's circle: top three on
// numbered plinths under spotlights).

import { MythicFx } from "./mythicFx";
import { AsheAura } from "./asheAura";
import { gradeLights, type GradeLook } from "../graphics/grade";
import { LobbyLife } from "./lobbyLife";
import type { Kit } from "./human/gear";
import { toGame } from "../ui/rotate";
import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  PointLight,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  type SkinnedMesh,
  SphereGeometry,
  SpotLight,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
  TextureLoader,
  SRGBColorSpace,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const _sm = new Matrix4();
const _sm2 = new Matrix4();

import type { TierSpec } from "../graphics/tiers";
import { KIT_DEFAULT, type Worn } from "../shop/kit";
import { KITS } from "./human/gear";
import { onOperatorsReady } from "./human/op";
import { Human, MYTHIC_CORES, operatorsReady, type Look, type PoseId } from "./human";
import type { EmoteId } from "../social/emotes";
import { circleRadius, circleSpots } from "../flow/waitingRoom";
import { bark, canvasTexture, danfoSkin, foliage, frond, glow, mural, paving, plaster, tiled, wood, zinc } from "./tex";

export type StageMode = "lobby" | "squad" | "podium" | "lineup";

/**
 * v9 (the owner: "a cinematic MVP screen that triggers after a match win, showcasing the operator's full mythic
 * upgrades"): the MVP's camera, keys of (seconds, angle round the winner (0: in front), distance, height, the height
 * it looks at): low and close under the landing, round to the sword side at eye level as the katana cuts, then back
 * and out to the winner's circle.
 */
const MVP_KEYS: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0.55, 3.4, 0.9, 1.95],
  [1.5, 0.38, 2.9, 1.05, 1.7],
  [4.3, -0.75, 3.0, 1.9, 1.8],
  [6.2, 0, 6.4, 0.72, 1.25],
];
/** v9: how long the MVP's camera flies (s). */
export const MVP_SECONDS = MVP_KEYS[MVP_KEYS.length - 1][0];
/** v9: when second and third land on their steps (the camera's pull-out). */
const MVP_REVEAL = 4.5;

/** One channel of the MVP's camera at time t: Catmull-Rom through the keys, eased into the last. */
function mvpKey(t: number, ch: number): number {
  const K = MVP_KEYS;
  let i = 0;
  while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const span = K[i + 1][0] - K[i][0];
  let u = Math.max(0, Math.min(1, (t - K[i][0]) / span));
  if (i === K.length - 2) u = u * u * (3 - 2 * u);
  const p0 = K[Math.max(0, i - 1)][ch];
  const p1 = K[i][ch];
  const p2 = K[i + 1][ch];
  const p3 = K[Math.min(K.length - 1, i + 2)][ch];
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
}
/** Where a panel covers the screen, so the character can step aside. */
export type Framing = "center" | "left-panel" | "right-panel" | "bottom-panel" | "full";

interface Member {
  id: string;
  name: string;
  human: Human;
}

export class LobbyStage {
  readonly scene = new Scene();
  private readonly back = new Scene();
  readonly camera = new PerspectiveCamera(36, 1, 0.1, 400);
  private me: Human | null = null;
  /**
   * The queue mini-game (SPEC-V3 §10.17): a practice dummy beside you while
   * you wait. Not an opponent: a sack on a post that wobbles when shoved and
   * topples when its meter fills, like a Daze.
   */
  private dummy: { root: Group; tilt: number; vel: number; wobble: number; lastHit: number; down: number; hits: number } | null = null;
  private members: Member[] = [];
  /** The waiting room's circle. */
  private squadR = circleRadius(1);
  private podium: Human[] = [];
  private readonly podiumSet = new Group();
  private readonly streetSet = new Group();
  private readonly near = new Group();
  /** v9: the living set in front of the map shot: ground, grass, leaves on the wind, birds (lobbyLife.ts). */
  private readonly life: LobbyLife;
  private mfx: MythicFx;
  /** ÀṢẸ's evolution round her: embers, the glyph circle, the Crown of Spears (asheAura.ts). */
  private aura: AsheAura;
  private readonly mfxPeople: (Human | null)[] = [];
  private mode: StageMode = "lobby";
  private framing: Framing = "center";
  private yaw = 0;
  private yawVel = 0;
  private zoom = 1;
  private idle = 0;
  private time = 0;
  private dragging: { id: number; x: number; t: number } | null = null;
  private pinch: { a: number; b: number; d: number } | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly camPos = new Vector3();
  private readonly camLook = new Vector3();
  private readonly wantPos = new Vector3();
  private readonly wantLook = new Vector3();
  private readonly key: DirectionalLight;
  private readonly spots: SpotLight[] = [];
  /** Everything light / dark mode changes (SPEC-V2 §6.4). */
  private readonly lit: {
    hemi: HemisphereLight;
    sunBack: DirectionalLight;
    amb: AmbientLight;
    fill: DirectionalLight;
    rim: DirectionalLight;
    hemi2: HemisphereLight;
    sky?: Mesh;
    sun?: Mesh;
    halo?: Mesh;
    lampBulb?: Mesh;
    lampLight?: PointLight;
  };
  private palette: "golden" | "day" | "night" = "golden";
  private spec: TierSpec;
  // Depth of field.
  private rt: WebGLRenderTarget | null = null;
  private rt2: WebGLRenderTarget | null = null;
  private blurMat: ShaderMaterial | null = null;
  private showMat: ShaderMaterial | null = null;
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly quadScene = new Scene();
  private readonly ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private backDirty = true;
  private readonly lastCam = new Vector3();
  private readonly size = new Vector2();
  /** Sets the camera aspect; call on resize. */
  aspect = 1;

  constructor(
    private readonly renderer: WebGLRenderer,
    spec: TierSpec,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.spec = spec;
    const sky = new Color(0xf2b06a);
    this.back.background = sky;
    this.back.fog = new Fog(0xe8a868, 14, 70);
    this.scene.fog = new Fog(0xe8a868, 14, 70);

    // ── Light ──
    const hemi = new HemisphereLight(0xffd9a8, 0x5a4030, 1.05);
    this.back.add(hemi);
    const sunBack = new DirectionalLight(0xffb070, 2.4);
    sunBack.position.set(-12, 9, -20);
    const amb = new AmbientLight(0xffe2c0, 0.25);
    this.back.add(sunBack, amb);
    this.key = new DirectionalLight(0xffe0b8, 3.0);
    this.key.position.set(2.5, 3.2, 5.5);
    const fill = new DirectionalLight(0xbfd0ff, 0.9);
    fill.position.set(-4, 2, 4);
    const rim = new DirectionalLight(0xffa860, 3.2);
    rim.position.set(-3, 4, -6);
    const hemi2 = new HemisphereLight(0xffd9a8, 0x4a3426, 0.7);
    this.scene.add(this.key, fill, rim, hemi2);
    this.lit = { hemi, sunBack, amb, fill, rim, hemi2 };
    if (spec.shadows) {
      this.key.castShadow = true;


      this.key.shadow.mapSize.set(spec.shadowSize, spec.shadowSize);
      const c = this.key.shadow.camera;
      // Wide enough for the 1.35× lobby character plus its shadow puddle.
      c.left = -4.5;
      c.right = 4.5;
      c.top = 4.5;
      c.bottom = -1.5;
      c.near = 1;
      c.far = 18;


      this.key.shadow.bias = -0.0008;
      this.key.shadow.normalBias = 0.02;
    }

    
    this.buildStreet();
    this.buildNear();
    this.buildPodium();
    this.back.add(this.streetSet);
    this.scene.add(this.near, this.podiumSet);
    this.life = new LobbyLife(spec.tier, spec.pbr);
    this.scene.add(this.life.group);
    // v9: the mythic operator's cape and dark flames (stage 3).
    this.mfx = new MythicFx(spec.tier);
    this.scene.add(this.mfx.group);
    this.aura = new AsheAura(spec.tier);
    this.scene.add(this.aura.group);
    this.podiumSet.visible = false;
    this.quadScene.add(this.quad);
    this.quad.frustumCulled = false;

    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  /** Accepting drags/zoom (only while the lobby shows). */
  interactive = false;

  /**
   * Light / dark mode (SPEC-V2 §6.4): golden hour (the lobby's own look),
   * full daylight with the lamp off, or full night with the lamp on.
   */
  setLightMode(mode: "auto" | "light" | "dark"): void {
    // (10 Dec 2026, the owner: "let's make the lobby background night, it should be dark behind him": the lobby's own
    // look is night now; Light mode still gives the day)
    const p = mode === "light" ? "day" : "night";
    if (p === this.palette) return;
    this.palette = p;
    const L = this.lit;
    const P = {
      golden: { bg: 0xf2b06a, fog: 0xe8a868, far: 70, hemi: [0xffd9a8, 0x5a4030, 1.05], sun: [0xffb070, 2.4], amb: [0xffe2c0, 0.25], key: [0xffe0b8, 3.0], fill: [0xbfd0ff, 0.9], rim: [0xffa860, 3.2], hemi2: [0xffd9a8, 0x4a3426, 0.7], sky: [0x3d4f86, 0xe39a5b, 0xffc178], disc: [0xffd090, -60, 22, 36], lamp: 0 },
      day: { bg: 0xcfe2ee, fog: 0xd6e4ec, far: 90, hemi: [0xe8f2ff, 0x6a5a48, 1.25], sun: [0xfff4e0, 2.2], amb: [0xffffff, 0.3], key: [0xfff6ea, 2.6], fill: [0xd0e0ff, 1.0], rim: [0xffffff, 1.6], hemi2: [0xe8f2ff, 0x5a4a3a, 0.8], sky: [0x4f8fd8, 0x9cc4ea, 0xd6e6f0], disc: [0xfff8e8, 30, 120, 28], lamp: 0 },
      night: { bg: 0x0b1226, fog: 0x101a30, far: 55, hemi: [0x6a7ab0, 0x1a1a24, 0.75], sun: [0x9fb4ff, 1.0], amb: [0x8090c0, 0.16], key: [0xffdcb0, 2.4], fill: [0x8fa8ff, 0.8], rim: [0x9fb8ff, 2.2], hemi2: [0x7080b0, 0x1a1a24, 0.55], sky: [0x060a18, 0x121c38, 0x24304e], disc: [0xdfe8ff, 50, 70, 14], lamp: 14 },
    }[p];
    (this.back.background as Color).set(P.bg);
    for (const f of [this.back.fog as Fog, this.scene.fog as Fog]) {
      f.color.set(P.fog);
      f.far = P.far;
    }
    L.hemi.color.set(P.hemi[0]);
    L.hemi.groundColor.set(P.hemi[1]);
    L.hemi.intensity = P.hemi[2];
    L.sunBack.color.set(P.sun[0]);
    L.sunBack.intensity = P.sun[1];
    L.amb.color.set(P.amb[0]);
    L.amb.intensity = P.amb[1];
    this.key.color.set(P.key[0]);
    this.key.intensity = P.key[1];
    L.fill.color.set(P.fill[0]);
    L.fill.intensity = P.fill[1];
    L.rim.color.set(P.rim[0]);
    L.rim.intensity = P.rim[1];
    L.hemi2.color.set(P.hemi2[0]);
    L.hemi2.groundColor.set(P.hemi2[1]);
    L.hemi2.intensity = P.hemi2[2];
    if (L.sky) {
      const top = new Color(P.sky[0]);
      const mid = new Color(P.sky[1]);
      const hor = new Color(P.sky[2]);
      const pos = L.sky.geometry.attributes.position;
      const col = L.sky.geometry.attributes.color;
      const c = new Color();
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) / 180;
        if (y > 0.25) c.copy(mid).lerp(top, Math.min(1, (y - 0.25) / 0.6));
        else c.copy(hor).lerp(mid, Math.max(0, y / 0.25));
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    }
    if (L.sun) {
      (L.sun.material as MeshBasicMaterial).color.set(P.disc[0]);
      L.sun.position.set(P.disc[1], P.disc[2], -150);
      L.sun.scale.setScalar(P.disc[3] / 36);
      L.sun.lookAt(0, 2, 0);
    }
    const lampOn = p !== "day";
    if (L.halo) L.halo.visible = lampOn;
    if (L.lampBulb) (L.lampBulb.material as MeshBasicMaterial).color.set(lampOn ? 0xffe2a0 : 0x8a8a84);
    if (L.lampLight) L.lampLight.intensity = P.lamp;
    this.backDirty = true;
  }

  gradeLights(look: GradeLook): void {
    gradeLights(this.scene, look);
    gradeLights(this.back, look);
    this.backDirty = true;
  }

  setSpec(spec: TierSpec): void {
    if (spec.tier !== this.spec.tier) {
      this.scene.remove(this.mfx.group);
      this.mfx.dispose();
      this.mfx = new MythicFx(spec.tier);
      this.scene.add(this.mfx.group);
      this.scene.remove(this.aura.group);
      this.aura.dispose();
      this.aura = new AsheAura(spec.tier);
      this.scene.add(this.aura.group);
    }
    this.spec = spec;
    this.key.castShadow = spec.shadows;
    if (spec.shadows) this.key.shadow.mapSize.set(spec.shadowSize, spec.shadowSize);
    this.backDirty = true;
  }

  // ── Who stands here ────────────────────────────────────────────────────────


  /** The pose from Settings (`lobbyPose`); "relaxed" if none was chosen. */
  setLook(look: Look, pose: PoseId): void {
    const tier = this.spec.tier;
    if (this.me && JSON.stringify(this.me.look) === JSON.stringify(look) && this.me.tier === tier) {
      this.me.setPose(pose);
      return;
    }
    const old = this.me;
    this.me = new Human(look, tier, { featured: true, seed: 3, lit: this.spec.pbr ? "standard" : "lambert" });
    this.me.castShadows(this.spec.shadows);
    if (this.operatorKit) this.me.setGear(this.operatorKit, 0);
    this.me.setKit(this.worn);
    this.me.setPose(pose);
    if (old) {
      this.me.anim.time = old.anim.time;
      old.dispose();
    }
    this.scene.add(this.me.mesh);
  }


  setPose(pose: PoseId): void {
    this.me?.setPose(pose);
  }


  /** Show or hide the practice dummy (the waiting screens). */
  setDummy(on: boolean): void {
    if (on && !this.dummy) {
      const root = new Group();
      const wood = new MeshLambertMaterial({ color: 0x6d4c2f });
      const sack = new MeshLambertMaterial({ color: 0xc8a46a });
      const post = new Mesh(new CylinderGeometry(0.05, 0.06, 1.0, 8), wood);
      post.position.y = 0.5;
      const body = new Mesh(new CylinderGeometry(0.2, 0.24, 0.75, 10), sack);
      body.position.y = 1.2;
      const head = new Mesh(new CylinderGeometry(0.13, 0.13, 0.22, 10), sack);
      head.position.y = 1.72;
      const arms = new Mesh(new BoxGeometry(0.85, 0.08, 0.08), wood);
      arms.position.y = 1.38;
      const base = new Mesh(new CylinderGeometry(0.3, 0.34, 0.08, 12), wood);
      base.position.y = 0.04;
      for (const m of [post, body, head, arms, base]) m.castShadow = this.spec.shadows;
      root.add(post, body, head, arms, base);
      root.position.set(0.85, 0, -0.3);
      root.rotation.y = -0.3;
      this.dummy = { root, tilt: 0, vel: 0, wobble: 0, lastHit: -9, down: 0, hits: 0 };
      this.scene.add(root);
    }
    if (this.dummy) this.dummy.root.visible = on;
  }

  /** A shove at the dummy: your push, its wobble. Returns the shoves so far and whether this one toppled it. */
  shoveDummy(): { hits: number; down: boolean } {
    const d = this.dummy;
    if (!d || !d.root.visible) return { hits: 0, down: false };
    this.me?.act("push");
    if (d.down > 0) return { hits: d.hits, down: false };
    d.hits++;
    d.vel += 3.2;
    d.wobble = Math.min(1, d.wobble + 0.34);
    d.lastHit = this.time;
    if (d.wobble >= 1) {
      d.down = 1.8;
      d.wobble = 0;
      return { hits: d.hits, down: true };
    }
    return { hits: d.hits, down: false };
  }

  private dummyUpdate(dt: number): void {
    const d = this.dummy;
    if (!d || !d.root.visible) return;
    if (d.down > 0) {
      d.down -= dt;
      const want = d.down > 0.5 ? 1.35 : 0;
      d.tilt += (want - d.tilt) * (1 - Math.exp(-dt * (d.down > 0.5 ? 9 : 4)));
      if (d.down <= 0) d.hits = 0;
    } else {
      d.vel += (-d.tilt * 40 - d.vel * 4.5) * dt;
      d.tilt += d.vel * dt;
      if (this.time - d.lastHit > 1.5) d.wobble = Math.max(0, d.wobble - 0.5 * dt);
    }
    d.root.rotation.x = -d.tilt * 0.6;
  }

  emote(id: EmoteId): boolean {
    if (this.mode === "podium") {
      const h = this.podiumMe >= 0 ? this.podium[this.podiumMe] : null;
      h?.emote(id);
      return !!h;
    }
    this.me?.emote(id);
    return !!this.me;
  }

  emoteMember(id: string, emote: EmoteId): void {
    if (this.mode !== "squad") return;
    this.members.find((m) => m.id === id)?.human.emote(emote);
  }

  private podiumMe = -1;
  /** v9: the MVP: the camera's clock (-1: not flying), the winner's moves (-1 none, 0 landing, 1 the combo, 2 the idle, 3 done), and the core's light behind them. */
  private mvpT = -1;
  private mvpStep = -1;
  private mvpGlow = 0;
  /**
   * 2 Dec 2026 (the ÀṢẸ doc's MVP, "The Ancestors Rise"): five Agojie spirits rise behind her once she stands with
   * her weapon: copies of her in her core's light, taller, in an arc behind the step, rising out of the ground and
   * shimmering; they fade with the MVP's glow. Her only (the African Warrior has no ancestors' rite).
   */
  private spirits: SkinnedMesh[] = [];
  private spiritT = -1;
  private readonly spiritMat = new MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending });
  private readonly mvpLight = new PointLight(0x38b8ff, 0, 7, 1.6);

  /**
   * v9: the MVP cinematic for the winner on the top step (an operator: the clips need the body): they land, draw the
   * katana and cut, and stand with it; the camera flies round them; their core's light glows behind. Returns how long
   * the camera flies (0: no MVP for this winner).
   */
  mvp(): number {
    const h = this.podium[0];
    if (!h || !h.operator || !h.playClip("heroLand")) return 0;
    this.mvpT = 0;
    this.mvpStep = 0;
    this.mvpLight.color.set(MYTHIC_CORES[h.look.core ?? 0]?.hex ?? MYTHIC_CORES[0].hex);
    return MVP_SECONDS;
  }

  /** v9: the camera lets go (the MVP is over or skipped): it glides to the winner's circle; the winner plays on. */
  mvpEnd(): void {
    this.mvpT = -1;
  }

  private mvpUpdate(dt: number): void {
    const h = this.podium[0];
    if (this.mvpT >= 0) {
      this.mvpT += dt;
      if (this.mvpT > MVP_SECONDS) this.mvpT = -1;
    }
    if (h && this.mvpStep >= 0 && this.mvpStep < 3 && !h.clipNow) {
      this.mvpStep++;
      // (the African Warrior, empty-handed: a hook and a cross, then his arms folded)
      if (this.mvpStep === 1) h.playClip(h.warrior ? "hook" : "swordCombo");
      else if (this.mvpStep === 2) h.playClip(h.warrior ? "foldArms" : "swordIdle", 7);
    }
    this.spiritsUpdate(h, dt);
    const c = h?.clipNow;
    // The katana in the hand from the combo's start through the idle, back over the idle's last half second.
    if (h && this.mvpStep >= 1 && !h.warrior) this.katanaFollow(h, dt, this.mvpStep === 1 || (this.mvpStep === 2 && !!c && c.len - c.t > 0.5));
    const want = this.mvpT >= 0 || (this.mvpStep >= 0 && this.mvpStep < 3) ? 1 : 0;
    this.mvpGlow += (want - this.mvpGlow) * Math.min(1, dt * (want ? 1.6 : 0.8));
    this.mvpLight.intensity = 10 * this.mvpGlow;
    // The winner alone in the close shots; second and third land on their steps as the camera pulls out.
    const alone = this.mvpT >= 0 && this.mvpT < MVP_REVEAL;
    for (let i = 1; i < this.podium.length; i++) {
      const p = this.podium[i];
      if (!alone && !p.mesh.visible) p.playClip("heroLand");
      p.mesh.visible = !alone;
    }
    // The other two steps in the shade while the camera flies.
    const side = this.mvpT >= 0 ? 0.3 : 1;
    for (let i = 1; i < this.spots.length; i++) this.spots[i].intensity += (24 * side - this.spots[i].intensity) * Math.min(1, dt * 3);
  }

  private spiritsUpdate(h: Human | undefined, dt: number): void {
    // taken once she stands with it (the idle's first moments), never for the African Warrior
    if (h && this.spiritT < 0 && !this.spirits.length && this.mvpStep === 2 && h.mythicStage > 0 && (h.clipNow?.t ?? 0) > 0.5) {
      this.spiritMat.color.set(MYTHIC_CORES[h.look.core ?? 0]?.hex ?? MYTHIC_CORES[0].hex);
      h.mesh.updateWorldMatrix(true, false);
      const yaw = h.mesh.rotation.y;
      for (let k = 0; k < 5; k++) {
        const g = h.ghost(this.spiritMat);
        const a = yaw + Math.PI + (k - 2) * 0.42;
        const r = 2.0 + Math.abs(k - 2) * 0.25;
        g.userData.base = g.matrix.clone();
        g.userData.off = new Vector3(Math.sin(a) * r, 0, Math.cos(a) * r);
        g.userData.delay = Math.abs(k - 2) * 0.18;
        this.scene.add(g);
        this.spirits.push(g);
      }
      this.spiritT = 0;
    }
    if (this.spiritT < 0) return;
    this.spiritT += dt;
    for (const g of this.spirits) {
      const u = Math.max(0, Math.min(1, (this.spiritT - (g.userData.delay as number)) / 1.6));
      const rise = 1 - (1 - u) * (1 - u);
      const off = g.userData.off as Vector3;
      _sm.makeScale(1.22, 1.22, 1.22);
      _sm2.makeTranslation(off.x, -2.3 * (1 - rise) + 0.12 * Math.sin(this.spiritT * 1.3 + off.x), off.z);
      g.matrix.copy(_sm2).multiply(g.userData.base as Matrix4).multiply(_sm);
      g.matrixWorld.copy(g.matrix);
    }
    this.spiritMat.opacity = 0.32 * this.mvpGlow * (0.85 + 0.15 * Math.sin(this.spiritT * 7));
    // gone with the glow
    if (this.mvpGlow < 0.02 && this.spiritT > 2) this.clearSpirits();
  }

  private clearSpirits(): void {
    for (const g of this.spirits) {
      g.removeFromParent();
      g.skeleton.dispose();
    }
    this.spirits = [];
    this.spiritT = -1;
  }

  /** The katana in the hand: held (the MVP), or while a sword clip plays, drawn over its first 0.45 s and back in over its last 0.5. */
  private katanaFollow(h: Human, dt: number, hold?: boolean): void {
    const c = h.clipNow;
    let want = 0;
    if (hold !== undefined) want = hold ? 1 : 0;
    else if (c && c.name.startsWith("sword")) want = Math.max(0, Math.min(1, c.t / 0.45, (c.len - c.t) / 0.5));
    h.katanaDraw += (want - h.katanaDraw) * Math.min(1, dt * 14);
    if (h.katanaDraw < 0.002) h.katanaDraw = 0;
  }

  setSquad(list: { id: string; name: string; look: Look }[]): void {
    const keep = new Map(this.members.map((m) => [m.id, m]));
    const next: Member[] = [];
    for (const p of list.slice(0, 19)) {
      const old = keep.get(p.id);
      if (old && JSON.stringify(old.human.look) === JSON.stringify(p.look)) {
        next.push(old);
        keep.delete(p.id);
        continue;
      }
      const h = new Human(p.look, Math.max(0, this.spec.tier - 1) as 0 | 1, { seed: next.length + 7, lit: this.spec.pbr ? "standard" : "lambert" });
      h.castShadows(this.spec.shadows);
      // 1 Dec 2026 (the owner): everyone else in the lobby rooms (your party, the private room, the quick-match
      // room) is the plain mannequin, unless they bought a body: ÀṢẸ shows as herself (their look, as the server
      // let it through: only with her purchase). You see yourself as your operator.
      h.setGear(this.operatorKit ?? KITS[0], 0);
      h.setKit(KIT_DEFAULT, p.look.body !== "f");
      onOperatorsReady(() => h.upgradeToOp());
      h.setPose("relaxed");
      this.scene.add(h.mesh);
      next.push({ id: p.id, name: p.name, human: h });
    }
    for (const m of keep.values()) m.human.dispose();
    this.members = next;
    const spots = circleSpots(next.length + 1);
    this.squadR = circleRadius(next.length + 1);


  this.members.forEach((m, i) => {
      const s = spots[i + 1];
      m.human.mesh.position.set(s.x, 0, s.z);
      m.human.mesh.rotation.y = s.facing;
    });
    if (this.mode === "lineup") this.arrangeLineup();
    this.backDirty = true;
  }

  /**
   * Clean Ops lineup: you in the middle, up to four squadmates either side,
   * all on the same visual "plinth line" (the CSS provides the glow). The
   * camera in `frame()` looks straight at you, so the lineup reads like the
   * mockup: one taller silhouette flanked by three smaller ones.
   */

  private arrangeLineup(): void {
    if (!this.me) return;
    // Lobby only: your character reads slightly larger than the squadmates.
    this.me.mesh.scale.setScalar(1.55);
    this.me.mesh.position.set(0, 0, 0);
    this.me.mesh.rotation.y = 0;
    const slots: [number, number, number][] = [
      [-1.5, 0, 0.3],
      [1.5, 0, 0.3],
      [-3.0, 0, 0.7],
      [3.0, 0, 0.7],
    ];


    this.members.forEach((m, i) => {
      const s = slots[i];
      if (!s) {
        m.human.mesh.position.set(0, -20, 0);
        return;
      }
      m.human.mesh.position.set(s[0], s[1], s[2]);
      m.human.mesh.rotation.y = -s[0] * 0.1;
    });
  }


  
  setPodium(looks: Look[], kits: (Kit | null)[] = [], meAt = -1): void {
    this.podiumMe = meAt;
    this.mvpT = -1;
    this.mvpStep = -1;
    this.clearSpirits();
    for (const h of this.podium) h.dispose();
    this.podium = looks.slice(0, 3).map((l, i) => {
      const h = new Human(l, i === 0 ? this.spec.tier : (Math.max(0, this.spec.tier - 1) as 0 | 1), { featured: i === 0, seed: 11 + i, lit: this.spec.pbr ? "standard" : "lambert" });
      h.castShadows(this.spec.shadows);
      if (kits[i]) h.setGear(kits[i]!, 0);
      h.setPose("relaxed");
      if (i === 0) h.finish();
      this.podiumSet.add(h.mesh);
      return h;
    });
    const spots: [number, number, number][] = [
      [0, 0.6, 0],
      [-1.5, 0.4, 0.25],
      [1.5, 0.25, -0.25],
    ];
    this.podium.forEach((h, i) => {
      const [x, y, f] = spots[i];
      h.mesh.position.set(x, y, 0);
      h.mesh.rotation.y = f;
    });
  }


  setMode(mode: StageMode): void {
    if (mode === "podium" && this.dummy) this.dummy.root.visible = false;
    this.mode = mode;
    // Undo the lobby-only hero scale when leaving lineup (e.g. into the waiting room).
    if (this.me && mode !== "lineup") this.me.mesh.scale.setScalar(1);
    const pod = mode === "podium";
    this.podiumSet.visible = pod;
    this.near.visible = !pod;
    this.life.group.visible = !pod;
    for (const s of this.spots) s.visible = pod;
    if (this.me) this.me.mesh.visible = !pod;

    for (const m of this.members) m.human.mesh.visible = mode === "squad" || mode === "lineup";
    if (mode === "lineup") this.arrangeLineup();
    this.backDirty = true;
    this.yaw = 0;
    this.zoom = 1;
  }


  setFraming(f: Framing): void {
    if (f !== this.framing) this.backDirty = true;
    this.framing = f;
  }

  // ── Input: drag to turn, pinch or wheel to zoom ────────────────────────────

  private onDown = (e: PointerEvent): void => {
    if (!this.interactive || this.mode === "podium") return;
    this.pointers.set(e.pointerId, toGame(e.clientX, e.clientY));
    if (this.pointers.size === 1) this.dragging = { id: e.pointerId, x: toGame(e.clientX, e.clientY).x, t: performance.now() };
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.entries()];
      this.pinch = { a: a[0], b: b[0], d: Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y) };
      this.dragging = null;
    }
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, toGame(e.clientX, e.clientY));
    if (this.pinch) {
      const a = this.pointers.get(this.pinch.a);
      const b = this.pointers.get(this.pinch.b);
      if (a && b) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoom = Math.max(0.55, Math.min(1.6, this.zoom * (d / Math.max(1, this.pinch.d))));
        this.pinch.d = d;
        this.backDirty = true;
      }
      return;
    }
    if (this.dragging && this.dragging.id === e.pointerId) {
      const gx = toGame(e.clientX, e.clientY).x;
      const dx = gx - this.dragging.x;
      const now = performance.now();
      const dt = Math.max(1, now - this.dragging.t) / 1000;
      this.yaw += dx * 0.012;
      this.yawVel = (dx * 0.012) / dt;
      this.dragging.x = gx;
      this.dragging.t = now;
      this.idle = 0;
    }
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.dragging?.id === e.pointerId) this.dragging = null;
    if (this.pinch && (e.pointerId === this.pinch.a || e.pointerId === this.pinch.b)) this.pinch = null;
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.interactive || this.mode === "podium") return;
    e.preventDefault();
    this.zoom = Math.max(0.55, Math.min(1.6, this.zoom * Math.exp(-e.deltaY * 0.0012)));
    this.backDirty = true;
  };

  // ── Every frame ────────────────────────────────────────────────────────────

  update(dt: number): void {
    this.time += dt;
    this.idle += dt;
    if (!this.dragging) {
      this.yaw += this.yawVel * dt;
      this.yawVel *= Math.exp(-dt * 4);
      if (this.idle > 4 && Math.abs(this.yawVel) < 0.05) this.yaw += Math.atan2(Math.sin(-this.yaw), Math.cos(-this.yaw)) * (1 - Math.exp(-dt * 1.2));
    }
    if (this.me && this.mode !== "podium") {
      this.opWait += dt;
      // (2 Dec 2026: only ever the operator: no old body stands in while its files load, however long)
      this.me.mesh.visible = operatorsReady();
      this.me.mesh.rotation.y = this.yaw;
      this.idles(dt, this.me);
      this.me.update(dt, 0, 0, 0);
    }
    for (const m of this.members) m.human.update(dt, 0, m.human.anim.stance, 0);
    this.dummyUpdate(dt);
    if (this.mode === "podium") this.mvpUpdate(dt);
    for (const h of this.podium) h.update(dt, 0, 0, 0);
    if (this.life.group.visible) this.life.update(dt);
    const fp = this.mfxPeople;
    fp.length = 0;
    if (this.me && this.mode !== "podium") fp.push(this.me);
    for (const m of this.members) fp.push(m.human);
    for (const h of this.podium) fp.push(h);
    this.mfx.update(dt, fp, this.camera.position);
    this.aura.update(dt, fp);

    this.frame(dt);
  }

  /**
   * v9 (the owner: "Operators should have complex, randomized idle animations (checking weapons, shifting their
   * weight, adjusting their hoods, or unsheathing the katana)"): every 7–13 s, one of them, as a motion clip over
   * the lobby pose; the katana comes off the back into the hand for the sword ones and goes back after.
   */
  private idles(dt: number, me: Human): void {
    this.idleNext -= dt;
    const playing = me.clipNow;
    if (!playing && this.idleNext <= 0 && !this.dragging && me.operator && !me.anim.emote) {
      const r = Math.random();
      // (the African Warrior too: he carries no katana, so his are the hood, a word, his arms folded)
      if (me.warrior) {
        if (r < 0.4) me.playClip("hood");
        else if (r < 0.7) me.playClip("talkIdle", 5.5);
        else me.playClip("foldArms", 5);
      } else if (r < 0.32) me.playClip("swordIdle", 4.5);
      else if (r < 0.5) me.playClip("swordCombo");
      else if (r < 0.78) me.playClip("talkIdle", 5.5);
      else me.playClip("hood");
      this.idleNext = 7 + Math.random() * 6;
    }
    this.katanaFollow(me, dt);
  }
  private idleNext = 4;

  private frame(dt: number): void {
    const z = this.zoom;
    let dist = 4.1 / z;
    let lookY = 0.98;
    let side = 0;
    let lift = 0;
    let high = 0.72;
    let lookZ = 0;
    if (this.mode === "squad") {
      const r = this.squadR;
      dist = (3.2 + r * 2.5) / z;
      high = 2.4 + r * (r > 2 ? 2 : 1.3);
      lookY = 0.6;
      lookZ = -r * 0.9;

    } else if (this.mode === "podium") {
      dist = 6.4;
      lookY = 1.25;
    } else if (this.mode === "lineup") {
      // Clean Ops: see the whole line of people, camera close to the crowd.
      dist = 6.5 / z;
      high = 1.15;
      lookY = 1.05;
    }


    const portrait = this.aspect < 1;
    if (this.framing === "left-panel" && !portrait) side = -dist * 0.22;
    if (this.framing === "right-panel" && !portrait) side = dist * 0.22;
    if (this.framing === "bottom-panel" || ((this.framing === "left-panel" || this.framing === "right-panel") && portrait)) lift = -0.5 / z;


    // 8 Dec 2026 (the owner: in portrait a panel opens at the bottom, the operator on top "still in frame and large
    // enough to see their customization"): the panel takes the lower 58% (styles.css .sheet), so his whole height is
    // framed into the top 42%, about 36% of the screen tall: the camera back to fit him, looking low so he rides high.
    const docked = portrait && this.mode !== "podium" && (this.framing === "bottom-panel" || this.framing === "left-panel" || this.framing === "right-panel");
    if (docked) {
      // (not by the stage's zoom: that's for the lobby's own shot)
      dist = 8.2;
      high = 1.05;
      lookY = -0.6;
      lift = 0;
    } else if (portrait && this.mode !== "podium") {
      if (this.mode === "lineup") {
        // Portrait lobby: pull the camera close (bigger character) and lift
        // the look-at point (character sits lower in the frame, so the plates
        // below have the room they need).
        dist *= 1.05;   // was 1.55 → character ~35 % larger on screen
        lookY += 0.60;  // was -0.15 → character sits noticeably lower
      } else if (this.mode === "squad") {
        dist *= 1.7;
        lookY -= 0.5;
      } else {
        dist *= 1.25;
        lookY -= 0.5;
      }
    }
    this.wantPos.set(side, high + lift * 0.2, dist);
    this.wantLook.set(side, lookY + lift, lookZ);
    const k = 1 - Math.exp(-dt * 5);
    if (this.camPos.lengthSq() === 0) {
      this.camPos.copy(this.wantPos);
      this.camLook.copy(this.wantLook);
    }
    if (this.mode === "podium" && this.mvpT >= 0) {
      // The MVP flies its own path (wider in portrait, where the frame is narrow).
      const t = this.mvpT;
      const a = mvpKey(t, 1);
      const d = mvpKey(t, 2) * (portrait ? 1.3 : 1);
      this.camPos.set(Math.sin(a) * d, mvpKey(t, 3), Math.cos(a) * d);
      this.camLook.set(0, mvpKey(t, 4), 0);
    }
    this.camPos.lerp(this.wantPos, this.mode === "podium" && this.mvpT >= 0 ? 0 : k);
    this.camLook.lerp(this.wantLook, this.mode === "podium" && this.mvpT >= 0 ? 0 : k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    
    this.camera.fov = portrait ? 46 : 34;

    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    if (this.camPos.distanceToSquared(this.lastCam) > 0.0004) this.backDirty = true;
  }

  /** Your operator's kit (shop/kit.ts). */
  setKit(worn: Worn): void {
    this.worn = worn;
    this.me?.setKit(worn);
  }
  private worn: Worn = { ...KIT_DEFAULT };

  setOperator(kit: Kit | null): void {
    this.operatorKit = kit;
    this.me?.setGear(kit, 0);
  }
  private operatorKit: Kit | null = null;
  private opWait = 0;

  setBackdrop(url: string | null): void {
    if (url === this.dropUrl) return;
    this.dropUrl = url;
    this.dropTex?.dispose();
    this.dropTex = null;
    this.near.visible = !url;
    if (!url) return;
    new TextureLoader().load(url, (t) => {
      if (this.dropUrl !== url) return t.dispose();
      t.colorSpace = SRGBColorSpace;
      this.dropTex = t;
    });
  }
  private dropUrl: string | null = null;
  private dropTex: Texture | null = null;
  private coverMat: ShaderMaterial | null = null;

  private drawCover(r: WebGLRenderer): void {
    if (!this.coverMat) {
      this.coverMat = new ShaderMaterial({
        uniforms: { tex: { value: null }, uScale: { value: new Vector2(1, 1) } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: "uniform sampler2D tex; uniform vec2 uScale; varying vec2 vUv; void main() { vec2 uv = (vUv - 0.5) * uScale + 0.5; vec3 c = texture2D(tex, uv).rgb; float v = smoothstep(1.1, 0.35, length((vUv - 0.5) * vec2(1.3, 1.0))); gl_FragColor = vec4(c * (0.55 + 0.45 * v), 1.0); }",
        depthTest: false,
        depthWrite: false,
      });
    }
    const img = this.dropTex!.image as { width: number; height: number };
    const screen = this.size.x / Math.max(1, this.size.y);
    const pic = img.width / Math.max(1, img.height);
    this.coverMat.uniforms.tex.value = this.dropTex;
    (this.coverMat.uniforms.uScale.value as Vector2).set(screen < pic ? screen / pic : 1, screen < pic ? 1 : pic / screen);
    this.quad.material = this.coverMat;
    r.render(this.quadScene, this.ortho);
  }

  render(): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    if (this.mode !== "podium" && this.dropTex) {
      r.autoClear = false;
      r.clear();
      this.drawCover(r);
      r.clearDepth();
      r.render(this.scene, this.camera);
      r.autoClear = true;
      return;
    }
    if (this.mode === "podium") {
      r.setClearColor(0x07080a);
      r.autoClear = true;
      r.render(this.scene, this.camera);
      return;
    }
    if (!this.spec.dof) {
      r.autoClear = true;
      r.render(this.back, this.camera);
      r.autoClear = false;
      r.render(this.scene, this.camera);
      r.autoClear = true;
      return;
    }
    this.ensureTargets();
    if (this.backDirty && !this.dragging) {
      this.backDirty = false;
      this.lastCam.copy(this.camPos);
      r.setRenderTarget(this.rt!);
      r.render(this.back, this.camera);
      this.blur(this.rt!, this.rt2!, 1, 0);
      this.blur(this.rt2!, this.rt!, 0, 1);
      this.blur(this.rt!, this.rt2!, 2, 0);
      this.blur(this.rt2!, this.rt!, 0, 2);
      r.setRenderTarget(null);
    }
    r.autoClear = false;
    r.clear();
    this.quad.material = this.showMat!;
    this.showMat!.uniforms.tex.value = this.rt!.texture;
    r.render(this.quadScene, this.ortho);
    r.clearDepth();
    r.render(this.scene, this.camera);
    r.autoClear = true;
  }

  private ensureTargets(): void {
    const w = Math.max(64, Math.round(this.size.x / 2));
    const h = Math.max(64, Math.round(this.size.y / 2));
    if (this.rt && this.rt.width === w && this.rt.height === h) return;
    this.rt?.dispose();
    this.rt2?.dispose();
    this.rt = new WebGLRenderTarget(w, h);
    this.rt2 = new WebGLRenderTarget(w, h);
    if (!this.blurMat) {
      this.blurMat = new ShaderMaterial({
        uniforms: { tex: { value: null }, dir: { value: new Vector2() } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv;
          void main(){
            vec4 c = texture2D(tex, vUv) * 0.2270270270;
            c += texture2D(tex, vUv + dir * 1.3846153846) * 0.3162162162;
            c += texture2D(tex, vUv - dir * 1.3846153846) * 0.3162162162;
            c += texture2D(tex, vUv + dir * 3.2307692308) * 0.0702702703;
            c += texture2D(tex, vUv - dir * 3.2307692308) * 0.0702702703;
            gl_FragColor = c;
          }`,
        depthTest: false,
        depthWrite: false,
      });
      this.showMat = new ShaderMaterial({
        uniforms: { tex: { value: null } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `uniform sampler2D tex; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tex, vUv); }`,
        depthTest: false,
        depthWrite: false,
      });
    }
    this.backDirty = true;
  }

  private blur(src: WebGLRenderTarget, dst: WebGLRenderTarget, dx: number, dy: number): void {
    const m = this.blurMat!;
    m.uniforms.tex.value = src.texture;
    m.uniforms.dir.value.set(dx / src.width, dy / src.height);
    this.quad.material = m;
    this.renderer.setRenderTarget(dst);
    this.renderer.render(this.quadScene, this.ortho);
  }

  project(world: Vector3, w: number, h: number): { x: number; y: number } | null {
    const v = world.clone().project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
  }

  squadTags(w: number, h: number, meId: string | null): Map<string, { x: number; y: number }> {
    const out = new Map<string, { x: number; y: number }>();
    for (const m of this.members) {
      const p = this.project(m.human.mesh.position.clone().add(new Vector3(0, m.human.anim.stance > 0.5 ? 1.35 : 2.05, 0)), w, h);
      if (p) out.set(m.id, p);
    }
    if (meId && this.me) {
      const p = this.project(new Vector3(0, 2.05, 0), w, h);
      if (p) out.set(meId, p);
    }
    return out;
  }

  podiumPlates(w: number, h: number): ({ x: number; y: number } | null)[] {
    return this.podium.map((p) => this.project(p.mesh.position.clone().add(new Vector3(0, -0.08, 0.6)), w, h));
  }

  get triangles(): number {
    return (this.me?.triangles ?? 0) + this.members.reduce((t, m) => t + m.human.triangles, 0);
  }

  // ── The set ────────────────────────────────────────────────────────────────

  private mat(color: number | string, map?: Texture | null, opts: { rough?: number; metal?: number } = {}): Material {
    return this.spec.pbr
      ? new MeshStandardMaterial({ color, map: map ?? null, roughness: opts.rough ?? 0.85, metalness: opts.metal ?? 0 })
      : new MeshLambertMaterial({ color, map: map ?? null });
  }

  private texSize(): number {
    return this.spec.tier === 2 ? 512 : this.spec.tier === 1 ? 256 : 128;
  }

  private buildStreet(): void {
    const S = this.streetSet;
    const ts = this.texSize();
    const add = (m: Mesh, x: number, y: number, z: number, ry = 0) => {
      m.position.set(x, y, z);
      m.rotation.y = ry;
      S.add(m);
      return m;
    };

    const skyGeo = new SphereGeometry(180, 24, 12);
    const skyCols: number[] = [];
    const pos = skyGeo.attributes.position;
    const top = new Color(0x3d4f86);
    const mid = new Color(0xe39a5b);
    const hor = new Color(0xffc178);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 180;
      const c = y > 0.25 ? mid.clone().lerp(top, Math.min(1, (y - 0.25) / 0.6)) : hor.clone().lerp(mid, Math.max(0, y / 0.25));
      skyCols.push(c.r, c.g, c.b);
    }
    skyGeo.setAttribute("color", new BufferAttribute(new Float32Array(skyCols), 3));
    const sky = new Mesh(skyGeo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
    S.add(sky);
    this.lit.sky = sky;
    const sun = new Mesh(new PlaneGeometry(36, 36), new MeshBasicMaterial({ map: canvasTexture("glow", 128, glow, false), color: 0xffd090, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
    sun.position.set(-60, 22, -150);
    sun.lookAt(0, 2, 0);
    S.add(sun);
    this.lit.sun = sun;

    const pav = tiled(canvasTexture("paving", ts, paving), 14, 14);
    const ground = new Mesh(new PlaneGeometry(60, 60), this.mat(0xffffff, pav));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    S.add(ground);

    const plas = canvasTexture("plaster", ts, plaster);
    const house = new Group();
    const walls = new Mesh(new BoxGeometry(9, 3.2, 6), this.mat(0xf2e3a8, tiled(plas, 3, 1)));
    walls.position.y = 1.6;
    house.add(walls);
    const roofGeo = new ConeGeometry(7.4, 2.2, 4, 1);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1.25, 1, 0.85);
    const roof = new Mesh(roofGeo, this.mat(0xffffff, tiled(canvasTexture("zinc", ts, zinc), 4, 2), { rough: 0.7, metal: 0.3 }));
    roof.position.y = 4.3;
    house.add(roof);
    for (const x of [-2.6, 2.6]) {
      const win = new Mesh(new BoxGeometry(1.4, 1.2, 0.08), this.mat(0x5a6a72, null, { rough: 0.3 }));
      win.position.set(x, 1.8, 3.02);
      house.add(win);
      for (let k = 0; k < 6; k++) {
        const louvre = new Mesh(new BoxGeometry(1.36, 0.06, 0.1), this.mat(0xd8dde0, null, { rough: 0.25, metal: 0.4 }));
        louvre.position.set(x, 1.3 + k * 0.19, 3.08);
        louvre.rotation.x = -0.4;
        house.add(louvre);
      }
    }
    const door = new Mesh(new BoxGeometry(1.1, 2.2, 0.1), this.mat(0x6b3a22, tiled(canvasTexture("wood", ts, wood), 1, 1)));
    door.position.set(0, 1.1, 3.03);
    house.add(door);
    add(house as unknown as Mesh, -9.5, 0, -18, 0.12);

    const shed = new Group();
    const zincT = tiled(canvasTexture("zinc", ts, zinc), 5, 2);
    const shedRoof = new Mesh(new BoxGeometry(10, 0.12, 5.4), this.mat(0xffffff, zincT, { rough: 0.65, metal: 0.35 }));
    shedRoof.position.y = 3.1;
    shedRoof.rotation.x = 0.08;
    shed.add(shedRoof);
    for (const x of [-4.7, 0, 4.7]) for (const z of [-2.4, 2.4]) {
      const post = new Mesh(new CylinderGeometry(0.08, 0.1, 3.1, 8), this.mat(0x6b5a45, null));
      post.position.set(x, 1.55, z);
      shed.add(post);
    }
    for (const [x, rot] of [
      [-2.4, 0.04],
      [2.3, -0.05],
    ] as const) {
      const d = this.danfo(ts);
      d.position.set(x, 0, 0.2);
      d.rotation.y = rot;
      shed.add(d);
    }
    add(shed as unknown as Mesh, 10, 0, -17.5, -0.15);

    const kiosk = new Group();
    const kb = new Mesh(new BoxGeometry(1.8, 2.2, 1.6), this.mat(0x6fd08a, tiled(canvasTexture("wood", ts, wood), 1, 1)));
    kb.position.y = 1.1;
    kiosk.add(kb);
    const kr = new Mesh(new BoxGeometry(2.3, 0.08, 2.1), this.mat(0xffffff, zincT, { metal: 0.3 }));
    kr.position.y = 2.32;
    kr.rotation.x = -0.12;
    kiosk.add(kr);
    const counter = new Mesh(new BoxGeometry(1.6, 0.08, 0.5), this.mat(0xc62828, null));
    counter.position.set(0, 1.05, 0.95);
    kiosk.add(counter);
    add(kiosk as unknown as Mesh, 4.6, 0, -10.5, -0.4);

    const umb = new Group();
    const pole = new Mesh(new CylinderGeometry(0.03, 0.03, 2.3, 6), this.mat(0xdddddd, null, { metal: 0.6, rough: 0.3 }));
    pole.position.y = 1.15;
    umb.add(pole);
    const canopy = new Mesh(new ConeGeometry(1.4, 0.5, 12, 1, true), this.mat(0x5a6fa8, null));
    canopy.position.y = 2.2;
    (canopy.material as Material).side = DoubleSide;
    umb.add(canopy);
    const table = new Mesh(new CylinderGeometry(0.45, 0.45, 0.05, 16), this.mat(0xf2f2f2, null));
    table.position.y = 0.72;
    umb.add(table);
    for (const [cx, cz, cr] of [
      [-0.8, 0.3, 0.6],
      [0.75, -0.2, -2.2],
    ] as const) {
      umb.add(this.plasticChair(cx, cz, cr));
    }
    add(umb as unknown as Mesh, -4.8, 0, -9.5);

    const bags = new Group();
    for (let i = 0; i < 6; i++) {
      const b = new Mesh(new RoundedBoxGeometry(0.6, 0.22, 0.32, 2, 0.08), this.mat(0xc9b48a, null, { rough: 1 }));
      b.position.set((i % 3) * 0.58 - 0.58, 0.11 + Math.floor(i / 3) * 0.22, (i % 2) * 0.05);
      b.rotation.y = (i % 2) * 0.1;
      bags.add(b);
    }
    add(bags as unknown as Mesh, 7, 0, -8, 0.3);

    const fol = canvasTexture("foliage", ts, foliage);
    for (let i = 0; i < 9; i++) {
      const h = new Mesh(new SphereGeometry(0.7 + (i % 3) * 0.15, 10, 8), this.mat(0xffffff, fol));
      h.scale.y = 0.75;
      h.position.set(-11 + i * 2.6, 0.45, -13 - (i % 2) * 0.4);
      S.add(h);
      if (i % 2 === 0) {
        const fl = new Mesh(new SphereGeometry(0.22, 8, 6), this.mat(i % 4 ? 0xd7263d : 0xffd700, null));
        fl.position.set(-10.6 + i * 2.6, 0.95, -12.6);
        S.add(fl);
      }
    }

    for (const [x, z, hgt] of [
      [-13, -11, 7.5],
      [13.5, -12, 8.5],
      [-15, -16, 9],
      [14, -18, 8],
    ] as const) {
      S.add(this.palm(x, z, hgt, ts));
    }

    const muralWall = new Mesh(new BoxGeometry(14, 4.5, 0.4), this.mat(0xffffff, canvasTexture("mural", Math.max(256, ts), mural, false)));
    add(muralWall, 0, 2.25, -27);
    const lamp = new Group();
    const lp = new Mesh(new CylinderGeometry(0.06, 0.09, 4.2, 8), this.mat(0x2b2d31, null, { metal: 0.5, rough: 0.5 }));
    lp.position.y = 2.1;
    lamp.add(lp);
    const lh = new Mesh(new SphereGeometry(0.2, 10, 8), new MeshBasicMaterial({ color: 0xffe2a0 }));
    lh.position.y = 4.25;
    lamp.add(lh);
    const halo = new Mesh(new PlaneGeometry(1.6, 1.6), new MeshBasicMaterial({ map: canvasTexture("glow", 128, glow, false), color: 0xffcf80, transparent: true, blending: AdditiveBlending, depthWrite: false }));
    halo.position.y = 4.25;
    lamp.add(halo);
    const lampLight = new PointLight(0xffd8a0, 0, 10, 1.6);
    lampLight.position.y = 4.1;
    lamp.add(lampLight);
    add(lamp as unknown as Mesh, 1.8, 0, -14.5);
    this.lit.halo = halo;
    this.lit.lampBulb = lh;
    this.lit.lampLight = lampLight;

    // (2 Dec 2026, the owner: "Remove the flags totally": no flag or pole in the lobby)

    S.add(this.baobab(-22, -34, ts));
    S.add(this.baobab(26, -40, ts));
  }

  private danfo(ts: number): Group {
    const g = new Group();
    const skin = canvasTexture("danfo", Math.max(128, ts / 2), danfoSkin, false);
    const body = new Mesh(new RoundedBoxGeometry(1.95, 1.9, 4.6, 3, 0.18), this.mat(0xffffff, skin, { rough: 0.45, metal: 0.1 }));
    body.position.y = 1.35;
    g.add(body);
    const ws = new Mesh(new BoxGeometry(1.6, 0.7, 0.05), this.mat(0x22303a, null, { rough: 0.1, metal: 0.2 }));
    ws.position.set(0, 1.85, 2.31);
    ws.rotation.x = -0.15;
    g.add(ws);
    const bumper = new Mesh(new BoxGeometry(2.0, 0.2, 0.2), this.mat(0x151515, null, { rough: 0.5 }));
    bumper.position.set(0, 0.5, 2.32);
    g.add(bumper);
    const rack = new Mesh(new BoxGeometry(1.5, 0.08, 2.4), this.mat(0x5a4632, null));
    rack.position.set(0, 2.36, -0.3);
    g.add(rack);
    for (const [x, z] of [
      [0.92, 1.5],
      [-0.92, 1.5],
      [0.92, -1.45],
      [-0.92, -1.45],
    ]) {
      const w = new Mesh(new CylinderGeometry(0.36, 0.36, 0.26, 14), this.mat(0x141414, null, { rough: 0.9 }));
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.36, z);
      g.add(w);
    }
    for (const x of [0.62, -0.62]) {
      const l = new Mesh(new CircleGeometry(0.13, 12), new MeshBasicMaterial({ color: 0xfff6d0 }));
      l.position.set(x, 0.85, 2.33);
      g.add(l);
    }
    return g;
  }

  private plasticChair(x: number, z: number, ry: number): Group {
    const c = new Group();
    const m = this.mat(0x1f6f3a, null, { rough: 0.4 });
    const seat = new Mesh(new RoundedBoxGeometry(0.45, 0.05, 0.45, 2, 0.02), m);
    seat.position.y = 0.45;
    c.add(seat);
    const back = new Mesh(new RoundedBoxGeometry(0.45, 0.45, 0.04, 2, 0.02), m);
    back.position.set(0, 0.7, -0.21);
    back.rotation.x = -0.15;
    c.add(back);
    for (const [lx, lz] of [
      [0.19, 0.19],
      [-0.19, 0.19],
      [0.19, -0.19],
      [-0.19, -0.19],
    ]) {
      const leg = new Mesh(new CylinderGeometry(0.02, 0.025, 0.45, 6), m);
      leg.position.set(lx, 0.22, lz);
      c.add(leg);
    }
    c.position.set(x, 0, z);
    c.rotation.y = ry;
    return c;
  }

  private palm(x: number, z: number, h: number, ts: number): Group {
    const g = new Group();
    const trunk = new Mesh(new CylinderGeometry(0.16, 0.26, h, 10, 6), this.mat(0xffffff, tiled(canvasTexture("bark", ts / 2, bark), 1, 4)));
    trunk.position.y = h / 2;
    trunk.rotation.z = 0.06;
    g.add(trunk);
    const tex = canvasTexture("frond", ts, frond, false);
    const fm = this.spec.pbr
      ? new MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: DoubleSide, roughness: 0.8 })
      : new MeshLambertMaterial({ map: tex, alphaTest: 0.4, side: DoubleSide });
    for (let i = 0; i < 9; i++) {
      const f = new Mesh(new PlaneGeometry(1.3, 3.6, 1, 4), fm);
      const p = f.geometry.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k) + 1.8;
        p.setZ(k, -y * y * 0.12);
        p.setY(k, y);
      }
      f.geometry.computeVertexNormals();
      const pivot = new Group();
      pivot.position.set(Math.sin(0.06) * -h * 0.5 + h * 0.03, h, 0);
      pivot.rotation.y = (i / 9) * Math.PI * 2;
      f.rotation.x = -1.1 + (i % 2) * 0.25;
      pivot.add(f);
      g.add(pivot);
    }
    g.position.set(x, 0, z);
    return g;
  }

  private baobab(x: number, z: number, ts: number): Group {
    const g = new Group();
    const bt = tiled(canvasTexture("bark", ts / 2, bark), 2, 2);
    const trunkGeo = new CylinderGeometry(1.5, 2.4, 9, 14, 6);
    const p = trunkGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = 1 + Math.sin(((y + 4.5) / 9) * Math.PI) * 0.35;
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new Mesh(trunkGeo, this.mat(0xb8a690, bt));
    trunk.position.y = 4.5;
    g.add(trunk);
    const fol = canvasTexture("foliage", ts / 2, foliage);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const br = new Mesh(new CylinderGeometry(0.25, 0.5, 3.4, 6), this.mat(0xa8957e, bt));
      br.position.set(Math.cos(a) * 1.4, 9.8, Math.sin(a) * 1.4);
      br.rotation.z = Math.cos(a) * 0.7;
      br.rotation.x = -Math.sin(a) * 0.7;
      g.add(br);
      const crown = new Mesh(new SphereGeometry(1.8, 10, 6), this.mat(0x6f8f3a, fol));
      crown.scale.y = 0.45;
      crown.position.set(Math.cos(a) * 2.8, 11.2, Math.sin(a) * 2.8);
      g.add(crown);
    }
    g.position.set(x, 0, z);
    return g;
  }

  /**
   * v8: only the shadows are visible — no paver disc, no visible ground. The
   * character's contact shadow (a soft round) is drawn every frame; the real
   * shadow-map shadow lands on the ShadowMaterial catcher and is invisible
   * everywhere else. The street set behind (the blurred backdrop) still has
   * its own ground; it's what the shadows land "on".
   */


  private buildNear(): void {
    // Feet blob: enlarged for the 1.35× character, and darker so it reads
    // as a real shadow on a transparent floor.
    const contact = new Mesh(
      new CircleGeometry(0.9, 32),
      new MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.6,
        map: canvasTexture("glow", 64, glow, false),
        depthWrite: false,
      }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.004;
    this.near.add(contact);

    if (this.spec.shadows) {
      // The invisible catcher that shows the real shadow: bumped to match.
      const catcher = new Mesh(new PlaneGeometry(10, 10), new ShadowMaterial({ opacity: 0.55 }));
      catcher.rotation.x = -Math.PI / 2;
      catcher.position.y = 0.006;
      catcher.receiveShadow = true;
      this.near.add(catcher);
    }
  }


  private buildPodium(): void {
    const P = this.podiumSet;
    const floor = new Mesh(new CircleGeometry(9, 48), this.mat(0x15171a, null, { rough: 0.35, metal: 0.4 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    P.add(floor);
    const heights = [0.6, 0.4, 0.25];
    const xs = [0, -1.5, 1.5];
    for (let i = 0; i < 3; i++) {
      const b = new Mesh(new RoundedBoxGeometry(1.25, heights[i], 1.1, 2, 0.04), this.mat(i === 0 ? 0x2a2a2e : 0x222226, null, { rough: 0.4, metal: 0.5 }));
      b.position.set(xs[i], heights[i] / 2, 0);
      b.receiveShadow = true;
      P.add(b);
      const edge = new Mesh(new BoxGeometry(1.26, 0.02, 0.02), new MeshBasicMaterial({ color: i === 0 ? 0xffd700 : 0xffffff }));
      edge.position.set(xs[i], heights[i], 0.56);
      P.add(edge);
    }
    for (let i = -4; i <= 4; i++) {
      const panel = new Mesh(new BoxGeometry(1.6, 5, 0.1), this.mat(0x1d2024, null, { rough: 0.6, metal: 0.3 }));
      panel.position.set(i * 1.7, 2.5, -3.2 - Math.abs(i) * 0.25);
      panel.rotation.y = -i * 0.08;
      P.add(panel);
      const strip = new Mesh(new BoxGeometry(0.03, 4.6, 0.02), new MeshBasicMaterial({ color: 0x9fd8ff }));
      strip.position.set(i * 1.7 + 0.78, 2.5, -3.14 - Math.abs(i) * 0.25);
      P.add(strip);
    }
    P.add(new HemisphereLight(0x9fb0c8, 0x101014, 0.6));
    // v9: the MVP's light in the winner's core colour, behind and above them (dark until the MVP).
    this.mvpLight.position.set(0, 2.4, -1.2);
    P.add(this.mvpLight);
    for (let i = 0; i < 3; i++) {
      const s = new SpotLight(0xfff2dc, 24, 14, 0.42, 0.6, 1.6);
      s.position.set(xs[i], 7, 2.5);
      s.target.position.set(xs[i], heights[i], 0);
      s.castShadow = this.spec.shadows && i === 0;
      s.visible = false;
      P.add(s, s.target);
      this.spots.push(s);
    }
  }

  dispose(): void {
    this.clearSpirits();
    this.spiritMat.dispose();
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.rt?.dispose();
    this.rt2?.dispose();
    this.life.dispose();
    this.mfx.dispose();
    this.aura.dispose();
  }
}