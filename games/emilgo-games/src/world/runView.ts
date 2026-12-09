// 8 Dec 2026 (C14): the terminal run (game/modules/run.ts) as you see it.
//
//   the terminal   the downloaded upload terminal on its plinth, a green ring round it (reach it: the win) and a
//                  beam of light up into the sky, seen from anywhere on the way
//   the arrow      the owner's "glyph arrow directing the player where to go": three glowing chevrons on the ground
//                  ahead of you, pointing at the terminal, flowing towards it (brighter the nearer you are)
//   the orbs       the rounds, glowing in their colour, bobbing, a light column over each
//   the rounds     a chip over the gun buttons: the rounds' name and their seconds; your tracers in their colour
//                  (Fan Fire's five, Storm Chain's leaps, Blaze's bursts)
//   the heat       the last stretch: red at the screen's edges, beating faster the nearer you are
//   the end        your time, your stars and your best (this phone's), on the win

import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  OctahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  RingGeometry,
  Shape,
  ShapeGeometry,
  type PerspectiveCamera,
  type Vector3,
} from "three";
import "../ui/run.css";
import { africaMesh } from "../assets/africa";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import { ROUNDS, RUN, type RunModule } from "../game/modules/run";
import { spiderAt, type SpidersModule } from "../game/modules/spiders";
import type { ItemPin, MapMark } from "../ui/hud";
import { el } from "../ui/dom";
import { t } from "../ui/i18n";
import type { Juice } from "../ui/juice";
import type { Sound } from "../audio/sound";

export interface RunViewOpts {
  me: number;
  tier: number;
  layer: HTMLElement;
  juice: Juice;
  sound: Sound;
  haptic: (k: "tap" | "select" | "heavy") => void;
}

const BEST_KEY = "lootline.run.best";
const TRACERS = 48;
const BURSTS = 10;

interface Tracer {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  color: Color;
  age: number;
  life: number;
}

function chevron(): ShapeGeometry {
  const s = new Shape();
  s.moveTo(0, 0.55);
  s.lineTo(0.62, -0.1);
  s.lineTo(0.62, -0.42);
  s.lineTo(0, 0.2);
  s.lineTo(-0.62, -0.42);
  s.lineTo(-0.62, -0.1);
  s.closePath();
  // Flat on the ground, its tip towards −z (turned to the terminal each frame).
  return new ShapeGeometry(s).rotateX(-Math.PI / 2);
}

export function bestRun(): number {
  try {
    const v = Number(localStorage.getItem(BEST_KEY));
    return isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export class RunView {
  readonly group = new Group();
  private readonly terminal = new Group();
  private readonly beam: Mesh;
  private readonly ring: Mesh;
  private readonly arrows: Mesh[] = [];
  private readonly orbs = new Map<number, Group>();
  private readonly tracers: Tracer[] = [];
  private readonly lines: LineSegments;
  private readonly bursts: { mesh: Mesh; age: number }[] = [];
  private readonly chip = el("div", "run-rounds");
  private readonly chipName = el("b");
  private readonly chipBar = el("i");
  private readonly heatEdge = el("div", "run-heat");
  private placed = false;
  private time = 0;
  private gone = false;
  private hotSaid = false;
  private beat = 0;
  private readonly orbGeo = new OctahedronGeometry(0.34, 0).scale(1, 1.5, 1);
  /** F12: where the arrows stand (still, on the ground), and which way they point. */
  private arrowAt = { x: 0, z: 0, yaw: 0, set: false };

  constructor(private readonly o: RunViewOpts) {
    // The plinth (the model stands on it once it's come).
    const plinth = new Mesh(new BoxGeometry(2.6, 0.16, 1.6), new MeshLambertMaterial({ color: 0x8a8780 }));
    plinth.position.y = 0.08;
    this.terminal.add(plinth);
    void africaMesh("terminal", o.tier >= 2 ? 2 : o.tier === 1 ? 1 : 0, o.tier >= 1).then((m) => {
      if (!m || this.gone) return;
      for (const pt of m.parts) {
        const mesh = new Mesh(pt.geometry, pt.material);
        // (The model's geometry and material are the loader's, shared: never disposed here.)
        mesh.userData.shared = true;
        mesh.scale.setScalar(1.35);
        mesh.position.y = 0.16;
        mesh.castShadow = o.tier > 0;
        this.terminal.add(mesh);
      }
    });
    this.ring = new Mesh(
      new RingGeometry(RUN.reach - 0.3, RUN.reach, 96, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x5dffa0, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
    );
    this.ring.position.y = 0.08;
    const disc = new Mesh(
      new CircleGeometry(RUN.reach, 64).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x5dffa0, transparent: true, opacity: 0.12, blending: AdditiveBlending, depthWrite: false }),
    );
    disc.position.y = 0.06;
    // The beam: seen from anywhere on the way.
    this.beam = new Mesh(
      new CylinderGeometry(0.9, 1.6, 160, 16, 1, true).translate(0, 80, 0),
      new MeshBasicMaterial({ color: 0x7dffb4, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false }),
    );
    this.terminal.add(this.ring, disc, this.beam);
    this.group.add(this.terminal);
    // The arrow: three chevrons.
    const cg = chevron();
    for (let k = 0; k < 3; k++) {
      const a = new Mesh(cg, new MeshBasicMaterial({ color: 0x7dffb4, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
      a.renderOrder = 3;
      this.arrows.push(a);
      this.group.add(a);
    }
    // Tracers in the rounds' colours.
    const lg = new BufferGeometry();
    lg.setAttribute("position", new BufferAttribute(new Float32Array(TRACERS * 2 * 3), 3));
    lg.setAttribute("color", new BufferAttribute(new Float32Array(TRACERS * 2 * 3), 3));
    this.lines = new LineSegments(lg, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    for (let k = 0; k < BURSTS; k++) {
      const mesh = new Mesh(new IcosahedronGeometry(1, 1), new MeshBasicMaterial({ color: 0xff6a30, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
      mesh.visible = false;
      this.group.add(mesh);
      this.bursts.push({ mesh, age: 9 });
    }
    // The HUD bits.
    this.chip.append(this.chipName, el("span", "run-bar"));
    (this.chip.lastChild as HTMLElement).append(this.chipBar);
    this.chip.hidden = true;
    o.layer.append(this.chip, this.heatEdge);
  }

  private rm(m: Match): RunModule | null {
    return m.module<RunModule>("run");
  }

  /** The objective line (top centre). */
  objectiveLine(m: Match): string {
    const rm = this.rm(m);
    const me = m.contestants[this.o.me];
    if (!rm || !me) return "";
    const left = Math.round(rm.left(me));
    const gates = rm.gates.length;
    return `${t("Upload terminal")} · ${left} m · ${t("checkpoint")} ${rm.check[me.index] + 1}/${gates - 1}`;
  }

  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const rm = this.rm(m);
    const me = m.contestants[this.o.me];
    if (!rm || !me) return;
    for (const e of list) {
      if (e.type === "run" && e.id === me.id) {
        if (e.k === "gate" && e.v > 0) {
          this.o.juice.award("gate", `${e.v} ${t("coming")}`);
          this.o.sound.voice.say("run_gate");
          this.o.sound.cine(rm.gates[e.n]?.at >= 1 ? "final-circle" : "braam");
          this.o.haptic("heavy");
        } else if (e.k === "orb") {
          const r = ROUNDS[e.v];
          if (r) this.o.juice.award("rounds", t(r.name));
          this.o.sound.cine("reveal");
          this.o.haptic("select");
        } else if (e.k === "check") {
          this.o.juice.award("checkpoint", `${e.n + 1}/${rm.gates.length - 1}`);
          this.o.sound.voice.say("run_check");
          this.o.sound.cine("ui-whoosh");
        } else if (e.k === "done") {
          const best = bestRun();
          const time = e.v;
          const stars = 1 + (time <= RUN.par[1] ? 1 : 0) + (time <= RUN.par[0] && e.n === 0 ? 1 : 0);
          if (!best || time < best) {
            try {
              localStorage.setItem(BEST_KEY, String(time));
            } catch {
              /* private mode: no best kept */
            }
          }
          const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
          this.o.juice.award("terminal", `${fmt(time)} · ${"★".repeat(stars)}${"☆".repeat(3 - stars)}${!best || time < best ? ` · ${t("new best")}` : ` · ${t("best")} ${fmt(best)}`}`);
          this.o.sound.cine("triumph");
          this.o.sound.voice.say("run_done", true);
        }
      } else if (e.type === "fire" && e.id === me.id && e.mod) {
        this.shot(m, e.mod, e.x, e.y, e.z, me.x, me.h + me.y + 1.45, me.z);
      }
    }
    void cam;
  }

  /** Your shot with rounds on: the tracer in their colour, and what they do past the hit. */
  private shot(m: Match, mod: number, x: number, y: number, z: number, ax: number, ay: number, az: number): void {
    const r = ROUNDS[mod - 1];
    if (!r) return;
    const col = new Color(r.color);
    this.trace(ax, ay, az, x, y, z, col, 0.09);
    if (mod === 2) {
      // Fan Fire: the other four, fanned flat.
      const dx = x - ax;
      const dz = z - az;
      for (const f of [-0.16, -0.08, 0.08, 0.16]) {
        const c = Math.cos(f);
        const s = Math.sin(f);
        this.trace(ax, ay, az, ax + dx * c - dz * s, y, az + dx * s + dz * c, col, 0.09);
      }
    } else if (mod === 4) this.burst(x, y, z, col);
    else if (mod === 5) {
      // Storm Chain: zig-zag leaps to the two nearest mannequins.
      const sm = m.module<SpidersModule>("spiders");
      if (!sm) return;
      const p = { x: 0, z: 0 };
      const near: { x: number; z: number; d: number }[] = [];
      for (const s of sm.live) {
        spiderAt(s, m.elapsed, p);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > 0.8 && d <= 9) near.push({ x: p.x, z: p.z, d });
      }
      near.sort((a, b) => a.d - b.d);
      for (const n of near.slice(0, 2)) {
        let px = x;
        let py = y;
        let pz = z;
        for (let k = 1; k <= 4; k++) {
          const u = k / 4;
          const qx = x + (n.x - x) * u + (k < 4 ? (Math.random() - 0.5) * 0.7 : 0);
          const qy = y + (1.1 + m.world.space.floorAt(n.x, n.z, y).h - y) * u + (k < 4 ? (Math.random() - 0.5) * 0.5 : 0);
          const qz = z + (n.z - z) * u + (k < 4 ? (Math.random() - 0.5) * 0.7 : 0);
          this.trace(px, py, pz, qx, qy, qz, col, 0.16);
          [px, py, pz] = [qx, qy, qz];
        }
      }
    }
  }

  private trace(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: Color, life: number): void {
    if (this.tracers.length >= TRACERS) this.tracers.shift();
    this.tracers.push({ ax, ay, az, bx, by, bz, color, age: 0, life });
  }

  private burst(x: number, y: number, z: number, col: Color): void {
    const b = this.bursts.find((q) => q.age >= 0.35) ?? this.bursts[0];
    b.age = 0;
    b.mesh.position.set(x, y, z);
    (b.mesh.material as MeshBasicMaterial).color.copy(col);
    b.mesh.visible = true;
  }

  private orb(kind: number): Group {
    const g = new Group();
    const col = ROUNDS[kind]?.color ?? 0xffffff;
    // F15 (9 Dec 2026, the owner: "like the rest of the items (spinning and floating on air without any glow around
    // them)"): a solid lit crystal in its colour, no halo, no light column.
    const core = new Mesh(this.orbGeo, new MeshLambertMaterial({ color: col, flatShading: true }));
    g.add(core);
    this.group.add(g);
    return g;
  }

  /** Every frame. Returns the compass's pin (the terminal). */
  update(dt: number, m: Match, camera: PerspectiveCamera, marks: MapMark[]): { pin: ItemPin | null } {
    this.time += dt;
    const rm = this.rm(m);
    const me = m.contestants[this.o.me];
    if (!rm || !me) return { pin: null };
    const T = rm.terminal;
    if (!this.placed) {
      this.placed = true;
      this.terminal.position.set(T.x, T.h, T.z);
      this.terminal.rotation.y = Math.atan2(rm.start.x - T.x, rm.start.z - T.z);
    }
    marks.push({ x: T.x, z: T.z, kind: "goal", r: RUN.reach });
    // The ring and the beam breathe.
    (this.ring.material as MeshBasicMaterial).opacity = 0.55 + 0.35 * Math.sin(this.time * 3);
    (this.beam.material as MeshBasicMaterial).opacity = 0.16 + 0.08 * Math.sin(this.time * 1.7);
    // The arrow: ahead of you on the ground, pointing at the terminal, flowing towards it.
    const left = rm.left(me);
    const yaw = Math.atan2(T.x - me.x, T.z - me.z);
    const show = me.status === "alive" && m.phase === "play" && left > RUN.reach + 2;
    // F12 (9 Dec 2026, the owner: "keep the arrows directing the player to stay in one place and not move with the
    // player"): they stand still on the ground ahead; walked past (or left far behind), they're laid again ahead.
    const A = this.arrowAt;
    {
      const ax = A.x - me.x;
      const az = A.z - me.z;
      const ad = Math.hypot(ax, az);
      const ahead = ax * Math.sin(yaw) + az * Math.cos(yaw);
      if (!A.set || ad > 30 || ahead < 1.5) {
        A.set = true;
        A.yaw = yaw;
        const d = Math.min(12, Math.max(4, left - RUN.reach - 2));
        A.x = me.x + Math.sin(yaw) * d;
        A.z = me.z + Math.cos(yaw) * d;
      }
    }
    for (let k = 0; k < 3; k++) {
      const a = this.arrows[k];
      const d = (k - 1) * 1.7;
      const x = A.x + Math.sin(A.yaw) * d;
      const z = A.z + Math.cos(A.yaw) * d;
      a.position.set(x, m.world.space.floorAt(x, z, me.h + 1.5).h + 0.12, z);
      a.rotation.y = A.yaw + Math.PI;
      a.visible = show;
      // A pulse runs along them towards the terminal (the arrows themselves stay put).
      const u = (this.time * 1.2 - k / 3 + 3) % 1;
      (a.material as MeshBasicMaterial).opacity = show ? (0.35 + 0.65 * Math.max(0, Math.sin(u * Math.PI))) * (0.6 + 0.3 * rm.heat(me)) : 0;
    }
    // The orbs.
    for (const ob of rm.orbs) {
      let g = this.orbs.get(ob.index);
      if (ob.taken) {
        if (g) {
          this.group.remove(g);
          this.orbs.delete(ob.index);
        }
        continue;
      }
      const d = Math.hypot(ob.x - camera.position.x, ob.z - camera.position.z);
      if (!g) {
        if (d > 160) continue;
        g = this.orb(ob.kind);
        this.orbs.set(ob.index, g);
      }
      g.visible = d <= 160;
      g.position.set(ob.x, ob.h + 1 + Math.sin(this.time * 2.2 + ob.index) * 0.15, ob.z);
      g.rotation.y = this.time * 1.3;
      marks.push({ x: ob.x, z: ob.z, kind: "loot" });
    }
    // The rounds' chip.
    const left2 = m.effect(me, "rounds");
    const rk = left2 > 0 ? Math.round(m.effectValue(me, "rounds")) - 1 : -1;
    const r = ROUNDS[rk];
    this.chip.hidden = !r;
    if (r) {
      this.chipName.textContent = `${t(r.name)} · ${Math.ceil(left2)}s`;
      this.chip.style.setProperty("--rc", `#${r.color.toString(16).padStart(6, "0")}`);
      this.chipBar.style.width = `${Math.min(100, (left2 / RUN.roundsFor) * 100)}%`;
    }
    // The heat: the last stretch.
    const heat = me.status === "alive" && m.phase === "play" ? rm.heat(me) : 0;
    const hot = Math.max(0, (heat - 0.5) * 2);
    if (hot > 0 && !this.hotSaid) {
      this.hotSaid = true;
      this.o.juice.award("heat", t("The terminal is near"));
      this.o.sound.voice.say("run_heat");
      this.o.sound.cine("riser");
    }
    this.beat += dt * (1.2 + hot * 2.2);
    const pulse = 0.5 + 0.5 * Math.sin(this.beat * Math.PI * 2);
    this.heatEdge.style.opacity = hot > 0 ? String((0.25 + 0.45 * pulse) * hot) : "0";
    // Tracers and bursts.
    const pos = this.lines.geometry.attributes.position as BufferAttribute;
    const cols = this.lines.geometry.attributes.color as BufferAttribute;
    let n = 0;
    for (let k = this.tracers.length - 1; k >= 0; k--) {
      const tr = this.tracers[k];
      tr.age += dt;
      if (tr.age >= tr.life) {
        this.tracers.splice(k, 1);
        continue;
      }
      const f = 1 - tr.age / tr.life;
      pos.setXYZ(n * 2, tr.ax, tr.ay, tr.az);
      pos.setXYZ(n * 2 + 1, tr.bx, tr.by, tr.bz);
      cols.setXYZ(n * 2, tr.color.r * f * 0.4, tr.color.g * f * 0.4, tr.color.b * f * 0.4);
      cols.setXYZ(n * 2 + 1, tr.color.r * f, tr.color.g * f, tr.color.b * f);
      n++;
    }
    this.lines.geometry.setDrawRange(0, n * 2);
    pos.needsUpdate = cols.needsUpdate = n > 0;
    for (const b of this.bursts) {
      if (!b.mesh.visible) continue;
      b.age += dt;
      const u = b.age / 0.35;
      if (u >= 1) {
        b.mesh.visible = false;
        continue;
      }
      b.mesh.scale.setScalar(0.4 + u * 3);
      (b.mesh.material as MeshBasicMaterial).opacity = 0.7 * (1 - u);
    }
    return { pin: show ? { x: T.x, z: T.z, kind: "goal" } : null };
  }

  dispose(): void {
    this.gone = true;
    this.chip.remove();
    this.heatEdge.remove();
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.userData.shared) return;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as { dispose?: () => void } | undefined;
      mat?.dispose?.();
    });
  }
}
