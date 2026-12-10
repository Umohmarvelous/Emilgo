// The default operator, the African Warrior (op/african_warrior.glb), on his OWN rig: the file's 65-joint Mixamo
// skeleton, skin and clips, never remapped onto the game's bones (the owner, 7 Dec 2026: "use its own rigged
// skeleton and animation"). How he moves, layered the way shooters do it:
//
//   1. his own clips (THREE.AnimationMixer): Idle, Walking, Running and Run_03 (the sprint) on the ground,
//      blended by speed and time-scaled to it so the feet don't slide; Dead when shot down, Arise to get up;
//   2. what his file has no clip for (the jump, crouch, prone, slide, swim, sitting, emotes, dances, the lobby's
//      moves, the abilities' actions) comes from the game's animator: it poses a hidden copy of the game's
//      skeleton as it always has, and each of his joints takes the same turn from rest (retargeted, mesh space,
//      rest frames lined up bone by bone), blended in by region (legs, torso, arms) so a jump or a crouch
//      crossfades out of his run and back;
//   3. a gun in the hands (hold.ts): his arms follow the game's weapon-ready upper body (the animator knows what
//      is held), then two-bone IK puts both wrists on the grips, the fingers close round them (grip(), below:
//      curled toward his palm in world space, so it works on his finger axes), the chest leans with the aim.
//      Not in the hands, the gun rides on his back (gunsView.ts) and is drawn when he aims or fires.

import {
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  type Bone,
  Color,
  DetachedBindMode,
  LoopOnce,
  LoopRepeat,
  type Material,
  Matrix4,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Quaternion,
  type SkinnedMesh,
  Sphere,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from "three";

import type { AnimState } from "./animator";
import type { PaintCtl } from "./jbwPaint";
import { OpEyes } from "./eyes";
import { COLOURWAYS, SKIN_TONES, WARRIOR_NATURAL } from "./colourways";
import type { Tier } from "./mesh";
import type { NativeOpTemplate, NativeSpec } from "./op";
import { BONES, PARENT, type BoneName, type V3 } from "./skeleton";

const _q = new Quaternion();
const _q2 = new Quaternion();
const _qp = new Quaternion();
const _v = new Vector3();
const _qm = new Quaternion();
/** The slope's lean, shared down the back, and given back at the neck and head (eyes level). */
const LEAN_SHARE: [BoneName, number][] = [["spine", 0.55], ["chest", 0.45], ["neck", -0.4], ["head", -0.45]];
const _v2 = new Vector3();
const _v3 = new Vector3();
const _m = new Matrix4();
const _m2 = new Matrix4();
/** In a lobby stance: seconds standing calm before his own Idle plays once through. */
const CALM = 9;

/** The game's pose this frame, in its mesh's space: each bone's turn from rest, and where the hips are. */
export interface GamePose {
  /** Per BONES index: the bone's mesh-space rotation (the game's bones rest unturned: this IS the turn from rest). */
  readonly q: readonly Quaternion[];
  readonly hips: Vector3;
  /** The game skeleton's rest joints (mesh space) the pose was made on. */
  readonly rest: Record<BoneName, V3>;
}

/** Region of each game bone, for the blend: 0 legs (and the hips), 1 torso, 2 arms. */
const REGION: Partial<Record<BoneName, 0 | 1 | 2>> = {};
for (const b of BONES) {
  REGION[b] = /^(hips|thigh|shin|foot|toe)/.test(b) ? 0 : /^(spine|chest|neck|head)$/.test(b) ? 1 : 2;
}

/** The bone whose direction a bone's rest frame is lined up by, and the second axis (a world direction or a pair). */
type Ref = "z" | "x" | "palm" | "hand";
const ALIGN: Partial<Record<BoneName, { to: BoneName; ref: Ref }>> = {};
for (const s of ["L", "R"] as const) {
  ALIGN[`clav${s}`] = { to: `upperArm${s}`, ref: "z" };
  ALIGN[`upperArm${s}`] = { to: `foreArm${s}`, ref: "z" };
  ALIGN[`foreArm${s}`] = { to: `hand${s}`, ref: "z" };
  ALIGN[`hand${s}`] = { to: `middle1${s}`, ref: "palm" };
  for (const f of ["index", "middle", "ring", "pinky"] as const) {
    ALIGN[`${f}1${s}` as BoneName] = { to: `${f}2${s}` as BoneName, ref: "palm" };
    ALIGN[`${f}2${s}` as BoneName] = { to: `${f}3${s}` as BoneName, ref: "palm" };
  }
  ALIGN[`thumb1${s}`] = { to: `thumb2${s}`, ref: "hand" };
  ALIGN[`thumb2${s}`] = { to: `thumb3${s}`, ref: "hand" };
  ALIGN[`thigh${s}`] = { to: `shin${s}`, ref: "z" };
  ALIGN[`shin${s}`] = { to: `foot${s}`, ref: "z" };
  ALIGN[`foot${s}`] = { to: `toe${s}`, ref: "x" };
}
/** Bones with no child to line up by take their parent's correction (the finger tips, the toes). */
const ALIGN_AS: Partial<Record<BoneName, BoneName>> = {};
for (const s of ["L", "R"] as const) {
  for (const f of ["index", "middle", "ring", "pinky", "thumb"] as const) ALIGN_AS[`${f}3${s}` as BoneName] = `${f}2${s}` as BoneName;
  ALIGN_AS[`toe${s}`] = `foot${s}`;
}

/** A frame from a direction (its y) and a second axis made square to it. */
function frame(d: Vector3, r: Vector3, out: Quaternion): Quaternion {
  const y = _v.copy(d).normalize();
  const x = _v2.copy(r).addScaledVector(y, -r.dot(y));
  if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(y, -y.x);
  x.normalize();
  const z = _v3.crossVectors(x, y);
  _m.makeBasis(x, y, z);
  return out.setFromRotationMatrix(_m);
}

/**
 * His colour (the owner, 7 Dec 2026: "re-design the new model … adding new color only"; then "re-color the whole model
 * skin … realistic skin color [without] the dark shading … that makes it look like a cartoon"). Nothing on the model
 * changes but its colours:
 *   - his skin (the texture's muted warm mauves, told from the leather by hue and from the cloth by saturation) takes
 *     a real skin tone (colourways.ts SKIN_TONES; "natural": WARRIOR_NATURAL), the painted shading kept only at
 *     about 40% of its depth (the scene's lights shade him), a soft skin sheen instead of the paint's matte;
 *   - his cloth's saturated reds and oranges/golds are re-dyed two colours (a colourway's `cloth` and `trim`), their
 *     light and pattern kept. At the default colourway: the default style (WARRIOR_STYLES, dev/humans.html&styles=1).
 */
export const WARRIOR_STYLES: readonly { name: string; red: number; gold: number }[] = [
  { name: "As sent", red: -1, gold: -1 },
  { name: "Adire Indigo", red: 0x1d2a6b, gold: 0xe9b84a },
  { name: "Kente Emerald", red: 0x0e6b3c, gold: 0xf2c418 },
  { name: "Ivory & Gold", red: 0xe6dcc6, gold: 0xc9902a },
];
/** The default style: the owner's pick (9 Dec 2026, F2): 3, Ivory & Gold. */
export const warriorStyle = { value: 3 };
/** Dev: 1 paints where the shader finds his skin red (dev/humans.html&skinmask=1). */
export const skinMaskDebug = { value: 0 };

/** How much fuller the female warrior is drawn than her file (metres out along the skin's normals). */
const FEMALE_INFLATE = 0.0075;
function warriorNativeMaterial(srcMat: Material, tier: Tier, paintAs: boolean | "female" = true): { mat: Material; skinColor: Color } & PaintCtl {
  const paint = paintAs !== false;
  // (10 Dec 2026, the owner: "re-colour the female clothes and her body so that every custom effect will work on her
  // just as on the male model": her body has no baked skin mask, so her skin, cloth and gold are told apart by colour
  // alone: her texture's skin is a muted warm brown, her cloth green, her ornaments saturated gold)
  const fem = { value: paintAs === "female" ? 1 : 0 };
  const map = (srcMat as MeshStandardMaterial).map ?? null;
  // (the file's own base colour too: the mannequin has no texture, only a colour)
  const color = (srcMat as MeshStandardMaterial).color?.clone() ?? new Color(1, 1, 1);
  const rough = map ? 0.72 : (srcMat as MeshStandardMaterial).roughness ?? 0.6;
  const mat: Material =
    tier === 0 ? new MeshLambertMaterial({ map, color }) : new MeshStandardMaterial({ map, color, roughness: rough, metalness: map ? 0.08 : 0 });
  const way = { value: 0 };
  const mann = { value: 0 };
  const hair = { value: 1 };
  const spear = { value: 1 };
  const tone = { value: 0 };
  const dyeRed = { value: new Color() };
  const dyeGold = { value: new Color() };
  const dyeOn = { value: 0 };
  const skinCol = { value: new Color(WARRIOR_NATURAL) };
  // (only a textured body is his: the mannequin's plain colour is left alone)
  const skinOn = { value: map && paint ? 1 : 0 };
  // The dye follows the colourway (or, at the default, the default style), the skin its tone, each frame it's drawn.
  mat.onBeforeRender = () => {
    const w = COLOURWAYS[Math.max(0, Math.min(COLOURWAYS.length - 1, Math.round(way.value)))];
    const st = WARRIOR_STYLES[(mat.userData.style as number | undefined) ?? warriorStyle.value] ?? WARRIOR_STYLES[0];
    const [r, g] = w.cloth >= 0 ? [w.cloth, w.trim] : [st.red, st.gold];
    dyeOn.value = paint && r >= 0 ? 1 : 0;
    if (r >= 0) {
      dyeRed.value.setHex(r);
      dyeGold.value.setHex(g);
    }
    const t = SKIN_TONES[Math.round(tone.value)];
    skinCol.value.setHex(t && t.hex >= 0 ? t.hex : WARRIOR_NATURAL);
  };
  mat.onBeforeCompile = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uMann = mann;
    sh.uniforms.uDyeRed = dyeRed;
    sh.uniforms.uDyeGold = dyeGold;
    sh.uniforms.uDyeOn = dyeOn;
    sh.uniforms.uSkin = skinCol;
    sh.uniforms.uSkinOn = skinOn;
    sh.uniforms.uSkinDbg = skinMaskDebug;
    sh.uniforms.uFem = fem;
    sh.uniforms.uInflate = { value: paintAs === "female" ? FEMALE_INFLATE : 0 };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _skin; attribute float _mauve; varying float vSkin; varying float vMauve;")
      .replace("#include <common>", "#include <common>\nuniform float uInflate;")
      // (10 Dec 2026, the owner: "the female warrior entire body is thin … make her a little thick": her body pushed
      // out along its normals a few millimetres in the file's own space (metres, standing in a T): the torso, arms and
      // legs; the head, hands and feet left as they are)
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvSkin = _skin; vMauve = _mauve;\nif (uInflate > 0.0) transformed += normalize(normal) * uInflate * smoothstep(1.50, 1.40, position.y) * smoothstep(0.05, 0.16, position.y) * smoothstep(0.66, 0.58, abs(position.x));",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying float vSkin; varying float vMauve;
uniform float uMann; uniform float uDyeOn; uniform vec3 uDyeRed; uniform vec3 uDyeGold;
uniform vec3 uSkin; uniform float uSkinOn; uniform float uSkinDbg; uniform float uFem;
float gSkin; float gMark; float gLeather;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
gSkin = 0.0; gMark = 0.0; gLeather = 0.0;
if (uSkinOn > 0.5) {
  // In display terms (the texture as painted): hue, saturation, brightness.
  vec3 c = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn) / max(mx, 1e-4);
  float hue = 0.0;
  if (mx - mn > 1e-4) {
    if (mx == c.r) hue = mod((c.g - c.b) / (mx - mn), 6.0) / 6.0;
    else if (mx == c.g) hue = ((c.b - c.r) / (mx - mn) + 2.0) / 6.0;
    else hue = ((c.r - c.g) / (mx - mn) + 4.0) / 6.0;
  }
  float hs = hue > 0.5 ? hue - 1.0 : hue;
  if (uFem > 0.5) {
    // Her skin: the warm brown, not too grey (the hair, the eyes' whites) nor too saturated (the leather, the gold).
    gSkin = smoothstep(-0.04, -0.01, hs) * (1.0 - smoothstep(0.075, 0.095, hs)) * smoothstep(0.2, 0.3, sat) * (1.0 - smoothstep(0.58, 0.66, sat))
          * smoothstep(0.14, 0.22, mx) * (1.0 - smoothstep(0.86, 0.95, mx));
    // Her cloth: the green and teal panels (dyed the colourway's cloth); her ornaments: the bright golds (its trim).
    float green = smoothstep(0.15, 0.2, hue) * (1.0 - smoothstep(0.52, 0.58, hue)) * smoothstep(0.2, 0.32, sat) * smoothstep(0.1, 0.18, mx);
    float gold = smoothstep(0.085, 0.1, hs) * (1.0 - smoothstep(0.16, 0.19, hs)) * smoothstep(0.55, 0.68, sat) * smoothstep(0.38, 0.5, mx);
    // (and her leather wrap and top, the saturated browns, as cloth: most of what she wears)
    float leather = smoothstep(0.035, 0.05, hs) * (1.0 - smoothstep(0.085, 0.1, hs)) * smoothstep(0.6, 0.7, sat) * smoothstep(0.1, 0.16, mx) * (1.0 - smoothstep(0.55, 0.68, mx));
    green = max(green, leather * (1.0 - gSkin));
    vec3 dyeC = uDyeRed * pow(clamp(mx / 0.5, 0.0, 1.6), 2.2);
    vec3 dyeT = uDyeGold * pow(clamp(mx / 0.78, 0.0, 1.4), 2.2);
    diffuseColor.rgb = mix(diffuseColor.rgb, dyeC, uDyeOn * green);
    diffuseColor.rgb = mix(diffuseColor.rgb, dyeT, uDyeOn * gold * 0.85);
#ifdef USE_MAP
    vec3 cf = pow(max(texture2D(map, vMapUv, 2.5).rgb, vec3(0.0)), vec3(1.0 / 2.2));
#else
    vec3 cf = c;
#endif
    // (her painted light and shade kept: the face's features are in it)
    float shadeF = clamp(pow(mix(max(cf.r, max(cf.g, cf.b)), mx, 0.6) / 0.5, 0.8), 0.45, 1.3);
    diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * pow(shadeF, 2.2), gSkin);
    if (uSkinDbg > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.0, 0.0), gSkin);
  } else {
  // His skin: where it's baked as skin (vSkin, tools/operator/african.ts: his leather is painted a near colour), the
  // skin's paint (not the face paint's bright orange, the seams, the beads); its shaded mauve, as red as the headband's
  // paint, only where that's baked as skin too (vMauve).
  float lo = mix(0.004, -0.035, vMauve);
  gSkin = vSkin * smoothstep(lo, lo + mix(0.012, 0.015, vMauve), hs) * (1.0 - smoothstep(0.095, 0.12, hs)) * smoothstep(0.32, 0.42, sat) * (1.0 - smoothstep(0.86, 0.93, sat))
        * smoothstep(0.08, 0.12, mx) * (1.0 - smoothstep(0.74, 0.82, mx));
  // The dyed cloth: strongly saturated reds to golds, not the near-black seams, and never on his skin's triangles
  // (the paint on his skin keeps its own colours: the owner, 7 Dec, "the cloth is color along with the skin").
  float cloth = uDyeOn * smoothstep(0.68, 0.8, sat) * smoothstep(0.18, 0.3, mx) * (1.0 - smoothstep(0.15, 0.2, hue) * step(hue, 0.9))
        * (1.0 - smoothstep(0.35, 0.65, vSkin));
  float redness = 1.0 - smoothstep(0.025, 0.065, hue < 0.5 ? hue : 0.0);
  vec3 dye = mix(uDyeGold, uDyeRed, redness);
  float lit = mx / mix(0.85, 0.62, redness);
  diffuseColor.rgb = mix(diffuseColor.rgb, dye * pow(clamp(lit, 0.0, 1.5), 2.2), cloth);
  // 8 Dec 2026 (D5, the owner: "change the colour of the markings on his whole body, the thing he wears on his body
  // should have a different color than his skin tone and also his hands and the ornament he wears on his hands ...
  // the difference should be clear ... look up some African warrior"): as the Surma, Karo and Maasai wear it, the
  // paint on his skin is white chalk (it was red and orange, near his skin's browns); his leather (the harness, the
  // belts, the guards, the bands and bangles on his arms and wrists, painted his skin's browns) is brass. The cloth
  // keeps its colours.
  float onSkin = smoothstep(0.35, 0.65, vSkin);
  float clothAny = smoothstep(0.68, 0.8, sat) * smoothstep(0.18, 0.3, mx) * (1.0 - smoothstep(0.15, 0.2, hue) * step(hue, 0.9));
  float hsOk = step(-0.07, hs) * step(hs, 0.16);
  // 8 Dec 2026 night (E1, the owner: "remove all markings on my operator model"): every mark painted on his skin
  // (the face and body paint, any hue but the cloth's) takes his skin tone, shaded as his skin is.
  float eyeWhite = smoothstep(0.55, 0.7, mx) * (1.0 - smoothstep(0.18, 0.3, sat));
  gMark = smoothstep(0.55, 0.8, vSkin) * (1.0 - eyeWhite);
  // (and the face paint's bright orange strokes by his eyes, on triangles baked only partly as skin)
  gMark = max(gMark, smoothstep(0.04, 0.2, vSkin) * step(-0.03, hs) * step(hs, 0.18) * smoothstep(0.38, 0.5, sat) * smoothstep(0.28, 0.42, mx));
  gLeather = (1.0 - onSkin) * (1.0 - clothAny) * step(-0.01, hs) * step(hs, 0.13) * smoothstep(0.2, 0.3, sat) * smoothstep(0.08, 0.14, mx) * (1.0 - smoothstep(0.72, 0.82, mx));
  vec3 brass = vec3(0.60, 0.40, 0.11) * pow(clamp(mx / 0.42, 0.55, 1.6), 2.2);
  // Real skin: the tone; the paint's light and shade mostly from a blurred read of it (its drawn muscle lines
  // soften away: the model's own form and the scene's lights shade him), kept at ~35% of its depth.
#ifdef USE_MAP
  vec3 cb = pow(max(texture2D(map, vMapUv, 3.0).rgb, vec3(0.0)), vec3(1.0 / 2.2));
#else
  vec3 cb = c;
#endif
  float mxb = max(cb.r, max(cb.g, cb.b));
  float shade = clamp(pow(mix(mxb, mx, 0.3) / 0.45, 0.35), 0.72, 1.18);
  // (E1: the painted lines under his skin tone don't show through: the shade from a wide blur only)
#ifdef USE_MAP
  vec3 cw = pow(max(texture2D(map, vMapUv, 5.5).rgb, vec3(0.0)), vec3(1.0 / 2.2));
#else
  vec3 cw = c;
#endif
  float mxw = max(cw.r, max(cw.g, cw.b));
  shade = clamp(pow(mxw / 0.45, 0.35), 0.8, 1.12);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * pow(shade, 2.2), gSkin);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * pow(shade, 2.2), gMark);
  gLeather *= 1.0 - gMark;
  diffuseColor.rgb = mix(diffuseColor.rgb, brass, gLeather);
  if (uSkinDbg > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.0, 0.0), max(gSkin, gMark));
  }
}
if (uMann > 0.5) {
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = vec3(0.34, 0.35, 0.37) * (0.85 + 0.6 * lum);
}`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.5, max(gSkin, gMark)), 0.34, gLeather);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.75, gLeather);")
      // (E1: the paint's lines are carved in his normal map too: flat on his skin)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, 0.9 * max(gSkin, gMark)));");
  };
  mat.customProgramCacheKey = () => `warriorNative5:${tier === 0 ? "L" : "S"}:${paintAs === "female" ? "f" : "m"}`;
  return { mat, skinColor: skinCol.value, way, mann, hair, spear, tone };
}

/** His locomotion clips and the speed (m/s) each is played at its own rate (measured from its feet at load). */
const LOCO = ["Idle", "Walking", "Running", "Run_03"] as const;
type Loco = (typeof LOCO)[number];

export class WarriorNativeRig {
  readonly mesh: SkinnedMesh;
  readonly material: Material;
  readonly ctl: PaintCtl;
  readonly rest: Record<BoneName, V3>;
  readonly triangles: number;
  private readonly levels: readonly import("three").BufferGeometry[];
  private readonly bare: readonly import("three").BufferGeometry[];
  private readonly trisAt: readonly number[];
  readonly rootBone: Bone;
  /** Whose rig this is (op.ts WARRIOR_SPEC, MANNEQUIN_SPEC). */
  readonly spec: NativeSpec;
  /** The template it was made from (F9 first person: the operator's own arms, fpArms.ts). */
  readonly tmpl: NativeOpTemplate;
  private readonly bones: Bone[];
  private readonly order: number[];
  private readonly parentIdx: number[];
  private readonly local: Matrix4[];
  private readonly boneInverses: Matrix4[];
  private readonly byName = new Map<string, Bone>();
  private readonly boneIdx = new Map<Bone, number>();
  private readonly mapped = new Map<BoneName, Bone>();
  /** Per native bone: the game bone it follows (BONES index), or -1. */
  private readonly follows: number[];
  /** Per native bone: its rest rotation in mesh space (from the bind). */
  private readonly restQ: Quaternion[];
  /** Each bone's rest turn in its parent's space. */
  private readonly restLocal: Quaternion[];
  /** Per native bone the game has no joint for: the region of its nearest mapped ancestor (-1: none, or mapped). */
  private readonly unmappedRegion: number[];
  /** Per native bone: the rest correction × rest rotation (the game's turn goes on the front of it), per game rest. */
  private readonly K: Quaternion[];
  private kFor: Record<BoneName, V3> | null = null;
  private readonly W: Quaternion[];
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<string, AnimationAction>();
  private readonly clips: Record<string, AnimationClip>;
  private readonly speedOf: Record<Loco, number>;
  private readonly yawOf: Record<string, number>;
  private readonly hipsBone: Bone;
  private readonly headBone: Bone;
  private readonly hipsRest: Vector3;
  private readonly footBones: Bone[];
  private readonly groundPoints: Bone[];
  private skinDirty = true;
  private deadActive = false;
  private ariseLeft = 0;
  private readonly locoW: Record<Loco, number> = { Idle: 1, Walking: 0, Running: 0, Run_03: 0 };
  /** How much of each region the game's pose has (0 his clips … 1 the game's), eased. */
  private readonly gameW = [0, 0, 0];
  /** The lobby's calm-then-Idle clock (s). */
  private calmT = 0;
  private readonly bindMatrix: Matrix4;

  constructor(tmpl: NativeOpTemplate, mesh: SkinnedMesh, tier: Tier) {
    this.tmpl = tmpl;
    this.mesh = mesh;
    this.rest = tmpl.rest;
    this.triangles = tmpl.triangles;
    this.levels = tmpl.levels;
    this.bare = tmpl.bare;
    this.trisAt = tmpl.trisAt;
    this.clips = tmpl.clips;
    this.speedOf = tmpl.speedOf as Record<Loco, number>;
    this.yawOf = tmpl.yawOf;

    const clone = tmpl.clone();
    // (his own full mesh: the lighter levels' meshes share its skin, and only their geometry is used)
    let srcSkinned: SkinnedMesh | null = null;
    const full = tmpl.levels[3];
    clone.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh && (!srcSkinned || (o as SkinnedMesh).geometry === full)) srcSkinned = o as SkinnedMesh;
    });
    if (!srcSkinned) throw new Error("Cloned African Warrior has no SkinnedMesh");
    const sm = srcSkinned as SkinnedMesh;
    const sk = sm.skeleton;

    this.bones = sk.bones;
    this.boneInverses = sk.boneInverses;
    this.bindMatrix = sm.bindMatrix.clone();
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i];
      this.byName.set(b.name, b);
      this.boneIdx.set(b, i);
    }
    const spec = tmpl.spec;
    this.spec = spec;
    this.rootBone = this.byName.get(spec.root) ?? this.bones[0];
    this.hipsBone = this.byName.get(spec.hips) ?? this.rootBone;
    this.headBone = this.byName.get(spec.head) ?? this.rootBone;
    this.hipsRest = this.hipsBone.position.clone();

    const named = (n: string) => this.byName.get(n);
    this.footBones = spec.feet.map(named).filter((b): b is Bone => !!b);
    this.groundPoints = [...this.footBones, ...spec.ground.map(named)].filter((b): b is Bone => !!b);

    for (const [gameName, mixName] of Object.entries(spec.map) as [BoneName, string][]) {
      const b = this.byName.get(mixName);
      if (b) this.mapped.set(gameName, b);
    }
    this.follows = this.bones.map(() => -1);
    for (const [g, b] of this.mapped) this.follows[this.boneIdx.get(b)!] = BONES.indexOf(g);

    this.parentIdx = this.bones.map((b) => (b.parent && this.boneIdx.has(b.parent as Bone) ? this.boneIdx.get(b.parent as Bone)! : -1));
    this.order = [];
    const seen = new Set<number>();
    const visit = (i: number) => {
      if (seen.has(i)) return;
      if (this.parentIdx[i] >= 0) visit(this.parentIdx[i]);
      seen.add(i);
      this.order.push(i);
    };
    for (let i = 0; i < this.bones.length; i++) visit(i);
    this.local = this.bones.map(() => new Matrix4());
    this.restQ = this.boneInverses.map((ib) => new Quaternion().setFromRotationMatrix(_m.copy(ib).invert()));
    this.K = this.bones.map(() => new Quaternion());
    this.W = this.bones.map(() => new Quaternion());
    // (10 Dec 2026, the owner: "the male's warrior chest is moving more than usual": a bone the game has no joint for,
    // his Spine1 between the spine and the chest, kept playing his Idle's look-round under the game's still stance and
    // twisted his chest. Such a bone now goes to its rest as far as the game's pose takes over its nearest mapped
    // ancestor's region.)
    this.restLocal = this.bones.map((_, i) => {
      const p = this.parentIdx[i];
      return p < 0 ? this.restQ[i].clone() : this.restQ[p].clone().invert().multiply(this.restQ[i]);
    });
    this.unmappedRegion = this.bones.map((_, i) => {
      if (this.follows[i] >= 0) return -1;
      for (let p = this.parentIdx[i]; p >= 0; p = this.parentIdx[p]) if (this.follows[p] >= 0) return REGION[BONES[this.follows[p]]] ?? 2;
      return -1;
    });

    mesh.geometry = sm.geometry;
    const { mat, skinColor, ...ctl } = warriorNativeMaterial(sm.material as Material, tier, tmpl.spec.paint ?? true);
    this.material = mat;
    this.ctl = ctl;
    mesh.material = mat;
    mesh.add(this.rootBone);
    mesh.bind(sk, this.bindMatrix);
    mesh.bindMode = DetachedBindMode;
    mesh.boundingSphere = new Sphere(new Vector3(0, 0.95, 0), 1.7);
    sk.update = () => this.updateSkin();

    // (10 Dec 2026: real eyes that blink, eyes.ts)
    const headI = this.boneIdx.get(this.headBone);
    if (spec.eyes && headI !== undefined && tier > 0) this.eyes = new OpEyes(this.headBone, this.boneInverses[headI], spec.eyes, skinColor);
    this.mixer = new AnimationMixer(mesh);
    for (const [name, clip] of Object.entries(this.clips)) {
      const act = this.mixer.clipAction(clip);
      if (name === "Dead" || name === "Arise") {
        act.setLoop(LoopOnce, 1);
        act.clampWhenFinished = true;
      } else act.setLoop(LoopRepeat, Infinity);
      act.enabled = true;
      act.setEffectiveWeight(name === "Idle" ? 1 : 0);
      act.play();
      this.actions.set(name, act);
    }
    this.mixer.update(0);
    this.refreshLocal();
  }

  private readonly eyes?: OpEyes;
  private hatOn = true;
  /** 8 Dec 2026: his headdress (bought in the store: shop/kit.ts "feathers"), or his bare, shaved head. */
  setHat(on: boolean): void {
    if (on === this.hatOn) return;
    this.hatOn = on;
    this.mesh.geometry = (on ? this.levels : this.bare)[this.levelNow];
  }

  private levelNow = 3;
  /** His detail level (0 far … 3 his own): the same skin and vertices, fewer triangles. */
  setLevel(level: number): void {
    const l = Math.max(0, Math.min(3, level));
    if (l === this.levelNow) return;
    this.levelNow = l;
    this.mesh.geometry = (this.hatOn ? this.levels : this.bare)[l];
  }

  trianglesAt(level: number): number {
    return this.trisAt[Math.max(0, Math.min(3, level))];
  }

  bone(name: BoneName): Bone {
    return this.mapped.get(name) ?? (name === "root" ? this.rootBone : this.headBone);
  }

  /** Transform from rest mesh space into current posed mesh space for `name`. */
  meshBoneMatrix(name: BoneName, out: Matrix4): Matrix4 {
    const b = this.bone(name);
    const i = this.boneIdx.get(b) ?? 0;
    this.refreshLocal();
    return out.multiplyMatrices(this.local[i], this.boneInverses[i]);
  }

  markDirty(): void {
    this.skinDirty = true;
  }

  flushSkin(): void {
    this.skinDirty = true;
    this.updateSkin();
  }

  /** Line his rest frames up with the game skeleton's (once per game rest). */
  private alignTo(rest: Record<BoneName, V3>): void {
    if (this.kFor === rest) return;
    this.kFor = rest;
    const A = new Map<BoneName, Quaternion>();
    const posM = (b: BoneName) => {
      const i = this.boneIdx.get(this.mapped.get(b)!)!;
      return new Vector3().setFromMatrixPosition(_m.copy(this.boneInverses[i]).invert());
    };
    const posG = (b: BoneName) => new Vector3(rest[b].x, rest[b].y, rest[b].z);
    const refOf = (b: BoneName, ref: Ref, pos: (b: BoneName) => Vector3): Vector3 => {
      const s = b.endsWith("L") ? "L" : "R";
      if (ref === "z") return new Vector3(0, 0, 1);
      if (ref === "x") return new Vector3(1, 0, 0);
      // (a rig without those fingers, a bought character's: square to the front instead)
      const has = (n: string) => this.mapped.has(n as BoneName);
      if (ref === "hand") return has(`middle1${s}`) ? pos(`middle1${s}` as BoneName).sub(pos(`hand${s}` as BoneName)) : new Vector3(0, 0, 1);
      return has(`index1${s}`) && has(`pinky1${s}`) ? pos(`index1${s}` as BoneName).sub(pos(`pinky1${s}` as BoneName)) : new Vector3(0, 0, 1);
    };
    const fm = new Quaternion();
    const fg = new Quaternion();
    for (const [b, al] of Object.entries(ALIGN) as [BoneName, { to: BoneName; ref: Ref }][]) {
      if (!this.mapped.has(b) || !this.mapped.has(al.to)) continue;
      frame(posM(al.to).sub(posM(b)), refOf(b, al.ref, posM), fm);
      frame(posG(al.to).sub(posG(b)), refOf(b, al.ref, posG), fg);
      A.set(b, fg.multiply(fm.invert()).clone());
    }
    for (const [b, as] of Object.entries(ALIGN_AS) as [BoneName, BoneName][]) {
      const a = A.get(as);
      if (a) A.set(b, a.clone());
    }
    for (let i = 0; i < this.bones.length; i++) {
      const g = this.follows[i];
      const a = g >= 0 ? A.get(BONES[g]) : undefined;
      this.K[i].copy(a ?? _q.identity()).multiply(this.restQ[i]);
    }
  }

  /**
   * One frame: his clips, the game's pose blended in where he has no clip for it, the feet on the ground, then the
   * hands on the gun (`hold`). The game's animator has already done the clocks (stepGait) and posed `game`.
   */
  update(dt: number, a: AnimState, speed: number, air: number, hideHead: boolean, game: GamePose, hold?: () => void): void {
    this.alignTo(game.rest);
    const dead = a.dead >= 0;
    this.eyes?.update(dt, dead);
    if (dead && !this.actions.has("Dead")) {
      // (no death clip of its own: the game's fall, all of it)
      this.gameW.fill(1);
      this.mixer.update(dt);
      this.blendGame(game);
      this.finishPose(air, hideHead, true);
      return;
    }
    if (dead) {
      if (!this.deadActive) {
        this.deadActive = true;
        this.ariseLeft = 0;
        for (const [n, act] of this.actions) {
          if (n === "Dead") {
            act.reset();
            act.setEffectiveTimeScale(1);
            act.setEffectiveWeight(1);
            act.play();
          } else act.setEffectiveWeight(0);
        }
        this.gameW.fill(0);
      }
      this.mixer.update(dt);
      this.finishPose(air, hideHead, true);
      return;
    }
    if (this.deadActive) {
      this.deadActive = false;
      this.actions.get("Dead")?.stop();
      const arise = this.actions.get("Arise");
      if (arise) {
        arise.reset();
        arise.setEffectiveTimeScale(1);
        arise.setEffectiveWeight(1);
        arise.play();
        this.ariseLeft = this.clips.Arise?.duration ?? 1.833;
      }
    }
    if (this.ariseLeft > 0) this.ariseLeft = Math.max(0, this.ariseLeft - dt);

    // What the game's pose takes over. Whole body: a clip, an emote, an action, sitting, sliding, swimming, a
    // crawl; the legs (and the hips) in the air, crouched, or stepping sideways or back (his clips only walk
    // forward); the arms with a gun in them (the weapon-ready upper body, then the IK).
    const arising = this.ariseLeft > 0;
    const moving = speed > 0.3;
    const side = moving ? Math.min(1, Math.max(0, (Math.abs(a.moveYaw) - 0.45) / 0.5)) : 0;
    // His locomotion: idle → walk → run → sprint by speed, each played at the speed's rate.
    const t: Record<Loco, number> = { Idle: 0, Walking: 0, Running: 0, Run_03: 0 };
    if (speed < 0.3) t.Idle = 1;
    else if (speed < 2.2) {
      const u = Math.min(1, (speed - 0.3) / 0.9);
      t.Idle = 1 - u;
      t.Walking = u;
    } else if (speed < 6) {
      const u = Math.min(1, (speed - 2.2) / 1.6);
      t.Walking = 1 - u;
      t.Running = u;
    } else {
      const u = Math.min(1, (speed - 6) / 1.8);
      t.Running = 1 - u;
      t.Run_03 = u;
    }
    // (what a body has no clip of its own for, standing, walking or running, is the game's pose: 9 Dec 2026, the
    // female warrior has only her run)
    let own = 0;
    for (const n of LOCO) if (this.actions.has(n)) own += t[n];
    let noWalk = 1 - Math.min(1, own);
    // (10 Dec 2026, the owner: "give the male warrior an idle pose for the lobby … he can stand normal for a while and
    // then do those other pose like the alert pose": standing in a lobby stance (a.pose), CALM s in the game's calm
    // stance, then his own Idle (its looking round) once through, and so on)
    if (a.pose && !moving && this.actions.has("Idle")) {
      const idleLen = Math.max(3, this.clips.Idle?.duration ?? 6);
      this.calmT = (this.calmT + dt) % (CALM + idleLen);
      const calm = this.calmT < CALM;
      if (calm) noWalk = 1;
      // (his Idle from its start each time it comes round)
      if (!calm && this.calmT - dt < CALM) this.actions.get("Idle")!.time = 0;
    } else this.calmT = 0;
    const whole = arising ? 0 : Math.max(a.clip || a.emote || a.action ? 1 : 0, a.sit, a.slide, a.swim, Math.max(0, a.stance - 1), noWalk);
    // (Shooter-style: the crouch is the game's knees taken 70% of the way and the back kept nearly upright, the
    // jump the game's tucked legs under his own arms and torso, not its arms flung wide.)
    const up = Math.min(1, air * 1.4);
    const crouch = Math.min(1, a.stance);
    const legs = arising ? 0 : Math.max(whole, up, 0.7 * crouch, side);
    const torso = arising ? 0 : Math.max(whole, 0.3 * crouch, 0.25 * up);
    const arms = arising ? 0 : Math.max(whole, a.weapon > 0 ? 1 : 0);
    const k = 1 - Math.exp(-dt * 12);
    this.gameW[0] += (legs - this.gameW[0]) * k;
    this.gameW[1] += (torso - this.gameW[1]) * k;
    this.gameW[2] += (arms - this.gameW[2]) * k;

    const kl = 1 - Math.exp(-dt * 9);
    for (const n of LOCO) this.locoW[n] += (t[n] - this.locoW[n]) * kl;
    // (over the clips this body has: one it lacks leaves no gap to its bind pose)
    const sum = LOCO.reduce((s, n) => s + (this.actions.has(n) ? this.locoW[n] : 0), 0) || 1;
    // One clock for the moving clips (each one's phase kept in step: a crossfade with the feet together).
    // (In the air his stride holds where it was: the run's clock all but stops until he lands.)
    const hang = 1 - 0.85 * up;
    const rate = (n: Loco) => (n === "Idle" ? 1 : Math.max(0.7, Math.min(1.45, speed / Math.max(0.5, this.speedOf[n])))) * hang;
    for (const [name, act] of this.actions) {
      if (name === "Dead") continue;
      const w = name === "Arise" ? (arising ? 1 : 0) : arising ? 0 : (LOCO as readonly string[]).includes(name) ? this.locoW[name as Loco] / sum : 0;
      if (name !== "Arise") act.setEffectiveTimeScale(rate(name as Loco));
      act.setEffectiveWeight(w);
    }
    this.mixer.update(dt);
    // Facing ahead: the clips' average hip turn taken back out (the whole stance turns, the feet stay planted).
    let yaw = 0;
    for (const n of LOCO) yaw += (this.locoW[n] / sum) * (this.yawOf[n] ?? 0);
    if (arising) yaw = this.yawOf.Arise ?? 0;
    // Standing, his Idle looks round, its hips swinging ±45° off that: shooter-style, the hips (and so the torso)
    // stay to the front and the legs are turned back so the feet stay where the clip plants them.
    const h = this.hipsBone.quaternion;
    const idleW = arising ? 0 : this.locoW.Idle / sum;
    const swing = idleW * (2 * Math.atan2(h.y, h.w) - yaw);
    if (Math.abs(yaw) > 1e-3 || Math.abs(swing) > 1e-3) {
      const before = _q2.setFromAxisAngle(_v.set(0, 1, 0), -yaw).multiply(h);
      h.premultiply(_q.setFromAxisAngle(_v, -yaw - swing));
      if (Math.abs(swing) > 1e-3) {
        // thigh' = hips'⁻¹ · (hips with only the average taken out) · thigh
        _qp.copy(h).invert().multiply(before);
        for (const s of ["L", "R"] as const) this.bone(`thigh${s}`).quaternion.premultiply(_qp);
      }
    }

    // The game's pose on his joints, region by region.
    if (this.gameW[0] > 0.002 || this.gameW[1] > 0.002 || this.gameW[2] > 0.002) this.blendGame(game);
    this.leanInto(this.lean * (1 - this.gameW[1]));
    this.finishPose(air, hideHead, false);
    hold?.();
  }

  /** v11 row 11: the slope's lean (radians, forward > 0; Human.slopeLean), on top of his clip. */
  lean = 0;

  /**
   * Lean the body forward (or back) from the waist by `angle`, about the body's own side-to-side axis (mesh space,
   * whatever way the clip turns his hips): the spine and chest share it, the neck and head turn back to keep the eyes
   * level.
   */
  private leanInto(angle: number): void {
    if (Math.abs(angle) < 1e-3) return;
    this.mesh.updateWorldMatrix(true, false);
    this.mesh.getWorldQuaternion(_qm).invert();
    for (const [name, f] of LEAN_SHARE) {
      const b = this.bone(name);
      if (!b.parent) continue;
      b.parent.updateWorldMatrix(true, false);
      // the parent's turn in mesh space, P: local' = P⁻¹ · R · P · local
      b.parent.getWorldQuaternion(_qp).premultiply(_qm);
      _q.setFromAxisAngle(_v.set(1, 0, 0), angle * f).multiply(_qp);
      b.quaternion.premultiply(_q.premultiply(_q2.copy(_qp).invert()));
    }
  }

  /** Each joint the game's turn from rest (in mesh space), slerped in by its region's weight; the hips' move too. */
  private blendGame(game: GamePose): void {
    const R = game.rest;
    for (const i of this.order) {
      const b = this.bones[i];
      const p = this.parentIdx[i];
      const g = this.follows[i];
      if (g >= 0) {
        const w = this.gameW[REGION[BONES[g]] ?? 2];
        if (w > 0.002) {
          // Target in mesh space, then in the parent's space as it is now.
          _q.copy(game.q[g]).multiply(this.K[i]);
          if (p >= 0) _q.premultiply(_qp.copy(this.W[p]).invert());
          b.quaternion.slerp(_q, w);
        }
      } else if (this.unmappedRegion[i] >= 0) {
        const w = this.gameW[this.unmappedRegion[i]];
        if (w > 0.002) b.quaternion.slerp(this.restLocal[i], w);
      }
      if (p >= 0) this.W[i].copy(this.W[p]).multiply(b.quaternion);
      else this.W[i].copy(b.quaternion);
    }
    const w = this.gameW[0];
    if (w > 0.002) {
      const ratio = this.hipsRest.y / Math.max(0.3, R.hips.y);
      _v.set(
        this.hipsRest.x + (game.hips.x - R.hips.x) * ratio,
        this.hipsRest.y + (game.hips.y - R.hips.y) * ratio,
        this.hipsRest.z + (game.hips.z - R.hips.z) * ratio,
      );
      this.hipsBone.position.lerp(_v, w);
    }
    void PARENT;
  }

  /**
   * Close a hand round a grip (hold.ts): each finger turned toward the palm about the axis across the hand, in
   * world space (so his finger bones' own axes don't matter); the trigger finger less, the thumb round the far side.
   */
  grip(side: "L" | "R", amount: number): void {
    const hand = this.bone(`hand${side}`);
    const idx = this.bone(`index1${side}`);
    const pin = this.bone(`pinky1${side}`);
    const mid = this.bone(`middle1${side}`);
    hand.updateWorldMatrix(true, true);
    const h = hand.getWorldPosition(new Vector3());
    const d = mid.getWorldPosition(new Vector3()).sub(h).normalize();
    const across = idx.getWorldPosition(new Vector3()).sub(pin.getWorldPosition(new Vector3())).normalize();
    // The palm's normal (into the grip): for his right hand across × d, his left d × across.
    const n = side === "R" ? new Vector3().crossVectors(across, d) : new Vector3().crossVectors(d, across);
    const axis = new Vector3().crossVectors(d, n).normalize();
    for (const f of ["index", "middle", "ring", "pinky"] as const) {
      const trig = side === "R" && f === "index";
      const ang = [trig ? 0.55 : 0.95, trig ? 0.7 : 1.15, trig ? 0.35 : 0.75];
      for (const kk of [1, 2, 3] as const) this.turnWorld(this.bone(`${f}${kk}${side}` as BoneName), axis, ang[kk - 1] * amount);
    }
    // The thumb: round toward the palm about the hand's own direction, then its tip curled.
    const th1 = this.bone(`thumb1${side}`);
    this.turnWorld(th1, d, (side === "R" ? -1 : 1) * 0.45 * amount);
    const t2 = this.bone(`thumb2${side}`);
    const tdir = this.bone(`thumb3${side}`).getWorldPosition(new Vector3()).sub(t2.getWorldPosition(new Vector3())).normalize();
    const taxis = new Vector3().crossVectors(tdir, n).normalize();
    this.turnWorld(t2, taxis, 0.35 * amount);
    this.turnWorld(this.bone(`thumb3${side}`), taxis, 0.4 * amount);
    this.skinDirty = true;
  }

  private turnWorld(b: Bone, axis: Vector3, angle: number): void {
    b.updateWorldMatrix(true, false);
    _q.setFromAxisAngle(axis, angle).multiply(b.getWorldQuaternion(_q2));
    (b.parent as Bone).getWorldQuaternion(_qp);
    b.quaternion.copy(_qp.invert().multiply(_q));
    b.updateMatrix();
    b.updateWorldMatrix(false, true);
  }

  private finishPose(air: number, hideHead: boolean, dead: boolean): void {
    this.headBone.scale.setScalar(hideHead ? 0.001 : 1);
    this.refreshLocal();
    // His feet on the ground (lying down: whatever is lowest), never under it in the air.
    const pts = dead ? this.groundPoints : this.footBones;
    let minY = Infinity;
    for (const b of pts) {
      const y = this.local[this.boneIdx.get(b)!].elements[13];
      if (y < minY) minY = y;
    }
    if (Number.isFinite(minY)) {
      const floor = dead ? 0.06 : 0.025;
      if (air <= 0.5 || minY < floor) {
        this.hipsBone.position.y += floor - minY;
        this.refreshLocal();
      }
    }
    this.mesh.updateMatrixWorld(true);
    this.skinDirty = true;
  }

  private refreshLocal(): void {
    for (const i of this.order) {
      this.bones[i].updateMatrix();
      const p = this.parentIdx[i];
      if (p < 0) this.local[i].copy(this.bones[i].matrix);
      else this.local[i].multiplyMatrices(this.local[p], this.bones[i].matrix);
    }
  }

  private updateSkin(): void {
    if (!this.skinDirty) return;
    this.skinDirty = false;
    this.refreshLocal();
    const sk = this.mesh.skeleton;
    const out = sk.boneMatrices;
    for (let i = 0; i < this.bones.length; i++) _m2.multiplyMatrices(this.local[i], this.boneInverses[i]).toArray(out, i * 16);
    if (sk.boneTexture) sk.boneTexture.needsUpdate = true;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mesh);
    this.rootBone.removeFromParent();
    this.material.dispose();
    this.eyes?.dispose();
  }
}
