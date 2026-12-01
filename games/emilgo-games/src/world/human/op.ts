// The operator: the owner's warrior (1 Dec 2026: the only operator; the old mannequin bodies and their
// black suit are gone), baked onto the game's skeleton by tools/operator/jbw.ts → jbw-game.ts, and the
// CC0 Universal Animation Library's clips and the mocap dances (tools/anim/operator.mjs, dances.mjs),
// which play on any body on the game's skeleton (the zombies' scans too).
//
// Files (op/): jbw.bin (her body at the four detail levels, in the game's rest pose: her part per vertex
// for her paint (jbwPaint.ts), her dynamics' chains (jbwDyn.ts)), jbw.lite.bin (levels 0–2, for the
// EMILGO app's one file), op-clips.bin and op-dances.bin (per frame, each bone's local rotation and the
// hips' offset). Loaded at boot beside the scans.

import { BufferAttribute, BufferGeometry, Quaternion, Sphere, Vector3 } from "three";

import type { BuiltBody, Detail } from "./mesh";
import { BONES, PROPORTIONS, type BoneName, type V3 } from "./skeleton";
import type { Body } from "./wardrobe";
import type { DynData } from "./jbwDyn";
import urlClips from "./op/op-clips.bin?url";
import urlDances from "./op/op-dances.bin?url";

/**
 * The bodies' files (1 Dec 2026, evening: the owner's two rigged operators): "m" the Black Spider, the default
 * (tools/operator/spider.ts: textured, spider.webp beside it), "f" the warrior, ÀṢẸ, sold in the Store
 * (tools/operator/jbw.ts: painted by part, jbwPaint.ts). The EMILGO app's one-file copy carries the lite ones
 * (levels 0–2).
 */
const bodyUrl = (b: Body): Promise<string> =>
  b === "m"
    ? __HOST_BUILD__ === "emilgo" ? import("./op/spider.lite.bin?url").then((f) => f.default) : import("./op/spider.bin?url").then((f) => f.default)
    : __HOST_BUILD__ === "emilgo" ? import("./op/jbw.lite.bin?url").then((f) => f.default) : import("./op/jbw.bin?url").then((f) => f.default);

/** The Black Spider's texture (the far levels carry its colour per vertex instead). */
export const spiderTextureUrl = (): Promise<string> => import("./op/spider.webp?url").then((f) => f.default);


/** Her dynamics (jbwDyn.ts) on the game's bones, and her paint's frame: positions ÷ scale = as sculpted. */
export interface OpDyn extends DynData {
  scale: number;
  sockets: { name: string; bone: BoneName; at: [number, number, number] }[];
}

interface OpBody {
  pos: Float32Array;
  nor: Int8Array;
  /** her part per vertex (labels) */
  reg: Uint8Array;
  ji: Uint8Array;
  jw: Uint8Array;
  levels: (Uint16Array | Uint32Array)[];
  /** each vertex's chain links and their weights (jbwDyn.ts) */
  di: Uint8Array;
  dw: Uint8Array;
  rest: Record<BoneName, V3>;
  labels: string[];
  dyn: OpDyn;
  /** a textured body (the Black Spider): its UVs (u16 normalised), each vertex's colour (the far levels), and the
   *  first level drawn with the texture */
  uv: Uint16Array | null;
  col: Uint8Array | null;
  texLevels: number;
  built: (BuiltBody | undefined)[];
}

export interface MocapClip {
  name: string;
  fps: number;
  n: number;
  dur: number;
  loop: boolean;
  /** Where the left heel lands (0..1 of the loop) and the metres a loop covers. */
  phase0: number;
  stride: number;
  /** Packed rotations: n × keep. */
  q: Uint32Array;
  /** The hips' offset, 1/10000 m: n × 3. */
  hips: Int16Array;
}

const bodies: Partial<Record<Body, OpBody>> = {};
export const CLIPS: Record<string, MocapClip> = {};
/** Game bone index for each packed bone. */
let KEEP: number[] = [];
/** For each game bone, its place in a frame (−1: not carried). */
const SLOT = new Int16Array(BONES.length).fill(-1);
let ready = false;

async function fetchBin(url: string): Promise<{ head: any; buf: ArrayBuffer; at: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = await r.arrayBuffer();
  const dv = new DataView(buf);
  const len = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  return { head, buf, at: 8 + len + ((4 - (len % 4)) % 4) };
}

const pad4 = (n: number) => n + ((4 - (n % 4)) % 4);

function readBody(head: any, buf: ArrayBuffer, at: number): OpBody {
  const N: number = head.n;
  let o = at;
  const P = new Int16Array(buf, o, N * 3);
  o += pad4(P.byteLength);
  const nor = new Int8Array(buf, o, N * 3);
  o += pad4(nor.byteLength);
  const reg = new Uint8Array(buf, o, N);
  o += pad4(reg.byteLength);
  const ji = new Uint8Array(buf, o, N * 4);
  o += pad4(ji.byteLength);
  const jw = new Uint8Array(buf, o, N * 4);
  o += pad4(jw.byteLength);
  // (two arrays the old suit used, unused by her: skipped)
  o += pad4(N * 4);
  o += pad4(N);
  const levels: (Uint16Array | Uint32Array)[] = [];
  for (const len of head.levels as number[]) {
    const a = head.wide ? new Uint32Array(buf, o, len) : new Uint16Array(buf, o, len);
    levels.push(a);
    o += pad4(a.byteLength);
  }
  const pos = new Float32Array(N * 3);
  const mn = head.mn as number[];
  const mx = head.mx as number[];
  for (let k = 0; k < N; k++) for (let c = 0; c < 3; c++) pos[k * 3 + c] = mn[c] + ((P[k * 3 + c] + 32768) / 65535) * (mx[c] - mn[c]);
  const rest = {} as Record<BoneName, V3>;
  for (const b of BONES) {
    const v = head.rest[b] as [number, number, number] | undefined;
    rest[b] = v ? { x: v[0], y: v[1], z: v[2] } : { x: 0, y: 0, z: 0 };
  }
  const di = new Uint8Array(buf, o, N * 4);
  o += pad4(di.byteLength);
  const dw = new Uint8Array(buf, o, N * 4);
  o += pad4(dw.byteLength);
  let uv: Uint16Array | null = null;
  let col: Uint8Array | null = null;
  if (head.uv) {
    uv = new Uint16Array(buf, o, N * 2);
    o += pad4(uv.byteLength);
  }
  if (head.col) col = new Uint8Array(buf, o, N * 3);
  return { pos, nor, reg, ji, jw, levels, di, dw, rest, labels: head.labels, dyn: head.dyn, uv, col, texLevels: head.texLevels ?? 0, built: [] };
}

let loading: Promise<void> | null = null;
/** Her body and the clips. Safe to call more than once. */
export function loadOperators(): Promise<void> {
  loading ??= Promise.all([
    ...(["m", "f"] as const).map((b) => bodyUrl(b).then((url) => fetchBin(url).then(({ head, buf, at }) => void (bodies[b] = readBody(head, buf, at))))),
    fetchBin(urlClips).then(({ head, buf, at }) => {
      KEEP = head.keep;
      KEEP.forEach((b, j) => (SLOT[b] = j));
      let o = at;
      for (const c of head.clips as Omit<MocapClip, "q" | "hips">[]) {
        const q = new Uint32Array(buf, o, c.n * KEEP.length);
        o += pad4(q.byteLength);
        const hips = new Int16Array(buf, o, c.n * 3);
        o += pad4(hips.byteLength);
        CLIPS[c.name] = { ...c, q, hips };
      }
    }),
  ]).then(() => {
    ready = true;
    for (const fn of readyFns) fn();
    // v6 max (3.9): the dances, after (137 KB nobody needs before the first emote).
    void loadDances();
  });
  return loading;
}

let dancing: Promise<void> | null = null;
/** v6 max (3.9): the motion-captured dances (tools/anim/dances.mjs), into CLIPS beside the others. */
export function loadDances(): Promise<void> {
  dancing ??= fetchBin(urlDances)
    .then(({ head, buf, at }) => {
      // The same bones in the same order as the clips (both bakes keep every bone but the root and the face).
      if (head.keep.length !== KEEP.length) return;
      let o = at;
      for (const c of head.clips as Omit<MocapClip, "q" | "hips">[]) {
        const q = new Uint32Array(buf, o, c.n * KEEP.length);
        o += pad4(q.byteLength);
        const hips = new Int16Array(buf, o, c.n * 3);
        o += pad4(hips.byteLength);
        CLIPS[c.name] = { ...c, q, hips };
      }
    })
    .catch(() => {
      dancing = null;
    });
  return dancing;
}

const readyFns: (() => void)[] = [];
/** Called once when the bodies and clips have arrived. */
export function onOperatorsReady(fn: () => void): void {
  if (ready) fn();
  else readyFns.push(fn);
}

export function operatorsReady(): boolean {
  return ready;
}

/** A body's dynamics and paint frame (after loadOperators). */
export function operatorDyn(body: Body): OpDyn | null {
  return bodies[body]?.dyn ?? null;
}

const shifts = new Map<string, [number, number, number]>();
/**
 * The kit's items are fitted to the warrior (tools/operator/kit.ts): on another body, how far to move one that
 * rides `bone` (the head or the chest) so it sits on that body's surface as it sits on hers: the bone's rest
 * height, and for the chest the back's depth (the Black Spider's coat is thicker than her back).
 */
export function kitShift(body: Body, bone: BoneName): [number, number, number] {
  const key = `${body}|${bone}`;
  let s = shifts.get(key);
  if (s) return s;
  const a = bodies[body], f = bodies.f;
  if (!a || !f || a === f) s = [0, 0, 0];
  else {
    const back = (b: OpBody): number => {
      const y = b.rest[bone].y;
      let z = Infinity;
      for (let k = 0; k < b.pos.length; k += 3) if (Math.abs(b.pos[k]) < 0.06 && Math.abs(b.pos[k + 1] - y) < 0.05) z = Math.min(z, b.pos[k + 2]);
      return z === Infinity ? b.rest[bone].z : z;
    };
    s = [a.rest[bone].x - f.rest[bone].x, a.rest[bone].y - f.rest[bone].y, bone === "chest" ? back(a) - back(f) : a.rest[bone].z - f.rest[bone].z];
  }
  shifts.set(key, s);
  return s;
}

/** Is this body textured (the Black Spider) rather than painted by part (the warrior)? */
export function operatorTextured(body: Body): boolean {
  return !!bodies[body]?.uv;
}

/** The operator's body at a detail level (cached), as a BuiltBody the Human can wear. */
export function operatorBody(body: Body, want: Detail): BuiltBody {
  const b = bodies[body] ?? bodies.m ?? bodies.f!;
  // The app's lite files stop at level 2.
  const level = Math.min(want, b.levels.length - 1) as Detail;
  let built = b.built[level];
  if (built) return built;
  const g = new BufferGeometry();
  // Only the vertices this level uses (compacted), so the far level costs little.
  const src = b.levels[level];
  const map = new Int32Array(b.pos.length / 3).fill(-1);
  let n = 0;
  for (let k = 0; k < src.length; k++) if (map[src[k]] < 0) map[src[k]] = n++;
  const pos = new Float32Array(n * 3);
  const nor = new Int8Array(n * 3);
  const reg = new Uint8Array(n);
  const ji = new Uint8Array(n * 4);
  const jw = new Uint8Array(n * 4);
  const di = new Uint8Array(n * 4);
  const dw = new Uint8Array(n * 4);
  for (let k = 0; k < map.length; k++) {
    const m = map[k];
    if (m < 0) continue;
    for (let c = 0; c < 3; c++) {
      pos[m * 3 + c] = b.pos[k * 3 + c];
      nor[m * 3 + c] = b.nor[k * 3 + c];
    }
    reg[m] = b.reg[k];
    for (let c = 0; c < 4; c++) {
      ji[m * 4 + c] = b.ji[k * 4 + c];
      jw[m * 4 + c] = b.jw[k * 4 + c];
      di[m * 4 + c] = b.di[k * 4 + c];
      dw[m * 4 + c] = b.dw[k * 4 + c];
    }
  }
  const idx = n > 65535 ? new Uint32Array(src.length) : new Uint16Array(src.length);
  for (let k = 0; k < src.length; k++) idx[k] = map[src[k]];
  if (b.uv && b.col) {
    // textured: the UVs; and the far levels (welded, below texLevels) their colour per vertex instead
    const uv = new Uint16Array(n * 2);
    const col = new Uint8Array(n * 3);
    for (let k = 0; k < map.length; k++) {
      const m = map[k];
      if (m < 0) continue;
      uv[m * 2] = b.uv[k * 2];
      uv[m * 2 + 1] = b.uv[k * 2 + 1];
      col[m * 3] = b.col[k * 3];
      col[m * 3 + 1] = b.col[k * 3 + 1];
      col[m * 3 + 2] = b.col[k * 3 + 2];
    }
    g.setAttribute("uv", new BufferAttribute(uv, 2, true));
    g.setAttribute("_col", new BufferAttribute(col, 3, true));
    g.setAttribute("_tex", new BufferAttribute(new Uint8Array(n).fill(level >= b.texLevels ? 1 : 0), 1));
  }
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("normal", new BufferAttribute(nor, 3, true));
  g.setAttribute("_part", new BufferAttribute(reg, 1));
  g.setAttribute("_dynidx", new BufferAttribute(di, 4));
  g.setAttribute("_dynw", new BufferAttribute(dw, 4, true));
  g.setAttribute("skinIndex", new BufferAttribute(ji, 4));
  g.setAttribute("skinWeight", new BufferAttribute(jw, 4, true));
  g.setIndex(new BufferAttribute(idx, 1));
  g.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.6);
  built = { geometry: g, rest: b.rest, prop: PROPORTIONS[b === bodies.m ? "m" : "f"], scale: 1, triangles: src.length / 3 };
  b.built[level] = built;
  return built;
}

// ── Clips ───────────────────────────────────────────────────────────────────

const _a = new Quaternion();
const _b = new Quaternion();

function unpack(v: number, out: Quaternion): Quaternion {
  const big = v & 3;
  const c = [0, 0, 0, 0];
  let sh = 2;
  let s = 0;
  for (let k = 0; k < 4; k++) {
    if (k === big) continue;
    const u = (((v >>> sh) & 1023) / 1023 - 0.5) * 2 * Math.SQRT1_2;
    c[k] = u;
    s += u * u;
    sh += 10;
  }
  c[big] = Math.sqrt(Math.max(0, 1 - s));
  return out.set(c[0], c[1], c[2], c[3]);
}

/**
 * Sample a clip at `time` (looping clips wrap; others hold their ends) into
 * per-bone quaternions (`q`: BONES.length × 4) and the hips' offset, added in by
 * weight `w` (blend several clips by calling with weights summing to 1, then
 * normalise: mocapNormalise). Only bones in `mask` (or all when null).
 */
export function sampleClip(c: MocapClip, time: number, w: number, q: Float32Array, hips: Vector3 | null, mask: Uint8Array | null = null): void {
  if (w <= 0) return;
  let f = time * c.fps;
  if (c.loop) {
    const n = c.n - 1;
    f = ((f % n) + n) % n;
  } else f = Math.max(0, Math.min(c.n - 1, f));
  const f0 = Math.floor(f);
  const f1 = Math.min(c.n - 1, f0 + 1);
  const u = f - f0;
  const K = KEEP.length;
  for (let j = 0; j < K; j++) {
    const bi = KEEP[j];
    if (mask && !mask[bi]) continue;
    unpack(c.q[f0 * K + j], _a);
    unpack(c.q[f1 * K + j], _b);
    _a.slerp(_b, u);
    const o = bi * 4;
    // Keep every addition in one hemisphere so the blend doesn't cancel out.
    const d = q[o] * _a.x + q[o + 1] * _a.y + q[o + 2] * _a.z + q[o + 3] * _a.w;
    const s = d < 0 ? -w : w;
    q[o] += _a.x * s;
    q[o + 1] += _a.y * s;
    q[o + 2] += _a.z * s;
    q[o + 3] += _a.w * s;
  }
  if (hips) {
    const h0 = f0 * 3;
    const h1 = f1 * 3;
    hips.x += ((c.hips[h0] + (c.hips[h1] - c.hips[h0]) * u) / 10000) * w;
    hips.y += ((c.hips[h0 + 1] + (c.hips[h1 + 1] - c.hips[h0 + 1]) * u) / 10000) * w;
    hips.z += ((c.hips[h0 + 2] + (c.hips[h1 + 2] - c.hips[h0 + 2]) * u) / 10000) * w;
  }
}

/** Does this game bone come from the clips? */
export function carried(bi: number): boolean {
  return SLOT[bi] >= 0;
}
