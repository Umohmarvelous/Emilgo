// 10 Dec 2026 (the owner: "the female eyes do not look realistic, fix and also make them both able to blink their
// eyes"): the operators' painted eyes (his read as white blobs, hers smeared by her scan) get real ones: a wet eyeball
// (a sclera with a little warmth at the corners, a dark brown iris with its ring and fibres, a black pupil, the
// light's glint off a clear cornea) in each socket, and lids of his or her own skin tone over them, the upper one
// coming down to blink (every 2–6 s, now and then twice) and closed when the operator is down.
//
// Each body says where its eyes are (op.ts NativeSpec.eyes: in its bind pose, the centre of the eye's front); they
// ride the head bone.

import {
  CanvasTexture,
  Color,
  type Bone,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";

export interface EyeSpec {
  /** the left and right eye's front centre, in the body's bind pose (metres, mesh space) */
  l: [number, number, number];
  r: [number, number, number];
  /** the eyeball's radius */
  radius: number;
  /** how far each eye looks out sideways from straight ahead (radians), and down */
  splay?: number;
  pitch?: number;
  /** the lids' open position (radians above the eye's equator for the upper lid's edge; below for the lower) */
  upper?: number;
  lower?: number;
  /**
   * Lids only, no eyeball (10 Dec 2026, the owner: "the male warrioir's eyes you added is in the wrong position, it
   * already has an eye you need to make it blink not add new eyes"): his own painted eyes stay; a lid of his skin
   * sweeps down over each one to blink, and is out of sight while the eye is open.
   */
  lidsOnly?: boolean;
  /** the lid's width (×, across the eye) for a painted eye wider than it is tall */
  lidWide?: number;
}

let eyeTex: CanvasTexture | null = null;
/** The eyeball's picture, wrapped round a sphere: the iris faces +Z (u = 0.25, v = 0.5). */
function eyeTexture(): CanvasTexture {
  if (eyeTex) return eyeTex;
  const W = 512;
  const H = 256;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const c = cv.getContext("2d")!;
  // Sclera: off-white, warmer and a touch pink toward the back (the corners show it).
  const g = c.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, "#d9c3b6");
  g.addColorStop(0.25, "#f1ebe4");
  g.addColorStop(0.5, "#d6bdb0");
  g.addColorStop(0.75, "#c9aa9c");
  g.addColorStop(1, "#d9c3b6");
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // A few faint vessels from the corners.
  c.strokeStyle = "rgba(170,70,60,0.18)";
  c.lineWidth = 1;
  for (let i = 0; i < 18; i++) {
    const side = i % 2 ? 1 : -1;
    let x = W * 0.25 + side * W * (0.16 + Math.random() * 0.05);
    let y = H * (0.35 + Math.random() * 0.3);
    c.beginPath();
    c.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x -= side * (4 + Math.random() * 6);
      y += (Math.random() - 0.5) * 8;
      c.lineTo(x, y);
    }
    c.stroke();
  }
  // Iris (half-angle ~0.55 rad): equirect, so its width in u is twice its height in v's scale.
  const cx = W * 0.25;
  const cy = H * 0.5;
  const ry = (0.56 / Math.PI) * H;
  const rx = (0.56 / (2 * Math.PI)) * W;
  c.save();
  c.translate(cx, cy);
  c.scale(rx / ry, 1);
  const ig = c.createRadialGradient(0, 0, ry * 0.2, 0, 0, ry);
  ig.addColorStop(0, "#2a1409");
  ig.addColorStop(0.35, "#4a2612");
  ig.addColorStop(0.7, "#5b3018");
  ig.addColorStop(0.9, "#2c160a");
  ig.addColorStop(1, "#140904");
  c.fillStyle = ig;
  c.beginPath();
  c.arc(0, 0, ry, 0, Math.PI * 2);
  c.fill();
  // Fibres.
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2 + Math.random() * 0.05;
    c.strokeStyle = i % 3 ? "rgba(120,70,30,0.35)" : "rgba(20,8,2,0.35)";
    c.beginPath();
    c.moveTo(Math.cos(a) * ry * 0.38, Math.sin(a) * ry * 0.38);
    c.lineTo(Math.cos(a) * ry * (0.8 + Math.random() * 0.15), Math.sin(a) * ry * (0.8 + Math.random() * 0.15));
    c.stroke();
  }
  // Pupil.
  c.fillStyle = "#050302";
  c.beginPath();
  c.arc(0, 0, ry * 0.36, 0, Math.PI * 2);
  c.fill();
  c.restore();
  eyeTex = new CanvasTexture(cv);
  eyeTex.colorSpace = SRGBColorSpace;
  eyeTex.anisotropy = 4;
  return eyeTex;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();

/** A pair of eyes with lids, on a head bone. */
export class OpEyes {
  readonly group = new Group();
  private readonly uppers: Mesh[] = [];
  private readonly lowers: Mesh[] = [];
  private readonly lidMat: MeshStandardMaterial;
  private readonly eyeMat: MeshStandardMaterial;
  private readonly spec: EyeSpec;
  private next = 1.5 + Math.random() * 3;
  private t = 0;
  private twice = false;
  /** 0 open … 1 shut (the blink, or held shut) */
  private shut = 0;

  /**
   * `headInv`: the head bone's inverse bind matrix (mesh → the bone's rest space), so the bind-pose positions land
   * on the bone as it moves. `skin`: the colour the lids take (the body's skin tone, linear, kept up to date).
   */
  constructor(head: Bone, headInv: Matrix4, spec: EyeSpec, private readonly skin: Color) {
    this.spec = spec;
    const r = spec.radius;
    const ball = new SphereGeometry(r, 24, 16);
    const eyeMat = (this.eyeMat = new MeshStandardMaterial({ map: eyeTexture(), roughness: 0.08, metalness: 0, envMapIntensity: 1.4 }));
    this.lidMat = new MeshStandardMaterial({ color: skin, roughness: 0.55, metalness: 0 });
    // The lids: domes a little larger than the eye, the front half of a sphere above (or below) its edge.
    const lidR = r * 1.05;
    const upperGeo = new SphereGeometry(lidR, 20, 10, 0, Math.PI, 0, Math.PI / 2 + 0.25);
    const lowerGeo = new SphereGeometry(lidR * 0.99, 20, 8, 0, Math.PI, Math.PI / 2 - 0.25, Math.PI / 2 + 0.25);
    // (phi 0 … π is three's sphere's front half, +Z: just what a lid is)
    _m.copy(headInv);
    _m.decompose(_v, _q, _s);
    const toBone = _q.clone();
    for (const side of ["l", "r"] as const) {
      const p = spec[side];
      // The eye's centre: the front centre, back by its radius along the face's forward (+Z in the bind pose).
      const centre = new Vector3(p[0], p[1], p[2] - r * 0.92).applyMatrix4(headInv);
      const eye = new Group();
      eye.position.copy(centre);
      eye.quaternion.copy(toBone);
      const splay = (spec.splay ?? 0.08) * (side === "l" ? 1 : -1);
      const look = new Group();
      look.rotation.set(spec.pitch ?? 0.05, splay, 0);
      const up = new Mesh(upperGeo, this.lidMat);
      if (spec.lidsOnly) {
        up.scale.set(spec.lidWide ?? 1, 1, 1);
        eye.add(up);
      } else {
        look.add(new Mesh(ball, eyeMat));
        const lo = new Mesh(lowerGeo, this.lidMat);
        eye.add(look, up, lo);
        this.lowers.push(lo);
      }
      this.uppers.push(up);
      this.group.add(eye);
    }
    for (const o of [this.group]) o.traverse((m) => ((m as Mesh).frustumCulled = false));
    head.add(this.group);
    this.pose();
  }

  /** The lids where they belong for `shut` (0 open … 1 closed). */
  private pose(): void {
    const upOpen = this.spec.upper ?? 0.3;
    const loOpen = this.spec.lower ?? 0.5;
    // The upper lid's edge: from `upOpen` above the equator down past where the lower lid's has risen to.
    const upEdge = upOpen + (-(loOpen - 0.15) - 0.04 - upOpen) * this.shut;
    // (the dome's edge is 0.25 rad below its equator as built: turn it so the edge sits at upEdge)
    const upRot = -(upEdge + 0.25);
    for (const u of this.uppers) {
      u.rotation.x = upRot;
      // (lids only: there while it closes, gone once the eye is open again)
      if (this.spec.lidsOnly) u.visible = this.shut > 0.02;
    }
    const loEdge = loOpen - 0.15 * this.shut;
    // (its edge built 0.25 rad above the equator: turned down to sit loEdge below it)
    for (const l of this.lowers) l.rotation.x = 0.25 + loEdge;
  }

  /** Each frame: the blink's clock (and shut when `down`). */
  update(dt: number, down: boolean): void {
    this.lidMat.color.copy(this.skin).multiplyScalar(0.82);
    this.t += dt;
    let want = 0;
    if (down) want = 1;
    else {
      this.next -= dt;
      if (this.next <= 0) {
        this.t = 0;
        this.twice = Math.random() < 0.15;
        this.next = 2 + Math.random() * 4 + (this.twice ? 0.35 : 0);
      }
      // A blink: 70 ms down, 40 ms held, 120 ms up (and again, the double one).
      const b = (x: number) => (x < 0 ? 0 : x < 0.07 ? x / 0.07 : x < 0.11 ? 1 : x < 0.23 ? 1 - (x - 0.11) / 0.12 : 0);
      want = Math.max(b(this.t), this.twice ? b(this.t - 0.3) : 0);
    }
    const s = down ? this.shut + (want - this.shut) * Math.min(1, dt * 6) : want;
    if (Math.abs(s - this.shut) > 1e-3) {
      this.shut = s;
      this.pose();
    }
  }

  set visible(v: boolean) {
    this.group.visible = v;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((m) => (m as Mesh).geometry?.dispose());
    this.lidMat.dispose();
    this.eyeMat.dispose();
  }
}
