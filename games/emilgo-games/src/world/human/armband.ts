// The captain's armband (v6, the owner: "a difference that captain have than
// teammates ... like in football how captains have a ribbon they tie on their
// biceps"): a yellow band with a black C round the squad leader's left upper
// arm, riding that bone so it follows every move.
//
// Fitted to the body: the band's radius is the widest the arm's own skin gets
// round the band's line (the upper arm's vertices near it), plus a hair, so it
// sits on the sleeve without sinking in or floating. One small mesh, drawn
// only on leaders (a squad has one): a draw each, at most six on a field.

import {
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  type BufferGeometry,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";

import { BONES, type BoneName, type V3 } from "./skeleton";

let tex: CanvasTexture | null = null;

/** Yellow, a dark edge top and bottom, and a black C every quarter turn (one always faces you). */
function bandTexture(): CanvasTexture {
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const x = c.getContext("2d")!;
  x.fillStyle = "#f2c230";
  x.fillRect(0, 0, 256, 48);
  x.fillStyle = "#1a1a1a";
  x.fillRect(0, 0, 256, 5);
  x.fillRect(0, 43, 256, 5);
  x.font = '900 30px Montserrat, "Arial Black", sans-serif';
  x.textAlign = "center";
  x.textBaseline = "middle";
  // Drawn mirrored: seen from outside the cylinder its U runs the other way, so the C reads right.
  for (const u of [32, 96, 160, 224]) {
    x.save();
    x.translate(u, 25);
    x.scale(-1, 1);
    x.fillText("C", 0, 0);
    x.restore();
  }
  tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Where along the upper arm the band sits: this share of the way from shoulder to elbow. */
const ALONG = 0.42;
const WIDTH = 0.055;

/**
 * The band for `side`'s upper arm of this body (its rest geometry and joints).
 * Returned positioned in the bone's own space: add it to that bone.
 */
export function armbandMesh(
  geometry: BufferGeometry,
  rest: Record<BoneName, V3>,
  side: "L" | "R" = "L",
  boneIndex?: number,
  boneInverse?: Matrix4,
  team?: { color: number; along: number },
): Mesh {
  const bone = `upperArm${side}` as BoneName;
  const sh = rest[bone];
  const el = rest[`foreArm${side}` as BoneName];
  const a = new Vector3(sh.x, sh.y, sh.z);
  const axis = new Vector3(el.x - sh.x, el.y - sh.y, el.z - sh.z);
  const len = axis.length() || 0.28;
  axis.divideScalar(len);
  const at = a.clone().addScaledVector(axis, len * (team?.along ?? ALONG));

  // The arm's own thickness round that line: its upper-arm vertices within a band's width of it.
  const bi = boneIndex ?? BONES.indexOf(bone);
  const pos = geometry.attributes.position;
  const si = geometry.attributes.skinIndex;
  const sw = geometry.attributes.skinWeight;
  const v = new Vector3();
  const off: Vector3[] = [];
  if (pos && si && sw) {
    for (let i = 0; i < pos.count; i++) {
      // The vertex's main bone.
      let b = si.getX(i);
      let w = sw.getX(i);
      if (sw.getY(i) > w) (w = sw.getY(i)), (b = si.getY(i));
      if (sw.getZ(i) > w) (w = sw.getZ(i)), (b = si.getZ(i));
      if (sw.getW(i) > w) (w = sw.getW(i)), (b = si.getW(i));
      if (b !== bi) continue;
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(at);
      const along = v.dot(axis);
      if (Math.abs(along) > WIDTH * 0.6) continue;
      off.push(v.addScaledVector(axis, -along).clone());
    }
  }
  // Round the arm's own middle (a rig's bone line needn't run through it), and not the widest: a cuff, a strap or a
  // stray vertex near the line would float the band off the arm.
  if (off.length >= 6) {
    const mid = off.reduce((m, o) => m.add(o), new Vector3()).divideScalar(off.length);
    at.add(mid);
    for (const o of off) o.sub(mid);
  }
  const d = off.map((o) => o.length()).sort((p, q) => p - q);
  let r = d.length ? d[Math.min(d.length - 1, Math.floor(d.length * 0.85))] : 0;
  if (r <= 0.02 || r > 0.12) r = 0.05;
  const rad = r * 1.04 + 0.004;

  const geo = new CylinderGeometry(rad, rad, WIDTH, 16, 1, true);
  const mat = team
    ? new MeshLambertMaterial({ map: teamTexture(team.color, false), side: DoubleSide, emissive: dim(team.color) })
    : new MeshLambertMaterial({ map: bandTexture(), side: DoubleSide, emissive: 0x2a2000 });
  const mesh = new Mesh(geo, mat);
  // In the body's space, then into the bone's (native rigs pass boneInverse; game skeleton has no rest rotation).
  const body = new Matrix4().compose(at, new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis), new Vector3(1, 1, 1));
  if (boneInverse) mesh.matrix.copy(boneInverse).multiply(body);
  else mesh.matrix.makeTranslation(-sh.x, -sh.y, -sh.z).multiply(body);
  mesh.matrixAutoUpdate = false;
  mesh.name = team ? "teamband" : "armband";
  mesh.castShadow = false;
  return mesh;
}

// v11 B19, team colours: a solid band in the team's colour round both upper arms (below the captain's), and a
// badge on the chest, readable from far. One canvas per colour (eight at most), shared by every body wearing it.
const teamTex = new Map<string, CanvasTexture>();

/** A little of the colour as glow, so the mark still reads in shade. */
function dim(color: number): number {
  return (((color >> 16) & 255) * 0.3) << 16 | (((color >> 8) & 255) * 0.3) << 8 | ((color & 255) * 0.3);
}

/** The band (a light edge top and bottom) or the badge (a disc, a light ring, a chevron), in `color`. */
function teamTexture(color: number, badge: boolean): CanvasTexture {
  const key = `${color}:${badge}`;
  const had = teamTex.get(key);
  if (had) return had;
  const hex = `#${color.toString(16).padStart(6, "0")}`;
  const c = document.createElement("canvas");
  const x = c.getContext("2d")!;
  if (badge) {
    c.width = c.height = 64;
    x.fillStyle = "#f4f4f0";
    x.beginPath();
    x.arc(32, 32, 31, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = hex;
    x.beginPath();
    x.arc(32, 32, 25, 0, Math.PI * 2);
    x.fill();
    // A chevron pointing up, in the light edge's colour.
    x.fillStyle = "#f4f4f0";
    x.beginPath();
    x.moveTo(16, 40);
    x.lineTo(32, 22);
    x.lineTo(48, 40);
    x.lineTo(48, 47);
    x.lineTo(32, 30);
    x.lineTo(16, 47);
    x.closePath();
    x.fill();
  } else {
    c.width = 64;
    c.height = 48;
    x.fillStyle = hex;
    x.fillRect(0, 0, 64, 48);
    x.fillStyle = "#f4f4f0";
    x.fillRect(0, 0, 64, 6);
    x.fillRect(0, 42, 64, 6);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  teamTex.set(key, t);
  return t;
}

/**
 * The team badge on the chest of this body, on its front surface a third of the way from the chest joint up to the
 * shoulders. Returned positioned in the chest bone's own space: add it to that bone.
 */
export function chestBadgeMesh(
  geometry: BufferGeometry,
  rest: Record<BoneName, V3>,
  color: number,
  boneIndex?: number,
  boneInverse?: Matrix4,
): Mesh {
  const ch = rest.chest;
  const shY = (rest.upperArmL.y + rest.upperArmR.y) / 2;
  const y = ch.y + (shY - ch.y) * 0.35;
  const x0 = (rest.upperArmL.x + rest.upperArmR.x) / 2;
  // Which way the body faces (+Z on the game's skeleton; a native rig's toes say).
  const fwd = rest.toeL && rest.footL && Math.abs(rest.toeL.z - rest.footL.z) > 0.01 ? Math.sign(rest.toeL.z - rest.footL.z) : 1;
  // The chest's front at that height: the chest bone's vertices near the midline.
  const bi = boneIndex ?? BONES.indexOf("chest");
  const pos = geometry.attributes.position;
  const si = geometry.attributes.skinIndex;
  const sw = geometry.attributes.skinWeight;
  let front = -1;
  if (pos && si && sw) {
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - y) > 0.035 || Math.abs(pos.getX(i) - x0) > 0.06) continue;
      let b = si.getX(i);
      let w = sw.getX(i);
      if (sw.getY(i) > w) (w = sw.getY(i)), (b = si.getY(i));
      if (sw.getZ(i) > w) (w = sw.getZ(i)), (b = si.getZ(i));
      if (sw.getW(i) > w) (w = sw.getW(i)), (b = si.getW(i));
      if (b !== bi) continue;
      front = Math.max(front, (pos.getZ(i) - ch.z) * fwd);
    }
  }
  if (front < 0.04 || front > 0.25) front = 0.12;
  const at = new Vector3(x0, y, ch.z + fwd * (front + 0.008));
  const geo = new CircleGeometry(0.05, 20);
  const mat = new MeshLambertMaterial({ map: teamTexture(color, true), emissive: dim(color), side: DoubleSide });
  const mesh = new Mesh(geo, mat);
  const body = new Matrix4().compose(at, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), fwd > 0 ? 0 : Math.PI), new Vector3(1, 1, 1));
  if (boneInverse) mesh.matrix.copy(boneInverse).multiply(body);
  else mesh.matrix.makeTranslation(-ch.x, -ch.y, -ch.z).multiply(body);
  mesh.matrixAutoUpdate = false;
  mesh.name = "teambadge";
  mesh.castShadow = false;
  return mesh;
}
