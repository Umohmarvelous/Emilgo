// Dev only (operator bake): the armour and the dressing over the outfit-as-body. Every piece is
// rigid on one bone (or follows the torso where it is leather lying on it), built from the
// same fields as the body so it sits on it, never through it.
//   gold    neck rings (11, stacked, flaring onto the collarbones), wrist coils
//   bronze  pauldrons (3 lames a side), upper-arm plates, long vambraces, the sun-disc buckle, studs
//   strap   the harness V down the front, the belt
//   beads   the chevron beadwork panel and its tabard to the knees
//   flap    hip flaps round the sides and back
import type { BoneName } from "../../../src/world/human/skeleton";
import { P, REST, armField, legField, lerp3, shaftField, smin, torso, v, type Field, type Vec } from "./sdf";
import { cast, chainW, cross, dot, len, mad, newPart, nrm, pushV, smooth, sub, torsoW, type Mat, type Part, type W } from "./form";
import { grad } from "./sdf";

const Z: Record<string, number> = { gold: 7, bronze: 8, strap: 9, beads: 10, flap: 11, stud: 12 };

// ── Generators ───────────────────────────────────────────────────────────────

interface Patch {
  name: string;
  mat: Mat;
  zone: number;
  nu: number;
  nv: number;
  /** The outer surface at (u, v) in [0, 1]²: its point and outward normal. */
  at: (u: number, v: number) => { p: Vec; n: Vec };
  thick: number;
  weights: (p: Vec, u: number, v: number) => W;
  /** Physical size for the UVs (metres across u, along v). */
  size: [number, number];
}

/** A thick shell: the outer surface, the inner (thick behind it) and the rims between. */
function patch(o: Patch): Part {
  const pt = newPart(o.name, o.mat);
  pt.zone = o.zone;
  const O: { p: Vec; n: Vec }[][] = [];
  for (let i = 0; i <= o.nu; i++) {
    O.push([]);
    for (let j = 0; j <= o.nv; j++) O[i].push(o.at(i / o.nu, j / o.nv));
  }
  const W = (i: number, j: number) => o.weights(O[i][j].p, i / o.nu, j / o.nv);
  const stride = o.nv + 1;
  // which way round the outer quads face
  const a0 = O[0][0].p, a1 = O[1][0].p, a2 = O[0][1].p;
  const fn = cross(sub(a1, a0), sub(a2, a0));
  const flip = dot(fn, O[0][0].n) < 0;
  const grid = (inner: boolean) => {
    const base = pt.pos.length / 3;
    for (let i = 0; i <= o.nu; i++)
      for (let j = 0; j <= o.nv; j++) {
        const { p, n } = O[i][j];
        pushV(pt, inner ? mad(p, n, -o.thick) : p, inner ? [-n[0], -n[1], -n[2]] : n, [(i / o.nu) * o.size[0], (j / o.nv) * o.size[1]], W(i, j));
      }
    for (let i = 0; i < o.nu; i++)
      for (let j = 0; j < o.nv; j++) {
        const a = base + i * stride + j, b = a + stride, c = a + 1, d = b + 1;
        if (flip !== inner) pt.idx.push(a, c, b, b, c, d);
        else pt.idx.push(a, b, c, b, d, c);
      }
  };
  grid(false);
  grid(true);
  // rims: walk the border, outer and inner edge vertices with a sideways normal
  const loop: [number, number][] = [];
  for (let i = 0; i < o.nu; i++) loop.push([i, 0]);
  for (let j = 0; j < o.nv; j++) loop.push([o.nu, j]);
  for (let i = o.nu; i > 0; i--) loop.push([i, o.nv]);
  for (let j = o.nv; j > 0; j--) loop.push([0, j]);
  const rb = pt.pos.length / 3;
  for (let k = 0; k <= loop.length; k++) {
    const [i, j] = loop[k % loop.length];
    const [i2, j2] = loop[(k + 1) % loop.length];
    const { p, n } = O[i][j];
    const t = nrm(sub(O[i2][j2].p, p));
    let side = nrm(cross(t, n));
    if (flip) side = [-side[0], -side[1], -side[2]];
    pushV(pt, p, side, [k * 0.01, 0], W(i, j));
    pushV(pt, mad(p, n, -o.thick), side, [k * 0.01, o.thick], W(i, j));
  }
  for (let k = 0; k < loop.length; k++) {
    const a = rb + k * 2, b = a + 1, c = a + 2, d = a + 3;
    if (flip) pt.idx.push(a, c, b, b, c, d);
    else pt.idx.push(a, b, c, b, d, c);
  }
  return pt;
}

/** A closed ring with a rounded-rectangle section, round an axis point. */
function ring(name: string, mat: Mat, zone: number, centre: (th: number) => Vec, axisUp: Vec, w: number, h: number, seg: number, wts: W, steps = 2): Part {
  seg = Math.max(8, seg);
  const pt = newPart(name, mat);
  pt.zone = zone;
  // the section: a rounded rectangle, radial half-width w/2, height h
  const sec: [number, number, number, number][] = [];
  const rr = Math.min(w, h) * 0.45;
  const corners: [number, number, number][] = [
    [w / 2 - rr, h / 2 - rr, 0],
    [-(w / 2 - rr), h / 2 - rr, Math.PI / 2],
    [-(w / 2 - rr), -(h / 2 - rr), Math.PI],
    [w / 2 - rr, -(h / 2 - rr), (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, a0] of corners)
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (k / Math.max(1, steps)) * (Math.PI / 2);
      sec.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, Math.cos(a), Math.sin(a)]);
    }
  const ns = sec.length;
  for (let s = 0; s <= seg; s++) {
    const th = (s / seg) * Math.PI * 2;
    const c = centre(th);
    const c2 = centre(th + 0.01);
    const t = nrm(sub(c2, c));
    const out = nrm(cross(t, axisUp));
    for (const [x, y, nx, ny] of sec) pushV(pt, mad(mad(c, out, x), axisUp, y), nrm(mad(mad([0, 0, 0], out, nx), axisUp, ny)), [s / seg, y / h], wts);
  }
  for (let s = 0; s < seg; s++)
    for (let k = 0; k < ns; k++) {
      const a = s * ns + k, b = s * ns + ((k + 1) % ns), c = a + ns, d = b + ns;
      pt.idx.push(a, c, b, b, c, d);
    }
  return pt;
}

/** A little dome stud at p facing n. */
function studs(name: string, at: { p: Vec; n: Vec; w: W }[], r = 0.0034, q = 1): Part {
  const pt = newPart(name, "bronze");
  pt.zone = Z.stud;
  for (const { p, n, w } of at) {
    const base = pt.pos.length / 3;
    const t = nrm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const b = cross(n, t);
    const lat = Math.max(2, Math.round(4 * q)), lon = Math.max(6, Math.round(10 * q));
    for (let i = 0; i <= lat; i++)
      for (let j = 0; j <= lon; j++) {
        const a = (i / lat) * (Math.PI / 2), bb = (j / lon) * Math.PI * 2;
        const d: Vec = nrm(mad(mad(mad([0, 0, 0], n, Math.cos(a)), t, Math.sin(a) * Math.cos(bb)), b, Math.sin(a) * Math.sin(bb)));
        pushV(pt, mad(mad(p, n, -r * 0.35), d, r), d, [j / lon, i / lat], w);
      }
    for (let i = 0; i < lat; i++)
      for (let j = 0; j < lon; j++) {
        const a = base + i * (lon + 1) + j, c = a + lon + 1;
        pt.idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
  }
  return pt;
}

/** A point on a field: cast from c along d, plus an offset; and its normal. */
function on(f: Field, c: Vec, d: Vec, off: number): { p: Vec; n: Vec } {
  const r = cast(f, c, d, 0.35);
  const p0 = mad(c, d, r);
  const n = grad(f, p0[0], p0[1], p0[2], 0.001);
  return { p: mad(p0, n, off), n };
}

// ── The pieces ───────────────────────────────────────────────────────────────

export function buildArmour(q = 1): Part[] {
  const parts: Part[] = [];
  const rs = q < 0.4 ? 1 : 2; // ring section detail
  const sq = q / 0.72; // stud detail
  const withStuds = q >= 0.3;
  const R = (n: number) => Math.max(3, Math.round(n * q));

  // Neck rings: 11 gold bands stacked from the collarbones to under the jaw; the lowest flare out
  // to sit on the trapezius and the top of the chest, like real coils, leaning a little forward.
  const nR = 11;
  const lowRings = q < 0.4;
  const neckBands: [number, number, number][] = [];
  for (let k = 0; k < nR; k++) {
    const y = 1.392 + k * 0.0106;
    const flare = 0.03 * Math.pow(smooth(1.452, 1.392, y), 1.6);
    const rad = 0.06 + flare;
    const cz = -0.008 + (y - 1.45) * 0.08;
    const tilt = 0.05;
    const wn = smooth(1.4, 1.47, y);
    neckBands.push([y, rad * 1.07, rad]);
    if (!lowRings)
      parts.push(
        ring(`ring${k}`, "gold", Z.gold, (th) => [Math.sin(th) * rad * 1.07, y - Math.cos(th) * tilt * rad, cz + Math.cos(th) * rad], [0, 1, 0], 0.0044, 0.0102, R(52), [["neck", wn], ["chest", 1 - wn]], rs),
      );
  }
  if (lowRings) parts.push(bandColumn("neckRings", [0, 0, -0.008], [0, 1, 0], neckBands, 0.0102, 0.0044, Math.max(10, R(40)), (p) => [["neck", smooth(1.4, 1.47, p[1])], ["chest", 1 - smooth(1.4, 1.47, p[1])]]));

  const tf: Field = torso;
  for (const s of [1, -1] as const) {
    const L = s === 1 ? "L" : "R";
    const af = armField(s);
    const both: Field = (x, y, z) => Math.min(tf(x, y, z), af(x, y, z));
    const S = v(REST[`upperArm${L}`]), E = v(REST[`foreArm${L}`]), Wr = v(REST[`hand${L}`]);

    // Pauldrons: three lames over the deltoid, each lower one further out, overlapping like scales.
    const C: Vec = [s * 0.16, 1.342, -0.006];
    const lames: [number, number, number][] = [
      [0.18, 0.82, 0.011],
      [0.66, 1.22, 0.016],
      [1.06, 1.58, 0.021],
    ];
    lames.forEach(([t0, t1, off], k) => {
      parts.push(
        patch({
          name: `pauldron${L}${k}`,
          mat: "bronze",
          zone: Z.bronze,
          nu: R(28),
          nv: R(12),
          thick: 0.0035,
          size: [0.22, 0.07],
          at: (u, w) => {
            const th = t0 + (t1 - t0) * w;
            const ph = (u - 0.5) * 2 * (1.25 + 0.15 * k);
            const d = nrm([s * Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]);
            const lip = 0.006 * Math.pow(w, 3); // the lower edge flares out
            const r = on(both, C, d, off + lip);
            return r;
          },
          weights: () => (k === 0 ? [[`clav${L}` as BoneName, 0.5], [`upperArm${L}` as BoneName, 0.5]] : [[`upperArm${L}` as BoneName, 1]]),
        }),
      );
    });

    // Upper-arm plate under the lames, on the outside of the arm.
    const armAt = (A: Vec, B: Vec, f: Field, t: number, ph: number, off: number) => {
      const c = lerp3(A, B, t);
      const ax = nrm(sub(B, A));
      const out0 = nrm(sub([s, 0, 0], mad([0, 0, 0], ax, dot([s, 0, 0], ax))));
      const fw = cross(ax, out0);
      const d = nrm(mad(mad([0, 0, 0], out0, Math.cos(ph)), fw, Math.sin(ph) * -s));
      return on(f, c, d, off);
    };
    parts.push(
      patch({
        name: `rerebrace${L}`,
        mat: "bronze",
        zone: Z.bronze,
        nu: R(20),
        nv: R(16),
        thick: 0.003,
        size: [0.12, 0.13],
        at: (u, w) => armAt(S, E, af, 0.38 + 0.44 * w, (u - 0.5) * 2.2, 0.005),
        weights: () => [[`upperArm${L}` as BoneName, 1]],
      }),
    );

    // Vambraces: long, from just above the wrist coils to under the elbow, open on the inside,
    // flaring at the elbow.
    parts.push(
      patch({
        name: `vambrace${L}`,
        mat: "bronze",
        zone: Z.bronze,
        nu: R(30),
        nv: R(22),
        thick: 0.003,
        size: [0.16, 0.18],
        at: (u, w) => armAt(E, Wr, af, 0.06 + 0.66 * w, (u - 0.5) * 2 * 2.25, 0.0045 + 0.009 * Math.pow(1 - w, 2.5)),
        weights: () => [[`foreArm${L}` as BoneName, 1]],
      }),
    );

    // Wrist coils: 8 gold rings over the glove's cuff.
    const fax = nrm(sub(Wr, E));
    const coilBands: [number, number, number][] = [];
    for (let k = 0; k < 8; k++) {
      const t = 0.75 + k * 0.032;
      const c = lerp3(E, Wr, t);
      const rad = cast(af, c, [s, 0, 0], 0.2) * 0.55 + cast(af, c, [0, 0, 1], 0.2) * 0.45 + 0.0045;
      const u0 = nrm(cross(fax, [0, 0, 1])), w0 = nrm(cross(fax, u0));
      coilBands.push([t * len(sub(Wr, E)), rad * 1.05, rad]);
      if (!lowRings)
        parts.push(
          ring(`coil${L}${k}`, "gold", Z.gold, (th) => mad(mad(c, u0, Math.sin(th) * rad * 1.05), w0, Math.cos(th) * rad), fax, 0.0034, 0.0068, R(30), [[`foreArm${L}` as BoneName, 1]], rs),
        );
    }
    if (lowRings) parts.push(bandColumn(`coils${L}`, E, fax, coilBands, 0.0068, 0.0034, Math.max(8, R(24)), () => [[`foreArm${L}` as BoneName, 1]]));

    // The harness strap: from under the rings, down the front to the belt, bordering the panel.
    const line: Vec[] = [
      [s * 0.088, 1.385, 0],
      [s * 0.078, 1.3, 0],
      [s * 0.06, 1.2, 0],
      [s * 0.05, 1.1, 0],
      [s * 0.045, 1.03, 0],
    ];
    const frontOf = (x: number, y: number, off: number) => on(tf, [x * 0.92, y, -0.03], nrm([x * 0.35, 0, 1]), off);
    const at = (v0: number) => {
      const n = line.length - 1, f = v0 * n, i = Math.min(n - 1, Math.floor(f));
      return lerp3(line[i], line[i + 1], f - i);
    };
    const strapW = 0.026;
    parts.push(
      patch({
        name: `strap${L}`,
        mat: "strap",
        zone: Z.strap,
        nu: R(6),
        nv: R(40),
        thick: 0.003,
        size: [strapW, 0.38],
        at: (u, w) => {
          const c = at(w);
          return frontOf(c[0] + (u - 0.5) * strapW, c[1], 0.0075);
        },
        weights: (p) => torsoW(p),
      }),
    );
    const sAt: { p: Vec; n: Vec; w: W }[] = [];
    for (let k = 1; k < 15; k++) {
      const c = at(k / 15);
      const r = frontOf(c[0], c[1], 0.0105);
      sAt.push({ ...r, w: torsoW(r.p) });
    }
    if (withStuds) parts.push(studs(`strapStuds${L}`, sAt, 0.0034, sq));

  }

  parts.push(...flaps(R));
  parts.push(...spear(R));

  // The beadwork panel: on the chest from under the rings to the belt, then the tabard hanging
  // to the knees in front of the thighs.
  {
    const hipF: Field = (x, y, z) => Math.min(torso(x, y, z), legField(1)(x, y, z), legField(-1)(x, y, z));
    const top = 1.34, belt = 0.99, bottom = 0.5;
    const nu = R(18), nv = R(80);
    const rows: { p: Vec; n: Vec }[][] = [];
    let hangZ = 0;
    for (let j = 0; j <= nv; j++) {
      const y = top + (bottom - top) * (j / nv);
      const wdt = y > belt ? 0.118 - (top - y) * 0.09 : 0.087 + (belt - y) * 0.07;
      const row: { p: Vec; n: Vec }[] = [];
      // on the body: project; below the belt: a stiff panel hanging in front of the thighs
      let maxZ = -1;
      for (let i = 0; i <= nu; i++) {
        const x = (i / nu - 0.5) * wdt;
        const r = on(hipF, [x * 0.92, y, -0.03], nrm([x * 0.35, 0, 1]), 0.0065);
        row.push(r);
        maxZ = Math.max(maxZ, r.p[2]);
      }
      if (y <= belt + 0.01) {
        hangZ = j === 0 ? maxZ : Math.max(maxZ + 0.004, hangZ - 0.0012);
        const k = smooth(belt + 0.01, belt - 0.06, y);
        for (let i = 0; i <= nu; i++) {
          const x = (i / nu - 0.5) * wdt;
          const flat: Vec = [x, y, hangZ - 0.006 * Math.pow((2 * i) / nu - 1, 2)];
          row[i] = { p: lerp3(row[i].p, flat, k), n: nrm(lerp3(row[i].n, [0, 0, 1], k)) };
        }
      } else hangZ = maxZ;
      rows.push(row);
    }
    parts.push(
      patch({
        name: "panel",
        mat: "beads",
        zone: Z.beads,
        nu,
        nv,
        thick: 0.004,
        size: [0.11, top - bottom],
        at: (u, w) => rows[Math.round(w * nv)][Math.round(u * nu)],
        weights: (p, u, w) => {
          if (p[1] > belt) return torsoW(p);
          const t = 0.4 * smooth(belt, bottom, p[1]);
          return [["hips", 1 - t], ["thighL", t / 2], ["thighR", t / 2]];
        },
      }),
    );
  }

  // The belt round the waist, studded, and the sun-disc buckle over the panel.
  {
    const nu = R(96), nv = R(6);
    const yT = 1.03, yB = 0.982;
    parts.push(
      patch({
        name: "belt",
        mat: "strap",
        zone: Z.strap,
        nu,
        nv,
        thick: 0.004,
        size: [0.8, yT - yB],
        at: (u, w) => {
          const th = Math.PI + (u - 0.5) * 2 * Math.PI * 0.985;
          const y = yT + (yB - yT) * w;
          return on(torso, [0, y, -0.008], [Math.sin(th), 0, Math.cos(th)], 0.011);
        },
        weights: () => [["hips", 0.7], ["spine", 0.3]],
      }),
    );
    const bs: { p: Vec; n: Vec; w: W }[] = [];
    for (let k = 0; k < 28; k++) {
      const th = Math.PI + ((k + 0.5) / 28 - 0.5) * 2 * Math.PI * 0.95;
      if (Math.abs(Math.sin(th)) < 0.28 && Math.cos(th) > 0) continue; // under the buckle
      const r = on(torso, [0, (yT + yB) / 2, -0.008], [Math.sin(th), 0, Math.cos(th)], 0.0155);
      bs.push({ ...r, w: [["hips", 0.7], ["spine", 0.3]] });
    }
    if (withStuds) parts.push(studs("beltStuds", bs, 0.0042, sq));
    parts.push(buckle(on(torso, [0, 1.006, -0.008], [0, 0, 1], 0.034).p));
  }
  return parts;
}

/** The sun disc: a domed boss, a ring, and 16 rays, facing +Z. */
/** Hip flaps: layered leather panels round the sides and back, each with a pointed hem, hanging
 *  from the belt and falling away from the thighs. */
function flaps(R: (n: number) => number): Part[] {
  const out: Part[] = [];
  const hipF: Field = (x, y, z) => Math.min(torso(x, y, z), legField(1)(x, y, z), legField(-1)(x, y, z));
  // [centre angle from the front, width (rad), hem height, layer]
  const set: [number, number, number, number][] = [
    [0.95, 0.56, 0.66, 0.0],
    [-0.95, 0.56, 0.66, 0.0],
    [1.5, 0.62, 0.61, 0.005],
    [-1.5, 0.62, 0.61, 0.005],
    [2.05, 0.62, 0.63, 0.0],
    [-2.05, 0.62, 0.63, 0.0],
    [2.6, 0.62, 0.6, 0.005],
    [-2.6, 0.62, 0.6, 0.005],
    [Math.PI, 0.72, 0.58, 0.0],
  ];
  set.forEach(([ang, width, hem, lay], f) => {
    const nu = R(12), nv = R(26);
    const cols: { p: Vec; n: Vec }[][] = [];
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const th = ang + (u - 0.5) * width;
      const d: Vec = [Math.sin(th), 0, Math.cos(th)];
      const bottom = hem - 0.04 * (1 - Math.abs(2 * u - 1));
      const col: { p: Vec; n: Vec }[] = [];
      let prev = 0;
      for (let j = 0; j <= nv; j++) {
        const y = 0.995 + (bottom - 0.995) * (j / nv);
        const c: Vec = [0, y, -0.01];
        let r = cast(hipF, c, d, 0.3);
        if (j > 0 && (r > 0.24 || r < prev - 0.0012)) r = prev - 0.0012;
        prev = r;
        col.push({ p: mad(c, d, r + 0.012 + lay + 0.02 * Math.pow(j / nv, 1.6)), n: d });
      }
      cols.push(col);
    }
    const side = Math.sin(ang);
    const L = side > 0.2 ? "thighL" : side < -0.2 ? "thighR" : null;
    out.push(
      patch({
        name: `flap${f}`,
        mat: "flap",
        zone: Z.flap,
        nu,
        nv,
        thick: 0.004,
        size: [0.2, 0.4],
        at: (u, w) => cols[Math.round(u * nu)][Math.round(w * nv)],
        weights: (p, u, w) => {
          const t = 0.6 * smooth(0, 1, w);
          return L ? [["hips", 1 - t], [L as BoneName, t]] : [["hips", 1 - t], ["thighL", t / 2], ["thighR", t / 2]];
        },
      }),
    );
  });
  // ankle straps over the boot's seam
  for (const s of [1, -1] as const) {
    const Lr = s === 1 ? "L" : "R";
    const A = v(REST[`foot${Lr}`]);
    const sh = shaftField(s);
    const y = 0.124;
    const c: Vec = [A[0], y, A[2] - 0.005];
    const rx = cast(sh, c, [1, 0, 0], 0.2), rz = cast(sh, c, [0, 0, 1], 0.2), rb = cast(sh, c, [0, 0, -1], 0.2);
    out.push(
      ring(`ankle${Lr}`, "strap", Z.strap, (th) => [c[0] + Math.sin(th) * (rx + 0.003), y, c[2] + Math.cos(th) * ((Math.cos(th) > 0 ? rz : rb) + 0.003)], [0, 1, 0], 0.0045, 0.026, R(40), [[`shin${Lr}` as BoneName, 0.5], [`foot${Lr}` as BoneName, 0.5]]),
    );
  }
  return out;
}

/** A stack of bands as one grooved lathe round an axis (the low-detail neck rings and coils):
 *  bands = [centre along the axis, radius across (x), radius front-back (z)]; weights per point. */
function bandColumn(name: string, O: Vec, axis: Vec, bands: [number, number, number][], h: number, w: number, seg: number, wts: (p: Vec) => W): Part {
  const pt = newPart(name, "gold");
  pt.zone = Z.gold;
  const u0 = nrm(cross(axis, Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const fwd = nrm(cross(u0, axis));
  // profile: for each band a groove, a rounded crown, a groove
  const prof: [number, number, number, number][] = []; // [t, rx, rz, normal tilt]
  for (const [t, rx, rz] of bands) {
    prof.push([t - h / 2, rx - 0.0012, rz - 0.0012, -1]);
    prof.push([t - h / 4, rx + w * 0.4, rz + w * 0.4, -0.4]);
    prof.push([t + h / 4, rx + w * 0.4, rz + w * 0.4, 0.4]);
    prof.push([t + h / 2, rx - 0.0012, rz - 0.0012, 1]);
  }
  const np = prof.length;
  for (let s2 = 0; s2 <= seg; s2++) {
    const a = (s2 / seg) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (const [t, rx, rz, tilt] of prof) {
      const radial = nrm(mad(mad([0, 0, 0], u0, sa * rz), fwd, ca * rx));
      const radial0 = nrm(mad(mad([0, 0, 0], u0, sa), fwd, ca));
      const p = mad(mad(mad(O, axis, t), u0, sa * rx), fwd, ca * rz);
      pushV(pt, p, nrm(mad(radial0, axis, -tilt * 0.6)), [s2 / seg, t], wts(p));
      void radial;
    }
  }
  for (let s2 = 0; s2 < seg; s2++)
    for (let k = 0; k < np - 1; k++) {
      const a = s2 * np + k, b = a + 1, c = a + np, d = c + 1;
      pt.idx.push(a, b, c, b, d, c);
    }
  return pt;
}

/** A lathe along +Z from origin O: profile (z, radius); rigid on one bone. */
function lathe(name: string, mat: Mat, zone: number, O: Vec, prof: [number, number][], seg: number, w: W): Part {
  const pt = newPart(name, mat);
  pt.zone = zone;
  for (let s2 = 0; s2 <= seg; s2++) {
    const a = (s2 / seg) * Math.PI * 2;
    let acc = 0;
    for (let k = 0; k < prof.length; k++) {
      const [z, r] = prof[k];
      const [z2, r2] = prof[Math.min(prof.length - 1, k + 1)];
      const [z0, r0] = prof[Math.max(0, k - 1)];
      const dz = z2 - z0, dr = r2 - r0;
      const l = Math.hypot(dz, dr) || 1;
      if (k) acc += Math.hypot(z - prof[k - 1][0], r - prof[k - 1][1]);
      pushV(pt, [O[0] + Math.cos(a) * r, O[1] + Math.sin(a) * r, O[2] + z], nrm([Math.cos(a) * dz / l, Math.sin(a) * dz / l, -dr / l]), [(s2 / seg) * 2 * Math.PI * Math.max(r, 0.005), acc], w);
    }
  }
  const np = prof.length;
  for (let s2 = 0; s2 < seg; s2++)
    for (let k = 0; k < np - 1; k++) {
      const a = s2 * np + k, b = a + 1, c = a + np, d = c + 1;
      pt.idx.push(a, b, c, b, d, c);
    }
  return pt;
}

/** The spear, rigid in the right hand, built along +Z through the closed fist's grip (the bind
 *  pose holds it level; the poses stand it up). Ebony shaft, a leather grip, bronze bands, socket
 *  and butt spike; a forged iron leaf blade with a raised midrib and polished edges. */
function spear(R: (n: number) => number): Part[] {
  const Wr = v(REST.handR);
  const O: Vec = [Wr[0] + 0.021, Wr[1] - P.palm * 0.62, Wr[2] + 0.004];
  const w: W = [["handR", 1]];
  const out: Part[] = [];
  const seg = R(20);
  out.push(lathe("shaft", "wood", 14, O, [[-1.02, 0.0], [-1.02, 0.0118], [-0.2, 0.0126], [0.3, 0.0128], [0.78, 0.0118], [0.79, 0.0]], seg, w));
  out.push(lathe("grip", "strap", 9, O, [[-0.13, 0.0124], [-0.125, 0.0145], [0.14, 0.0145], [0.145, 0.0125]], seg, w));
  for (const z of [-0.15, 0.16, 0.5, -0.6]) out.push(lathe(`band${z}`, "gold", 7, O, [[z - 0.012, 0.0126], [z - 0.009, 0.0152], [z + 0.009, 0.0152], [z + 0.012, 0.0126]], seg, w));
  out.push(lathe("socket", "bronze", 12, O, [[0.74, 0.0118], [0.745, 0.0165], [0.76, 0.0172], [0.765, 0.0145], [0.8, 0.0152], [0.835, 0.013], [0.84, 0.0145], [0.85, 0.0145], [0.87, 0.0095], [0.89, 0.006]], seg, w));
  out.push(lathe("butt", "bronze", 12, O, [[-1.1, 0.0], [-1.098, 0.003], [-1.06, 0.0105], [-1.02, 0.0138], [-1.0, 0.0138], [-0.995, 0.0118]], seg, w));
  // the blade: leaf outline along z, a lens section with a midrib; flat in the X plane of the fist
  const pt = newPart("blade", "iron");
  pt.zone = 15;
  const z0 = 0.86, Lb = 0.4, nz = R(48), na = R(14);
  const half = (t: number) => 0.034 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.9) * (1 - 0.15 * t) + 0.0015;
  for (let i = 0; i <= nz; i++) {
    const t = i / nz;
    const hw = t >= 1 ? 0.0002 : half(t);
    const th = 0.0045 * (1 - 0.7 * t) + 0.0006;
    for (let j = 0; j <= na; j++) {
      // round the section: j 0..na/2 one face, na/2..na the other
      const a = (j / na) * Math.PI * 2;
      const cx = Math.cos(a), sy = Math.sin(a);
      // lens: x across the blade, y thickness; a midrib (thicker in the middle)
      const x = cx * hw;
      const rib = 1 - Math.pow(Math.abs(cx), 0.6) * 0.75;
      const y = sy * th * rib;
      const p: Vec = [O[0] + y, O[1] + x, O[2] + z0 + t * Lb];
      const n = nrm([sy / Math.max(th * rib, 1e-4), cx / Math.max(hw, 1e-4) * 0.15, -0.02]);
      pushV(pt, p, n, [x + 0.04, t * Lb], w);
    }
  }
  for (let i = 0; i < nz; i++)
    for (let j = 0; j < na; j++) {
      const a = i * (na + 1) + j, b = a + 1, c = a + na + 1, d = c + 1;
      pt.idx.push(a, c, b, b, c, d);
    }
  out.push(pt);
  return out;
}

function buckle(c: Vec): Part {
  const pt = newPart("buckle", "bronze");
  pt.zone = Z.stud;
  const w: W = [["hips", 1]];
  // lathe profile (radius, height)
  const prof: [number, number][] = [
    [0, 0.011], [0.006, 0.0105], [0.011, 0.0085], [0.013, 0.0072], [0.0145, 0.0078], [0.017, 0.0078], [0.0185, 0.006], [0.0215, 0.0045], [0.0235, 0.0045], [0.0245, 0.002], [0.0245, -0.002],
  ];
  const seg = 48;
  const base = pt.pos.length / 3;
  for (const p of prof) p[0] *= 1.3;
  for (let s = 0; s <= seg; s++) {
    const a = (s / seg) * Math.PI * 2;
    for (let k = 0; k < prof.length; k++) {
      const [r, h] = prof[k];
      const [r2, h2] = prof[Math.min(prof.length - 1, k + 1)];
      const [r0, h0] = prof[Math.max(0, k - 1)];
      const tr = r2 - r0, th = h2 - h0;
      const nl = Math.hypot(tr, th) || 1;
      const nr = th / nl, nh = -tr / nl;
      pushV(pt, [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, c[2] + h], nrm([Math.cos(a) * nr, Math.sin(a) * nr, nh]), [s / seg, k / prof.length], w);
    }
  }
  const np = prof.length;
  for (let s = 0; s < seg; s++)
    for (let k = 0; k < np - 1; k++) {
      const a = base + s * np + k, b = a + 1, cc = a + np, d = cc + 1;
      pt.idx.push(a, cc, b, b, cc, d);
    }
  // rays: thin pyramids from the rim outward, alternating long and short
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const L = (k % 2 ? 0.032 : 0.042) * 1.3;
    const dir: Vec = [Math.cos(a), Math.sin(a), 0], side: Vec = [-Math.sin(a), Math.cos(a), 0];
    const r0 = 0.023 * 1.3;
    const p0 = mad(mad(c, dir, r0), side, 0.0042), p1 = mad(mad(c, dir, r0), side, -0.0042);
    const tip = mad(mad(c, dir, L), [0, 0, 1], 0.001);
    const ridge = mad(mad(c, dir, r0 + 0.002), [0, 0, 1], 0.0045);
    const b0 = pt.pos.length / 3;
    const n1 = nrm(cross(sub(tip, p0), sub(ridge, p0))), n2 = nrm(cross(sub(ridge, p1), sub(tip, p1)));
    pushV(pt, mad(p0, [0, 0, 1], 0.0005), n1, [0, 0], w);
    pushV(pt, ridge, n1, [0.5, 0], w);
    pushV(pt, tip, n1, [1, 0], w);
    pushV(pt, mad(p1, [0, 0, 1], 0.0005), n2, [0, 1], w);
    pushV(pt, ridge, n2, [0.5, 1], w);
    pushV(pt, tip, n2, [1, 1], w);
    pt.idx.push(b0, b0 + 2, b0 + 1, b0 + 3, b0 + 4, b0 + 5);
  }
  return pt;
}

export { smin, P, len, chainW };
