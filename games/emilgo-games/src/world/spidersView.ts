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
import { africaMesh, africaRig, type AfricaRig } from "../assets/africa";
import { warmUp } from "../graphics/warm";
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
  /** B10: its next chitter (s), and whether it was running at you last frame (a hiss as it starts). */
  chit: number;
  ran: boolean;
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
    this.drawSacs(dt, sm);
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
      this.puffs.setMatrixAt(np++, _m.compose(_v.set(p.x, p.y, p.z), _q.identity(), _s.setScalar(p.size * (0.5 + u))));
    }
    this.puffs.count = np;
    this.puffs.instanceMatrix.needsUpdate = np > 0;
    (this.puffs.material as MeshBasicMaterial).opacity = 0.5;
  }

  dispose(): void {
    this.dead = true;
    for (const im of this.eggs) im.removeFromParent();
    for (const b of this.bodies.values()) b.mixer?.stopAllAction();
    this.bodies.clear();
    this.beetles.geometry.dispose();
    (this.beetles.material as MeshLambertMaterial).dispose();
    this.puffs.geometry.dispose();
    this.sacs.geometry.dispose();
    (this.sacs.material as MeshLambertMaterial).dispose();
    this.threads.geometry.dispose();
    (this.threads.material as LineBasicMaterial).dispose();
    (this.puffs.material as MeshBasicMaterial).dispose();
  }
}
