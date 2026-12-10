// v10 (row 6): the spiders as you see them (game/modules/spiders.ts decides; this draws). Each is the downloaded
// model, animated (its own clone and mixer: a crawl at its pace, quicker when it runs, a strike when it bites), set
// on the ground where its leg puts it at this moment (spiderAt: the same on every phone, nothing sent per frame),
// facing the way it runs. Killed, it bursts into a puff of dust and is gone.
//
// Arachnophobia mode (Settings): a round dark beetle with no legs in its place (one instanced draw), and the same
// whilst a model is still on its way.

import {
  AnimationMixer,
  BufferAttribute,
  BufferGeometry,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  type AnimationAction,
  type Camera,
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  Quaternion,
  SphereGeometry,
  TetrahedronGeometry,
  Vector3,
} from "three";
import type { Sound } from "../audio/sound";
import { africaMesh, africaRig, type AfricaRig } from "../assets/africa";
import { warmUp } from "../graphics/warm";
import { AFRICA_MODELS } from "../content/africaModels";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import { LEAP, SPIDERS, SURGE, spiderAt, type SpiderKind, type SpidersModule } from "../game/modules/spiders";
import { isPhone } from "../graphics/tiers";
import { Blood, POOL_MANN } from "./blood";
import { Human, lodLevels, type Tier } from "./human";
import { KITS } from "./human/gear";
import { onOperatorsReady } from "./human/op";
import { DEFAULT_LOOK } from "./human/wardrobe";
import { KIT_DEFAULT } from "../shop/kit";

export interface SpidersViewOpts {
  sound: Sound;
  tier: number;
  me: number;
  /** Settings: beetles instead of spiders. */
  arachnophobia: () => boolean;
  /** 10 Dec 2026: Settings' Blood (the mannequins bleed; off: plaster chips and dust as before). */
  blood?: () => boolean;
  /** The ground's height at (x, z): where blood lands. */
  floor?: (x: number, z: number) => number;
}

/**
 * Each model's turn to stand on its legs facing +z (the bake keeps the source's axes), and its clips: crawl, run,
 * strike (names matched in order; the first found wins).
 */
const FIX: Record<SpiderKind, { x: number; y: number; crawl: string[]; run: string[]; strike: string[] }> = {
  spider: { x: 0, y: Math.PI, crawl: ["walking fast", "walking"], run: ["running"], strike: ["turn left"] },
  runner: { x: 0, y: Math.PI, crawl: ["running"], run: ["sprinting", "running"], strike: ["attack_jaw", "attack_L"] },
  brood: { x: 0, y: 0, crawl: ["ArmatureAction"], run: ["ArmatureAction"], strike: ["subjectAction"] },
  // (8 Dec 2026, C1: the mannequin is a whole body of its own: Human, below.)
  mann: { x: 0, y: 0, crawl: [], run: [], strike: [] },
};

/** The model's width (m) in the world, its body's height off the ground. */
const WIDTH: Record<SpiderKind, number> = { spider: 1.4, runner: 1.1, brood: 2.2, mann: 0.7 };
/**
 * 8 Dec 2026 (C1, C14): the mannequins: at most this many bodies drawn (the nearest; a pool, reused), animated within
 * MANN_SEE m; killed, one lies MANN_LIE s and sinks away over MANN_SINK s.
 */
/** At most this many drawn as full bodies (the nearest); F19: 12 on a phone (each one a skinned body, its kit). */
const MANN_POOL = isPhone() ? 12 : 18;
/** Their size (F7 made them 1.15×; the owner, 9 Dec: "restore their old size"). */
const MANN_SCALE = 1;
const MANN_SEE = 75;
const MANN_LIE = 2.6;
const MANN_SINK = 1.1;

interface Mann {
  human: Human;
  /** The creature it is drawing (spider index), or −1 (free). */
  index: number;
  /** Killed at (the view's clock), or −1. */
  diedAt: number;
  yaw: number;
  bitAt: number;
  x: number;
  z: number;
  h: number;
  /** F22: the knock-back as it dies (m/s along the shot), spent over the first moments. */
  kx?: number;
  kz?: number;
}
const PUFFS = 64;
/** F22: plaster shards in flight at once. */
const SHARDS = 140;
interface Shard { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; spin: number; age: number; life: number; size: number; floor: number; gore?: boolean }

interface Body {
  index: number;
  kind: SpiderKind;
  root: Group;
  model: Object3D | null;
  mixer: AnimationMixer | null;
  crawl: AnimationAction | null;
  run: AnimationAction | null;
  strike: AnimationAction | null;
  yaw: number;
  bitAt: number;
  skitter: number;
  /** B10: its next chitter (s), and whether it was running at you last frame (a hiss as it starts). */
  chit: number;
  ran: boolean;
}

const _p = { x: 0, z: 0 };
const _q = new Quaternion();
const _e = new Euler();
const _m = new Matrix4();
const _v = new Vector3();
const _d = new Vector3();
const _c = new Color();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);

function clipOf(rig: AfricaRig, names: string[]) {
  for (const n of names) {
    const c = rig.clips.find((a) => a.name.toLowerCase().includes(n.toLowerCase()));
    if (c) return c;
  }
  return rig.clips[0] ?? null;
}

export class SpidersView {
  readonly group = new Group();
  private readonly bodies = new Map<number, Body>();
  private readonly rigs = new Map<SpiderKind, AfricaRig | null>();
  private readonly beetles: InstancedMesh;
  private readonly puffs: InstancedMesh;
  private readonly puff: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; red?: boolean }[] = [];
  /** 10 Dec 2026 (the owner: "real blood coming out of a human, just like CODM"): the mannequins' blood: drops thrown
   *  from the wound that land and stain the ground, and a pool spreading under each body (blood.ts). */
  readonly gore = new Blood();
  private pools = 0;
  private skin: typeof import("three/examples/jsm/utils/SkeletonUtils.js") | null = null;
  /** v10 (row 16): the nests' egg sacs (lobes of silk, one instanced draw) and their anchoring threads (one draw). */
  private readonly sacs: InstancedMesh;
  private readonly threads: LineSegments;
  private readonly rise: number[] = [];
  private readonly sacTime = { value: 0 };
  /**
   * v11 (row 15, the owner: "egg sac model"): the downloaded egg cluster ("Monster eggs" by xrooshka, CC-BY 4.0, webs
   * and all) in place of the drawn lobes and threads once it has come: one instanced draw per part.
   */
  private eggs: InstancedMesh[] = [];
  private dead = false;
  /** C1: the mannequins' bodies, and the view's own clock (their falls). */
  private readonly manns: Mann[] = [];
  private clock = 0;

  constructor(private readonly o: SpidersViewOpts) {
    const level = o.tier >= 2 ? 1 : 0;
    for (const k of ["spider", "runner", "brood"] as SpiderKind[]) void africaRig(k, level).then((r) => this.rigs.set(k, r));
    void import("three/examples/jsm/utils/SkeletonUtils.js").then((m) => (this.skin = m));
    const bg = new SphereGeometry(0.5, 12, 8);
    bg.scale(1, 0.45, 1.3);
    this.beetles = new InstancedMesh(bg, new MeshLambertMaterial({ color: new Color(0.06, 0.05, 0.045) }), SPIDERS.most);
    this.beetles.instanceMatrix.setUsage(DynamicDrawUsage);
    this.beetles.count = 0;
    this.beetles.frustumCulled = false;
    this.puffs = new InstancedMesh(new SphereGeometry(0.5, 6, 4), new MeshBasicMaterial({ color: new Color(0.45, 0.38, 0.3), transparent: true, opacity: 0.55, depthWrite: false }), PUFFS);
    this.puffs.instanceMatrix.setUsage(DynamicDrawUsage);
    this.puffs.count = 0;
    this.puffs.frustumCulled = false;
    // The egg sacs: lumpy silk lobes (a bigger one and three round it), fibrous and pale, breathing a little.
    const eg = new IcosahedronGeometry(1, 3);
    eg.scale(1, 0.82, 1);
    const sm = new MeshLambertMaterial({ color: new Color(0.86, 0.83, 0.74), emissive: new Color(0.08, 0.075, 0.06) });
    sm.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.sacTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime; varying vec3 vLp;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vLp = position;
          float ph = instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 1.7;
          float lump = sin(position.x * 7.0 + ph) * sin(position.y * 6.0 + ph * 0.7) * sin(position.z * 5.0) * 0.08;
          transformed += normal * (lump + 0.035 * sin(uTime * 2.3 + ph));`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vLp;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          // Silk: fine wound threads (streaks round it), a darker hint of the eggs inside, paler at the top.
          float th = sin(atan(vLp.z, vLp.x) * 26.0 + vLp.y * 40.0 + sin(vLp.y * 13.0) * 4.0) * 0.5 + 0.5;
          float th2 = sin(atan(vLp.z, vLp.x) * -19.0 + vLp.y * 31.0) * 0.5 + 0.5;
          diffuseColor.rgb *= 0.78 + 0.22 * max(th * th, th2 * th2 * 0.8);
          diffuseColor.rgb *= 0.82 + 0.18 * smoothstep(-0.6, 0.8, vLp.y);`,
        );
    };
    this.sacs = new InstancedMesh(eg, sm, SPIDERS.nests * 4);
    this.sacs.instanceMatrix.setUsage(DynamicDrawUsage);
    this.sacs.count = 0;
    this.sacs.frustumCulled = false;
    this.sacs.name = "egg-sacs";
    const tg = new BufferGeometry();
    tg.setAttribute("position", new BufferAttribute(new Float32Array(SPIDERS.nests * 8 * 2 * 3), 3));
    this.threads = new LineSegments(tg, new LineBasicMaterial({ color: new Color(0.9, 0.88, 0.8), transparent: true, opacity: 0.45, depthWrite: false }));
    this.threads.frustumCulled = false;
    this.group.add(this.beetles, this.puffs, this.sacs, this.threads);
    // F22: the mannequins' plaster shards.
    this.shards = new InstancedMesh(new TetrahedronGeometry(0.5, 0), new MeshLambertMaterial({ color: new Color(0.93, 0.92, 0.89) }), SHARDS);
    this.shards.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shards.count = 0;
    this.shards.frustumCulled = false;
    this.group.add(this.shards);
    this.shards.setColorAt(0, _c.setRGB(1, 1, 1));
    this.puffs.setColorAt(0, _c.setRGB(1, 1, 1));
    this.gore.floor = o.floor ?? null;
    this.gore.setOn(true);
    this.group.add(this.gore.group);
    void africaMesh("eggs", o.tier >= 2 ? 2 : o.tier === 1 ? 1 : 0, o.tier >= 1).then((m) => {
      if (!m || this.dead) return;
      const ims = m.parts.map((p) => {
        const im = new InstancedMesh(p.geometry, p.material, SPIDERS.nests);
        im.instanceMatrix.setUsage(DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.visible = false;
        im.name = "egg-sacs";
        return im;
      });
      this.group.add(...ims);
      void warmUp(ims).then(() => {
        if (!this.dead) this.eggs = ims;
      });
    });
  }

  /** v10 (row 16): the sacs: rising out of the ground when up, sinking when not; gone when burst. */
  private drawSacs(dt: number, sm: SpidersModule | null): void {
    this.sacTime.value += dt;
    let n = 0;
    let nt = 0;
    const tp = this.threads.geometry.attributes.position as BufferAttribute;
    for (const nest of sm?.nests ?? []) {
      const i = nest.index;
      const want = nest.open && !nest.dead ? 1 : 0;
      let r = this.rise[i] ?? 0;
      if (nest.dead) r = 0;
      else r = want > r ? Math.min(1, r + dt / 0.7) : Math.max(0, r - dt / 1.6);
      this.rise[i] = r;
      if (r <= 0.001) continue;
      const e = r * r * (3 - 2 * r);
      const turn = (i * 2.399) % 6.283;
      if (this.eggs.length) {
        // The model: rising out of the ground, a slow breath in it.
        const b = 1 + 0.025 * Math.sin(this.sacTime.value * 2.3 + i);
        _q.setFromAxisAngle(_up, turn);
        _m.compose(_v.set(nest.sx, nest.sh - 0.5 * (1 - e), nest.sz), _q, _s.set(e * b, e * (2 - b), e * b));
        for (const im of this.eggs) im.setMatrixAt(n, _m);
        n++;
        continue;
      }
      const lobes = [[0, 0.3, 0, 0.3], [0.26, 0.2, 0.08, 0.2], [-0.14, 0.18, 0.24, 0.19], [-0.1, 0.17, -0.25, 0.17]] as const;
      for (const [lx, ly, lz, lr] of lobes) {
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        const x = nest.sx + lx * c - lz * sn;
        const z = nest.sz + lx * sn + lz * c;
        _q.setFromAxisAngle(_up, turn + lx * 3);
        this.sacs.setMatrixAt(n++, _m.compose(_v.set(x, nest.sh + (ly - 0.45) + 0.45 * e, z), _q, _s.set(lr * e, lr * e * 1.1, lr * e)));
      }
      // The threads: from the top of the sac out to the ground round it.
      for (let k = 0; k < 8 && nt < SPIDERS.nests * 8; k++, nt++) {
        const a = turn + (k / 8) * 6.283;
        const reach = (0.9 + ((k * 37) % 5) * 0.12) * e;
        tp.setXYZ(nt * 2, nest.sx + Math.cos(a) * 0.12, nest.sh + 0.55 * e, nest.sz + Math.sin(a) * 0.12);
        tp.setXYZ(nt * 2 + 1, nest.sx + Math.cos(a) * reach, nest.sh + 0.01, nest.sz + Math.sin(a) * reach);
      }
    }
    if (this.eggs.length) {
      for (const im of this.eggs) {
        im.count = n;
        im.visible = n > 0;
        im.instanceMatrix.needsUpdate = n > 0;
      }
      n = 0;
    }
    this.sacs.count = n;
    this.sacs.instanceMatrix.needsUpdate = n > 0;
    this.threads.geometry.setDrawRange(0, nt * 2);
    tp.needsUpdate = nt > 0;
    this.threads.visible = nt > 0;
  }

  private mod(m: Match): SpidersModule | null {
    return m.module<SpidersModule>("spiders");
  }

  private near(cam: Vector3, x: number, z: number): number {
    return Math.max(0, 1 - Math.hypot(cam.x - x, cam.z - z) / 45);
  }

  /** 7 Dec 2026: the spider body nearest (x, y, z) within `r` m (where a round landed), for its hit flash. */
  nearest(x: number, y: number, z: number, r = 1.6): { root: Object3D; index: number } | null {
    let best: Body | null = null;
    let bd = r * r;
    for (const b of this.bodies.values()) {
      const p = b.root.position;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2 * 0.25 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    // (C1: the mannequins too, measured at the chest.)
    let mb: Mann | null = null;
    for (const q of this.manns) {
      if (q.index < 0 || q.diedAt >= 0) continue;
      const d = (q.x - x) ** 2 + (q.h + 1.05 - y) ** 2 * 0.25 + (q.z - z) ** 2;
      if (d < bd) {
        bd = d;
        mb = q;
      }
    }
    if (mb) return { root: mb.human.mesh, index: mb.index };
    return best ? { root: best.root, index: best.index } : null;
  }

  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const sm = this.mod(m);
    if (!sm) return;
    for (const e of list) {
      if (e.type === "sp") this.o.sound.spiderOut(this.near(cam, e.x, e.z));
      else if (e.type === "spnest" && e.on === 2) {
        // A sac shot to nothing: it bursts in a puff of silk and dust (the glyph flash is matchScene's).
        const n = sm.nests[e.n];
        if (!n) continue;
        this.o.sound.spiderDie(this.near(cam, n.sx, n.sz));
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2;
          if (this.puff.length >= PUFFS) this.puff.shift();
          this.puff.push({ x: n.sx, y: n.sh + 0.35, z: n.sz, vx: Math.cos(a) * 2.2, vy: 1 + (k % 3) * 0.5, vz: Math.sin(a) * 2.2, age: 0, life: 0.8 + (k % 4) * 0.12, size: 0.6 });
        }
      }
      else if (e.type === "spbite") {
        const s = sm.list[e.s];
        const b = this.bodies.get(e.s);
        if (b) b.bitAt = m.elapsed;
        const mb = this.manns.find((q) => q.index === e.s && q.diedAt < 0);
        if (mb) {
          mb.bitAt = this.clock;
          mb.human.act("claw");
        }
        if (s?.kind === "mann") {
          spiderAt(s, m.elapsed, _p);
          this.o.sound.spiderBite(this.near(cam, _p.x, _p.z) * 0.6);
        } else if (s) {
          spiderAt(s, m.elapsed, _p);
          this.o.sound.spiderBite(this.near(cam, _p.x, _p.z));
        }
      } else if (e.type === "spdie") {
        const s = sm.list[e.s];
        if (!s) continue;
        if (s.kind === "mann") {
          // C14 (the owner: "they will fall to the ground and dissapear after some seconds"): it falls where it stood.
          const mb = this.manns.find((q) => q.index === e.s && q.diedAt < 0);
          if (mb && e.by) {
            mb.diedAt = this.clock;
            const by = m.get(e.by);
            const dir = by ? Math.atan2(mb.x - by.x, mb.z - by.z) : mb.yaw + Math.PI;
            mb.human.kill(dir, "crumple");
            // F22 (9 Dec 2026, the owner: "more vfx to killing the mannequin … more satisfying"): as the shooters do
            // it, the body is knocked back along the shot, it bursts into plaster chips that bounce and settle, a
            // puff of dust, and a hard crack.
            mb.kx = Math.sin(dir) * 3.2;
            mb.kz = Math.cos(dir) * 3.2;
            this.shatter(mb.x, mb.h, mb.z, dir);
            this.o.sound.shatter(this.near(cam, mb.x, mb.z));
          } else if (mb) this.freeMann(mb);
          continue;
        }
        spiderAt(s, m.elapsed, _p);
        const h = m.world.space.floorAt(_p.x, _p.z, m.contestants[s.tg]?.h ?? 0).h;
        if (e.by) {
          this.o.sound.spiderDie(this.near(cam, _p.x, _p.z));
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2;
            if (this.puff.length >= PUFFS) this.puff.shift();
            this.puff.push({ x: _p.x, y: h + 0.2, z: _p.z, vx: Math.cos(a) * 1.6, vy: 0.8 + (k % 3) * 0.4, vz: Math.sin(a) * 1.6, age: 0, life: 0.7 + (k % 4) * 0.12, size: s.kind === "brood" ? 0.9 : 0.55 });
          }
        }
      }
    }
  }

  private body(index: number, kind: SpiderKind): Body {
    let b = this.bodies.get(index);
    if (b) return b;
    b = { index, kind, root: new Group(), model: null, mixer: null, crawl: null, run: null, strike: null, yaw: 0, bitAt: -1, skitter: 0, chit: 1 + Math.random() * 3, ran: false };
    this.group.add(b.root);
    this.bodies.set(index, b);
    return b;
  }

  /** The model into a body, once its rig has come (and while arachnophobia is off). */
  private dress(b: Body): void {
    const rig = this.rigs.get(b.kind);
    if (!rig || !this.skin || b.model) return;
    const model = this.skin.clone(rig.scene);
    const f = FIX[b.kind];
    const size = AFRICA_MODELS[b.kind]?.size ?? [1, 1, 1];
    const k = WIDTH[b.kind] / Math.max(0.01, size[0]);
    model.rotation.set(f.x, f.y, 0);
    model.scale.setScalar(k);
    model.traverse((o) => {
      o.frustumCulled = false;
      // D16 (8 Dec 2026, the owner's iPhone: 1504 draws a frame with the swarm in view): no shadows from the spiders
      // (each skinned part drew again into the shadow map; low to the ground, their shadow barely showed).
      (o as { castShadow?: boolean }).castShadow = false;
      // The runner's model comes with no texture: dark chitin.
      const mat = (o as { material?: { color?: Color; map?: unknown } }).material;
      if (b.kind === "runner" && mat?.color && !mat.map) mat.color.setRGB(0.09, 0.06, 0.05);
    });
    b.root.add(model);
    b.model = model;
    b.mixer = new AnimationMixer(model);
    const crawl = clipOf(rig, f.crawl);
    const run = clipOf(rig, f.run);
    const strike = clipOf(rig, f.strike);
    b.crawl = crawl ? b.mixer.clipAction(crawl) : null;
    b.run = run && run !== crawl ? b.mixer.clipAction(run) : null;
    b.strike = strike && strike !== crawl && strike !== run ? b.mixer.clipAction(strike) : null;
    b.crawl?.play();
    b.run?.play();
    if (b.run) b.run.setEffectiveWeight(0);
  }

  /** C1: a free mannequin body (made the first time: the owner's mannequin, as other players are in the lobby). */
  private takeMann(): Mann | null {
    let q = this.manns.find((x) => x.index < 0);
    if (q) return q;
    if (this.manns.length >= MANN_POOL) return null;
    const tier = Math.max(0, Math.min(2, this.o.tier - 1)) as Tier;
    const human = new Human({ ...DEFAULT_LOOK }, tier, { seed: 21 + this.manns.length * 1.7, lit: "lambert" });
    human.setGear(KITS[0], 0);
    human.setKit(KIT_DEFAULT, true);
    onOperatorsReady(() => human.upgradeToOp());
    human.castShadows(false);
    human.mesh.visible = false;
    this.group.add(human.mesh);
    q = { human, index: -1, diedAt: -1, yaw: 0, bitAt: -1, x: 0, z: 0, h: 0 };
    this.manns.push(q);
    return q;
  }

  private freeMann(q: Mann): void {
    q.index = -1;
    q.diedAt = -1;
    q.human.revive();
    q.human.mesh.visible = false;
  }

  /** C1, C14: the mannequins: the nearest live ones get a body, running at you, a blow as they reach you. */
  private drawManns(dt: number, m: Match, sm: SpidersModule, camera: Camera): void {
    this.clock += dt;
    const t = m.elapsed;
    const cam = camera.position;
    const [, mid, far] = lodLevels(Math.max(0, Math.min(2, this.o.tier - 1)) as Tier);
    // The fallen: lie, sink, gone.
    for (const q of this.manns) {
      if (q.index < 0 || q.diedAt < 0) continue;
      const age = this.clock - q.diedAt;
      if (age >= MANN_LIE + MANN_SINK) {
        this.freeMann(q);
        continue;
      }
      const sink = Math.max(0, age - MANN_LIE) / MANN_SINK;
      // F22: the knock-back, dying away in about a third of a second.
      if (q.kx !== undefined && q.kz !== undefined && age < 0.35) {
        const k = 1 - age / 0.35;
        q.x += q.kx * k * dt;
        q.z += q.kz * k * dt;
      }
      q.human.mesh.position.set(q.x, q.h - sink * sink * 1.2, q.z);
      q.human.update(dt, 0);
    }
    // The live ones, nearest first.
    const want: { s: (typeof sm.live)[number]; d: number }[] = [];
    for (const s of sm.live) {
      if (s.kind !== "mann") continue;
      spiderAt(s, t, _p);
      const d = Math.hypot(_p.x - cam.x, _p.z - cam.z);
      if (d <= MANN_SEE) want.push({ s, d });
    }
    want.sort((a, b) => a.d - b.d);
    const keep = new Set(want.slice(0, MANN_POOL).map((w) => w.s.index));
    for (const q of this.manns) if (q.index >= 0 && q.diedAt < 0 && !keep.has(q.index)) this.freeMann(q);
    for (const { s, d } of want.slice(0, MANN_POOL)) {
      let q = this.manns.find((x) => x.index === s.index && x.diedAt < 0);
      if (!q) {
        q = this.takeMann() ?? undefined;
        if (!q) continue;
        q.index = s.index;
        q.yaw = 0;
      }
      spiderAt(s, t, _p);
      const c = m.contestants[s.tg];
      let h = m.world.space.floorAt(_p.x, _p.z, (c?.h ?? 0) + 2).h;
      // F3: a leap arcs through the air, legs tucked (the jump pose).
      let air = 0;
      let tilt = 0;
      const flung = s.leap === 2;
      if (s.leap && t >= s.t0 && t < s.t1) {
        const u = (t - s.t0) / Math.max(0.05, s.t1 - s.t0);
        h += 4 * (flung ? SURGE.arc : LEAP.arc) * u * (1 - u);
        air = 1;
        // F4: thrown by a surge: flung back, heels over head.
        if (flung) tilt = -Math.sin(u * Math.PI) * 1.3;
      }
      const stunned = flung && t >= s.t1 && t < s.still;
      const dx = s.x1 - s.x0;
      const dz = s.z1 - s.z0;
      const moving = Math.hypot(dx, dz) > 0.05 && t < s.t1;
      const face = moving && !flung ? Math.atan2(dx, dz) : c ? Math.atan2(c.x - _p.x, c.z - _p.z) : q.yaw;
      let dy = face - q.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      q.yaw += dy * Math.min(1, dt * 10);
      q.x = _p.x;
      q.z = _p.z;
      q.h = h;
      const hm = q.human.mesh;
      hm.visible = true;
      hm.position.set(_p.x, h, _p.z);
      hm.rotation.y = q.yaw;
      hm.rotation.order = "YXZ";
      hm.rotation.x = tilt;
      hm.scale.setScalar(DEFAULT_LOOK.height * MANN_SCALE);
      q.human.setDetail(d < 16 ? mid : far);
      q.human.update(dt, moving && !flung ? Math.min(s.speed, 6) : 0, stunned ? 1 : 0, air);
    }
  }

  update(dt: number, m: Match, camera: Camera): void {
    this.gore.update(dt);
    const sm = this.mod(m);
    this.drawSacs(dt, sm);
    const t = m.elapsed;
    const phobia = this.o.arachnophobia();
    let nb = 0;
    const seen = new Set<number>();
    if (sm) {
      this.drawManns(dt, m, sm, camera);
      for (const s of sm.live) {
        if (s.kind === "mann") continue;
        seen.add(s.index);
        const b = this.body(s.index, s.kind);
        spiderAt(s, t, _p);
        const c = m.contestants[s.tg];
        const h = m.world.space.floorAt(_p.x, _p.z, (c?.h ?? 0) + 1).h;
        // Facing the way it runs (or at its quarry when standing).
        const dx = s.x1 - s.x0;
        const dz = s.z1 - s.z0;
        const moving = Math.hypot(dx, dz) > 0.05 && t < s.t1;
        const want = moving ? Math.atan2(dx, dz) : c ? Math.atan2(c.x - _p.x, c.z - _p.z) : b.yaw;
        let d = want - b.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        b.yaw += d * Math.min(1, dt * 12);
        b.root.position.set(_p.x, h, _p.z);
        b.root.rotation.y = b.yaw;
        if (phobia) {
          b.root.visible = false;
          _q.setFromAxisAngle(_up, b.yaw);
          const sc = WIDTH[s.kind] * 0.55;
          this.beetles.setMatrixAt(nb++, _m.compose(_v.set(_p.x, h + 0.12 * sc, _p.z), _q, _s.setScalar(sc)));
          continue;
        }
        this.dress(b);
        if (!b.model) {
          b.root.visible = false;
          _q.setFromAxisAngle(_up, b.yaw);
          const sc = WIDTH[s.kind] * 0.55;
          this.beetles.setMatrixAt(nb++, _m.compose(_v.set(_p.x, h + 0.12 * sc, _p.z), _q, _s.setScalar(sc)));
          continue;
        }
        b.root.visible = true;
        // Its gait at its pace: crawling slow, running quick; a strike as it bites.
        const fast = moving ? Math.min(1, s.speed / 6) : 0;
        if (b.run) {
          b.run.setEffectiveWeight(fast);
          b.crawl?.setEffectiveWeight(1 - fast);
        }
        const rate = moving ? 0.6 + s.speed * 0.25 : 0.25;
        if (b.crawl) b.crawl.timeScale = rate;
        if (b.run) b.run.timeScale = rate * 0.8;
        if (b.strike && t - b.bitAt < 0.05 && b.bitAt >= 0) {
          b.strike.reset().setLoop(2200, 1).play();
          b.strike.clampWhenFinished = false;
        }
        b.mixer?.update(dt);
        // Close by, a skitter now and then.
        b.skitter -= dt;
        if (moving && b.skitter <= 0) {
          b.skitter = 0.5 + Math.random() * 0.6;
          this.o.sound.spiderSkitter(Math.max(0, 1 - Math.hypot(camera.position.x - _p.x, camera.position.z - _p.z) / 14));
        }
        // B10: its voice: a chitter now and then (more often running), a hiss as it breaks into a run.
        const near = Math.max(0, 1 - Math.hypot(camera.position.x - _p.x, camera.position.z - _p.z) / 18);
        b.chit -= dt;
        if (b.chit <= 0) {
          b.chit = (fast > 0.5 ? 1.2 : 2.6) + Math.random() * 2.5;
          this.o.sound.spiderChitter(near);
        }
        const running = fast > 0.6;
        if (running && !b.ran) this.o.sound.spiderHiss(near);
        b.ran = running;
      }
    }
    // Gone: dropped from the scene.
    for (const [i, b] of this.bodies) {
      if (seen.has(i)) continue;
      this.group.remove(b.root);
      b.mixer?.stopAllAction();
      this.bodies.delete(i);
    }
    this.beetles.count = nb;
    this.beetles.instanceMatrix.needsUpdate = nb > 0;
    // The dust of the dead.
    let np = 0;
    for (let k = this.puff.length - 1; k >= 0; k--) {
      const p = this.puff[k];
      p.age += dt;
      if (p.age >= p.life) {
        this.puff.splice(k, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.92;
      p.vz *= 0.92;
      const u = p.age / p.life;
      this.puffs.setColorAt(np, p.red ? _c.setRGB(0.36, 0.02, 0.02) : _c.setRGB(1, 1, 1));
      this.puffs.setMatrixAt(np++, _m.compose(_v.set(p.x, p.y, p.z), _q.identity(), _s.setScalar(p.size * (p.red ? 0.4 + 1.1 * u : 0.5 + u))));
    }
    this.puffs.count = np;
    this.puffs.instanceMatrix.needsUpdate = np > 0;
    (this.puffs.material as MeshBasicMaterial).opacity = 0.5;
    // F22: the shards: thrown, falling, bouncing once or twice, then shrinking away.
    let ns = 0;
    for (let k = this.shard.length - 1; k >= 0; k--) {
      const p = this.shard[k];
      p.age += dt;
      if (p.age >= p.life) {
        this.shard.splice(k, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floor) {
        p.y = p.floor;
        p.vy = Math.abs(p.vy) * 0.3;
        p.vx *= 0.55;
        p.vz *= 0.55;
        p.spin *= 0.5;
      }
      p.rx += p.spin * dt;
      p.ry += p.spin * 0.7 * dt;
      const u = p.age / p.life;
      const sc = p.size * (u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1);
      _q.setFromEuler(_e.set(p.rx, p.ry, 0));
      this.shards.setColorAt(ns, p.gore ? _c.setRGB(0.3, 0.015, 0.02) : _c.setRGB(1, 1, 1));
      this.shards.setMatrixAt(ns++, _m.compose(_v.set(p.x, p.y, p.z), _q, _s.setScalar(p.gore ? sc * 0.55 : sc)));
    }
    this.shards.count = ns;
    this.shards.instanceMatrix.needsUpdate = ns > 0;
  }

  /** F22: a mannequin bursting: plaster chips thrown mostly along the shot (`dir`), and a puff of dust. */
  private shatter(x: number, h: number, z: number, dir: number): void {
    const gore = this.o.blood?.() ?? false;
    if (gore) {
      // The exit side: a heavy burst thrown on along the shot, a spray back at the shooter, a mist hanging a moment, and
      // the pool spreading under where the body falls.
      _v.set(x, h + 1.15, z);
      _d.set(Math.sin(dir), 0, Math.cos(dir));
      this.gore.burst(_v, _d, this.o.tier <= 1 ? 26 : 46);
      _v.set(x, h + 0.75, z);
      this.gore.burst(_v, _d, this.o.tier <= 1 ? 10 : 18);
      this.gore.pool(POOL_MANN + (this.pools++ % 24), x + Math.sin(dir) * 0.9, z + Math.cos(dir) * 0.9);
      for (let k = 0; k < 10; k++) {
        if (this.puff.length >= PUFFS) this.puff.shift();
        const a = dir + (Math.random() - 0.5) * 1.6;
        const sp = 0.8 + Math.random() * 2.2;
        this.puff.push({ x, y: h + 0.9 + Math.random() * 0.5, z, vx: Math.sin(a) * sp, vy: 0.2 + Math.random() * 0.5, vz: Math.cos(a) * sp, age: 0, life: 0.5 + Math.random() * 0.45, size: 0.35 + Math.random() * 0.25, red: true });
      }
    }
    const n = this.o.tier <= 1 ? 12 : 22;
    for (let k = 0; k < n; k++) {
      if (this.shard.length >= SHARDS) this.shard.shift();
      const a = dir + (Math.random() - 0.5) * 2.4;
      const sp = 2 + Math.random() * 4.5;
      this.shard.push({ x: x + (Math.random() - 0.5) * 0.4, y: h + 0.5 + Math.random() * 1.2, z: z + (Math.random() - 0.5) * 0.4, vx: Math.sin(a) * sp, vy: 2 + Math.random() * 4, vz: Math.cos(a) * sp, rx: Math.random() * 6, ry: Math.random() * 6, spin: 6 + Math.random() * 14, age: 0, life: 1.4 + Math.random() * 1.2, size: 0.11 + Math.random() * 0.14, floor: h + 0.05, gore });
    }
    for (let k = 0; k < (gore ? 0 : 8); k++) {
      const a = (k / 8) * Math.PI * 2;
      if (this.puff.length >= PUFFS) this.puff.shift();
      this.puff.push({ x, y: h + 0.9, z, vx: Math.cos(a) * 1.8, vy: 0.3 + (k % 3) * 0.3, vz: Math.sin(a) * 1.8, age: 0, life: 0.6 + (k % 4) * 0.1, size: 0.7 });
    }
  }
  /**
   * 10 Dec 2026: a round into a mannequin at (x, y, z), fired along (dx, dz): blood out of the wound, most on out the
   * far side, some spat back, and a red mist. Nothing with Blood off.
   */
  bleed(x: number, y: number, z: number, dx: number, dz: number, heavy: boolean): void {
    if (!(this.o.blood?.() ?? false)) return;
    const l = Math.hypot(dx, dz) || 1;
    _v.set(x, y, z);
    _d.set(dx / l, 0, dz / l);
    this.gore.burst(_v, _d, (this.o.tier <= 1 ? 5 : 9) + (heavy ? 8 : 0));
    for (let k = 0; k < (heavy ? 4 : 2); k++) {
      if (this.puff.length >= PUFFS) this.puff.shift();
      const sp = 0.6 + Math.random() * 1.2;
      this.puff.push({ x, y, z, vx: (dx / l) * sp + (Math.random() - 0.5) * 0.6, vy: 0.15 + Math.random() * 0.3, vz: (dz / l) * sp + (Math.random() - 0.5) * 0.6, age: 0, life: 0.35 + Math.random() * 0.25, size: 0.2 + Math.random() * 0.15, red: true });
    }
  }
  private readonly shard: Shard[] = [];
  private readonly shards: InstancedMesh;

  dispose(): void {
    this.dead = true;
    for (const im of this.eggs) im.removeFromParent();
    for (const b of this.bodies.values()) b.mixer?.stopAllAction();
    this.bodies.clear();
    for (const q of this.manns) {
      this.group.remove(q.human.mesh);
      q.human.dispose();
    }
    this.manns.length = 0;
    this.beetles.geometry.dispose();
    (this.beetles.material as MeshLambertMaterial).dispose();
    this.puffs.geometry.dispose();
    this.sacs.geometry.dispose();
    (this.sacs.material as MeshLambertMaterial).dispose();
    this.threads.geometry.dispose();
    (this.threads.material as LineBasicMaterial).dispose();
    (this.puffs.material as MeshBasicMaterial).dispose();
    this.shards.geometry.dispose();
    (this.shards.material as MeshLambertMaterial).dispose();
    this.gore.clear();
  }
}
