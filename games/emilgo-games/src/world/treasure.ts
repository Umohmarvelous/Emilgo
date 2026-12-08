// Treasure Hunt on screen (v5): what game/modules/treasure.ts decides, drawn,
// heard and shown.
//
//   world    the boxes (wooden chests with iron bands; open ones lie open), a
//            treasure on the ground (a gold relic turning over a gold light),
//            treasures carried (small ones circling the carrier's head), the
//            upload machine (an ATM-like kiosk with a scanning screen and a
//            beacon you can see across the map) and its ring of light
//   moments  a box opened (a gold flash if it held one), a body that drops
//            its treasures (they burst out and fall round it), the upload
//            (the ring fills as it goes, the screen's bar with it)
//   HUD      the hold prompt (open a box), the objective line, the upload
//            panel in the middle of the screen, the map's marks and the
//            compass's pin
//
// Draws: 2 for the boxes, 1 for the relics, 2 for their glows, 6 for the
// machine (hidden past 260 m but for its beacon). Nothing allocated per frame.
//
// v7 (12 Nov, the owner: "no hint of where the treasures are"): no beams, no
// chests on the map, no compass to them. A closed box shows only by its own look
// and, close up and in sight (ORBIT_RANGE), a shining orbit of sparks round it
// (two crossed rings, one draw); real and empty boxes look the same.
//
// v7 (H3): the five treasures are things (TREASURE_KINDS: a diamond, gold bars,
// silver bars, an emerald, a ruby), each its own model (one draw each, hidden
// unless out). Found, it rises out of its chest and hangs there a moment before
// it goes with its finder; the feed names it; a strip under the objective shows
// which of the five you carry (lit) and your squad carries (ringed).

import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Euler,
  Group,
  IcosahedronGeometry,
  OctahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  RingGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";

import { TREASURE, TREASURE_KINDS, type TreasureKind } from "../config";
import type { Sound } from "../audio/sound";
import type { Match } from "../game/core/match";
import type { MatchEvent } from "../game/core/module";
import type { GadgetsModule } from "../game/modules/gadgets";
import type { TreasureModule } from "../game/modules/treasure";
import type { ItemPin } from "../ui/hud";
import type { MapMark } from "../ui/minimap";
import type { PlayHudState } from "../ui/play";
import type { Hud } from "../ui/hud";
import { el } from "../ui/dom";
import { africaMesh, type AfricaMesh } from "../assets/africa";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { warmUp } from "../graphics/warm";
import type { Tier } from "../graphics/tiers";
import { t } from "../ui/i18n";
import { merge, part } from "./geo";
import { TrapFlares } from "./trapFlare";
import { isReal, REAL_KINDS, SPRITE_FRAMES, treasureGeometry, treasureMaterial, treasureSheet } from "./treasureModels";
import { TREASURE_EXPOSE } from "../game/modules/treasure";
import type { Contestant } from "../game/core/body";

/** v7: a treasure's kind, by its index. */
export function kindOf(i: number): TreasureKind {
  return TREASURE_KINDS[((i % TREASURE_KINDS.length) + TREASURE_KINDS.length) % TREASURE_KINDS.length];
}

export interface TreasureViewOptions {
  hud: Hud;
  sound: Sound | null;
  /** Your body's index. */
  me: number;
  /** The UI layer (the upload panel goes there). */
  layer: HTMLElement;
  /** Graphics tier: Medium and up draw the boxes as a scanned CC0 chest (the site's model library). */
  tier: Tier;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();
const _up = new Vector3(0, 1, 0);
const _e = new Euler();

/** v7: what each kind of treasure is called (the feed). */
export const TREASURE_KIND_NAME: Record<TreasureKind, string> = {
  diamond: "the diamond", gold: "the gold bar", silver: "the silver bar", emerald: "the emerald", ruby: "the ruby",
  sapphire: "the sapphire", pearl: "the pearls", crown: "the crown", amethyst: "the amethyst",
};

/** Boxes drawn within this of the camera. */
const BOX_RANGE = 140;
/** The machine's body drawn within this; its beacon always. */
const MACHINE_RANGE = 260;
/** v7 (H6): an upload's pulse: how often, how long it rolls, how far out. */
const PULSE_EVERY = 2;
const PULSE_LIFE = 1.8;
const PULSE_REACH = 70;
/** v7: a find hangs over its chest this long (rising, then bobbing) before it goes with its finder. */
const RISE_S = 2.6;
/** v8 (B4): how long a chest takes to open (the lock pops, the lid swings back and bounces). */
const OPEN_S = 1.1;
/** v8 (B4): the find rises once the lid is up. */
const RISE_DELAY = 0.22;
/** v8 (B4): chests opening at once, drawn on their own (the rest are instanced). */
const MAX_OPENING = 4;
const MAX_GLOWS = 16;
/** v7 (H8): Fool's Gold drawn at once. */
const MAX_FAKES = 4;
/** v7: a closed box's orbit drawn within this, when the eye can see it (checked every SIGHT_EVERY s a box). */
const ORBIT_RANGE = 35;
const SIGHT_EVERY = 0.3;
const MAX_ORBITS = 8;

// ── The things ──────────────────────────────────────────────────────────────

/** A wooden chest with iron bands and a brass lock; `open` lies its lid back. */
/**
 * v7 (3.2, the owner: "beautify these boxes to look realistic like a real one"): a treasure chest in three parts, so
 * the lid can rattle and swing: the body (hollow: a dark floor, planked walls, iron corner brackets and straps with
 * rivets, rope handles' iron rings, a hasp's staple), the lid (a curved slatted half-barrel with its straps and the
 * hasp, built hinged at its back edge: y 0, z 0, closing toward +z), and the padlock. Every part carries a uv
 * (projected on its own facing) for the shared wood grain (chestMaterial).
 */
export const CHEST = { w: 0.8, d: 0.5, h: 0.36 } as const;
const C_WOOD = [0x7a4e2b, 0x6c4326, 0x845632, 0x744a29];
const C_IRON = 0x2b2c2f;
const C_RIVET = 0x4a4c50;
const C_BRASS = 0xc9a03a;

/** uv from position, by each face's own facing (flat shaded, so every vertex of a face shares its normal). */
function projectUv(g: BufferGeometry, k = 2.4): BufferGeometry {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // The grain runs along the planks: along x on the front, back and top, along z on the ends.
    const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, y] : [x, y];
    uv[i * 2] = u * k;
    uv[i * 2 + 1] = v * k * 3;
  }
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return g;
}

export function chestBody(): BufferGeometry {
  const { w, d, h } = CHEST;
  const t = 0.03;
  const parts: BufferGeometry[] = [
    // The floor inside (dark), the plinth under it.
    part(new BoxGeometry(w - 2 * t, 0.03, d - 2 * t), 0x22160c, { p: [0, 0.05, 0] }),
    part(new BoxGeometry(w + 0.02, 0.035, d + 0.02), 0x4a2e19, { p: [0, 0.0175, 0] }),
  ];
  // The walls: three planks a side, each its own shade, a hair apart.
  const rows = 3;
  const ph = (h - 0.035) / rows;
  for (let r = 0; r < rows; r++) {
    const y = 0.035 + ph * (r + 0.5);
    const c = (k: number) => C_WOOD[(r * 2 + k) % C_WOOD.length];
    parts.push(
      part(new BoxGeometry(w, ph - 0.006, t), c(0), { p: [0, y, d / 2 - t / 2] }),
      part(new BoxGeometry(w, ph - 0.006, t), c(1), { p: [0, y, -d / 2 + t / 2] }),
      part(new BoxGeometry(t, ph - 0.006, d - 2 * t), c(2), { p: [w / 2 - t / 2, y, 0] }),
      part(new BoxGeometry(t, ph - 0.006, d - 2 * t), c(3), { p: [-w / 2 + t / 2, y, 0] }),
    );
  }
  // Iron: an L bracket up each corner, two straps down the front and back with their rivets, a band round the foot.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      parts.push(
        part(new BoxGeometry(0.07, h, 0.008), C_IRON, { p: [sx * (w / 2 - 0.03), h / 2, sz * (d / 2 + 0.004)] }),
        part(new BoxGeometry(0.008, h, 0.07), C_IRON, { p: [sx * (w / 2 + 0.004), h / 2, sz * (d / 2 - 0.03)] }),
      );
    }
  for (const sz of [-1, 1]) {
    for (const x of [-0.2, 0.2]) {
      parts.push(part(new BoxGeometry(0.05, h, 0.008), C_IRON, { p: [x, h / 2, sz * (d / 2 + 0.006)] }));
      for (let r = 0; r < 3; r++) parts.push(part(new BoxGeometry(0.016, 0.016, 0.01), C_RIVET, { p: [x, 0.07 + r * 0.11, sz * (d / 2 + 0.012)] }));
    }
    parts.push(part(new BoxGeometry(w + 0.016, 0.03, 0.008), C_IRON, { p: [0, 0.05, sz * (d / 2 + 0.006)] }));
  }
  // The ends: an iron ring handle on a plate.
  for (const sx of [-1, 1]) {
    parts.push(part(new BoxGeometry(0.008, 0.07, 0.12), C_IRON, { p: [sx * (w / 2 + 0.006), h * 0.62, 0] }));
    parts.push(part(new TorusGeometry(0.045, 0.007, 4, 12, Math.PI), C_RIVET, { p: [sx * (w / 2 + 0.014), h * 0.62 + 0.01, 0], r: [Math.PI, Math.PI / 2, 0] }));
  }
  // The hasp's staple on the front, under the lid's edge.
  parts.push(part(new BoxGeometry(0.05, 0.05, 0.012), C_IRON, { p: [0, h - 0.04, d / 2 + 0.008] }));
  return projectUv(merge(parts));
}

export function chestLid(): BufferGeometry {
  const { w, d } = CHEST;
  const R = d / 2;
  const parts: BufferGeometry[] = [];
  // Five slats round the curve, a hair apart, each its own shade; the half-round ends.
  const slats = 5;
  for (let k = 0; k < slats; k++) {
    const a0 = (k / slats) * Math.PI + 0.012;
    const len = Math.PI / slats - 0.024;
    parts.push(part(new CylinderGeometry(R, R, w - 0.04, 3, 1, true, a0, len), C_WOOD[k % C_WOOD.length], { r: [0, 0, Math.PI / 2] }));
    parts.push(part(new CylinderGeometry(R - 0.025, R - 0.025, w - 0.04, 3, 1, true, a0, len), 0x3a2414, { r: [0, 0, Math.PI / 2] }));
  }
  for (const sx of [-1, 1]) parts.push(part(new CylinderGeometry(R, R, 0.02, 12, 1, false, 0, Math.PI), C_WOOD[1], { r: [0, 0, Math.PI / 2], p: [sx * (w / 2 - 0.01), 0, 0] }, 0.9));
  // Iron: the straps over the curve (in line with the body's), a band at each end, the hasp hanging over the front.
  for (const x of [-0.2, 0.2]) parts.push(part(new CylinderGeometry(R + 0.006, R + 0.006, 0.05, 12, 1, true, 0, Math.PI), C_IRON, { r: [0, 0, Math.PI / 2], p: [x, 0, 0] }));
  for (const sx of [-1, 1]) parts.push(part(new CylinderGeometry(R + 0.005, R + 0.005, 0.03, 12, 1, true, 0, Math.PI), C_IRON, { r: [0, 0, Math.PI / 2], p: [sx * (w / 2 - 0.02), 0, 0] }));
  parts.push(part(new BoxGeometry(0.06, 0.1, 0.012), C_IRON, { p: [0, -0.03, R + 0.01] }));
  parts.push(part(new BoxGeometry(0.02, 0.02, 0.014), C_RIVET, { p: [0, 0.008, R + 0.016] }));
  // Hinged at its back edge: the back of the curve at the origin, the lid reaching forward along +z.
  return projectUv(merge(parts).translate(0, 0, R));
}

/** The padlock (brass body, iron shackle), about the shackle's top at its origin. */
export function chestLock(): BufferGeometry {
  return projectUv(
    merge([
      part(new BoxGeometry(0.07, 0.065, 0.028), C_BRASS, { p: [0, -0.06, 0] }, 1.05),
      part(new BoxGeometry(0.012, 0.022, 0.03), 0x3a2e14, { p: [0, -0.066, 0.001] }),
      part(new TorusGeometry(0.022, 0.006, 4, 10, Math.PI), 0x8a8e94, { p: [0, -0.028, 0] }),
    ]),
  );
}

/** Where the padlock hangs on a closed chest (the hasp's staple). */
const LOCK_AT: [number, number, number] = [0, CHEST.h - 0.01, CHEST.d / 2 + 0.024];
/** The lid swung open this far (radians, back past upright). */
export const LID_OPEN = 1.95;
/** v11: the downloaded chest's lid seam (m up, at its 0.8 m width) and its hinge's distance behind the middle. */
const CHEST_SEAM = 0.447;
const CHEST_HINGE_Z = 0.185;
/** v8 (B4): where the popped lock lies in front of an open chest. */
const LOCK_REST: [number, number, number] = [0.12, 0.016, CHEST.d / 2 + 0.16];

/** A whole chest in one geometry, closed (the lock on) or open (the lid back, the lock in the dirt in front). */
export function chestGeometry(open: boolean): BufferGeometry {
  const { d, h } = CHEST;
  const lid = chestLid().applyMatrix4(new Matrix4().makeRotationX(open ? -LID_OPEN : 0)).translate(0, h, -d / 2);
  const lock = chestLock();
  if (open) lock.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(Math.PI / 2, 0, 0.6))).translate(...LOCK_REST);
  else lock.translate(...LOCK_AT);
  return merge([chestBody(), lid, lock], true);
}

let woodTex: CanvasTexture | null = null;
/** The chest's wood: grain, growth rings and a few knots, drawn once (256²), light so the vertex colours lead. */
function woodGrain(): CanvasTexture | null {
  if (woodTex) return woodTex;
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#ece4d8";
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Long grain lines, wavering.
  for (let k = 0; k < 90; k++) {
    const y0 = rnd() * 256;
    const a = 0.05 + rnd() * 0.16;
    g.strokeStyle = `rgba(70, 40, 18, ${a.toFixed(3)})`;
    g.lineWidth = 0.6 + rnd() * 1.6;
    g.beginPath();
    for (let x = -4; x <= 260; x += 8) {
      const y = y0 + Math.sin(x * 0.03 + k) * 2.2 + Math.sin(x * 0.11 + k * 3) * 0.8;
      if (x < 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // Knots: dark rings with the grain bending round them.
  for (let k = 0; k < 3; k++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    for (let r = 9; r > 1; r -= 2) {
      g.strokeStyle = `rgba(60, 32, 12, ${(0.12 + (9 - r) * 0.04).toFixed(2)})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(x, y, r * 2.2, r * 0.8, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }
  // Wear: a light speckle.
  for (let k = 0; k < 900; k++) {
    g.fillStyle = `rgba(255, 255, 255, ${(rnd() * 0.08).toFixed(3)})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1);
  }
  woodTex = new CanvasTexture(cv);
  woodTex.wrapS = woodTex.wrapT = RepeatWrapping;
  woodTex.colorSpace = SRGBColorSpace;
  woodTex.anisotropy = 4;
  return woodTex;
}

/** The chests' material: vertex colours over the wood grain (the decoys use it too, so they look the same). */
export function chestMaterial(): MeshLambertMaterial {
  const map = woodGrain();
  return new MeshLambertMaterial({ vertexColors: true, ...(map ? { map } : {}) });
}

/** v7 (H3): each treasure's model, about 0.3 m across, resting on y 0; and how it glows (its material's emissive). */
function kindGeometry(k: TreasureKind): BufferGeometry {
  const bars = (c: number) =>
    merge([
      ...[-0.052, 0.052].map((x) => part(new CylinderGeometry(0.05, 0.068, 0.07, 4, 1).rotateY(Math.PI / 4), c, { p: [x, 0.035, 0], s: [1, 1, 1.9] })),
      part(new CylinderGeometry(0.05, 0.068, 0.07, 4, 1).rotateY(Math.PI / 4), c, { p: [0, 0.105, 0], r: [0, Math.PI / 2, 0], s: [1, 1, 1.9] }, 1.1),
    ]);
  const brilliant = (c: number, r: number) =>
    merge([
      part(new CylinderGeometry(r, 0, r * 1.25, 8, 1), c, { p: [0, r * 0.625, 0] }),
      part(new CylinderGeometry(r * 0.62, r, r * 0.42, 8, 1), c, { p: [0, r * 1.46, 0] }, 1.15),
    ]);
  const step = (c: number) =>
    merge([
      part(new CylinderGeometry(0.1, 0.1, 0.26, 8, 1).rotateY(Math.PI / 8), c, { p: [0, 0.13, 0], s: [1, 1, 0.62] }),
      part(new CylinderGeometry(0.075, 0.075, 0.27, 8, 1).rotateY(Math.PI / 8), c, { p: [0, 0.13, 0.02], s: [1, 1, 0.62] }, 1.3),
    ]);
  switch (k) {
    case "diamond": return brilliant(0xd8f2ff, 0.15);
    case "gold": return bars(0xffc83a);
    case "silver": return bars(0xd9dde2);
    case "emerald": return step(0x1fbf6a);
    case "ruby": return merge([part(new IcosahedronGeometry(0.13, 0), 0xe0203a, { p: [0, 0.13, 0], s: [1, 1.15, 1] })]);
    case "sapphire": return merge([part(new IcosahedronGeometry(0.13, 0), 0x2050e0, { p: [0, 0.13, 0], s: [1, 1.15, 1] })]);
    case "pearl": return merge([part(new IcosahedronGeometry(0.12, 2), 0xf4efe6, { p: [0, 0.12, 0] })]);
    case "amethyst": return step(0x9a4ae0);
    case "crown":
      return merge([
        part(new CylinderGeometry(0.14, 0.14, 0.08, 12, 1, true), 0xffc83a, { p: [0, 0.04, 0] }),
        ...[0, 1, 2, 3, 4].map((j) => part(new CylinderGeometry(0, 0.035, 0.1, 4), 0xffc83a, { p: [Math.cos((j / 5) * Math.PI * 2) * 0.13, 0.13, Math.sin((j / 5) * Math.PI * 2) * 0.13] })),
        part(new IcosahedronGeometry(0.03, 0), 0xe0203a, { p: [0, 0.05, 0.14] }),
      ]);
  }
}
const KIND_GLOW: Record<TreasureKind, number> = {
  diamond: 0x4a6a8a, gold: 0x7a4a00, silver: 0x4a4f55, emerald: 0x0a5a2a, ruby: 0x6a0a14, sapphire: 0x0a1a6a, pearl: 0x5a5650, crown: 0x7a4a00, amethyst: 0x3a1060,
};
/** v7: a treasure's colour on the HUD's strip and the light it rises in. */
export const KIND_COLOUR: Record<TreasureKind, string> = {
  diamond: "#cfefff", gold: "#ffc83a", silver: "#d9dde2", emerald: "#2fd47e", ruby: "#f0304a", sapphire: "#4a7af0", pearl: "#f4efe6", crown: "#ffc83a", amethyst: "#b06af0",
};
/** v7: a treasure's icon (the HUD's strip), 24 × 24. */
export function kindIcon(k: TreasureKind, size = 22): string {
  const c = KIND_COLOUR[k];
  const body =
    k === "diamond" ? `<path d="M6 4h12l4 5-10 12L2 9z" fill="${c}"/><path d="M2 9h20M9 4l3 5 3-5M7 9l5 12 5-12" fill="none" stroke="#6f9fbf" stroke-width="1"/>` :
    k === "gold" || k === "silver" ? `<path d="M2 20l2-5h7l2 5zM11 20l2-5h7l2 5zM6.5 14l2-5h7l2 5z" fill="${c}" stroke="#0006" stroke-width=".8"/>` :
    k === "emerald" || k === "amethyst" ? `<path d="M8 3h8l4 4v10l-4 4H8l-4-4V7z" fill="${c}"/><path d="M9.5 6.5h5l2 2v7l-2 2h-5l-2-2v-7z" fill="#fff" opacity=".35"/>` :
    k === "pearl" ? `<circle cx="12" cy="12" r="8" fill="${c}"/><circle cx="9.5" cy="9.5" r="2.5" fill="#fff"/>` :
    k === "crown" ? `<path d="M3 18l1-10 5 4 3-7 3 7 5-4 1 10z" fill="${c}" stroke="#0006" stroke-width=".8"/>` :
    `<path d="M12 2l9 5v10l-9 5-9-5V7z" fill="${c}"/><path d="M12 6l5 3v6l-5 3-5-3V9z" fill="#fff" opacity=".3"/>`;
  return `<svg class="ico tk" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** The upload machine: an ATM-like kiosk on a plinth, scanner posts either side. Faces +z. */
function machineGeometry(): BufferGeometry {
  const steel = 0x8f979f;
  const gun = 0x2b2f35;
  const black = 0x15181c;
  return merge([
    part(new BoxGeometry(2.6, 0.16, 1.6), 0x8a8780, { p: [0, 0.08, 0] }),
    part(new BoxGeometry(1.0, 1.85, 0.78), gun, { p: [0, 0.16 + 0.925, -0.05] }),
    // The steel fascia, the screen's hood, the shelf and keypad.
    part(new BoxGeometry(0.9, 1.25, 0.04), steel, { p: [0, 0.16 + 0.95, 0.35] }),
    part(new BoxGeometry(0.82, 0.08, 0.2), black, { p: [0, 1.66, 0.42] }),
    part(new BoxGeometry(0.78, 0.05, 0.32), steel, { p: [0, 0.98, 0.5] }, 0.9),
    part(new BoxGeometry(0.3, 0.04, 0.2), black, { p: [0.15, 1.02, 0.5], r: [0.25, 0, 0] }),
    part(new BoxGeometry(0.16, 0.035, 0.03), black, { p: [-0.22, 0.86, 0.38] }),
    part(new BoxGeometry(0.34, 0.03, 0.03), black, { p: [0, 0.6, 0.38] }),
    // The header.
    part(new BoxGeometry(1.08, 0.36, 0.86), black, { p: [0, 2.2, -0.04] }),
    // The scanner posts.
    ...[-1.15, 1.15].flatMap((x) => [
      part(new BoxGeometry(0.14, 2.1, 0.14), gun, { p: [x, 1.21, 0.2] }),
      part(new BoxGeometry(0.2, 0.08, 0.2), black, { p: [x, 2.3, 0.2] }),
    ]),
  ]);
}

/** The machine's lit parts (unlit material): the header's sign, the card slot, the posts' strips. */
function machineLitGeometry(): BufferGeometry {
  return merge([
    part(new BoxGeometry(0.98, 0.12, 0.01), 0x38d6ff, { p: [0, 2.2, 0.395] }),
    part(new BoxGeometry(0.12, 0.012, 0.01), 0x59ff8e, { p: [-0.22, 0.86, 0.397] }),
    ...[-1.15, 1.15].map((x) => part(new BoxGeometry(0.03, 1.8, 0.01), 0x38d6ff, { p: [x, 1.2, 0.275] })),
  ]);
}

// ── Shaders ─────────────────────────────────────────────────────────────────

const SCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** The kiosk's screen: a grid, a scan line, a radar sweep; the upload's bar; green while it uploads. */
const SCREEN_FRAG = /* glsl */ `
uniform float time;
uniform float prog;
uniform float act;
varying vec2 vUv;
void main() {
  vec3 tint = mix(vec3(0.2, 0.8, 1.0), vec3(0.35, 1.0, 0.5), act);
  vec3 col = mix(vec3(0.015, 0.05, 0.1), vec3(0.015, 0.08, 0.04), act);
  vec2 g = abs(fract(vUv * vec2(16.0, 12.0)) - 0.5);
  col += tint * smoothstep(0.46, 0.5, max(g.x, g.y)) * 0.18;
  float s = fract(time * (0.4 + act * 0.8));
  col += tint * exp(-abs(vUv.y - (1.0 - s)) * 40.0) * 0.8;
  vec2 c = vUv - vec2(0.5, 0.6);
  c.x *= 1.35;
  float w = fract(time * 0.6);
  col += tint * smoothstep(0.012, 0.0, abs(length(c) - w * 0.35)) * (1.0 - w);
  float bar = step(0.12, vUv.x) * step(vUv.x, 0.88) * step(0.1, vUv.y) * step(vUv.y, 0.18);
  col += tint * bar * 0.12 + vec3(0.4, 1.0, 0.5) * bar * step(vUv.x, 0.12 + 0.76 * prog);
  col *= 0.85 + 0.15 * sin(vUv.y * 300.0);
  gl_FragColor = vec4(col, 1.0);
}`;

const FLAT_VERT = /* glsl */ `
varying vec2 vP;
void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** The ring: dashes that turn; the arc so far of an upload, bright green; `state` 0 idle, 1 someone near, 2 uploading. */
const RING_FRAG = /* glsl */ `
uniform float time;
uniform float prog;
uniform float state;
uniform float rad;
varying vec2 vP;
void main() {
  float a = atan(vP.y, vP.x) / 6.2831853 + 0.5;
  float r = length(vP) / rad;
  vec3 tint = state > 1.5 ? vec3(0.35, 1.0, 0.5) : state > 0.5 ? vec3(1.0, 0.72, 0.2) : vec3(0.2, 0.8, 1.0);
  float dash = step(0.35, fract(a * 36.0 + time * (0.15 + state * 0.2)));
  float edge = smoothstep(0.0, 0.25, 1.0 - abs(r - 0.985) / 0.015);
  float done = step(a, prog) * step(1.5, state);
  vec3 col = tint * (0.35 + 0.65 * dash) * edge + vec3(0.35, 1.0, 0.5) * done * edge * 1.2;
  col *= 0.75 + 0.25 * sin(time * 4.0);
  gl_FragColor = vec4(col, 1.0);
}`;
/** The ground inside the ring: a scan wave going out, faint. */
const DISC_FRAG = /* glsl */ `
uniform float time;
uniform float state;
uniform float rad;
varying vec2 vP;
void main() {
  float r = length(vP) / rad;
  vec3 tint = state > 1.5 ? vec3(0.35, 1.0, 0.5) : state > 0.5 ? vec3(1.0, 0.72, 0.2) : vec3(0.2, 0.8, 1.0);
  float w = fract(time * (0.35 + state * 0.25));
  float wave = smoothstep(0.06, 0.0, abs(r - w)) * (1.0 - w);
  float rim = smoothstep(0.6, 1.0, r) * 0.18;
  gl_FragColor = vec4(tint * (wave * 0.5 + rim) * (1.0 - smoothstep(0.98, 1.0, r)), 1.0);
}`;

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vC;
void main() {
  vUv = uv;
  vC = instanceColor;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
/** A column of light: bright at the foot, gone by the top (its colour carries its strength). */
const COLUMN_FRAG = /* glsl */ `
uniform float time;
varying vec2 vUv;
varying vec3 vC;
void main() {
  float up = pow(1.0 - vUv.y, 2.4);
  float band = 0.75 + 0.25 * sin(vUv.y * 22.0 - time * 3.0);
  gl_FragColor = vec4(vC * up * band * 0.6, 1.0);
}`;
/**
 * v7: a box's shining orbit: a thin ring with three comets of light racing round it, crackling. Per instance: r the
 * phase, g the speed, b the strength (it fades with distance).
 */
const ORBIT_FRAG = /* glsl */ `
uniform float time;
varying vec2 vUv;
varying vec3 vC;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float a = atan(p.y, p.x);
  float ring = exp(-pow((r - 0.8) / 0.04, 2.0));
  float sp = 2.0 + vC.g * 1.6;
  float glow = 0.0;
  for (int k = 0; k < 3; k++) {
    float head = time * sp + vC.r * 6.2831853 + float(k) * 2.0943951;
    float da = mod(head - a, 6.2831853);
    glow += exp(-da * 2.4);
  }
  float n = fract(sin(dot(floor(vec2(a * 24.0, time * 14.0)), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 col = mix(vec3(1.0, 0.72, 0.25), vec3(1.0, 0.95, 0.75), glow) * ring * (0.2 + 2.4 * glow) * (0.75 + 0.5 * n);
  gl_FragColor = vec4(col * vC.b, 1.0);
}`;
const BEACON_FRAG = /* glsl */ `
uniform float time;
uniform vec3 tint;
varying vec2 vUv;
void main() {
  float up = pow(1.0 - vUv.y, 1.6);
  float band = 0.8 + 0.2 * sin(vUv.y * 60.0 - time * 4.0);
  gl_FragColor = vec4(tint * up * band * 0.5, 1.0);
}`;
const BEACON_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function glowMaterial(vert: string, frag: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
}

function instanced(geo: BufferGeometry, mat: Material, n: number, colours = false): InstancedMesh {
  const m = new InstancedMesh(geo, mat, n);
  m.instanceMatrix.setUsage(DynamicDrawUsage);
  m.count = 0;
  m.frustumCulled = false;
  if (colours) {
    for (let i = 0; i < n; i++) m.setColorAt(i, _c.setRGB(0, 0, 0));
    m.instanceColor!.setUsage(DynamicDrawUsage);
  }
  return m;
}

/** A moment of light: a box that held a treasure, a body that dropped some. */
interface Flash {
  x: number;
  y: number;
  z: number;
  at: number;
  life: number;
  r: number;
}

/** A treasure in the air after its carrier fell: from the body to where it lands. */
interface Fall {
  x: number;
  y: number;
  z: number;
  at: number;
}

export class TreasureView {
  readonly group = new Group();
  private readonly o: TreasureViewOptions;
  private readonly closed: InstancedMesh;
  private readonly opened: InstancedMesh;
  /** v7 (H3): one model a treasure, by its index (hidden unless out). */
  private readonly relics: Mesh[] = [];
  /** v7 (H8): Fool's Gold lying loose: drawn as the treasure it copies (its kind's model and light). */
  private readonly fakes: Mesh[] = [];
  private readonly relicMats: Material[] = [];
  private readonly columns: InstancedMesh;
  private readonly glowRings: InstancedMesh;
  /** v7 (H3): finds rising over their chests: treasure index → when, and the box. */
  private readonly rising = new Map<number, { at: number; box: number }>();
  /** v7 (H3): the strip of the five (which you and your squad carry). */
  private readonly carry = el("div", "tr-carry");
  private carrySig = "";
  /** v7: the closed boxes' orbits, close up. */
  private readonly orbits: InstancedMesh;
  /** v7: per box, when its line of sight was last checked and whether it was clear. */
  private sightAt = new Float64Array(0);
  private sightOk = new Uint8Array(0);
  private readonly machine = new Group();
  private readonly beacon: Mesh;
  /** v7 (H10): over the bounty holder's head: a red diamond spinning inside a ring, seen by all. */
  private readonly bountyMark = new Group();
  private bountySaid = -99;
  /** v7 (H6): the ring and its disc (scaled as the ring narrows with the zone), and the upload's pulses. */
  private readonly ringParts: Mesh[] = [];
  private readonly pulses: Mesh[] = [];
  private pulseAt = -99;
  private readonly screenMat: ShaderMaterial;
  private readonly ringMat: ShaderMaterial;
  private readonly discMat: ShaderMaterial;
  private readonly mats: ShaderMaterial[] = [];
  private readonly flashes: Flash[] = [];
  /** v7 (H5): the flares of trapped chests gone off. */
  private readonly traps = new TrapFlares();
  private readonly falls = new Map<number, Fall>();
  private placed = false;
  /** v7 (3.2): the chests' material (wood grain under vertex colours). */
  private readonly chestMat: MeshLambertMaterial;
  /** v8 (B4): chests opening now: box index → when (the view's clock). */
  private readonly opening = new Map<number, number>();
  /** v8 (B4): the opening chests' parts (body, lid on its hinge, the lock), a few at a time. */
  private readonly openers: { root: Group; lid: Mesh; lock: Mesh }[] = [];
  /** v8 (B4): the line-up's slots last drawn lit (to pop the ones just found). */
  private carryLit = "";
  private time = 0;
  private gone = false;
  /** The upload panel (middle of the screen) and what it shows now. */
  private readonly panel = el("div", "tr-upload");
  private readonly panelTitle = el("b");
  private readonly panelFill = el("i");
  private readonly panelPct = el("span", "pct");
  private readonly panelNote = el("small");
  private panelSig = "";
  private beepAt = 0;
  /** v6: rivals already called out as carrying all but one (once each). */
  private readonly warned = new Set<number>();
  /** v8 (A10): solo finders exposed: where they found it, their name, until when (the view's own clock). */
  private exposed: { x: number; z: number; name: string; until: number }[] = [];

  constructor(o: TreasureViewOptions) {
    this.o = o;
    // v7 (3.2): the wooden chest at every tier (the scanned metal tool chest is gone: a decoy must look the same).
    const solid = chestMaterial();
    this.chestMat = solid;
    this.closed = instanced(chestGeometry(false), solid, TREASURE.boxes + 8);
    this.opened = instanced(chestGeometry(true), solid, TREASURE.boxes + 8);
    for (const k of TREASURE_KINDS) {
      // v8 (B4): the hunt's four as real objects (a gold bar, a silver bar, a brilliant-cut diamond, an emerald cut).
      const mat = isReal(k) ? treasureMaterial(k) : new MeshLambertMaterial({ vertexColors: true, emissive: KIND_GLOW[k] });
      this.relicMats.push(mat);
      const r = new Mesh(treasureGeometry(k) ?? kindGeometry(k), mat);
      r.visible = false;
      this.relics.push(r);
    }
    for (let k = 0; k < MAX_FAKES; k++) {
      const f = new Mesh(this.relics[0].geometry, this.relicMats[0]);
      f.visible = false;
      this.fakes.push(f);
    }
    const time = { value: 0 };
    const col = glowMaterial(GLOW_VERT, COLUMN_FRAG, { time });
    const ring = glowMaterial(GLOW_VERT, `uniform float time;\nvarying vec2 vUv;\nvarying vec3 vC;\nvoid main(){ gl_FragColor = vec4(vC * (0.8 + 0.2 * sin(time * 5.0)), 1.0); }`, { time });
    this.mats.push(col, ring);
    this.columns = instanced(new CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0), col, MAX_GLOWS, true);
    this.glowRings = instanced(new RingGeometry(0.9, 1, 40, 1).rotateX(-Math.PI / 2), ring, MAX_GLOWS, true);
    const orbit = glowMaterial(GLOW_VERT, ORBIT_FRAG, { time });
    this.mats.push(orbit);
    this.orbits = instanced(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), orbit, MAX_ORBITS * 2, true);
    this.group.add(this.closed, this.opened, ...this.relics, ...this.fakes, this.columns, this.glowRings, this.orbits, this.traps.group);
    // v8 (B4): the parts of a chest that opens in front of you: the body, the lid on its hinge, the lock.
    {
      const body = chestBody();
      const lid = chestLid();
      const lock = chestLock();
      for (let k = 0; k < MAX_OPENING; k++) {
        const root = new Group();
        const lidMesh = new Mesh(lid, solid);
        const lockMesh = new Mesh(lock, solid);
        lidMesh.position.set(0, CHEST.h, -CHEST.d / 2);
        root.add(new Mesh(body, solid), lidMesh, lockMesh);
        root.visible = false;
        this.openers.push({ root, lid: lidMesh, lock: lockMesh });
        this.group.add(root);
      }
    }
    // v11 (row 5, the owner: "chest model"): the downloaded chest once it has come (the drawn one till then).
    void africaMesh("chest", o.tier >= 2 ? 2 : o.tier === 1 ? 1 : 0, o.tier >= 1).then((m) => {
      if (m && !this.gone) this.useChestModel(m);
    });
    // The machine.
    const body = new Mesh(machineGeometry(), new MeshLambertMaterial({ vertexColors: true }));
    const lit = new Mesh(machineLitGeometry(), new MeshBasicMaterial({ vertexColors: true }));
    this.screenMat = new ShaderMaterial({ uniforms: { time, prog: { value: 0 }, act: { value: 0 } }, vertexShader: SCREEN_VERT, fragmentShader: SCREEN_FRAG });
    const screen = new Mesh(new PlaneGeometry(0.66, 0.5), this.screenMat);
    screen.position.set(0, 1.32, 0.375);
    screen.rotation.x = -0.12;
    const rad = { value: TREASURE.ring };
    this.ringMat = glowMaterial(FLAT_VERT, RING_FRAG, { time, prog: { value: 0 }, state: { value: 0 }, rad });
    this.discMat = glowMaterial(FLAT_VERT, DISC_FRAG, { time, state: { value: 0 }, rad });
    const ringMesh = new Mesh(new RingGeometry(TREASURE.ring - 0.35, TREASURE.ring, 128, 1).rotateX(-Math.PI / 2), this.ringMat);
    const disc = new Mesh(new CircleGeometry(TREASURE.ring, 64).rotateX(-Math.PI / 2), this.discMat);
    ringMesh.position.y = 0.07;
    disc.position.y = 0.05;
    ringMesh.renderOrder = disc.renderOrder = 2;
    this.ringParts.push(ringMesh, disc);
    this.machine.add(body, lit, screen, ringMesh, disc);
    // v11 (row 13) / B21: the downloaded "Sci-fi Terminal" (Tronin Dmitry, CC BY 4.0) once it has come, on the
    // drawn kiosk's plinth (the drawn kiosk till then). Its own screen and lights; the ring still shows the upload.
    void africaMesh("terminal", o.tier >= 2 ? 2 : o.tier === 1 ? 1 : 0, o.tier >= 1).then((m) => {
      if (!m || this.gone) return;
      const parts = m.parts.map((pt) => {
        const mesh = new Mesh(pt.geometry, pt.material);
        mesh.scale.setScalar(1.35);
        mesh.position.y = 0.16;
        mesh.castShadow = o.tier > 0;
        return mesh;
      });
      body.geometry.dispose();
      body.geometry = merge([part(new BoxGeometry(2.6, 0.16, 1.6), 0x8a8780, { p: [0, 0.08, 0] })]);
      lit.visible = false;
      screen.visible = false;
      this.machine.add(...parts);
    });
    // v7 (H6): while an upload runs, a pulse rolls out from the machine across the ground every PULSE_EVERY s.
    const pulseMat = new MeshBasicMaterial({ color: 0x5dffa0, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    for (let k = 0; k < 2; k++) {
      const pm = new Mesh(new RingGeometry(0.9, 1, 96, 1).rotateX(-Math.PI / 2), k ? pulseMat.clone() : pulseMat);
      pm.position.y = 0.12;
      pm.renderOrder = 3;
      pm.visible = false;
      pm.frustumCulled = false;
      this.pulses.push(pm);
      this.machine.add(pm);
    }
    {
      const red = new MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.95, depthWrite: false });
      const ring = new Mesh(new RingGeometry(0.34, 0.42, 32), new MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false, blending: AdditiveBlending, forceSinglePass: true }));
      this.bountyMark.add(new Mesh(new OctahedronGeometry(0.2), red), ring);
      this.bountyMark.visible = false;
      this.bountyMark.renderOrder = 4;
      this.group.add(this.bountyMark);
    }
    this.beacon = new Mesh(
      // From above the header up: it marks the spot from afar without hiding the kiosk close up.
      new CylinderGeometry(0.3, 0.45, 140, 12, 1, true).translate(0, 72.6, 0),
      glowMaterial(BEACON_VERT, BEACON_FRAG, { time, tint: { value: new Color(0.2, 0.8, 1.0) } }),
    );
    this.mats.push(this.screenMat, this.ringMat, this.discMat, this.beacon.material as ShaderMaterial);
    this.machine.visible = this.beacon.visible = false;
    this.group.add(this.machine, this.beacon);

    this.panel.dataset.ui = "1";
    const bar = el("div", "bar");
    bar.append(this.panelFill);
    const head = el("div", "head");
    head.append(this.panelTitle, this.panelPct);
    this.panel.append(head, bar, this.panelNote);
    o.layer.append(this.panel);
    this.carry.dataset.ui = "1";
    o.layer.append(this.carry);
  }

  private tm(m: Match): TreasureModule | null {
    return m.module<TreasureModule>("treasure");
  }

  /** The match's events since the last frame. */
  events(list: readonly MatchEvent[], m: Match, cam: Vector3): void {
    const tm = this.tm(m);
    if (!tm) return;
    const me = m.contestants[this.o.me];
    const hud = this.o.hud;
    const near = (x: number, z: number, range: number) => Math.max(0, 1 - Math.hypot(x - cam.x, z - cam.z) / range);
    const who = (id: string | null | undefined) => (id ? (m.get(id) ?? null) : null);
    let dropped: { name: string; n: number; mine: boolean } | null = null;
    let took: { v: Contestant | null; k: Contestant | null; n: number } | null = null;
    for (const e of list) {
      if (e.type === "tbounty") {
        // v7 (H10): the bounty moves with the lead.
        const c = who(e.id);
        if (c === me) {
          hud.pushFeed(t("You lead: there's a bounty on you"), "out");
          this.o.sound?.zoneAlert();
        } else if (c && this.time - this.bountySaid > 8) {
          this.bountySaid = this.time;
          hud.pushFeed(`${t("Bounty on")} ${c.name}${m.sameSquad(c, me) ? `: ${t("cover them")}` : ""}`, m.sameSquad(c, me) ? "out" : "info");
        }
        continue;
      }
      if (e.type === "bclaim") {
        const k = who(e.id);
        const v = who(e.tg);
        if (k === me) {
          hud.pushFeed(`${t("Bounty claimed!")} ${v ? v.name : ""}`, "safe");
          this.o.sound?.treasure(true);
        } else if (k && v) hud.pushFeed(`${k.name} ${t("claimed the bounty on")} ${v === me ? t("you") : v.name}`, m.sameSquad(k, me) ? "safe" : "info");
        continue;
      }
      if (e.type === "tpulse") {
        // v7 (H9): the carriers' pulse: a sonar sweep, and who is on every map.
        if (!e.who.length) continue;
        const mine = e.who.includes(me.index);
        this.o.sound?.talkingDrum();
        if (mine) hud.pushFeed(`${t("Carrying")} ${tm.pulseAt}+: ${t("you're on every map")}`, "out");
        else {
          const rivals = e.who.filter((i) => {
            const c = m.contestants[i];
            return !!c && !m.sameSquad(c, me);
          }).length;
          if (rivals) hud.pushFeed(`${t("Carriers' pulse")}: ${rivals} ${rivals === 1 ? t("carrier on the map") : t("carriers on the map")}`, "info");
        }
        continue;
      }
      if (e.type === "tbox") {
        const c = who(e.id);
        const b = tm.boxes[e.box];
        // v8 (B4): close enough to see: the lid opens on its own (the lock pops, the lid swings back, bounces).
        if (b && Math.hypot(b.x - cam.x, b.z - cam.z) < BOX_RANGE * 0.6 && this.opening.size < MAX_OPENING) this.opening.set(e.box, this.time);
        // v8 (B10): the lid heard: a heavy lid and its hinge (yours full, others' by how near).
        if (b) this.o.sound?.chest(c === me ? 1 : near(b.x, b.z, 40));
        if (e.found >= 0 && b) {
          this.flashes.push({ x: b.x, y: b.h, z: b.z, at: this.time, life: 2.2, r: 0.7 });
          this.o.sound?.treasure(c === me, near(b.x, b.z, 70));
          // v7 (H3): it rises out of the chest; the feed names it. (The count is read after the "tre" that follows.)
          this.rising.set(e.found, { at: this.time, box: e.box });
          const what = t(TREASURE_KIND_NAME[kindOf(e.found)]);
          // v8 (A9): the squad's count (found and kept: carried plus uploaded), one more for this find if not yet read.
          const q = m.squads[me.index];
          const n = Math.min(tm.need, tm.foundOf(m, q) + ((tm.treasures[e.found]?.holder ?? -1) >= 0 ? 0 : c && m.sameSquad(c, me) ? 1 : 0));
          if (c === me) {
            hud.pushFeed(`${t("You found")} ${what}! ${n}/${tm.need}`, "safe");
            this.o.sound?.voice.say(n >= tm.need ? "tre_all" : "tre_found");
          } else if (c && m.sameSquad(c, me)) {
            // v8 (A9): a teammate's find is the squad's.
            hud.pushFeed(`${t("Your teammate found")} ${what}! ${n}/${tm.need}`, "safe");
            this.o.sound?.voice.say(n >= tm.need ? "tre_all" : "tre_mate");
          } else if (c) hud.pushFeed(`${c.name} ${t("found")} ${what}`, "info");
        } else if (e.trap && b) {
          // v7 (H5): trapped: it shrieks and fires a red flare 30 m up; everyone near knows.
          this.traps.fire(b.x, b.h, b.z, this.time);
          this.flashes.push({ x: b.x, y: b.h, z: b.z, at: this.time, life: 1.2, r: 1.6 });
          this.o.sound?.shriek(c === me ? 1 : near(b.x, b.z, 160));
          if (c === me) hud.pushFeed(t("Trapped! A flare is up over you: move"), "out");
          else if (Math.hypot(b.x - me.x, b.z - me.z) < 220) hud.pushFeed(t("A trapped chest went off: someone's there"), "info");
        } else if (c === me) {
          this.o.sound?.empty();
          hud.pushFeed(t("Empty box"));
        }
      } else if (e.type === "tre") {
        const c = who(e.id);
        // v8 (A10): a solo player's find gives them away: a ping on every rival's map for TREASURE_EXPOSE s.
        if (e.how === "find" && c && tm.solo(m, c)) {
          if (c === me) {
            hud.pushFeed(`${t("Your find gave you away")}: ${t("you're on every map for")} ${TREASURE_EXPOSE} s`, "out");
            this.o.sound?.voice.say("tre_exposed");
          } else if (!m.sameSquad(c, me)) this.exposed.push({ x: e.x, z: e.z, name: c.name, until: this.time + TREASURE_EXPOSE });
        }
        // v8 (A10): a solo player's uploads taken by their killer.
        if (e.how === "up" && e.by) {
          const v = who(e.by);
          if (!took || took.v !== v || took.k !== c) {
            if (took) this.tookFeed(m, took);
            took = { v, k: c, n: 0 };
          }
          took.n++;
        }
        if (e.how === "drop") {
          // They burst out of the body and fall round it.
          this.falls.set(e.t, { x: c?.x ?? e.x, y: (c?.h ?? e.h) + 1.2, z: c?.z ?? e.z, at: this.time });
          if (!dropped && c) dropped = { name: c.name, n: 0, mine: c === me };
          if (dropped) dropped.n++;
          if (dropped?.n === 1) this.flashes.push({ x: e.x, y: e.h, z: e.z, at: this.time, life: 1.6, r: 2.4 });
        } else if (e.how === "loose") {
          // v7 (H7): pickpocketed: one flies out of the carrier's pack to the thief's feet.
          const by = who(e.by);
          const what = t(TREASURE_KIND_NAME[kindOf(e.t)]);
          this.falls.set(e.t, { x: c?.x ?? e.x, y: (c?.h ?? e.h) + 1.3, z: c?.z ?? e.z, at: this.time });
          this.flashes.push({ x: e.x, y: e.h, z: e.z, at: this.time, life: 0.9, r: 1.2 });
          this.o.sound?.treasure(by === me, by === me || c === me ? 1 : near(e.x, e.z, 50));
          if (c === me) {
            this.o.sound?.voice.say("tre_lost");
            hud.pushFeed(`${t("Pickpocketed!")} ${by ? `${by.name} ${t("knocked loose")}` : t("You lost")} ${what}`, "out");
          } else if (by === me) hud.pushFeed(`${t("Pickpocket!")} ${what} ${t("knocked loose")}`, "safe");
          else if (by && c) hud.pushFeed(`${by.name} ${t("pickpocketed")} ${c.name}`, m.sameSquad(by, me) ? "safe" : m.sameSquad(c, me) ? "out" : "info");
        } else if (e.how === "take") {
          if (c === me) {
            this.o.sound?.treasure(true);
            const n = tm.foundOf(m, m.squads[me.index]);
            hud.pushFeed(`${t("You took")} ${t(TREASURE_KIND_NAME[kindOf(e.t)])}! ${n}/${tm.need}`, "safe");
            if (n >= tm.need) this.o.sound?.voice.say("tre_all");
          }
        } else if (e.how === "up") {
          // v8 (A9): on the machine, under the uploader's name.
          this.flashes.push({ x: e.x, y: e.h + 1, z: e.z, at: this.time, life: 1.2, r: 1.4 });
        }
      } else if (e.type === "upl") {
        const c = who(e.id);
        if (!c) continue;
        if (e.how === "start") {
          // v7 (H6): the alarm, across the whole map.
          this.o.sound?.uploadAlarm();
          this.o.sound?.voice.say(c === me ? "tre_upload" : m.sameSquad(c, me) ? "tre_upload" : "tre_enemy_upload");
          if (c === me) hud.pushFeed(t("Uploading: stay in the ring"), "safe");
          else hud.pushFeed(`${m.sameSquad(c, me) ? t("Your teammate") : c.name} ${t("is uploading treasures")}${m.sameSquad(c, me) ? "" : `: ${t("stop them")}`}`, m.sameSquad(c, me) ? "safe" : "out");
        } else if (e.how === "stop") {
          if (c === me) hud.pushFeed(t("Upload stopped"), "out");
          else if (!m.sameSquad(c, me)) hud.pushFeed(t("Their upload was stopped"), "safe");
        } else {
          this.o.sound?.uploadBeep(1, true);
          // v8 (A9): a batch is on the machine: the squad's count.
          const up = tm.upOf(m, m.squads[c.index]);
          if (c === me || m.sameSquad(c, me)) hud.pushFeed(`${t("Uploaded")}: ${up}/${tm.need}`, "safe");
          else hud.pushFeed(`${c.name} ${t("uploaded")}: ${up}/${tm.need}`, "out");
        }
      }
    }
    if (took) this.tookFeed(m, took);
    if (dropped) {
      this.o.sound?.treasure(false, 0.6);
      if (dropped.mine) this.o.sound?.voice.say("tre_lost");
      hud.pushFeed(dropped.mine ? t("You dropped your treasures") : `${dropped.name} ${t("dropped")} ${dropped.n} ${dropped.n === 1 ? t("treasure") : t("treasures")}`, dropped.mine ? "out" : "info");
    }
  }

  /** v8 (A10): a killer took a solo player's uploaded treasures: say who, and how many. */
  private tookFeed(m: Match, x: { v: Contestant | null; k: Contestant | null; n: number }): void {
    const me = m.contestants[this.o.me];
    const hud = this.o.hud;
    if (!hud || !x.v || !x.k) return;
    const n = `${x.n} ${x.n === 1 ? t("uploaded treasure") : t("uploaded treasures")}`;
    if (x.v === me) {
      hud.pushFeed(`${x.k.name} ${t("took your")} ${n}`, "out");
      this.o.sound?.voice.say("tre_lost");
    } else if (x.k === me) hud.pushFeed(`${t("You took")} ${n} ${t("from")} ${x.v.name}`, "safe");
    else hud.pushFeed(`${x.k.name} ${t("took")} ${n} ${t("from")} ${x.v.name}`, m.sameSquad(x.k, me) ? "safe" : "info");
  }

  /** What interact would do here: open a box (held), or what the ring needs. */
  target(m: Match): (NonNullable<PlayHudState["target"]> & { d: number }) | null {
    const tm = this.tm(m);
    const me = m.contestants[this.o.me];
    if (!tm || me.status !== "alive" || m.phase !== "play") return null;
    if (tm.inRing(m, me)) {
      // v8 (A9): anyone carrying enough uploads it (a squad's member: any; solo: a batch).
      const need = tm.batchFor(m, me);
      const label =
        tm.uploader === me.index ? t("Uploading… stay in the ring") :
        tm.uploader >= 0 ? t("Wait: an upload is running") :
        tm.count[me.index] < need ? (tm.count[me.index] ? `${t("Carry")} ${need} ${t("to upload")} (${tm.count[me.index]}/${need})` : t("Nothing to upload")) : t("Uploading…");
      return { kind: "job", label, ico: "upload", progress: tm.uploader === me.index ? tm.uploaded / tm.uploadTime : 0, d: 0 };
    }
    const b = tm.boxFor(me);
    if (!b) return null;
    return { kind: "job", label: t("Hold to open the box"), ico: "chest", progress: tm.opening(me.index), d: Math.hypot(b.x - me.x, b.z - me.z) };
  }

  /** The objective line (top centre). */
  objectiveLine(m: Match): string {
    const tm = this.tm(m);
    if (!tm) return "";
    const me = m.contestants[this.o.me];
    // v8 (A9): a squad's count is found and kept (carried plus uploaded); uploaded shown when there are some.
    const q0 = m.squads[me.index];
    let best = 0;
    for (const q of new Set(m.squads)) if (q !== q0) best = Math.max(best, tm.foundOf(m, q));
    const mine = tm.foundOf(m, q0);
    const up = tm.upOf(m, q0);
    if (tm.uploader === me.index) return t("Uploading: stay in the ring");
    if (tm.uploader >= 0 && tm.uploader !== me.index) {
      const c = m.contestants[tm.uploader];
      return m.sameSquad(c, me) ? t("Protect your teammate at the machine") : `${t("Stop the upload at the machine")}!`;
    }
    if (tm.count[me.index] > 0 && tm.canUpload(m, me)) return `${t("Get to the machine and upload")} (${tm.count[me.index]})`;
    return `${t("Treasures")}: ${t("you")} ${mine}/${tm.need}${up ? ` (${up} ${t("up")})` : ""} · ${t("best rival")} ${best}`;
  }

  /** Every frame. Returns the compass's pin. */
  update(dt: number, m: Match, camera: PerspectiveCamera, marks: MapMark[]): { pin: ItemPin | null } {
    const tm = this.tm(m);
    if (!tm) return { pin: null };
    this.time += dt;
    for (const mat of this.mats) if (mat.uniforms.time) mat.uniforms.time.value = this.time;
    this.traps.update(this.time, camera.position);
    const me = m.contestants[this.o.me];
    const cam = camera.position;
    const p = tm.machine;
    if (p && !this.placed) {
      this.placed = true;
      // Facing the middle of the world, where most come from.
      const b = m.world.space.bounds;
      const yaw = Math.atan2((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z);
      this.machine.position.set(p.x, p.h, p.z);
      this.machine.rotation.y = yaw;
      this.beacon.position.set(p.x, p.h, p.z);
      this.beacon.visible = true;
    }

    // ── Boxes ──
    let nc = 0;
    let no = 0;
    // v8 (B4): the ones opening now are drawn from their parts.
    for (const o of this.openers) o.root.visible = false;
    let nop = 0;
    for (const [i, at] of this.opening) {
      const age = this.time - at;
      const b = tm.boxes[i];
      if (!b || age >= OPEN_S || nop >= this.openers.length) {
        this.opening.delete(i);
        continue;
      }
      this.poseOpening(this.openers[nop++], b, age);
    }
    for (const b of tm.boxes) {
      const dx = b.x - cam.x;
      const dz = b.z - cam.z;
      if (dx * dx + dz * dz > BOX_RANGE * BOX_RANGE) continue;
      if (this.opening.has(b.index)) continue;
      _m.compose(_p.set(b.x, b.h, b.z), _q.setFromAxisAngle(_up, b.index * 2.39), _s.set(1, 1, 1));
      if (!b.opened) this.closed.setMatrixAt(nc++, _m);
      else this.opened.setMatrixAt(no++, _m);
    }
    this.closed.count = nc;
    this.opened.count = no;
    if (nc) this.closed.instanceMatrix.needsUpdate = true;
    if (no) this.opened.instanceMatrix.needsUpdate = true;

    // ── v7: a closed box's shining orbit, close up and in sight (no hint from far) ──
    if (this.sightAt.length !== tm.boxes.length) {
      this.sightAt = new Float64Array(tm.boxes.length).fill(-99);
      this.sightOk = new Uint8Array(tm.boxes.length);
    }
    let nr = 0;
    for (const b of tm.boxes) {
      if (b.opened || nr >= MAX_ORBITS * 2) continue;
      const d = Math.hypot(b.x - cam.x, b.z - cam.z);
      if (d >= ORBIT_RANGE) continue;
      if (this.time - this.sightAt[b.index] >= SIGHT_EVERY) {
        this.sightAt[b.index] = this.time;
        this.sightOk[b.index] = m.world.space.lineClear(cam.x, cam.z, b.x, b.z, b.h + 1) ? 1 : 0;
      }
      if (!this.sightOk[b.index]) continue;
      // Two rings of sparks round it, crossed and turning; fading in over the last 8 m.
      const k = Math.min(1, (ORBIT_RANGE - d) / 8);
      for (let j = 0; j < 2; j++) {
        _q.setFromEuler(_e.set(j ? 0.5 : -0.45, this.time * (j ? 0.7 : -0.5) + b.index, j ? 0.25 : -0.3));
        this.orbits.setMatrixAt(nr, _m.compose(_p.set(b.x, b.h + 0.3, b.z), _q, _s.set(1.5 + j * 0.25, 1, 1.5 + j * 0.25)));
        this.orbits.setColorAt(nr, _c.setRGB((b.index * 0.37 + j * 0.5) % 1, (b.index * 0.61) % 1, k));
        nr++;
      }
    }
    this.orbits.count = nr;
    // v9 (the owner: "remove the glow in every item"): no orbit of sparks round a chest; it shows by its own look.
    this.orbits.visible = false;
    if (nr) this.orbits.instanceMatrix.needsUpdate = this.orbits.instanceColor!.needsUpdate = true;

    // ── Relics, their light ──
    let nl = 0;
    const glow = (x: number, y: number, z: number, r: number, h: number, colour: string, k: number) => {
      if (nl >= MAX_GLOWS) return;
      _c.set(colour).multiplyScalar(k);
      this.columns.setMatrixAt(nl, _m.compose(_p.set(x, y, z), _q.identity(), _s.set(r, h, r)));
      this.columns.setColorAt(nl, _c);
      this.glowRings.setMatrixAt(nl, _m.compose(_p.set(x, y + 0.05, z), _q.identity(), _s.set(r * 1.6, 1, r * 1.6)));
      this.glowRings.setColorAt(nl, _c);
      nl++;
    };
    // v7 (H3): each treasure is its own model; hidden unless drawn this frame.
    for (const r of this.relics) r.visible = false;
    const gem = (i: number, x: number, y: number, z: number, s: number, spin: number) => {
      const r = this.relics[i % this.relics.length];
      r.visible = true;
      r.position.set(x, y, z);
      r.rotation.set(0, spin, 0);
      r.scale.setScalar(s);
    };
    let pin: ItemPin | null = null;
    let pinD = Infinity;
    const aim = (x: number, z: number, kind: ItemPin["kind"], weight = 0) => {
      const d = Math.hypot(x - me.x, z - me.z) + weight;
      if (d < pinD) {
        pinD = d;
        pin = { x, z, kind };
      }
    };
    const carriedBy = new Map<number, number>();
    for (const tr of tm.treasures) {
      // v7 (H3): a find rises out of its chest (ease out, then a bounce and a bob), turning, in its own light, before it
      // goes with its finder.
      const rise = this.rising.get(tr.index);
      if (rise) {
        const age = this.time - rise.at;
        const b = tm.boxes[rise.box];
        if (age >= RISE_S || !b) this.rising.delete(tr.index);
        else if (age < RISE_DELAY) continue;
        else {
          const u = Math.min(1, (age - RISE_DELAY) / 0.9);
          const up = 1 - (1 - u) * (1 - u) * (1 - u);
          const ab = age - RISE_DELAY;
          const bounce = ab > 0.9 ? Math.abs(Math.sin((ab - 0.9) * 5)) * 0.18 * Math.exp(-(ab - 0.9) * 2.2) : 0;
          const fade = age > RISE_S - 0.3 ? (RISE_S - age) / 0.3 : 1;
          gem(tr.index, b.x, b.h + 0.4 + up * 1.15 + bounce, b.z, (0.7 + 0.7 * up) * fade, age * 3.2);
          glow(b.x, b.h, b.z, 0.3, 6, KIND_COLOUR[kindOf(tr.index)], 0.55 * fade);
          continue;
        }
      }
      if (tr.box !== -1) continue;
      // v8 (A9): uploaded: circling slowly over the machine, out of play.
      if (tr.up >= 0) {
        const p = tm.machine;
        if (!p) continue;
        const a = this.time * 0.9 + (tr.index * Math.PI * 2) / tm.need;
        gem(tr.index, p.x + Math.cos(a) * 0.7, p.h + 3.3, p.z + Math.sin(a) * 0.7, 0.6, a);
        continue;
      }
      if (tr.holder >= 0) {
        const c = m.contestants[tr.holder];
        const k = carriedBy.get(tr.holder) ?? 0;
        carriedBy.set(tr.holder, k + 1);
        if (c === me || c.status !== "alive") continue;
        const dx = c.x - cam.x;
        const dz = c.z - cam.z;
        if (dx * dx + dz * dz > 60 * 60) continue;
        // Circling over the carrier's head.
        const a = this.time * 1.8 + (k * Math.PI * 2) / tm.need;
        gem(tr.index, c.x + Math.cos(a) * 0.45, c.h + c.y + 2.35, c.z + Math.sin(a) * 0.45, 0.75, a);
        continue;
      }
      // On the ground (or still falling there).
      const f = this.falls.get(tr.index);
      let x = tr.x;
      let y = tr.h + 0.55 + Math.sin(this.time * 2 + tr.index) * 0.08;
      let z = tr.z;
      if (f) {
        const u = (this.time - f.at) / 0.75;
        if (u >= 1) this.falls.delete(tr.index);
        else {
          x = f.x + (tr.x - f.x) * u;
          z = f.z + (tr.z - f.z) * u;
          y = f.y + (tr.h + 0.55 - f.y) * u + Math.sin(u * Math.PI) * 1.4;
        }
      }
      gem(tr.index, x, y - 0.15, z, 1.6, this.time * 1.5 + tr.index);
      glow(tr.x, tr.h, tr.z, 0.35, 26, "#ffb020", 1);
      marks.push({ x: tr.x, z: tr.z, kind: "flag" });
      aim(tr.x, tr.z, "flag");
    }
    // v7 (H10): the bounty holder's mark, over the carried treasures (not over you).
    {
      const b = tm.bountyOn >= 0 ? m.contestants[tm.bountyOn] : null;
      const show = !!b && b !== me && b.status === "alive" && Math.hypot(b.x - cam.x, b.z - cam.z) < 90;
      this.bountyMark.visible = show;
      if (show && b) {
        this.bountyMark.position.set(b.x, b.h + b.y + 3, b.z);
        this.bountyMark.children[0].rotation.y = this.time * 2.4;
        this.bountyMark.children[1].quaternion.copy(camera.quaternion);
        this.bountyMark.children[1].scale.setScalar(1 + 0.12 * Math.sin(this.time * 6));
      }
    }
    // v8 (A10): solo finders exposed: one ping each, where they found it, for TREASURE_EXPOSE s.
    if (this.exposed.length) {
      this.exposed = this.exposed.filter((x) => x.until > this.time);
      for (const x of this.exposed) marks.push({ x: x.x, z: x.z, kind: "ping", label: x.name });
    }
    // v7 (H9): the carriers' pulse: where each was, on the map (not you: you know where you are).
    if (tm.pulsed.until > m.elapsed) {
      tm.pulsed.who.forEach((i, j) => {
        if (i !== me.index) marks.push({ x: tm.pulsed.x[j], z: tm.pulsed.z[j], kind: "ping" });
      });
    }
    // v7 (H8): Fool's Gold: the same as a loose treasure in every way (the model, the bob, the light, the map, the compass).
    for (const f of this.fakes) f.visible = false;
    const gad = m.module<GadgetsModule>("gadgets");
    let nf = 0;
    if (gad) {
      for (const p of gad.placed) {
        if (!p || p.kind !== "fool" || p.until <= m.elapsed || nf >= MAX_FAKES) continue;
        const dx = p.x - cam.x;
        const dz = p.z - cam.z;
        const i = p.look ?? 0;
        const k = TREASURE_KINDS.indexOf(kindOf(i));
        // Dropped from the hip, like a real one falling out of a body.
        const u = Math.min(1, (m.elapsed - p.at) / 0.75);
        const rest = p.h + 0.55 + Math.sin(this.time * 2 + i) * 0.08;
        const y = u < 1 ? p.h + 1.2 + (rest - p.h - 1.2) * u + Math.sin(u * Math.PI) * 0.6 : rest;
        if (dx * dx + dz * dz < BOX_RANGE * BOX_RANGE) {
          const f = this.fakes[nf];
          f.geometry = this.relics[k].geometry;
          f.material = this.relicMats[k];
          f.visible = true;
          f.position.set(p.x, y - 0.15, p.z);
          f.rotation.set(0, this.time * 1.5 + i, 0);
          f.scale.setScalar(1.6);
        }
        nf++;
        glow(p.x, p.h, p.z, 0.35, 26, "#ffb020", 1);
        marks.push({ x: p.x, z: p.z, kind: "flag" });
        aim(p.x, p.z, "flag");
      }
    }
    // The moments of light.
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      const u = (this.time - f.at) / f.life;
      if (u >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      glow(f.x, f.y, f.z, f.r * (0.6 + u * 1.4), 18 * (1 - u * 0.5), "#ffd36a", (1 - u) * 0.9);
    }
    this.columns.count = this.glowRings.count = nl;
    if (nl) {
      this.columns.instanceMatrix.needsUpdate = this.glowRings.instanceMatrix.needsUpdate = true;
      this.columns.instanceColor!.needsUpdate = this.glowRings.instanceColor!.needsUpdate = true;
    }

    // ── The machine ──
    if (p) {
      const d = Math.hypot(p.x - cam.x, p.z - cam.z);
      this.machine.visible = d < MACHINE_RANGE;
      const up = tm.uploader >= 0;
      const someoneNear = m.contestants.some((c) => c.status === "alive" && tm.inRing(m, c));
      // v7 (H6): the ring narrows with the zone's last circles.
      const ring = tm.ringAt(m);
      const rs = ring / TREASURE.ring;
      for (const r of this.ringParts) r.scale.set(rs, 1, rs);
      const state = up ? 2 : someoneNear ? 1 : 0;
      const prog = up ? Math.min(1, tm.uploaded / tm.uploadTime) : 0;
      this.ringMat.uniforms.state.value = state;
      this.ringMat.uniforms.prog.value = prog;
      this.discMat.uniforms.state.value = state;
      this.screenMat.uniforms.act.value = up ? 1 : 0;
      this.screenMat.uniforms.prog.value = prog;
      (this.beacon.material as ShaderMaterial).uniforms.tint.value.setRGB(...((up ? [0.35, 1, 0.5] : someoneNear ? [1, 0.72, 0.2] : [0.2, 0.8, 1]) as [number, number, number]));
      marks.push({ x: p.x, z: p.z, kind: "goal", r: ring });
      // v7 (H6): the upload's pulse: rolling out over the ground, heard across the map.
      if (up && this.time - this.pulseAt >= PULSE_EVERY) {
        this.pulseAt = this.time;
        const pm = this.pulses.find((x) => !x.visible) ?? this.pulses[0];
        pm.userData.at = this.time;
        pm.visible = true;
        this.o.sound?.uploadPulse(1 - Math.min(1, d / 200));
      }
      for (const pm of this.pulses) {
        if (!pm.visible) continue;
        const u = (this.time - (pm.userData.at as number)) / PULSE_LIFE;
        if (u >= 1) {
          pm.visible = false;
          continue;
        }
        const r = ring + (PULSE_REACH - ring) * (1 - (1 - u) * (1 - u));
        pm.scale.set(r, 1, r);
        (pm.material as MeshBasicMaterial).opacity = 0.85 * (1 - u);
      }
      // v8 (A9): carrying enough to upload (or an upload running): the machine is where to go.
      if ((tm.count[me.index] > 0 && tm.canUpload(m, me)) || (up && tm.uploader !== me.index)) aim(p.x, p.z, "goal", -1000);
      if (up && tm.uploader !== me.index) marks.push({ x: p.x, z: p.z, kind: "ping" });
      // v6 (the owner said yes to the suggestion): a rival one treasure short of all of them shows on everyone's
      // map and compass, so the end of a match always has a fight. Called out once in the feed.
      for (const c of m.contestants) {
        // v8 (A9): a rival squad one short of all four, and this one carrying.
        if (c === me || c.status !== "alive" || m.sameSquad(c, me) || !tm.count[c.index] || tm.foundOf(m, m.squads[c.index]) < tm.need - 1) continue;
        // v6 max: camouflage hides even a carrier.
        if (m.module<GadgetsModule>("gadgets")?.camo(c.index)) continue;
        marks.push({ x: c.x, z: c.z, kind: "ping", label: c.name });
        aim(c.x, c.z, "hot", -200);
        if (!this.warned.has(c.index)) {
          this.warned.add(c.index);
          this.o.hud?.pushFeed(`${c.name} ${t("holds")} ${tm.foundOf(m, m.squads[c.index])}/${tm.need} ${t("treasures: on your compass")}`, "out");
          this.o.sound?.voice.say("tre_carrier");
        }
      }
      // A beep as the upload goes (yours, or near you).
      if (!up) this.pulseAt = -99;
      if (up && this.time - this.beepAt > 0.5 && (tm.uploader === me.index || d < 40)) {
        this.beepAt = this.time;
        this.o.sound?.uploadBeep(prog);
      }
      this.drawPanel(m, tm, prog);
    }
    this.drawCarry(m, tm);
    return { pin };
  }

  /** v7 (H3): the strip of the five: lit, you carry it; ringed, a squad mate does; dim, still out there. */
  private drawCarry(m: Match, tm: TreasureModule): void {
    const me = m.contestants[this.o.me];
    let sig = m.phase === "play" ? "p" : "";
    // v8 (A9): "3", uploaded by your squad.
    if (sig) for (const tr of tm.treasures) sig += tr.up >= 0 && (tr.up === me.index || m.sameSquad(m.contestants[tr.up], me)) ? "3" : tr.holder === me.index ? "2" : tr.holder >= 0 && m.sameSquad(m.contestants[tr.holder], me) ? "1" : "0";
    // v7 (H4): what the load costs you.
    const share = tm.speedShare(me.index);
    const laden = tm.laden(me.index);
    if (sig) sig += `|${share.toFixed(2)}|${laden ? 1 : 0}|${tm.bountyOn === me.index ? 1 : 0}`;
    if (sig === this.carrySig) return;
    this.carrySig = sig;
    if (!sig) {
      this.carry.replaceChildren();
      return;
    }
    let html = "";
    // v8 (B4): small renders of the 3D treasures (one sheet, rendered once); a found one lights up, spins and glints.
    const sheet = treasureSheet();
    if (sheet && !this.carry.style.getPropertyValue("--tk-sheet")) {
      this.carry.style.setProperty("--tk-sheet", `url(${sheet.url})`);
      this.carry.style.setProperty("--frames", String(SPRITE_FRAMES));
      this.carry.style.setProperty("--kinds", String(REAL_KINDS.length));
    }
    let lit = "";
    tm.treasures.forEach((tr, j) => {
      const st = sig[j + 1];
      const k = kindOf(tr.index);
      const on = st !== "0";
      lit += on ? "1" : "0";
      const pop = on && this.carryLit[j] !== "1" ? " pop" : "";
      const row = sheet && isReal(k) ? sheet.row[k] : -1;
      const ico =
        sheet && row >= 0
          ? `<span class="tk tk3" style="--row:${row};animation-delay:${-j * 0.37}s" aria-hidden="true"></span>`
          : kindIcon(k);
      html += `<i class="tk-slot${st === "3" ? " up" : st === "2" ? " mine" : st === "1" ? " mate" : ""}${pop}" role="img" aria-label="${t(TREASURE_KIND_NAME[k])}${st === "3" ? `: ${t("uploaded")}` : st === "2" ? `: ${t("you carry it")}` : st === "1" ? `: ${t("your squad carries it")}` : ""}">${ico}</i>`;
    });
    this.carryLit = lit;
    if (share < 1) {
      const cost = `−${Math.round((1 - share) * 100)}%`;
      html += `<b class="tr-heavy${laden ? " laden" : ""}" role="img" aria-label="${t("Heavy loot")}: ${cost}${laden ? `, ${t("no sprint")}` : ""}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7a3 3 0 1 1 6 0M5.5 9h13l2 11h-17z"/></svg>${cost}${laden ? `<small>${t("no sprint")}</small>` : ""}</b>`;
    }
    // v7 (H10): the bounty is on you.
    if (tm.bountyOn === me.index) html += `<b class="tr-bounty" role="img" aria-label="${t("Bounty on you")}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/></svg></b>`;
    this.carry.innerHTML = html;
  }

  /** The upload panel in the middle of the screen: yours (green), a rival's (red), a mate's. */
  private drawPanel(m: Match, tm: TreasureModule, prog: number): void {
    const me = m.contestants[this.o.me];
    const up = tm.uploader;
    const c = up >= 0 ? m.contestants[up] : null;
    const mine = c === me;
    const mate = !!c && !mine && m.sameSquad(c, me);
    const sig = c ? `${mine ? "me" : mate ? "mate" : "rival"}` : "";
    if (sig !== this.panelSig) {
      this.panelSig = sig;
      this.panel.className = `tr-upload${c ? ` on ${sig}` : ""}`;
      this.panelTitle.textContent = mine ? t("Uploading treasures") : mate ? t("Your teammate is uploading") : c ? `${c.name} ${t("is uploading")}` : "";
      this.panelNote.textContent = mine ? t("Stay in the ring. If you die, you drop what you carry.") : mate ? t("Protect them") : t("Stop them before it finishes");
    }
    if (c) {
      this.panelFill.style.transform = `scaleX(${prog.toFixed(3)})`;
      // v7 (H6): the countdown, the same for everyone.
      const pct = `${Math.max(0, Math.ceil(tm.uploadTime - tm.uploaded))} s`;
      if (this.panelPct.textContent !== pct) this.panelPct.textContent = pct;
    }
  }

  /** A Map Print's marks: every chest not yet opened, and (starred, named) the ones a treasure is in. */
  printMarks(m: Match, marks: MapMark[]): void {
    const tm = this.tm(m);
    if (!tm) return;
    const real = new Set<number>();
    for (const tr of tm.treasures) if (tr.box >= 0) real.add(tr.box);
    for (const b of tm.boxes) {
      if (b.opened) continue;
      if (real.has(b.index)) marks.push({ x: b.x, z: b.z, kind: "treasure", label: t("Treasure") });
      else marks.push({ x: b.x, z: b.z, kind: "chest" });
    }
    for (const tr of tm.treasures) if (tr.holder >= 0 && tr.holder !== this.o.me) marks.push({ x: tr.x, z: tr.z, kind: "treasure" });
  }

  /**
   * v8 (B4): a chest opening, `age` s in. The lock pops first (off the hasp, up and forward, turning, into the dirt
   * where the open chest keeps it); the lid swings back on its hinge past upright, overshoots and bounces to rest.
   * The end pose is the open chest's (chestGeometry(true)), so the swap back to the instanced one doesn't jump.
   */
  private poseOpening(o: { root: Group; lid: Mesh; lock: Mesh }, b: { x: number; h: number; z: number; index: number }, age: number): void {
    o.root.visible = true;
    o.root.position.set(b.x, b.h, b.z);
    o.root.rotation.set(0, b.index * 2.39, 0);
    // A jolt as the lock gives (the first 0.08 s), then the swing.
    const s = Math.max(0, age - 0.08);
    const swing = s > 0 ? 1 - Math.exp(-7 * s) * Math.cos(11 * s) : 0;
    o.lid.rotation.x = -LID_OPEN * Math.min(1.08, swing) - (age < 0.08 ? Math.sin((age / 0.08) * Math.PI) * 0.05 : 0);
    // The lock: an arc from the hasp to the dirt (0.55 s), turning over; then where the open chest has it.
    const u = Math.min(1, age / 0.55);
    const from = LOCK_AT;
    const to = LOCK_REST;
    const hop = 4 * 0.22 * u * (1 - u);
    o.lock.position.set(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u + hop, from[2] + (to[2] - from[2]) * u);
    o.lock.rotation.set((Math.PI / 2) * u + Math.sin(u * Math.PI) * 2.4, 0, 0.6 * u);
  }

  /** Does body i carry them all (marked over the head from far, like a flag's holder)? */
  carriesAll(m: Match, i: number): boolean {
    const tm = this.tm(m);
    return !!tm && tm.count[i] > 0 && tm.foundOf(m, m.squads[i]) >= tm.need;
  }

  /**
   * v11: "Old wooden chest" by Yury Misiyuk (CC BY 4.0) for every box: split at its lid's seam (CHEST_SEAM) into the
   * body and the lid on its hinge (the back of the seam), so the lid still swings; its own lock plate (the drawn
   * padlock goes). Shown once its shaders are compiled.
   */
  private useChestModel(m: AfricaMesh): void {
    const part = m.parts[0];
    if (!part) return;
    const src = part.geometry.index ? part.geometry : part.geometry.clone();
    if (!src.index) {
      const n = src.attributes.position.count;
      src.setIndex(Array.from({ length: n }, (_, i) => i));
    }
    const idx = src.index!;
    const pos = src.attributes.position;
    const body: number[] = [];
    const lid: number[] = [];
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      (cy > CHEST_SEAM ? lid : body).push(a, b, c);
    }
    const sub = (list: number[]) => {
      const g = src.clone();
      g.setIndex(list);
      return g;
    };
    const bodyG = sub(body);
    // The lid with its hinge at the origin (the drawn lid's frame: closing towards +z).
    const lidG = sub(lid).translate(0, -CHEST_SEAM, CHEST_HINGE_Z);
    const openLid = lidG.clone().applyMatrix4(new Matrix4().makeRotationX(-LID_OPEN)).translate(0, CHEST_SEAM, -CHEST_HINGE_Z);
    const openG = mergeGeometries([bodyG, openLid]) ?? src;
    const mat = part.material;
    const swap = () => {
      if (this.gone) return;
      this.closed.geometry = src;
      this.closed.material = mat;
      this.opened.geometry = openG;
      this.opened.material = mat;
      for (const o of this.openers) {
        const [b] = o.root.children as Mesh[];
        b.geometry = bodyG;
        b.material = mat;
        o.lid.geometry = lidG;
        o.lid.material = mat;
        o.lid.position.set(0, CHEST_SEAM, -CHEST_HINGE_Z);
        o.lock.visible = false;
        o.lock.scale.setScalar(0.0001);
      }
    };
    const probe = [new Mesh(src, mat), new Mesh(openG, mat)];
    this.group.add(...probe);
    void warmUp(probe).then(() => {
      for (const p of probe) p.removeFromParent();
      swap();
    });
  }

  dispose(): void {
    this.gone = true;
    this.traps.dispose();
    // v8 (B4): the opening chests' parts (one body, lid and lock shared by all of them).
    const o = this.openers[0];
    if (o) for (const part of o.root.children) (part as Mesh).geometry.dispose();
    for (const r of this.relics) r.geometry.dispose();
    for (const mat of this.relicMats) mat.dispose();
    for (const mesh of [this.closed, this.opened, this.columns, this.glowRings, this.orbits]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    // The chests' material (its wood grain is shared, kept for the next match).
    this.chestMat.dispose();
    this.machine.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
    });
    this.beacon.geometry.dispose();
    for (const mat of this.mats) mat.dispose();
    this.panel.remove();
    this.carry.remove();
  }
}
