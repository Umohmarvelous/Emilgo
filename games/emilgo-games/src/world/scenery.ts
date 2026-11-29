// The big world's moving scenery (v4 Phase 8): the wind turbines' rotors turning (one instanced draw for every rotor
// in sight), and the places' sound emitters (audio/world.ts) taken from the layout.
//
// v9 (row 17, the owner: "living props (smoke, flags, turbines, debris)", and the pictures' snow-capped ranges):
//   - the mountains round the world (mountains.ts), hazed in the day's air;
//   - smoke: black columns off the refinery's flare stacks and the plane wreck, thin smoke off some burnt-out cars,
//     pale wisps off cooking fires in the villages: billboards whose rise, spread and fade the GPU works out from the
//     clock (one draw for every plume; nothing per frame on the CPU but the clock);
//   - flags on poles by every place's heart and round the city, rippling in the shared wind;
//   - litter blowing over the ground round you (paper, plastic, dry leaves), tumbling with the gusts.
// Everything stands on the ground where it is (the hills).

import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  type Camera,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";

import type { Emitter } from "../audio/world";
import { WIND_DIR, WIND_GLSL } from "../maps/open/grass";
import type { OpenLayout } from "../maps/open/naija";
import { merge, part } from "./geo";
import { mountainRing } from "./mountains";
import { canvasTexture, glow } from "./tex";

const HUB_Y = 46.8;
const _m = new Matrix4();
const _q = new Quaternion();
const _r = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _z = new Vector3(0, 0, 1);
const _y = new Vector3(0, 1, 0);
const _e = new Euler();

/** A rotor: the hub and three blades, turning about its own +z. */
function rotorGeometry() {
  const parts = [part(new CylinderGeometry(0.9, 1.1, 1.6, 8), "#e0e0da", { r: [Math.PI / 2, 0, 0] })];
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3;
    parts.push(part(new BoxGeometry(1.4, 21, 0.25), "#ececea", { p: [Math.sin(a) * 11, Math.cos(a) * 11, 0.4], r: [0, 0, -a] }));
  }
  return merge(parts);
}

/** A plume's kind: puffs, seconds a puff lives, rise (m/s), size at birth and at death (m), darkness. */
const PLUMES = {
  black: { n: 30, life: 11, rise: 3.4, s0: 3, s1: 16, c: [0.05, 0.045, 0.045], a: 0.9 },
  wreck: { n: 16, life: 8, rise: 1.7, s0: 1.2, s1: 6.5, c: [0.1, 0.09, 0.085], a: 0.75 },
  cook: { n: 12, life: 7, rise: 1.2, s0: 0.6, s1: 4, c: [0.75, 0.75, 0.73], a: 0.55 },
} as const;
type PlumeKind = keyof typeof PLUMES;

/** The Nigerian flag (green, white, green) and three place banners, on one strip of four. */
function flagTexture(): CanvasTexture {
  const t = canvasTexture("flags-v9", 256, (g, s) => {
    const w = s / 4;
    const paint = (k: number, cols: string[]) => cols.forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect(k * w + (i * w) / cols.length, 0, w / cols.length + 1, s);
    });
    paint(0, ["#008751", "#ffffff", "#008751"]);
    paint(1, ["#c8102e"]);
    paint(2, ["#f2b705"]);
    paint(3, ["#1d4e89"]);
    // A worn edge: the fly end frayed darker.
    for (let k = 0; k < 4; k++) {
      const gr = g.createLinearGradient(k * w + w * 0.75, 0, (k + 1) * w, 0);
      gr.addColorStop(0, "rgba(0,0,0,0)");
      gr.addColorStop(1, "rgba(0,0,0,0.22)");
      g.fillStyle = gr;
      g.fillRect(k * w, 0, w, s);
    }
  }, false);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Paper, plastic and leaves: four little pictures in a strip. */
function litterTexture(): CanvasTexture {
  return canvasTexture("litter-v9", 128, (g, s) => {
    const w = s / 4;
    g.clearRect(0, 0, s, s);
    // Paper: a crumpled off-white sheet.
    g.fillStyle = "#e9e4d6";
    g.beginPath();
    g.moveTo(4, 30); g.lineTo(26, 8); g.lineTo(29, 40); g.lineTo(10, 58);
    g.fill();
    // A black plastic bag.
    g.fillStyle = "#1c1c20";
    g.beginPath();
    g.ellipse(w * 1.5, 34, 12, 16, 0.3, 0, Math.PI * 2);
    g.fill();
    // Two dry leaves.
    for (const [k, c] of [[2, "#8a6a32"], [3, "#a0522d"]] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.ellipse(w * (k + 0.5), 32, 7, 14, 0.6, 0, Math.PI * 2);
      g.fill();
    }
  }, false);
}

interface Litter {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  spin: number;
  a: number;
  kind: number;
  size: number;
}

export class Scenery {
  readonly group = new Group();
  private readonly rotors: InstancedMesh | null;
  private readonly turbines: { x: number; y: number; z: number; rot: number; phase: number }[];
  private time = 0;
  private readonly smoke: InstancedMesh | null;
  private readonly smokeMat: ShaderMaterial | null;
  private readonly flags: InstancedMesh | null;
  private readonly flagTime = { value: 0 };
  private readonly litter: InstancedMesh;
  private readonly bits: Litter[] = [];
  private readonly mountains: ReturnType<typeof mountainRing> | null;
  private readonly ground: (x: number, z: number) => number;

  constructor(layout: OpenLayout, tier = 1) {
    const T = layout.terrain;
    this.ground = T ? (x, z) => T.at(x, z) : () => 0;
    this.turbines = layout.placements.filter((p) => p.prefab === "turbine").map((p, i) => ({ x: p.x, y: p.y ?? 0, z: p.z, rot: p.rot, phase: i * 1.7 }));
    this.rotors = this.turbines.length ? new InstancedMesh(rotorGeometry(), new MeshLambertMaterial({ vertexColors: true }), this.turbines.length) : null;
    if (this.rotors) {
      this.rotors.frustumCulled = false;
      this.group.add(this.rotors);
    }

    // ── The mountains (the big world only: a world with hills has ranges round it) ──
    this.mountains = T ? mountainRing(layout.half, tier === 0) : null;
    if (this.mountains) this.group.add(this.mountains.mesh);

    // ── Smoke ──
    const plumes: { x: number; y: number; z: number; kind: PlumeKind }[] = [];
    let k = 0;
    for (const p of layout.placements) {
      const y = p.y ?? 0;
      if (p.prefab === "flarestack") plumes.push({ x: p.x, y: y + 37.5, z: p.z, kind: "black" });
      else if (p.prefab === "planewreck") plumes.push({ x: p.x, y: y + 2, z: p.z, kind: "black" });
      else if (p.prefab === "wreck" && k++ % 3 === 0) plumes.push({ x: p.x, y: y + 1, z: p.z, kind: "wreck" });
      else if ((p.prefab === "hut" || p.prefab === "mudhouse" || p.prefab === "cabin" || p.prefab === "stilt") && (p.v % 4 === 0)) {
        // A cooking fire beside the door.
        plumes.push({ x: p.x + Math.sin(p.rot) * 3.4, y: y + 0.4, z: p.z + Math.cos(p.rot) * 3.4, kind: "cook" });
      }
    }
    const keep = plumes.slice(0, tier === 0 ? 14 : 40);
    const total = keep.reduce((n, pl) => n + PLUMES[pl.kind].n, 0);
    if (total) {
      const geo = new PlaneGeometry(1, 1);
      const org = new Float32Array(total * 3);
      const prm = new Float32Array(total * 4);
      const tint = new Float32Array(total * 3);
      const ga = new Float32Array(total * 2);
      let i = 0;
      for (const pl of keep) {
        const P = PLUMES[pl.kind];
        for (let j = 0; j < P.n; j++, i++) {
          org.set([pl.x, pl.y, pl.z], i * 3);
          // phase, life, rise, size at birth
          prm.set([j / P.n + (pl.x * 0.013) % 1, P.life * (0.85 + ((j * 37) % 10) * 0.03), P.rise, P.s0], i * 4);
          tint.set(P.c, i * 3);
          ga.set([P.s1 - P.s0, P.a], i * 2);
        }
      }
      // An instanced quad whose instance matrix is unused: everything comes from the attributes.
      const ig = new BufferGeometry();
      ig.setAttribute("position", geo.attributes.position);
      ig.setAttribute("uv", geo.attributes.uv);
      ig.setIndex(geo.index);
      ig.setAttribute("aOrg", new InstancedBufferAttribute(org, 3));
      ig.setAttribute("aPrm", new InstancedBufferAttribute(prm, 4));
      ig.setAttribute("aTint", new InstancedBufferAttribute(tint, 3));
      ig.setAttribute("aGA", new InstancedBufferAttribute(ga, 2));
      this.smokeMat = new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uMap: { value: canvasTexture("smoke-puff", 64, glow, false) }, uFogColor: { value: new Color() }, uFogFar: { value: 220 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `
          attribute vec3 aOrg; attribute vec4 aPrm; attribute vec3 aTint; attribute vec2 aGA;
          uniform float uTime;
          varying vec2 vUv; varying float vA; varying vec3 vC; varying float vD;
          void main() {
            float t = fract(uTime / aPrm.y + aPrm.x);
            float grow = aGA.x;
            float alpha = aGA.y;
            float size = aPrm.w + grow * sqrt(t);
            // Up, and bent away down the wind as it climbs.
            vec2 wind = vec2(${WIND_DIR[0].toFixed(3)}, ${WIND_DIR[1].toFixed(3)}) * (t * t * aPrm.y * aPrm.z * 0.55);
            vec3 c = aOrg + vec3(wind.x + sin(aPrm.x * 40.0 + t * 3.0) * size * 0.15, t * aPrm.y * aPrm.z, wind.y + cos(aPrm.x * 31.0 + t * 2.0) * size * 0.15);
            vec4 mv = viewMatrix * vec4(c, 1.0);
            float a = aPrm.x * 12.0 + t * 0.8;
            vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
            mv.xy += q * size;
            vUv = uv;
            vA = alpha * smoothstep(0.0, 0.08, t) * (1.0 - t) * (1.0 - t);
            vC = aTint.rgb * (1.0 + t * 0.6);
            vD = -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform sampler2D uMap; uniform vec3 uFogColor; uniform float uFogFar;
          varying vec2 vUv; varying float vA; varying vec3 vC; varying float vD;
          void main() {
            float m = texture2D(uMap, vUv).a;
            // Far plumes thin into the day's air (they stand over the haze: seen from a long way off).
            float fog = smoothstep(uFogFar * 0.6, uFogFar * 3.5, vD);
            gl_FragColor = vec4(mix(vC, uFogColor, fog * 0.85), m * vA * (1.0 - fog * 0.7));
            #include <colorspace_fragment>
          }`,
      });
      this.smoke = new InstancedMesh(ig, this.smokeMat, total);
      this.smoke.frustumCulled = false;
      this.smoke.renderOrder = 2;
      this.group.add(this.smoke);
      geo.dispose();
    } else {
      this.smoke = null;
      this.smokeMat = null;
    }

    // ── Flags: three by each place's heart, round the city's squares ──
    const spots: [number, number, number][] = [];
    for (const a of layout.areas) {
      for (let j = 0; j < 3; j++) {
        const ang = (j / 3) * Math.PI * 2 + a.x * 0.01;
        const r = Math.min(26, a.r * 0.18);
        spots.push([a.x + Math.cos(ang) * r, a.z + Math.sin(ang) * r, j]);
      }
    }
    if (spots.length) {
      const flagGeo = new PlaneGeometry(1.8, 1.1, 10, 4);
      flagGeo.translate(0.9, 0, 0);
      const mat = new MeshLambertMaterial({ map: flagTexture(), side: DoubleSide });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.flagTime;
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", `#include <common>\nuniform float uTime;\nattribute float aStrip;\n${WIND_GLSL}`)
          .replace(
            "#include <uv_vertex>",
            "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + aStrip) / 4.0, uv.y);\n#endif",
          )
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            {
              // A ripple running out to the fly end, stronger in the gusts.
              vec2 org = instanceMatrix[3].xz;
              float g = length(windBend(org, uTime)) * 3.0;
              float u = position.x / 1.8;
              transformed.z += sin(position.x * 3.2 - uTime * (6.0 + g * 4.0) + org.x) * 0.16 * u * (0.6 + g);
              transformed.y -= u * u * 0.12 * (1.2 - g);
            }`,
          );
      };
      mat.customProgramCacheKey = () => "flag-v9";
      this.flags = new InstancedMesh(flagGeo, mat, spots.length);
      const strip = new Float32Array(spots.length);
      const poles = new InstancedMesh(new CylinderGeometry(0.05, 0.07, 8, 6), new MeshLambertMaterial({ color: 0xb8bcc0 }), spots.length);
      spots.forEach(([x, z, j], i) => {
        const y = this.ground(x, z);
        // The flags stand out down the wind.
        _q.setFromAxisAngle(_y, Math.atan2(-WIND_DIR[1], WIND_DIR[0]));
        this.flags!.setMatrixAt(i, _m.compose(_p.set(x, y + 7.2, z), _q, _s.set(1, 1, 1)));
        poles.setMatrixAt(i, _m.compose(_p.set(x, y + 4, z), _q.identity(), _s.set(1, 1, 1)));
        strip[i] = j === 0 ? 0 : (i % 3) + 1;
      });
      flagGeo.setAttribute("aStrip", new InstancedBufferAttribute(strip, 1));
      this.flags.frustumCulled = false;
      poles.frustumCulled = false;
      this.group.add(this.flags, poles);
    } else this.flags = null;

    // ── Litter on the wind round you ──
    const n = tier === 0 ? 14 : tier === 1 ? 30 : 48;
    const lg = new PlaneGeometry(1, 1);
    const lmat = new MeshBasicMaterial({ map: litterTexture(), transparent: true, alphaTest: 0.3, side: DoubleSide });
    lmat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aKind;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + aKind) / 4.0, uv.y);\n#endif");
    };
    lmat.customProgramCacheKey = () => "litter-v9";
    this.litter = new InstancedMesh(lg, lmat, n);
    const kinds = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      kinds[i] = i % 4;
      this.bits.push({ x: 0, z: 0, y: -999, vx: 0, vz: 0, spin: 0, a: Math.random() * 6.28, kind: i % 4, size: i % 4 === 1 ? 0.45 : 0.22 + Math.random() * 0.12 });
    }
    lg.setAttribute("aKind", new InstancedBufferAttribute(kinds, 1));
    this.litter.instanceMatrix.setUsage(DynamicDrawUsage);
    this.litter.frustumCulled = false;
    this.group.add(this.litter);
  }

  /** `fog`: the day's air (the mountains and the smoke fade into it); `far`: how far the world is drawn. */
  update(dt: number, cam?: Camera, fog?: Color, far = 220): void {
    this.time += dt;
    this.flagTime.value = this.time;
    if (this.smokeMat) {
      this.smokeMat.uniforms.uTime.value = this.time;
      if (fog) (this.smokeMat.uniforms.uFogColor.value as Color).copy(fog);
      this.smokeMat.uniforms.uFogFar.value = far;
    }
    if (this.mountains && fog) this.mountains.haze.copy(fog);
    if (this.rotors) {
      this.turbines.forEach((t, i) => {
        // In front of the nacelle (its +z faces into the wind), a turn about every 3.3 s.
        _q.setFromAxisAngle(_y, t.rot);
        _r.setFromAxisAngle(_z, this.time * 1.9 + t.phase);
        _p.set(0, HUB_Y, 2.6).applyQuaternion(_q);
        _p.x += t.x;
        _p.y += t.y;
        _p.z += t.z;
        _m.compose(_p, _q.multiply(_r), _s.set(1, 1, 1));
        this.rotors!.setMatrixAt(i, _m);
      });
      this.rotors.instanceMatrix.needsUpdate = true;
    }
    if (cam) this.blow(dt, cam);
  }

  /** The litter: blown along the wind (faster in the gusts), tumbling, hopping; one that's left behind comes back upwind. */
  private blow(dt: number, cam: Camera): void {
    const cx = cam.position.x;
    const cz = cam.position.z;
    const gust = 0.5 + 0.5 * Math.sin(this.time * 0.9) * Math.sin(this.time * 0.37 + 1.3);
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i];
      const dx = b.x - cx;
      const dz = b.z - cz;
      if (b.y < -100 || dx * dx + dz * dz > 34 * 34) {
        // Back in upwind of you, somewhere ahead of the wind.
        const a = Math.random() * Math.PI * 2;
        const r = 8 + Math.random() * 24;
        b.x = cx + Math.cos(a) * r - WIND_DIR[0] * 12;
        b.z = cz + Math.sin(a) * r - WIND_DIR[1] * 12;
        b.y = this.ground(b.x, b.z) + 0.05;
        b.vx = b.vz = 0;
      }
      const push = (b.kind === 1 ? 2.6 : 1.6) * (0.35 + gust * 1.4);
      b.vx += (WIND_DIR[0] * push - b.vx) * Math.min(1, dt * 1.5);
      b.vz += (WIND_DIR[1] * push - b.vz) * Math.min(1, dt * 1.5);
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      const g = this.ground(b.x, b.z);
      // Skipping along: up off the ground in the gusts, the plastic bag highest.
      const hop = Math.abs(Math.sin(this.time * (2.2 + (i % 5) * 0.4) + i)) * gust * (b.kind === 1 ? 1.4 : 0.35);
      b.y = g + 0.04 + hop;
      b.a += dt * (1.5 + gust * 5) * (i % 2 ? 1 : -1);
      _q.setFromEuler(_e.set(-Math.PI / 2 + Math.sin(b.a) * (0.4 + hop), b.a * 0.7, Math.cos(b.a * 1.3) * (0.3 + hop * 0.5)));
      this.litter.setMatrixAt(i, _m.compose(_p.set(b.x, b.y, b.z), _q, _s.setScalar(b.size)));
    }
    this.litter.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const o of this.group.children) {
      const m = o as InstancedMesh;
      m.geometry?.dispose();
      const mat = m.material as MeshLambertMaterial | MeshBasicMaterial | ShaderMaterial;
      mat?.dispose?.();
    }
  }
}

/** What the places sound like, where (from the layout's placements). */
export function emittersOf(layout: OpenLayout): Emitter[] {
  const out: Emitter[] = [];
  let pine = 0;
  let mangrove = 0;
  let arena = false;
  for (const p of layout.placements) {
    // v9 (row 17): at their height (the hills).
    const y = p.y ?? 0;
    switch (p.prefab) {
      case "turbine":
        out.push({ kind: "turbine", x: p.x, y: y + HUB_Y, z: p.z, range: 170 });
        break;
      case "club":
        out.push({ kind: "club", x: p.x, y: y + 2, z: p.z, range: 95 });
        break;
      case "generator":
        out.push({ kind: "generator", x: p.x, y: y + 0.6, z: p.z, range: 26 });
        break;
      case "flarestack":
        out.push({ kind: "flare", x: p.x, y: y + 35, z: p.z, range: 160 });
        break;
      case "crane":
        out.push({ kind: "water", x: p.x + 40, y: 0, z: p.z, range: 110 }, { kind: "gulls", x: p.x + 20, y: 20, z: p.z, range: 140 });
        break;
      case "pine":
        if (pine++ % 30 === 0) out.push({ kind: "birds", x: p.x, y: y + 8, z: p.z, range: 55 });
        break;
      case "mangrove":
        if (mangrove++ % 22 === 0) out.push({ kind: "frogs", x: p.x, y: y + 0.3, z: p.z, range: 45 });
        break;
      case "stand":
        if (!arena) {
          arena = true;
          out.push({ kind: "crowd", x: p.x - Math.sin(p.rot) * 52, y: y + 4, z: p.z - Math.cos(p.rot) * 52, range: 150 });
        }
        break;
    }
  }
  return out;
}
