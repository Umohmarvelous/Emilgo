// v10: the Africa world's models on screen (the trees, houses and rocks of maps/open/max.ts, and its mountains).
//
// Streamed by distance (the owner's rule: heavy assets come in as you near them and nothing loads that nobody's
// near): the world is filed into 100 m squares; a model is fetched the first time a square holding it comes within
// sight, and the square's draws are made once it's here. Each square draws each of its models as one instanced
// mesh per material. Close up (NEAR) a square shows the tier's level of its models; further off, the low level.
// The mountains, cliffs and the arch are drawn whole, one mesh each, while any part of them is in sight.
//
// Nothing is allocated per frame once a square is built; building is spread (a couple of squares a frame).

import { DoubleSide, type Group, InstancedMesh, type Material, Matrix4, Mesh, type MeshBasicMaterial, Quaternion, Vector3, type Object3D } from "three";
import { AFRICA_MODELS } from "../content/africaModels";
import { africaLevel, africaMesh, type AfricaLevel, type AfricaMesh } from "../assets/africa";
import type { Prop } from "../maps/open/naija";
import type { TierSpec } from "../graphics/tiers";
import { MOUNTAIN_CUT } from "../maps/open/max";

const CELL = 100;
/** Inside this (m, to the square's edge): the tier's level; past it, the low one. */
const NEAR = 35;
/** Squares built per frame at most. */
const BUILDS = 2;
const BIG = new Set(["mountain", "cliff", "arch"]);
/**
 * A mountain or a cliff is drawn as its model from afar; within FADE m of the camera it gives way (dithered) to the
 * ground under it, which is its height grid stamped into the terrain and drawn by the terrain's rock-and-earth shader:
 * the model's metre-wide facets never fill the screen, and what you walk on is what you see.
 */
const FADE: [number, number] = [28, 46];

/**
 * The model's material, cut away near the camera, and cut round to MOUNTAIN_CUT of its half-size (the scans are
 * square tiles of terrain with walls at their edges: past the cut, the ground's stamp eases down instead).
 */
const faded = new Map<string, Material>();
/**
 * How far each scan's greens go to dry straw (the scans come from wet places: the inselberg is a green moor hill,
 * which read as a bright green mottle in the Sahel). Kilimanjaro keeps more of its green flanks.
 */
const DRY: Record<string, number> = { kibo: 0.35 };
const DRY_DEFAULT = 0.8;

function fadeNear(m: Material, half: [number, number], dry: number, unlitK: number): Material {
  const key = `${m.uuid}|${half[0]}|${half[1]}|${dry}|${unlitK}`;
  let f = faded.get(key);
  if (f) return f;
  f = m.clone();
  if ((f as MeshBasicMaterial).isMeshBasicMaterial) (f as MeshBasicMaterial).color.multiplyScalar(unlitK);
  // Scanned rock: solid, both faces (a scan's shell has no back; seen from inside a gully it would show holes).
  f.transparent = false;
  f.alphaTest = 0;
  f.depthWrite = true;
  f.side = DoubleSide;
  f.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFadeW;\nvarying vec2 vCut;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvFadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCut = position.xz / vec2(${half[0].toFixed(2)}, ${half[1].toFixed(2)});`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFadeW;\nvarying vec2 vCut;")
      .replace(
        "void main() {",
        `void main() {
          if (length(vCut) > ${MOUNTAIN_CUT.toFixed(3)}) discard;
          {
            float d = distance(vFadeW, cameraPosition);
            float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (d < mix(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, n)) discard;
          }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          // Greenish (even a grey sage): green above red. All of it warms a little; the greens go most of the way.
          float g = clamp((diffuseColor.g - diffuseColor.r) * 8.0 + (diffuseColor.g - diffuseColor.b) * 2.0, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l) * vec3(1.28, 1.0, 0.7), (0.45 + 0.55 * g) * ${dry.toFixed(2)});
        }`,
      );
  };
  f.customProgramCacheKey = () => `af-fade-${m.type}-${half[0]}-${half[1]}-${dry}`;
  faded.set(key, f);
  return f;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);

interface Square {
  cx: number;
  cz: number;
  /** model id → its props here. */
  props: Map<string, Prop[]>;
  near: Object3D[];
  far: Object3D[];
  /** Models drawn here already. */
  done: Set<string>;
}
interface Big {
  p: Prop;
  r: number;
  objs: Object3D[];
  asked: boolean;
}

export class PropField {
  private readonly squares: Square[] = [];
  private readonly bigs: Big[] = [];
  private readonly n: number;
  /** Loaded models by "id.level". */
  private readonly ready = new Map<string, AfricaMesh | null>();
  private readonly asked = new Set<string>();
  private dead = false;

  constructor(
    props: readonly Prop[],
    half: number,
    private readonly spec: TierSpec,
    private readonly group: Group,
    private readonly view: number,
    /** v10 (row 7): the unlit scans' brightness (their light is baked in: at night it comes down with the moon). */
    private readonly unlitK = 1,
  ) {

    this.n = Math.ceil((half * 2) / CELL);
    for (let i = 0; i < this.n * this.n; i++) this.squares.push({ cx: -half + ((i % this.n) + 0.5) * CELL, cz: -half + (Math.floor(i / this.n) + 0.5) * CELL, props: new Map(), near: [], far: [], done: new Set() });
    for (const p of props) {
      const m = AFRICA_MODELS[p.m];
      if (m && BIG.has(m.cat)) {
        this.bigs.push({ p, r: (Math.hypot(m.size[0], m.size[2]) / 2) * p.s, objs: [], asked: false });
        continue;
      }
      const q = Math.min(this.n - 1, Math.max(0, Math.floor((p.x + half) / CELL)));
      const r = Math.min(this.n - 1, Math.max(0, Math.floor((p.z + half) / CELL)));
      const sq = this.squares[r * this.n + q];
      const list = sq.props.get(p.m) ?? [];
      list.push(p);
      sq.props.set(p.m, list);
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
        if (!this.dead) this.ready.set(key, m);
      });
    }
    return undefined;
  }

  private instanced(mesh: AfricaMesh, list: readonly Prop[], cast: boolean): Object3D[] {
    const out: Object3D[] = [];
    for (const part of mesh.parts) {
      const im = new InstancedMesh(part.geometry, part.material, list.length);
      list.forEach((p, j) => {
        _q.setFromAxisAngle(_up, p.rot);
        im.setMatrixAt(j, _m.compose(_p.set(p.x, p.y, p.z), _q, _s.setScalar(p.s)));
      });
      im.computeBoundingSphere();
      im.castShadow = cast;
      im.receiveShadow = this.spec.shadows;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      this.group.add(im);
      out.push(im);
    }
    return out;
  }

  update(cam: Vector3): void {
    const reach = this.view + 30;
    let builds = 0;
    for (const sq of this.squares) {
      if (!sq.props.size) continue;
      const dx = Math.max(0, Math.abs(cam.x - sq.cx) - CELL / 2);
      const dz = Math.max(0, Math.abs(cam.z - sq.cz) - CELL / 2);
      const d = Math.hypot(dx, dz);
      const seen = d < this.view;
      const close = d < NEAR;
      if (d < reach && sq.done.size < sq.props.size && builds < BUILDS) {
        for (const [id, list] of sq.props) {
          if (sq.done.has(id)) continue;
          const [ln, lf] = this.levels(id);
          const mn = this.want(id, ln);
          const mf = ln === lf ? mn : this.want(id, lf);
          if (mn === undefined || mf === undefined) continue;
          sq.done.add(id);
          if (mn) sq.near.push(...this.instanced(mn, list, this.spec.shadows));
          // (One level only: the near draws stand far too.)
          if (mf && mf !== mn) sq.far.push(...this.instanced(mf, list, false));
          builds++;
        }
      }
      const hasFar = sq.far.length > 0;
      for (const o of sq.near) o.visible = seen && (close || !hasFar);
      for (const o of sq.far) o.visible = seen && !close;
    }
    for (const b of this.bigs) {
      const d = Math.hypot(cam.x - b.p.x, cam.z - b.p.z) - b.r;
      if (!b.objs.length && d < reach + 60) {
        const [ln] = this.levels(b.p.m);
        const m = this.want(b.p.m, ln);
        if (m) {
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
            this.group.add(mesh);
            b.objs.push(mesh);
          }
        }
      }
      for (const o of b.objs) o.visible = d < this.view;
    }
  }

  /** How many models are drawn (squares × kinds) and how many are still on their way. */
  stats(): { drawn: number; loading: number } {
    let drawn = 0;
    for (const sq of this.squares) drawn += sq.done.size;
    return { drawn, loading: this.asked.size - this.ready.size };
  }

  dispose(): void {
    this.dead = true;
    for (const sq of this.squares) for (const o of [...sq.near, ...sq.far]) (o as InstancedMesh).dispose?.();
  }
}
