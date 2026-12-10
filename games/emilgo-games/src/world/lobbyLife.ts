// v9, the living lobby (the owner: "the lobby cannot feel static ... the world stretching out behind them ...
// birds ... a dynamic wind system ... leaves should detach from trees, swirl around in the air, and drift across
// the screen ... grass or foliage that reacts to the wind ... to ground the character in the scene").
//
// In front of the map shot behind you (setBackdrop: a real frame of the game's world), a small 3D set:
//
//   ground   a disc of earth and grass under you, fading out into the picture at its edge
//   grass    the match's own blade patches (maps/open/grass.ts: the same blades, the same wind), round you, thinning
//            and shrinking toward your feet so they never hide you
//   leaves   a handful of leaves on the wind: they come in on the gusts from upwind, tumble and swirl past
//   birds    the match's flocks (maps/birds.ts) crossing the sky far behind
//
// Cost by tier (Low / Medium / High+): tufts 160 / 420 / 720 in one draw; leaves 14 / 26 / 40 in one draw (CPU:
// one matrix each); birds one draw. Nothing allocated per frame.

import {
  CanvasTexture,
  Euler,
  CircleGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";

import { Birds } from "../maps/birds";
import { texAlbedo } from "../assets/library";
import { WIND_DIR, WIND_GLSL, WIND_U } from "../maps/open/grass";
import { BLADE_TOP, bladeClump, type BladeKind } from "./bladeGrass";

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _e = new Vector3();
const _c = new Color();
const _c2 = new Color();
/** The match's blade tints (sRGB tips, driest … greenest: africaGrass.ts TINT). */
const BLADE_TINT: Record<BladeKind, [number, number]> = { lush: [0x6e7438, 0x4f682c], mix: [0x948a4c, 0x747c42], dry: [0x9c8650, 0x877a46] };
const _euler = new Euler();

/** A seeded random (the set is the same every visit). */
function rand(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function groundTexture(): CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.fillStyle = "#7d7a4a";
  g.fillRect(0, 0, S, S);
  const r = rand(11);
  // Earth and dry grass in blotches, then fine speckle.
  for (let i = 0; i < 220; i++) {
    const x = r() * S;
    const y = r() * S;
    const k = r();
    g.fillStyle = k < 0.45 ? `rgba(78,96,44,${0.25 + r() * 0.3})` : k < 0.8 ? `rgba(110,94,62,${0.2 + r() * 0.3})` : `rgba(140,132,86,${0.2 + r() * 0.25})`;
    g.beginPath();
    g.ellipse(x, y, 6 + r() * 22, 4 + r() * 14, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? "rgba(40,44,22,0.35)" : "rgba(170,160,110,0.25)";
    g.fillRect(r() * S, r() * S, 1, 1);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = 1000; // RepeatWrapping
  t.repeat.set(4, 4);
  return t;
}

function leafTexture(): CanvasTexture {
  const S = 64;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  // A leaf: a pointed oval, a darker vein.
  const grad = g.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, "#c98a2e");
  grad.addColorStop(0.5, "#a8692a");
  grad.addColorStop(1, "#7c5a24");
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(S * 0.5, 2);
  g.quadraticCurveTo(S - 4, S * 0.45, S * 0.5, S - 2);
  g.quadraticCurveTo(4, S * 0.45, S * 0.5, 2);
  g.fill();
  g.strokeStyle = "rgba(70,40,12,0.7)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(S * 0.5, 4);
  g.lineTo(S * 0.5, S - 4);
  g.stroke();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

interface Leaf {
  p: Vector3;
  v: Vector3;
  rot: Vector3;
  spin: Vector3;
  size: number;
}

export class LobbyLife {
  readonly group = new Group();
  private readonly time = { value: 0 };
  private readonly grass: InstancedMesh[] = [];
  private readonly leaves: InstancedMesh;
  private readonly leafList: Leaf[] = [];
  private readonly birds: Birds;
  private readonly ground: Mesh;
  private readonly rnd = rand(4242);
  private t = 0;

  constructor(tier: number, pbr: boolean) {
    // The ground: a disc fading into the picture behind.
    const gmat = new MeshLambertMaterial({ map: groundTexture(), transparent: true, depthWrite: false });
    gmat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vDisc;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDisc = position.xz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vDisc;")
        .replace("#include <dithering_fragment>", "#include <dithering_fragment>\ngl_FragColor.a *= 1.0 - smoothstep(4.5, 9.0, length(vDisc));");
    };
    // F23 (9 Dec 2026, the owner: "Change the grass ground of the lobby with the realistic one we currently have in the
    // game"): the match's own ground photo (the Africa world's dry earth), tiled, once it has come; the drawn one until.
    void texAlbedo("dryEarth", tier >= 2 ? 1024 : 512).then((im) => {
      if (!im) return;
      const tx = new Texture(im);
      tx.colorSpace = SRGBColorSpace;
      tx.wrapS = tx.wrapT = RepeatWrapping;
      tx.repeat.set(3, 3);
      tx.anisotropy = 8;
      tx.needsUpdate = true;
      gmat.map?.dispose();
      gmat.map = tx;
      gmat.color.setRGB(0.92, 0.9, 0.86);
      gmat.needsUpdate = true;
    });
    this.ground = new Mesh(new CircleGeometry(9, 48).rotateX(-Math.PI / 2), gmat);
    this.ground.position.y = -0.01;
    this.ground.renderOrder = -1;
    this.group.add(this.ground);

    // The grass (8 Dec 2026, the owner: "change the grasses in the lobby to a more realistic grasses the ones used in
    // the game"): the match's real blade clumps (bladeGrass.ts, as africaGrass.ts strews them), savanna-mixed with
    // some lush ones, swaying in the same wind, round you; a clear lane between you and the camera.
    // F23 (9 Dec 2026): the ground is the match's now; the grass is its scattered tufts, as out on the map, not a lawn.
    // (10 Dec 2026, the owner: "more grasses clustered to the ground where the operator is standing": a thick clump
    // round his feet (CLUMP of them within 2.6 m), the rest scattered out to the edge)
    const n = tier <= 0 ? 110 : tier === 1 ? 200 : 300;
    const clump = Math.round(n * 0.55);
    const r = this.rnd;
    const kinds: [BladeKind, number][] = [["mix", 0.45], ["lush", 0.1], ["dry", 0.45]];
    const places: { k: number; x: number; z: number; s: number; a: number }[] = [];
    while (places.length < n) {
      const a = r() * Math.PI * 2;
      const d = places.length < clump ? 0.55 + Math.pow(r(), 0.8) * 2.1 : 1.6 + Math.pow(r(), 0.6) * 6.5;
      const x = Math.sin(a) * d;
      const z = Math.cos(a) * d - 0.8;
      // (nothing in front of him: a clear lane to the camera, and short clumps round his feet)
      if (z > -0.5 && Math.abs(x) < 1.3 + Math.max(0, z) * 0.35) continue;
      const near = Math.min(1, (d - 0.5) / 2.4) * Math.min(1, Math.hypot(x, z + 0.8) / 2.5);
      const u = r();
      const k = u < kinds[0][1] ? 0 : u < kinds[0][1] + kinds[1][1] ? 1 : 2;
      places.push({ k, x, z, s: (0.9 + r() * 0.6) * (0.45 + 0.55 * near), a: r() * 6.283 });
    }
    kinds.forEach(([kind], ki) => {
      const mine = places.filter((p) => p.k === ki);
      const base = pbr && tier >= 2 ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }) : new MeshLambertMaterial({ vertexColors: true });
      const im = new InstancedMesh(bladeClump(kind, kind.length * 7 + 3), this.sway(base), mine.length);
      mine.forEach((p, i) => {
        _q.setFromAxisAngle(_e.set(0, 1, 0), p.a);
        im.setMatrixAt(i, _m.compose(_p.set(p.x, -0.02, p.z), _q, _s.set(p.s, p.s * (0.85 + r() * 0.35), p.s)));
        // each clump its own shade, from its kind's driest to its greenest (africaGrass.ts TINT)
        const [dry, wet] = BLADE_TINT[kind];
        im.setColorAt(i, _c.setHex(dry).lerp(_c2.setHex(wet), r()).multiplyScalar(0.88 + 0.24 * r()));
      });
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.grass.push(im);
      this.group.add(im);
    });

    // Leaves on the wind.
    const nl = tier <= 0 ? 14 : tier === 1 ? 26 : 40;
    const lmat = new MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.4, side: DoubleSide });
    this.leaves = new InstancedMesh(new PlaneGeometry(1, 1), lmat, nl);
    this.leaves.instanceMatrix.setUsage(DynamicDrawUsage);
    this.leaves.frustumCulled = false;
    for (let i = 0; i < nl; i++) {
      const leaf: Leaf = { p: new Vector3(), v: new Vector3(), rot: new Vector3(r() * 6, r() * 6, r() * 6), spin: new Vector3(), size: 0.06 + r() * 0.06 };
      this.respawn(leaf, true);
      this.leafList.push(leaf);
      _c.setRGB(0.8 + r() * 0.4, 0.75 + r() * 0.35, 0.6 + r() * 0.3);
      this.leaves.setColorAt(i, _c);
    }
    this.group.add(this.leaves);

    // Birds, far behind (the lobby's fog would hide them: theirs is off).
    this.birds = new Birds(9137, -90, true);
    this.birds.follow(0, 0, -90);
    this.birds.group.traverse((o) => {
      const m = (o as Mesh).material as MeshLambertMaterial | undefined;
      if (m) m.fog = false;
    });
    this.group.add(this.birds.group);
  }

  /** A leaf comes in from upwind, at any height, or (at the start) anywhere. */
  private respawn(l: Leaf, anywhere = false): void {
    const r = this.rnd;
    const [wx, wz] = WIND_DIR;
    if (anywhere) l.p.set((r() - 0.5) * 14, 0.2 + r() * 4, (r() - 0.5) * 10 - 1);
    else {
      // Upwind of the set, spread across the wind.
      const across = (r() - 0.5) * 14;
      l.p.set(-wx * 9 + -wz * across, 0.4 + r() * 4.5, -wz * 9 + wx * across - 1);
    }
    l.v.set(wx, -0.2, wz).multiplyScalar(0.8 + r() * 0.8);
    l.spin.set((r() - 0.5) * 6, (r() - 0.5) * 6, (r() - 0.5) * 6);
  }

  update(dt: number): void {
    this.t += dt;
    this.time.value = this.t;
    const t = this.t;
    const [wx, wz] = WIND_DIR;
    // The same gusts as the grass (WIND_GLSL), at the set's middle.
    const wave = -t * 1.25;
    let gust = 0.5 + 0.5 * Math.sin(wave) * Math.sin(wave * 0.37 + 1.3);
    gust *= gust;
    const push = 0.9 + 2.6 * gust;
    for (let i = 0; i < this.leafList.length; i++) {
      const l = this.leafList[i];
      // Toward the wind's speed, a swirl round its line, and a slow fall (faster when the gust drops).
      const swirl = Math.sin(t * 1.7 + i * 2.3) * 0.9;
      const ax = (wx * push - wz * swirl - l.v.x) * 1.4;
      const az = (wz * push + wx * swirl - l.v.z) * 1.4;
      const ay = (-0.35 + gust * 0.5 + Math.sin(t * 2.3 + i) * 0.4 - l.v.y) * 1.2;
      l.v.x += ax * dt;
      l.v.y += ay * dt;
      l.v.z += az * dt;
      l.p.addScaledVector(l.v, dt);
      l.rot.addScaledVector(l.spin, dt * (0.5 + gust));
      // Landed, or blown out of the set: back in upwind.
      if (l.p.y < 0.02 || Math.abs(l.p.x) > 12 || l.p.z > 7 || l.p.z < -12) this.respawn(l);
      _q.setFromEuler(_euler.set(l.rot.x, l.rot.y, l.rot.z));
      this.leaves.setMatrixAt(i, _m.compose(l.p, _q, _s.setScalar(l.size)));
    }
    this.leaves.instanceMatrix.needsUpdate = true;
    this.birds.update(dt);
  }

  /** A clump's material bent by the shared wind (grass.ts WIND_GLSL), by height, and lit as the ground (as africaGrass.ts). */
  private sway(m: MeshLambertMaterial | MeshStandardMaterial): MeshLambertMaterial | MeshStandardMaterial {
    m.side = DoubleSide;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      Object.assign(sh.uniforms, WIND_U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;" + WIND_GLSL).replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          mat4 mi = modelMatrix * instanceMatrix;
          vec3 wp = (mi * vec4(transformed, 1.0)).xyz;
          float tip = clamp(transformed.y / ${BLADE_TOP.toFixed(1)}, 0.0, 1.0);
          tip *= tip;
          float ph = fract(sin(dot(floor(wp.xz * 1.7), vec2(12.99, 78.23))) * 43758.5) * 6.2832;
          vec2 own = vec2(cos(ph), sin(ph)) * sin(uTime * (1.1 + ph * 0.2) + ph) * 0.05;
          vec2 bend = (windBend(wp.xz, uTime) * 0.55 + own) * tip;
          vec2 ax = vec2(mi[0].x, mi[0].z);
          vec2 az = vec2(mi[2].x, mi[2].z);
          transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
        }`,
      );
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
    };
    m.customProgramCacheKey = () => "lobby-blades";
    return m;
  }

  dispose(): void {
    this.birds.dispose();
    for (const m of [...this.grass, this.leaves, this.ground]) {
      m.geometry.dispose();
      const mat = m.material as MeshLambertMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }
}

