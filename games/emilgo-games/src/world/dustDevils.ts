// v10 (row 16, F9 "dust devils", approved): spinning columns of dust that rise off the hot ground of the Sahara and
// the Sahel by day: a few metres wide at the foot, flaring as they climb tens of metres, drifting slowly with the
// wind and dying away after a minute. Harmless; scenery only (each phone its own).
//
// One draw for all of them: a pool of points, each a grain on a spiral (its height up the column, its turn, its
// distance out), moved round the column's axis in the vertex shader; the column's foot, strength and lean are a
// few uniforms a devil. Up to 3 at once, only where the ground is desert, erg or Sahel, 90–260 m from you. Low:
// 260 grains a column; Medium 520; High/Max 800.

import { BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial, Vector3, Vector4 } from "three";
import { biomeAt } from "../maps/open/africa";
import { WIND_U } from "../maps/open/grass";

const MAX = 3;
const TALL = 46;

interface Devil {
  on: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  age: number;
  life: number;
  tall: number;
}

export class DustDevils {
  readonly points: Points;
  private readonly mat: ShaderMaterial;
  private readonly devils: Devil[] = [];
  /** Per devil: foot (x, ground y, z) and strength (0 off … 1). */
  private readonly feet = Array.from({ length: MAX }, () => new Vector4(0, 0, 0, 0));
  /** Per devil: its height, and its lean (where the top drifts, x z). */
  private readonly shape = Array.from({ length: MAX }, () => new Vector3(TALL, 0, 0));
  private wait = 8;
  private seed = 7331;
  private time = 0;

  constructor(
    tier: number,
    private readonly groundAt: (x: number, z: number) => number,
    colour: Color,
    /** The far plane: they stand inside it. */
    private readonly reach: number,
  ) {
    const per = tier <= 0 ? 260 : tier === 1 ? 520 : 800;
    const n = per * MAX;
    const pos = new Float32Array(n * 3);
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // Height up the column (more low down, where it's thick), its own turn, distance out, size.
      const u = this.rnd();
      a.set([Math.floor(i / per), u * u, this.rnd() * Math.PI * 2, this.rnd()], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aG", new BufferAttribute(a, 4));
    this.mat = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFeet: { value: this.feet },
        uShape: { value: this.shape },
        uCol: { value: colour.clone() },
        uScale: { value: 600 },
        uWindDir: WIND_U.uWindDir,
      },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      vertexShader: /* glsl */ `uniform float uTime; uniform vec4 uFeet[${MAX}]; uniform vec3 uShape[${MAX}]; uniform float uScale;
        attribute vec4 aG; varying float vA; varying float vH;
        void main() {
          int d = int(aG.x);
          vec4 f = uFeet[0]; vec3 s = uShape[0];
          if (d == 1) { f = uFeet[1]; s = uShape[1]; } else if (d == 2) { f = uFeet[2]; s = uShape[2]; }
          float h = aG.y;
          // Rising up the column and round it: faster low down; each grain climbs and starts again.
          float climb = fract(h + uTime * 0.045 * (0.6 + aG.w));
          float y = climb * s.x;
          float r = 0.7 + climb * climb * s.x * 0.24 + aG.w * (0.5 + climb * 2.6);
          float turn = aG.z + uTime * (3.2 - climb * 1.8) * (0.8 + aG.w * 0.4);
          // The column wanders (a slow snake) and leans downwind as it climbs.
          vec2 wob = vec2(sin(uTime * 0.7 + climb * 4.0 + float(d)), cos(uTime * 0.53 + climb * 3.0)) * climb * 3.5;
          vec3 p = vec3(f.x + cos(turn) * r + s.y * climb + wob.x, f.y + y, f.z + sin(turn) * r + s.z * climb + wob.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float on = f.w;
          gl_PointSize = (1.3 + climb * 2.6 + aG.w * 1.4) * uScale / max(1.0, -mv.z) * step(0.001, on);
          gl_Position = projectionMatrix * mv;
          // Thick at the foot, thinning to nothing at the top; brighter outside (lit), darker in.
          vA = on * (1.0 - smoothstep(0.5, 1.0, climb)) * smoothstep(0.0, 0.03, climb) * (0.3 + 0.25 * (1.0 - aG.w)) * (1.0 - 0.5 * climb);
          vH = climb;
        }`,
      fragmentShader: /* glsl */ `uniform vec3 uCol; varying float vA; varying float vH;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float r = dot(q, q);
          if (r > 0.25) discard;
          gl_FragColor = vec4(uCol * (0.85 + 0.25 * vH), vA * smoothstep(0.25, 0.02, r));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.name = "dust-devils";
    this.points.renderOrder = 2;
    for (let i = 0; i < MAX; i++) this.devils.push({ on: false, x: 0, z: 0, vx: 0, vz: 0, age: 0, life: 1, tall: TALL });
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** A new devil round the camera, on dry ground, if there's some there. */
  private spawn(d: Devil, cam: Vector3): void {
    for (let tries = 0; tries < 8; tries++) {
      const a = this.rnd() * Math.PI * 2;
      const r = Math.min(90 + this.rnd() * 170, this.reach * 0.8);
      const x = cam.x + Math.cos(a) * r;
      const z = cam.z + Math.sin(a) * r;
      const y = this.groundAt(x, z);
      const b = biomeAt(x, z, y);
      if (b !== "desert" && b !== "erg" && b !== "sahel") continue;
      const wa = this.rnd() * Math.PI * 2;
      const sp = 1.2 + this.rnd() * 1.8;
      Object.assign(d, { on: true, x, z, vx: Math.cos(wa) * sp, vz: Math.sin(wa) * sp, age: 0, life: 45 + this.rnd() * 30, tall: 30 + this.rnd() * 30 });
      return;
    }
  }

  update(dt: number, cam: Vector3): void {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uScale.value = window.innerHeight * Math.min(2, window.devicePixelRatio || 1) * 0.72;
    this.wait -= dt;
    const w = WIND_U.uWindDir.value;
    let live = 0;
    for (let i = 0; i < MAX; i++) {
      const d = this.devils[i];
      if (d.on) {
        d.age += dt;
        // Drifting: its own way, pushed downwind.
        d.x += (d.vx + w.x * 1.2) * dt;
        d.z += (d.vz + w.y * 1.2) * dt;
        if (d.age >= d.life || Math.hypot(d.x - cam.x, d.z - cam.z) > this.reach) d.on = false;
      }
      if (!d.on && this.wait <= 0) {
        this.wait = 15 + this.rnd() * 30;
        this.spawn(d, cam);
      }
      if (d.on) live++;
      // Its strength: growing over 6 s, dying over the last 8.
      const k = d.on ? Math.min(1, d.age / 6) * Math.min(1, (d.life - d.age) / 8) : 0;
      this.feet[i].set(d.x, d.on ? this.groundAt(d.x, d.z) - 0.3 : 0, d.z, k);
      this.shape[i].set(d.tall, w.x * d.tall * 0.25, w.y * d.tall * 0.25);
    }
    this.points.visible = live > 0;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
