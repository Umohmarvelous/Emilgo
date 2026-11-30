// v10 (row 6): the spiders as you see them (game/modules/spiders.ts decides; this draws). Each is the downloaded
// model, animated (its own clone and mixer: a crawl at its pace, quicker when it runs, a strike when it bites), set
// on the ground where its leg puts it at this moment (spiderAt: the same on every phone, nothing sent per frame),
// facing the way it runs. Killed, it bursts into a puff of dust and is gone.
//
// Arachnophobia mode (Settings): a round dark beetle with no legs in its place (one instanced draw), and the same
// whilst a model is still on its way.

import {
  AnimationMixer,
  type AnimationAction,
  type Camera,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import type { Sound } from "../audio/sound";
import { africaRig, type AfricaRig } from "../assets/africa";
import { AFRICA_MODELS } from "../content/africaModels";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import { SPIDERS, spiderAt, type SpiderKind, type SpidersModule } from "../game/modules/spiders";

export interface SpidersViewOpts {
  sound: Sound;
  tier: number;
  me: number;
  /** Settings: beetles instead of spiders. */
  arachnophobia: () => boolean;
}

/**
 * Each model's turn to stand on its legs facing +z (the bake keeps the source's axes), and its clips: crawl, run,
 * strike (names matched in order; the first found wins).
 */
const FIX: Record<SpiderKind, { x: number; y: number; crawl: string[]; run: string[]; strike: string[] }> = {
  spider: { x: 0, y: Math.PI, crawl: ["walking fast", "walking"], run: ["running"], strike: ["turn left"] },
  runner: { x: 0, y: Math.PI, crawl: ["running"], run: ["sprinting", "running"], strike: ["attack_jaw", "attack_L"] },
  brood: { x: 0, y: 0, crawl: ["ArmatureAction"], run: ["ArmatureAction"], strike: ["subjectAction"] },
};

/** The model's width (m) in the world, its body's height off the ground. */
const WIDTH: Record<SpiderKind, number> = { spider: 1.4, runner: 1.1, brood: 2.2 };
const PUFFS = 64;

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
}

const _p = { x: 0, z: 0 };
const _q = new Quaternion();
const _m = new Matrix4();
const _v = new Vector3();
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
  private readonly puff: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number }[] = [];
  private skin: typeof import("three/examples/jsm/utils/SkeletonUtils.js") | null = null;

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
    this.group.add(this.beetles, this.puffs);
  }

  private mod(m: Match): SpidersModule | null {
    return m.module<SpidersModule>("spiders");
  }

  private near(cam: Vector3, x: number, z: number): number {
    return Math.max(0, 1 - Math.hypot(cam.x - x, cam.z - z) / 45);
  }

  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const sm = this.mod(m);
    if (!sm) return;
    for (const e of list) {
      if (e.type === "sp") this.o.sound.spiderOut(this.near(cam, e.x, e.z));
      else if (e.type === "spbite") {
        const s = sm.list[e.s];
        const b = this.bodies.get(e.s);
        if (b) b.bitAt = m.elapsed;
        if (s) {
          spiderAt(s, m.elapsed, _p);
          this.o.sound.spiderBite(this.near(cam, _p.x, _p.z));
        }
      } else if (e.type === "spdie") {
        const s = sm.list[e.s];
        if (!s) continue;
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
    b = { index, kind, root: new Group(), model: null, mixer: null, crawl: null, run: null, strike: null, yaw: 0, bitAt: -1, skitter: 0 };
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
      (o as { castShadow?: boolean }).castShadow = this.o.tier >= 1;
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

  update(dt: number, m: Match, camera: Camera): void {
    const sm = this.mod(m);
    const t = m.elapsed;
    const phobia = this.o.arachnophobia();
    let nb = 0;
    const seen = new Set<number>();
    if (sm) {
      for (const s of sm.live) {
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
      this.puffs.setMatrixAt(np++, _m.compose(_v.set(p.x, p.y, p.z), _q.identity(), _s.setScalar(p.size * (0.5 + u))));
    }
    this.puffs.count = np;
    this.puffs.instanceMatrix.needsUpdate = np > 0;
    (this.puffs.material as MeshBasicMaterial).opacity = 0.5;
  }

  dispose(): void {
    for (const b of this.bodies.values()) b.mixer?.stopAllAction();
    this.bodies.clear();
    this.beetles.geometry.dispose();
    (this.beetles.material as MeshLambertMaterial).dispose();
    this.puffs.geometry.dispose();
    (this.puffs.material as MeshBasicMaterial).dispose();
  }
}
