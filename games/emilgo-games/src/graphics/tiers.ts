// Graphics tiers (SPEC-V2 §6.3): what Low, Medium and High switch on.
//
//            characters   props   textures  shadows    sky
//   Low      ~2,000 tris  1,000   256       none       static skybox, scrolling 2D clouds
//   Medium   ~3,500 tris  1,500   512       basic      scrolling 2D clouds
//   High     ~5,000 tris  2,500   1024      full       post-processing, volumetric clouds
//
// No heat shimmer, dust, wind or light shafts on any tier (SPEC-V2 §5.3, §10).
//
// "Auto" picks from the device, then the resolution governor (core/quality)
// keeps the frame rate by moving the render scale.

import { lowEnd } from "../core/quality";
import type { GraphicsTier } from "../settings";

export type Tier = 0 | 1 | 2;

export interface TierSpec {
  tier: Tier;
  name: "Low" | "Medium" | "High" | "Max";
  /** Max (v4 Phase 6): High, plus ambient occlusion, god rays, depth of field when aiming, chromatic aberration in action, reflections on metal. */
  max: boolean;
  shadows: boolean;
  shadowSize: number;
  /** Particles budget multiplier (rain). */
  particles: number;
  /** Lobby background blur (depth of field). */
  dof: boolean;
  /** High only: post-processing, volumetric clouds. */
  fancy: boolean;
  /** Standard (PBR) materials; Low uses Lambert. */
  pbr: boolean;
  /** Highest pixel ratio the governor may reach. */
  maxPixelRatio: number;
  /** E6/E7 (8 Dec 2026 night): the lowest it may drop to (Medium sharper than before: the owner's phone plays it
   *  well; High adaptive from 1, no longer pinned at the screen's full 2). */
  minPixelRatio: number;
  /** Visible distance (fog end), metres. */
  far: number;
}

const SPECS: TierSpec[] = [
  { tier: 0, name: "Low", max: false, shadows: false, shadowSize: 0, particles: 0.35, dof: false, fancy: false, pbr: false, maxPixelRatio: 1.25, minPixelRatio: 0.6, far: 150 },
  { tier: 1, name: "Medium", max: false, shadows: true, shadowSize: 1024, particles: 0.75, dof: true, fancy: false, pbr: true, maxPixelRatio: 1.75, minPixelRatio: 0.9, far: 220 },
  { tier: 2, name: "High", max: false, shadows: true, shadowSize: 2048, particles: 1, dof: true, fancy: true, pbr: true, maxPixelRatio: 2, minPixelRatio: 1, far: 300 },
  // Max is High's tier everywhere (people, textures, distances) with the depth-buffer passes on top: never picked by Auto.
  { tier: 2, name: "Max", max: true, shadows: true, shadowSize: 4096, particles: 1, dof: true, fancy: true, pbr: true, maxPixelRatio: 2, minPixelRatio: 1, far: 340 },
];

/** GPUs of the low-end class, and software rendering. */
export const LOW_END_GPU = /Mali-(?:[34]\d\d|T\d+|G[0-5]\d(?!\d))|PowerVR|Adreno \(TM\) (?:[3-5]\d\d|60\d|61[0-2])(?!\d)|SwiftShader|llvmpipe/i;

/**
 * v11 (the owner: "default graphics is mid, but i want the game to watch for each type of device and determine which
 * graphic to start the game with but default is mid if the game app cannot identify the user's device"): the GPU's
 * class, where the browser names it. Flagship phone chips (Snapdragon 8 Gen 2 and up, Dimensity 9200 and up, Exynos
 * Xclipse) and computers' own graphics cards start on High.
 */
export const HIGH_END_GPU =
  /GeForce (?:RTX|GTX (?:1[6-9]|[2-9]\d)\d\d)|RTX [A-Z]?\d{3,4}|Radeon (?:RX ?[5-9]\d{2,3}|Pro)|Apple M\d (?:Pro|Max|Ultra)|Adreno \(TM\) (?:7[4-9]\d|[89]\d\d)(?!\d)|Immortalis|Xclipse|Mali-G7[2-9]0/i;

/** The browser's name for the GPU ("" where it hides it). */
export function gpuName(gl?: WebGLRenderingContext | WebGL2RenderingContext | null): string {
  try {
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    if (gl && ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    // Firefox and newer Chrome give the cleaned name on the plain RENDERER.
    if (gl) return String(gl.getParameter(gl.RENDERER) ?? "");
  } catch {
    /* hidden */
  }
  return "";
}

/** What Auto would pick on this device: Low for the weak class, High for the strong one, else Medium. */
export function autoTier(gl?: WebGLRenderingContext | WebGL2RenderingContext | null): Tier {
  const gpu = gpuName(gl);
  // The low-end class (SPEC-V2 §8: Tecno, Infinix, itel — Helio G and Unisoc chips with Mali-G52 / G57, PowerVR,
  // older Adreno), software rendering, and phones with 2 GB or 4 slow cores: Low and its 30 fps.
  if (LOW_END_GPU.test(gpu) || lowEnd()) return 0;
  if (HIGH_END_GPU.test(gpu)) return 2;
  // Everything else, and anything we can't name (an iPhone's "Apple GPU", a hidden renderer): Medium.
  return 1;
}

/** `cap`: Auto only — the highest tier this phone has shown it can hold (stepped down while playing). */
export function tierSpec(setting: GraphicsTier, gl?: WebGLRenderingContext | WebGL2RenderingContext | null, cap: Tier = 2): TierSpec {
  // The Playgama build ships without the Max models (its 300 MB limit): Max draws as High there.
  if (setting === "max" && __HOST_BUILD__ !== "playgama") return SPECS[3];
  if (setting === "max") return isPhone() ? PHONE_HIGH : SPECS[2];
  const t: Tier = setting === "low" ? 0 : setting === "medium" ? 1 : setting === "high" ? 2 : (Math.min(autoTier(gl), cap) as Tier);
  return t === 2 && isPhone() ? PHONE_HIGH : SPECS[t];
}

/**
 * F19 (9 Dec 2026, the owner: "high graphics still does not run smoothly on my iPhone … even if you have to cut down
 * … make sure it is not noticeable"): High on a phone keeps everything High draws (the people, the post chain, the
 * textures) but where a phone's small screen hides it: the shadow map at half the pixels (1024: the same shadows,
 * a touch softer at the edge), the sharpness capped at 1.6 (the screen's 3× is never drawn anyway; 1.6 against 2 is
 * 36% fewer pixels for every pass), and the fog 40 m nearer (the far hills already sit in haze).
 */
const PHONE_HIGH: TierSpec = { ...SPECS[2], shadowSize: 1024, maxPixelRatio: 1.6, far: 260 };

/** A phone or tablet (a touch screen as the main pointer). */
export function isPhone(): boolean {
  if (typeof navigator === "undefined" || typeof matchMedia === "undefined") return false;
  return navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches;
}
