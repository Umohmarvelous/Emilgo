// v10: the Africa world's models on screen (the trees, houses and rocks of maps/open/max.ts, and its mountains).
//
// Streamed by distance (the owner's rule: heavy assets come in as you near them and nothing loads that nobody's
// near): the world is filed into 100 m squares; a model is fetched the first time a square holding it comes within
// sight. Close up (NEAR) a square shows the tier's level of its models; further off, the low level.
// The mountains, cliffs and the arch are drawn whole, one mesh each, while any part of them is in sight.
//
// v11 (P7, approved by the owner: "see how you can light the shadow draws so it can run up to 150 for phones"): one
// draw per model part for everything in sight, not one per square per part (~260 draws → ~40). Each model keeps
// one instance buffer; it's refilled (a copy, nothing allocated) when the squares in sight change (the camera turns
// or walks into another square) or the player moves a few metres, with only the squares in front of the camera
// (and the ones round it). Shadows: the props near the player sit first in the buffer, and the shadow pass draws
// only those (onBeforeShadow), where it drew every square's every prop in sight (+200 draws a shadow frame).

import { DataTexture, DoubleSide, DynamicDrawUsage, RepeatWrapping, SRGBColorSpace, Texture, type Group, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, Mesh, type MeshBasicMaterial, Quaternion, Vector2, Vector3, type Object3D } from "three";
import { AFRICA_MODELS } from "../content/africaModels";
import { africaLevel, africaMesh, type AfricaLevel, type AfricaMesh } from "../assets/africa";
import type { Prop } from "../maps/open/naija";
import type { TierSpec } from "../graphics/tiers";
import { MOUNTAIN_CUT } from "../maps/open/max";
import { WIND_GLSL, WIND_U } from "../maps/open/grass";
import { warmUp } from "../graphics/warm";
import { texAlbedo } from "../assets/library";

const CELL = 100;
/** Inside this (m, to the square's edge): the tier's level; past it, the low one. */
const NEAR = 35;
/** Props within this of the player cast shadows (m: the shadow map covers ±20 m round them). */
const CAST_R = 26;
/** The player moving this far (m) refills the buffers (which props cast shadows). */
const REFILL_MOVE = 4;
/** Squares nearer than this (m, to the edge) are drawn whichever way the camera looks. */
const ALWAYS = 30;
/** Half the angle round the camera's heading that's drawn (rad; a wide screen's view is ~50° each side). */
const HALF_VIEW = (72 * Math.PI) / 180;
const BIG = new Set(["mountain", "cliff", "arch"]);
/**
 * v11 (the owner: "I cannot find the mountain assets you downloaded anywhere ... remove your makeup mountains"): a
 * mountain or a cliff is its model near and far (it used to give way, dithered, to the stamped ground within 28–46 m,
 * so close up you only ever saw the terrain's drawing of it). The ground under it is its height grid stamped a hair
 * below its surface (max.ts), and the model is pulled a little towards the eye, so it wins where the two meet.
 *
 * The model's material, cut round to MOUNTAIN_CUT of its half-size (the scans are square tiles of terrain with walls
 * at their edges: past the cut, the ground's stamp eases down instead).
 */
const faded = new Map<string, Material>();
/**
 * How far each scan's greens go to dry straw (the scans come from wet places: the inselberg is a green moor hill,
 * which read as a bright green mottle in the Sahel). Kilimanjaro keeps more of its green flanks.
 */
const DRY: Record<string, number> = { kibo: 0.35 };
const DRY_DEFAULT = 0.8;

/**
 * 8 Dec 2026 (C5): the rock close up. The scans' own textures are atlases (patches of the photographs, packed): at a
 * few metres they are zig-zags and pale smears (B11's side-on lookup read the atlas as a picture from above, which
 * it isn't). Near the eye a scan is the library's rock photograph, laid on from the three axes in the world (no
 * stretching on any face), tinted by the scan's own colour seen from afar (its atlas at a coarse mip: the patches'
 * colours, none of their seams). Far off, the scan's texture as it was. Shared by every scan; a 1-pixel grey until
 * the photograph comes (offline: the scans as before).
 */
const ROCK = { value: new DataTexture(new Uint8Array([128, 124, 118, 255]), 1, 1) as Texture };
const ROCK_MEAN = { value: new Vector3(0.5, 0.49, 0.46) };
const ROCK_ON = { value: 0 };
let rockAsked = false;
function askRock(): void {
  if (rockAsked) return;
  rockAsked = true;
  ROCK.value.needsUpdate = true;
  void texAlbedo("rock", 512).then((im) => {
    if (!im) return;
    const t = new Texture(im);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    // Its mean colour (the tint divides it out, so the scan's own colour is what shows).
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (g) {
        g.drawImage(im, 0, 0, 8, 8);
        const d = g.getImageData(0, 0, 8, 8).data;
        let r = 0, gg = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) (r += d[i]), (gg += d[i + 1]), (b += d[i + 2]);
        const n = (d.length / 4) * 255;
        const lin = (v: number) => Math.pow(v / n, 2.2);
        ROCK_MEAN.value.set(lin(r), lin(gg), lin(b));
      }
    } catch {
      /* a tainted canvas: the default mean */
    }
    ROCK.value = t;
    ROCK_ON.value = 1;
  });
}

function fadeNear(m: Material, half: [number, number], dry: number, unlitK: number): Material {
  const key = `${m.uuid}|${half[0]}|${half[1]}|${dry}|${unlitK}`;
  let f = faded.get(key);
  if (f) return f;
  askRock();
  f = m.clone();
  if ((f as MeshBasicMaterial).isMeshBasicMaterial) (f as MeshBasicMaterial).color.multiplyScalar(unlitK);
  // Scanned rock: solid, both faces (a scan's shell has no back; seen from inside a gully it would show holes).
  f.transparent = false;
  f.alphaTest = 0;
  f.depthWrite = true;
  f.side = DoubleSide;
  f.polygonOffset = true;
  f.polygonOffsetFactor = -1;
  f.polygonOffsetUnits = -2;
  // v11 (the freezes): its size and dryness as uniforms, so every scan shares one program (they each compiled their
  // own, stalling the frame as each came into sight).
  const uHalf = { value: new Vector2(half[0], half[1]) };
  const uDry = { value: dry };
  f.onBeforeCompile = (sh) => {
    sh.uniforms.uHalf = uHalf;
    sh.uniforms.uDry = uDry;
    sh.uniforms.uRock = ROCK;
    sh.uniforms.uRockMean = ROCK_MEAN;
    sh.uniforms.uRockOn = ROCK_ON;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCut; varying vec3 vWp; varying vec3 vWn; uniform vec2 uHalf;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvCut = position.xz / uHalf;
        vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normalize(transpose(inverse(mat3(modelMatrix))) * normal);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vCut; varying vec3 vWp; varying vec3 vWn; uniform float uDry; uniform vec2 uHalf; uniform sampler2D uRock; uniform vec3 uRockMean; uniform float uRockOn;",
      )
      .replace(
        "void main() {",
        `void main() {
          if (length(vCut) > ${MOUNTAIN_CUT.toFixed(3)}) discard;
          // 8 Dec 2026 (C5, the owner: "a whitish looking ground that sinks my operator inside"): a scan's gentle ground
          // (its tile's slopes and tops: pale, streaked close up) stood up to a metre over the ground you walk on (its
          // height grid stamped on the 4 m terrain grid, a hair under). Near the eye that ground gives way, dithered, to
          // the terrain itself (the same stamp, the game's own earth and grass): what you see is what you stand on.
          // The steep rock stays the scan.
          {
            float gentle = smoothstep(0.74, 0.86, abs(vWn.y));
            float nearK = 1.0 - smoothstep(42.0, 72.0, distance(vWp.xz, cameraPosition.xz));
            float dith = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (gentle * nearK > dith) discard;
          }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        #ifdef USE_MAP
        {
          // C5: the rock close up (see ROCK in africaProps.ts).
          float nearR = (1.0 - smoothstep(80.0, 150.0, distance(vWp, cameraPosition))) * uRockOn;
          if (nearR > 0.001) {
            vec3 w = pow(abs(normalize(vWn)), vec3(4.0));
            w /= max(1e-4, w.x + w.y + w.z);
            vec3 P = vWp * 0.21;
            vec3 r = texture2D(uRock, P.zy).rgb * w.x + texture2D(uRock, P.xy).rgb * w.z + texture2D(uRock, P.xz).rgb * w.y;
            vec3 broad = texture2D(map, vMapUv, 6.0).rgb;
            broad = mix(broad, vec3(dot(broad, vec3(0.3, 0.59, 0.11))), 0.45);
            vec3 rock = clamp(broad * r / max(uRockMean, vec3(0.04)), 0.0, 1.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * rock, nearR);
          }
        }
        #endif
        {
          float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          // Greenish (even a grey sage): green above red. All of it warms a little; the greens go most of the way.
          float g = clamp((diffuseColor.g - diffuseColor.r) * 8.0 + (diffuseColor.g - diffuseColor.b) * 2.0, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l) * vec3(1.28, 1.0, 0.7), (0.45 + 0.55 * g) * uDry);
        }`,
      );
  };
  f.customProgramCacheKey = () => `af-scan5-${m.type}`;
  faded.set(key, f);
  return f;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);

// v11 (row 8, the owner: "stronger sway", "fix still leaves"): the trees stood still (only the grass moved). Their
// material now bends with the shared wind (grass.ts: its calms and gusts, from any direction): nothing at the foot,
// the most at the crown (by the square of the height), more than the grass in a gust, and the leaves flutter on
// their own. Medium and up. (Their shadows keep the still shape.)
const SWAYED = new Map<string, Material>();
function swayOf(src: Material, h: number, time: { value: number }): Material {
  const key = `${src.uuid}:${h}`;
  let m = SWAYED.get(key);
  if (m) return m;
  m = src.clone();
  // v11 (the freezes): the height a uniform, so the trees share programs (each part of each tree compiled its own).
  const uH = { value: h };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.uniforms.uH = uH;
    Object.assign(sh.uniforms, WIND_U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uH;" + WIND_GLSL).replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        mat4 mi = modelMatrix * instanceMatrix;
        vec3 org = (mi * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float k = clamp(transformed.y / uH, 0.0, 1.0);
        k *= k;
        float ph = fract(sin(dot(floor(org.xz), vec2(12.99, 78.23))) * 43758.5) * 6.2832;
        vec2 bend = windBend(org.xz, uTime + ph * 0.3) * (uH * 0.09) * k;
        // The leaves' own flutter: quick, small, more in a gust.
        float fl = sin(uTime * 6.3 + dot(transformed, vec3(3.1, 2.3, 1.7)) + ph) * (0.04 + 0.1 * uGust) * k;
        bend += vec2(-uWindDir.y, uWindDir.x) * fl;
        vec2 ax = vec2(mi[0].x, mi[0].z);
        vec2 az = vec2(mi[2].x, mi[2].z);
        transformed.xz += vec2(dot(bend, ax) / dot(ax, ax), dot(bend, az) / dot(az, az));
      }`,
    );
  };
  m.customProgramCacheKey = () => "af-tree2";
  SWAYED.set(key, m);
  return m;
}

interface Square {
  cx: number;
  cz: number;
  /** The models with props here. */
  kinds: Kind[];
}
/** One model's props, all of them, in square order: their matrices, where they stand, which run is whose square. */
interface Kind {
  id: string;
  mats: Float32Array;
  xs: Float32Array;
  zs: Float32Array;
  runs: { sq: number; a: number; n: number }[];
  /** [the tier's level, the low level] (the second null when they're the same). */
  pools: [Pool | null, Pool | null];
  asked: boolean;
  /** D8: drawn at the low level for now; its own level still to fetch (0), on its way (1), swapped in or failed (2). */
  up: 0 | 1 | 2;
}
/** One level of a model on screen: a mesh per part, all sharing one instance buffer. */
interface Pool {
  ims: InstancedMesh[];
  attr: InstancedBufferAttribute;
  cast: boolean;
  /** Instances drawn; the first `shadowN` of them (near the player) cast shadows. */
  n: number;
  /** v11: its shaders compiled (drawn only then: no frame waits on a compile), and that compile. */
  ready: boolean;
  warm: Promise<void>;
  shadowN: number;
}
interface Big {
  p: Prop;
  r: number;
  objs: Object3D[];
  asked: boolean;
  /** v11: its shaders compiled. */
  ready?: boolean;
  warm?: Promise<void>;
}

export class PropField {
  private readonly squares: Square[] = [];
  private readonly kinds: Kind[] = [];
  private readonly bigs: Big[] = [];
  private readonly n: number;
  /** Each square now: 0 out of sight, 1 in sight (far), 2 in sight and close. */
  private readonly state: Uint8Array;
  /** Loaded models by "id.level". */
  private readonly ready = new Map<string, AfricaMesh | null>();
  private readonly asked = new Set<string>();
  private dead = false;
  /** Something arrived or changed: refill at the next update. */
  private dirty = true;
  private lastX = 1e9;
  private lastZ = 1e9;
  /** Which way the camera looks, level (towards what it follows). */
  private fx = 0;
  private fz = -1;
  private drawn = 0;

  constructor(
    props: readonly Prop[],
    half: number,
    private readonly spec: TierSpec,
    private readonly group: Group,
    private readonly view: number,
    /** v10 (row 7): the unlit scans' brightness (their light is baked in: at night it comes down with the moon). */
    private readonly unlitK = 1,
    /** v11 (row 8): the world's clock, for the trees' sway. */
    private readonly time: { value: number } = { value: 0 },
  ) {
    this.n = Math.ceil((half * 2) / CELL);
    for (let i = 0; i < this.n * this.n; i++) this.squares.push({ cx: -half + ((i % this.n) + 0.5) * CELL, cz: -half + (Math.floor(i / this.n) + 0.5) * CELL, kinds: [] });
    this.state = new Uint8Array(this.n * this.n);
    const byId = new Map<string, Prop[][]>();
    for (const p of props) {
      const m = AFRICA_MODELS[p.m];
      if (m && BIG.has(m.cat)) {
        this.bigs.push({ p, r: (Math.hypot(m.size[0], m.size[2]) / 2) * p.s, objs: [], asked: false });
        continue;
      }
      const q = Math.min(this.n - 1, Math.max(0, Math.floor((p.x + half) / CELL)));
      const r = Math.min(this.n - 1, Math.max(0, Math.floor((p.z + half) / CELL)));
      let per = byId.get(p.m);
      if (!per) byId.set(p.m, (per = []));
      (per[r * this.n + q] ??= []).push(p);
    }
    for (const [id, per] of byId) {
      let total = 0;
      for (const l of per) if (l) total += l.length;
      const k: Kind = { id, mats: new Float32Array(total * 16), xs: new Float32Array(total), zs: new Float32Array(total), runs: [], pools: [null, null], asked: false, up: 2 };
      let j = 0;
      per.forEach((list, sq) => {
        if (!list) return;
        k.runs.push({ sq, a: j, n: list.length });
        this.squares[sq].kinds.push(k);
        for (const p of list) {
          _q.setFromAxisAngle(_up, p.rot);
          _m.compose(_p.set(p.x, p.y, p.z), _q, _s.setScalar(p.s));
          _m.toArray(k.mats, j * 16);
          k.xs[j] = p.x;
          k.zs[j] = p.z;
          j++;
        }
      });
      this.kinds.push(k);
    }
  }

  private levels(id: string): [AfricaLevel, AfricaLevel] {
    const cat = AFRICA_MODELS[id]?.cat ?? "tree";
    const near = africaLevel(cat, this.spec.tier, this.spec.max);
    return [near, 0];
  }

  private want(id: string, level: AfricaLevel): AfricaMesh | null | undefined {
    const key = `${id}.${level}`;
    if (this.ready.has(key)) return this.ready.get(key);
    if (!this.asked.has(key)) {
      this.asked.add(key);
      void africaMesh(id, level, this.spec.pbr).then((m) => {
        if (this.dead) return;
        this.ready.set(key, m);
        this.dirty = true;
      });
    }
    return undefined;
  }

  /**
   * A model's meshes, once its low level has come (true: made now).
   *
   * 8 Dec 2026 (D8, the owner: "Let's make assets loading 70% faster"): High waited for every model's high level
   * before the match (~94 MB of them, Medium's ~16 MB): now a model starts at its low level everywhere, and its own
   * level comes in the background once the match is on (two at a time, so an online match's link isn't swamped),
   * compiled before it's swapped in (upgrade()).
   */
  private makeKind(k: Kind): boolean {
    if (k.asked) return false;
    const [ln, lf] = this.levels(k.id);
    const mf = this.want(k.id, lf);
    if (mf === undefined) return false;
    const total = k.xs.length;
    const key = `${k.id}.${ln}`;
    if (ln !== lf && !this.ready.has(key)) {
      // Its own level not here yet: the low one everywhere (it casts, as the near level does).
      if (!mf) return false;
      k.asked = true;
      k.up = 0;
      k.pools = [this.pool(mf, total, true, k.id), null];
      return true;
    }
    const mn = ln === lf ? mf : (this.ready.get(key) ?? null);
    k.asked = true;
    k.up = 2;
    k.pools = [mn ? this.pool(mn, total, true, k.id) : null, mf && mf !== mn ? this.pool(mf, total, false, k.id) : null];
    return true;
  }

  /** D8: models on their low level get their own, two downloads at a time, each swapped in once compiled. */
  private upFlight = 0;
  private upgrade(): void {
    for (const k of this.kinds) {
      if (!k.asked || k.up === 2) continue;
      const [ln, lf] = this.levels(k.id);
      const key = `${k.id}.${ln}`;
      if (k.up === 0) {
        if (this.upFlight >= 2) continue;
        k.up = 1;
        this.upFlight++;
        this.asked.add(key);
        void africaMesh(k.id, ln, this.spec.pbr).then((mn) => {
          this.upFlight--;
          if (this.dead) return;
          this.ready.set(key, mn);
          k.up = 2;
          if (!mn) return;
          const mf = this.ready.get(`${k.id}.${lf}`) ?? null;
          const total = k.xs.length;
          const next: Kind["pools"] = [this.pool(mn, total, true, k.id), mf && mf !== mn ? this.pool(mf, total, false, k.id) : null];
          void Promise.all(next.map((p) => p?.warm)).then(() => {
            const old = k.pools;
            if (this.dead) {
              for (const p of next) if (p) for (const im of p.ims) im.dispose();
              return;
            }
            k.pools = next;
            for (const p of old)
              if (p)
                for (const im of p.ims) {
                  im.removeFromParent();
                  im.dispose();
                }
            this.dirty = true;
          });
        });
      }
    }
  }

  /** A mountain, cliff or the arch: its meshes, once its model has come. */
  private makeBig(b: Big): void {
    if (b.objs.length) return;
    const [ln] = this.levels(b.p.m);
    const m = this.want(b.p.m, ln);
    if (!m) return;
    // (The arch has no height grid: it stays whole, close up too.)
    const am = AFRICA_MODELS[b.p.m];
    const fade = am?.hm !== undefined;
    for (const part of m.parts) {
      const mesh = new Mesh(part.geometry, fade ? fadeNear(part.material, [am.size[0] / 2, am.size[2] / 2], DRY[b.p.m] ?? DRY_DEFAULT, this.unlitK) : part.material);
      _q.setFromAxisAngle(_up, b.p.rot);
      mesh.matrix.compose(_p.set(b.p.x, b.p.y, b.p.z), _q, _s.set(b.p.s, b.p.sy ?? b.p.s, b.p.s));
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldNeedsUpdate = true;
      mesh.receiveShadow = this.spec.shadows;
      mesh.visible = false;
      this.group.add(mesh);
      b.objs.push(mesh);
    }
    b.warm = warmUp(b.objs).then(() => void (b.ready = true));
  }

  /**
   * v11 (the owner: "let us make loading of the game and every assets when the player is on the loading screen ...
   * does not start game until everything is fully loaded"): every model this world draws, both its levels, fetched
   * now and its meshes made and compiled, so nothing streams in or compiles once you've landed. `step` is told how
   * many of them are done.
   */
  async preload(step?: (done: number, total: number) => void): Promise<void> {
    const ids: [string, AfricaLevel][] = [];
    // D8: the low level of every model (its own comes once the match is on: upgrade()); the mountains at theirs.
    for (const k of this.kinds) ids.push([k.id, this.levels(k.id)[1]]);
    for (const b of this.bigs) ids.push([b.p.m, this.levels(b.p.m)[0]]);
    const uniq = [...new Map(ids.map((e) => [`${e[0]}.${e[1]}`, e])).values()];
    let done = 0;
    step?.(0, uniq.length);
    await Promise.all(
      uniq.map(([id, l]) => {
        const key = `${id}.${l}`;
        this.asked.add(key);
        return africaMesh(id, l, this.spec.pbr).then((m) => {
          if (this.dead) return;
          this.ready.set(key, m);
          step?.(++done, uniq.length);
        });
      }),
    );
    if (this.dead) return;
    for (const k of this.kinds) this.makeKind(k);
    for (const b of this.bigs) this.makeBig(b);
    this.dirty = true;
    await Promise.all([...this.kinds.flatMap((k) => k.pools.map((p) => p?.warm)), ...this.bigs.map((b) => b.warm)]);
  }

  /** A level of a model on screen: a mesh per part over one shared buffer, big enough for every prop of it. */
  private pool(mesh: AfricaMesh, total: number, cast: boolean, id = ""): Pool {
    const tree = this.spec.tier >= 1 && AFRICA_MODELS[id]?.cat === "tree";
    const h = AFRICA_MODELS[id]?.size[1] ?? 1;
    const attr = new InstancedBufferAttribute(new Float32Array(total * 16), 16);
    attr.setUsage(DynamicDrawUsage);
    const pool: Pool = { ims: [], attr, cast, n: 0, shadowN: 0, ready: false, warm: Promise.resolve() };
    for (const part of mesh.parts) {
      const im = new InstancedMesh(part.geometry, tree ? swayOf(part.material, h, this.time) : part.material, 0);
      im.instanceMatrix = attr;
      im.count = 0;
      im.visible = false;
      im.receiveShadow = this.spec.shadows;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      // The shadow pass draws only the props near the player (the buffer's first shadowN).
      im.onBeforeShadow = () => void (im.count = pool.shadowN);
      im.onAfterShadow = () => void (im.count = pool.n);
      this.group.add(im);
      pool.ims.push(im);
    }
    pool.warm = warmUp(pool.ims).then(() => {
      pool.ready = true;
      this.dirty = true;
    });
    return pool;
  }

  /** Copy the props of the squares in `pick` into a pool's buffer, the ones near (fx, fz) first when it casts. */
  private fill(k: Kind, pool: Pool, pick: (st: number) => boolean, x: number, z: number): void {
    const arr = pool.attr.array as Float32Array;
    const r2 = CAST_R * CAST_R;
    let n = 0;
    const copy = (j: number) => {
      const o = n * 16;
      const f = j * 16;
      for (let q = 0; q < 16; q++) arr[o + q] = k.mats[f + q];
      n++;
    };
    const castNow = pool.cast && this.spec.shadows;
    if (castNow)
      for (const r of k.runs) {
        if (!pick(this.state[r.sq])) continue;
        for (let j = r.a; j < r.a + r.n; j++) if ((k.xs[j] - x) ** 2 + (k.zs[j] - z) ** 2 < r2) copy(j);
      }
    pool.shadowN = n;
    for (const r of k.runs) {
      if (!pick(this.state[r.sq])) continue;
      for (let j = r.a; j < r.a + r.n; j++) if (!castNow || (k.xs[j] - x) ** 2 + (k.zs[j] - z) ** 2 >= r2) copy(j);
    }
    pool.n = n;
    pool.attr.clearUpdateRanges();
    if (n) pool.attr.addUpdateRange(0, n * 16);
    pool.attr.needsUpdate = true;
    for (const im of pool.ims) {
      im.count = n;
      im.visible = n > 0 && pool.ready;
      im.castShadow = castNow && pool.shadowN > 0;
      if (n) im.computeBoundingSphere();
    }
    if (n) this.drawn++;
  }

  /** `cam`: the camera; `focus`: what it follows (the player): which way it looks, and who casts shadows. */
  update(cam: Vector3, focus: Vector3 = cam): void {
    this.upgrade();
    const reach = this.view + 30;
    const hx = focus.x - cam.x;
    const hz = focus.z - cam.z;
    const hl = Math.hypot(hx, hz);
    if (hl > 0.6) {
      this.fx = hx / hl;
      this.fz = hz / hl;
    }
    let changed = this.dirty;
    if (Math.hypot(focus.x - this.lastX, focus.z - this.lastZ) > REFILL_MOVE) changed = true;
    for (let i = 0; i < this.squares.length; i++) {
      const sq = this.squares[i];
      if (!sq.kinds.length) continue;
      const dx = Math.max(0, Math.abs(cam.x - sq.cx) - CELL / 2);
      const dz = Math.max(0, Math.abs(cam.z - sq.cz) - CELL / 2);
      const d = Math.hypot(dx, dz);
      // A model is fetched the first time a square holding it comes within reach.
      if (d < reach)
        for (const k of sq.kinds) if (this.makeKind(k)) changed = true;
      let st = 0;
      if (d < this.view) {
        let on = d < ALWAYS;
        if (!on) {
          const cx = sq.cx - cam.x;
          const cz = sq.cz - cam.z;
          const dc = Math.hypot(cx, cz) || 1;
          const a = Math.min(Math.PI, HALF_VIEW + Math.atan2(CELL * 0.72, dc));
          on = (cx * this.fx + cz * this.fz) / dc > Math.cos(a);
        }
        if (on) st = d < NEAR ? 2 : 1;
      }
      if (this.state[i] !== st) {
        this.state[i] = st;
        changed = true;
      }
    }
    if (changed) {
      this.dirty = false;
      this.lastX = focus.x;
      this.lastZ = focus.z;
      this.drawn = 0;
      for (const k of this.kinds) {
        const [pn, pf] = k.pools;
        // One level: every square in sight; two: the tier's level close, the low one further off.
        if (pn) this.fill(k, pn, pf ? (st) => st === 2 : (st) => st > 0, focus.x, focus.z);
        if (pf) this.fill(k, pf, (st) => st === 1, focus.x, focus.z);
      }
    }
    for (const b of this.bigs) {
      const d = Math.hypot(cam.x - b.p.x, cam.z - b.p.z) - b.r;
      if (!b.objs.length && d < reach + 60) this.makeBig(b);
      for (const o of b.objs) o.visible = d < this.view && !!b.ready;
    }
  }

  /** How many model levels are drawn now and how many models are still on their way. */
  stats(): { drawn: number; loading: number } {
    return { drawn: this.drawn, loading: this.asked.size - this.ready.size };
  }

  dispose(): void {
    this.dead = true;
    for (const k of this.kinds) for (const p of k.pools) if (p) for (const im of p.ims) im.dispose();
  }
}
