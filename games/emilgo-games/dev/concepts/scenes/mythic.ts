// Dev only (concept renders): ÀṢẸ, the African warrior mythic operator.
//   mythic          hero shot, level 3, gold core, on the savanna at dusk
//   mythic-levels   the five evolution levels side by side
//   mythic-cores    the four colour cores (level 3)
//   mythic-mask     the leopard-spirit mask, close
//   mythic-turn     front, three-quarter, side, back
//   mythic-ult      Ògún's Judgement: the thrown spear calls a pillar of lightning
//   mythic-ward     Ancestral Ward: a dome of glyph light
//   mythic-dash     Leopard Step: afterimages and burning paw prints
//   mythic-mvp      level 5 MVP: the ancestors rise behind her
// &core=gold|crimson|indigo|violet &level=1..5 override where it makes sense.

import { Color, DirectionalLight, DodecahedronGeometry, FogExp2, Group, HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, CylinderGeometry, Scene, Vector3, CatmullRomCurve3, TubeGeometry, MeshBasicMaterial, AdditiveBlending } from "three";
import { loadScans } from "../../../src/world/human";
import { loadScanLevel } from "../../../src/world/human/scanbody";
import { CORES, aura, bolt, ghostMaterial, ghostify, glyphCircle, pawPrint, plantSpear, raiseArm, settleW, sparks, spear, spirit, wardDome, warrior, type Core, type Level } from "../lib/mythic";
import { phMat, spot, studio, texturesReady } from "../lib/sets";
import { camera, done, draw, hdri, q, useSky } from "../lib/stage";
import { DataUtils } from "three";
import { fbm, reseed, rnd } from "../lib/tex";

const qCore = (q.get("core") as Core) ?? "gold";
const qLevel = Number(q.get("level") ?? 3) as Level;

/** Clamp the sky's sun so gold highlights don't overflow the half-float buffer (NaN blocks in the bloom). */
async function tameSky(name: string, max = 40): Promise<void> {
  const t = await hdri(name);
  const d = t.image.data as Uint16Array | Float32Array;
  if ((t as unknown as { _tamed?: boolean })._tamed) return;
  (t as unknown as { _tamed?: boolean })._tamed = true;
  if (d instanceof Uint16Array) {
    const hm = DataUtils.toHalfFloat(max);
    for (let i = 0; i < d.length; i++) if ((d[i] & 0x7fff) > hm) d[i] = hm;
  } else for (let i = 0; i < d.length; i++) d[i] = Math.min(max, d[i]);
  t.needsUpdate = true;
}

/** Savanna at dusk: dry earth, acacias against the sky, low warm sun, haze. */
async function savanna(scene: Scene, opts: { sky?: string; fog?: number; fogColor?: number; sunK?: number; rot?: number } = {}): Promise<void> {
  if (q.get("tame") !== "0") await tameSky(opts.sky ?? "qwantani_dusk_2_puresky");
  await useSky(scene, opts.sky ?? "qwantani_dusk_2_puresky", { background: true, intensity: 0.45, bgIntensity: 0.32, rotation: opts.rot ?? Number(q.get("rot") ?? 2.4) });
  scene.fog = new FogExp2(opts.fogColor ?? 0x3a2620, opts.fog ?? 0.022);
  const ground = new PlaneGeometry(160, 160, 160, 160);
  const p = ground.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const d = Math.hypot(x, y);
    p.setZ(i, d > 6 ? fbm(x * 0.05, y * 0.05, 3, 64) * Math.min(1, (d - 6) / 20) * 3 : 0);
  }
  ground.computeVertexNormals();
  const gm = new Mesh(ground, phMat("dry_mud_field_001", 60, { color: new Color(0x8a6f5a) } as never));
  gm.rotation.x = -Math.PI / 2;
  gm.receiveShadow = true;
  scene.add(gm);
  // Acacias: a trunk, a few branches, a flat umbrella crown.
  const bark = new MeshStandardMaterial({ color: 0x1a120d, roughness: 1 });
  const leaf = new MeshStandardMaterial({ color: 0x1e2414, roughness: 1, flatShading: true });
  reseed(4);
  for (const [x, z, s] of [[-12, -26, 1.2], [14, -32, 1.6], [-26, -42, 1.9], [30, -55, 2.2], [4, -62, 2.0]] as const) {
    const t = new Group();
    const trunk = new Mesh(new CylinderGeometry(0.08, 0.16, 3, 7), bark);
    trunk.position.y = 1.5;
    trunk.rotation.z = (rnd() - 0.5) * 0.25;
    t.add(trunk);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + rnd();
      const br = new Mesh(new CylinderGeometry(0.03, 0.06, 1.6, 5), bark);
      br.position.set(Math.cos(a) * 0.5, 3.4, Math.sin(a) * 0.5);
      br.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
      t.add(br);
    }
    for (let k = 0; k < 7; k++) {
      const cr = new Mesh(new DodecahedronGeometry(1, 1), leaf);
      cr.scale.set(1.4 + rnd(), 0.28, 1.2 + rnd());
      cr.position.set((rnd() - 0.5) * 3.2, 4.0 + rnd() * 0.3, (rnd() - 0.5) * 2.4);
      t.add(cr);
    }
    t.position.set(x, 0, z);
    t.scale.setScalar(s);
    scene.add(t);
  }
  const sun = new DirectionalLight(0xff9a5a, 2.2 * (opts.sunK ?? 1));
  sun.position.set(-14, 7, -26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -8; sc.right = 8; sc.top = 8; sc.bottom = -8; sc.near = 1; sc.far = 80;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(new HemisphereLight(0x8a7ea0, 0x2a1a12, 0.35));
  await texturesReady();
}

function frontKey(scene: Scene, k = 1): void {
  spot(scene, 0xffe2c4, 140 * k, [2.4, 2.8, 5.0], [0, 1.2, 0], 0.45, 0.8, true);
  spot(scene, 0x9fb4ff, 40 * k, [-4, 1.8, 3], [0, 1.3, 0], 0.5, 0.8, false);
}

export default async function render(name: string): Promise<void> {
  await loadScans();
  await Promise.all([loadScanLevel(2), loadScanLevel(3)]);
  const scene = new Scene();
  const cam = camera(30);
  const sunAt = new Vector3(-140, 60, -260);

  if (name === "mythic") {
    await savanna(scene);
    const w = warrior({ level: qLevel, core: qCore, wind: 0.55 });
    scene.add(w.h.mesh);
    settleW(w, 0.3);
    plantSpear(scene, w);
    if (!q.get("noaura")) aura(scene, w);
    if (qLevel >= 3) glyphCircle(scene, qCore, new Vector3(), 1.2, 0.8);
    frontKey(scene);
    spot(scene, CORES[qCore].glow, 90, [-2.6, 2.6, -2.8], [0, 1.4, 0], 0.5, 0.6, false);
    cam.fov = 30;
    cam.position.set(1.3, 0.85, 4.9);
    cam.lookAt(0.0, 1.08, 0);
    if (q.get("probe")) return probe(scene, cam);
    draw({ scene, cam, look: { dof: null, rays: { sun: sunAt, strength: 0.35, color: [1, 0.7, 0.45] }, bloom: [0.55, 0.45, 2.2], exposure: 1.05 } });
    done({ tris: w.h.triangles });
    return;
  }

  if (name === "mythic-levels" || name === "mythic-cores") {
    studio(scene, 0x17130f);
    await useSky(scene, "photo_studio_01", { background: false, intensity: 0.35 });
    scene.fog = new FogExp2(0x17130f, 0.03);
    await texturesReady();
    const cores: Core[] = ["gold", "crimson", "indigo", "violet"];
    const n = name === "mythic-levels" ? 5 : 4;
    const gap = 1.25;
    for (let i = 0; i < n; i++) {
      const lv = (name === "mythic-levels" ? i + 1 : 3) as Level;
      const core = name === "mythic-levels" ? qCore : cores[i];
      const w = warrior({ level: lv, core, seed: 0.3 + i * 0.11, wind: 0.3 });
      w.h.mesh.position.x = (i - (n - 1) / 2) * gap;
      scene.add(w.h.mesh);
      settleW(w, -0.15 + i * 0.07);
      plantSpear(scene, w);
      aura(scene, w, { strength: 0.8, seed: i + 2 });
      if (lv >= 3) glyphCircle(scene, core, w.h.mesh.position.clone(), 0.62, 0.6, i);
    }
    spot(scene, 0xfff0e0, 520, [1, 6, 9], [0, 1.1, 0], 0.6, 0.7);
    spot(scene, 0xffb070, 200, [-3, 4, -4], [0, 1.4, 0], 0.8, 0.6, false);
    spot(scene, 0x9cc4ff, 90, [-8, 2.5, 5], [0, 1, 0], 0.6, 0.8, false);
    cam.fov = 26;
    cam.position.set(0, 1.05, n === 5 ? 8.6 : 7.6);
    cam.lookAt(0, 1.05, 0);
    if (q.get("probe")) return probe(scene, cam);
    draw({ scene, cam, look: { ao: 0, rays: null, exposure: 1.0, vignette: 0.3, bloom: [0.55, 0.45, 2.2], dof: null } });
    done();
    return;
  }

  if (name === "mythic-mask") {
    studio(scene, 0x0e0b09);
    await useSky(scene, "photo_studio_01", { background: false, intensity: 0.3 });
    await texturesReady();
    const w = warrior({ level: qLevel, core: qCore, wind: 0.3 });
    scene.add(w.h.mesh);
    settleW(w, 0.35);
    plantSpear(scene, w);
    aura(scene, w, { strength: 0.7 });
    const head = w.h.bone("head").getWorldPosition(new Vector3());
    spot(scene, 0xffe6cc, 14, [head.x + 1.2, head.y + 1, head.z + 2.2], [head.x, head.y, head.z], 0.3, 0.7, true);
    spot(scene, CORES[qCore].glow, 30, [head.x - 1.4, head.y + 0.6, head.z - 1.4], [head.x, head.y, head.z], 0.4, 0.6, false);
    cam.fov = 20;
    cam.position.set(head.x + 0.75, head.y + 0.1, head.z + 2.3);
    cam.lookAt(head.x + 0.05, head.y - 0.1, head.z);
    draw({ scene, cam, look: { dof: null, bloom: [0.55, 0.5, 2.2], exposure: 1.05, rays: null } });
    done();
    return;
  }

  if (name === "mythic-turn") {
    studio(scene, 0x221c17);
    await useSky(scene, "photo_studio_01", { background: false, intensity: 0.5 });
    await texturesReady();
    const yaws = [0, 0.75, Math.PI / 2, Math.PI];
    yaws.forEach((y, i) => {
      const w = warrior({ level: qLevel, core: qCore, seed: 0.3 + i * 0.1, wind: 0.25 });
      w.h.mesh.position.x = (i - 1.5) * 1.3;
      scene.add(w.h.mesh);
      settleW(w, y);
      plantSpear(scene, w);
    });
    spot(scene, 0xfff4e8, 460, [3, 6, 8], [0, 1, 0], 0.55, 0.7);
    spot(scene, 0xffb070, 260, [-3, 4, -3.5], [0, 1.3, 0], 0.7, 0.6, false);
    spot(scene, 0x9cc4ff, 120, [-7, 2.5, 5], [0, 1, 0], 0.6, 0.8, false);
    cam.fov = 24;
    cam.position.set(0, 1.05, 10.2);
    cam.lookAt(0, 1.05, 0);
    draw({ scene, cam, look: { rays: null, exposure: 1.0, vignette: 0.25, bloom: [0.55, 0.4, 2.2] } });
    done();
    return;
  }

  if (name === "mythic-ult") {
    await savanna(scene, { fog: 0.03, sunK: 0.6 });
    const core = qCore;
    const w = warrior({ level: 4, core, wind: 0.7, back: "ada" });
    scene.add(w.h.mesh);
    settleW(w, Math.PI - 0.25);
    const sh = w.h.bone("upperArmR").getWorldPosition(new Vector3());
    raiseArm(w, "R", sh.clone().add(new Vector3(0.12, 0.25, -0.55)), sh.clone().add(new Vector3(-0.5, -0.3, 0.2)), 0.2);
    aura(scene, w, { strength: 0.8 });
    // The spear, struck in the ground ahead; the pillar; the bolts; the circle.
    const at = new Vector3(-0.6, 0, -7.5);
    const sp = spear(w.M, 5);
    sp.position.copy(at).add(new Vector3(0, -0.5, 0));
    sp.rotation.set(0.35, 0, -0.2);
    scene.add(sp);
    glyphCircle(scene, core, at, 3.2, 1.2, 0.3);
    glyphCircle(scene, core, at, 1.6, 1.4, 1.1);
    const C = CORES[core];
    const beamMat = new MeshBasicMaterial({ color: new Color(C.hot).multiplyScalar(3), blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9, fog: false });
    const glowMat = new MeshBasicMaterial({ color: new Color(C.glow).multiplyScalar(1.2), blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.35, fog: false });
    const beam = new Mesh(new CylinderGeometry(0.22, 0.32, 60, 24, 1, true), beamMat);
    beam.position.copy(at).add(new Vector3(0, 30, 0));
    scene.add(beam);
    const halo = new Mesh(new CylinderGeometry(0.9, 1.4, 60, 24, 1, true), glowMat);
    halo.position.copy(beam.position);
    scene.add(halo);
    const boltMat = new MeshBasicMaterial({ color: new Color(C.hot).multiplyScalar(4), fog: false });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      bolt(scene, boltMat, at.clone().add(new Vector3(Math.cos(a) * 3, 14 + i * 2, Math.sin(a) * 3)), at.clone().add(new Vector3(Math.cos(a) * 0.4, 0.1, Math.sin(a) * 0.4)), 30 + i, 0.6, 0.02, 3);
    }
    // Ground arcs crawling outward.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.2;
      bolt(scene, boltMat, at.clone().add(new Vector3(0, 0.05, 0)), at.clone().add(new Vector3(Math.cos(a) * 3.4, 0.05, Math.sin(a) * 3.4)), 60 + i, 0.4, 0.01, 1);
    }
    sparks(scene, core, 2400, at.clone().add(new Vector3(0, 0, 0)), new Vector3(7, 4, 7), 9, 1.5, 2.2);
    // Flying rocks.
    reseed(8);
    const rock = new MeshStandardMaterial({ color: 0x2a2018, roughness: 1, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const r = new Mesh(new DodecahedronGeometry(0.05 + rnd() * 0.12, 0), rock);
      const a = rnd() * Math.PI * 2;
      const d = 0.8 + rnd() * 3;
      r.position.copy(at).add(new Vector3(Math.cos(a) * d, 0.2 + rnd() * 2.2, Math.sin(a) * d));
      r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      scene.add(r);
    }
    const { PointLight } = await import("three");
    const pl = new PointLight(C.glow, 400, 30, 2);
    pl.position.copy(at).add(new Vector3(0, 2, 0));
    scene.add(pl);
    frontKey(scene, 0.4);
    cam.fov = 40;
    cam.position.set(1.1, 1.55, 2.6);
    cam.lookAt(-0.5, 2.0, -7);
    draw({ scene, cam, look: { bloom: [0.55, 0.6, 2.2], exposure: 0.95, rays: null, dof: null, vignette: 0.45 } });
    done();
    return;
  }

  if (name === "mythic-ward") {
    await savanna(scene, { fog: 0.03, fogColor: 0x24160f, sunK: 0.4 });
    const core = qCore;
    const w = warrior({ level: 4, core, wind: 0.35 });
    scene.add(w.h.mesh);
    settleW(w, 0.25);
    plantSpear(scene, w);
    const sh = w.h.bone("upperArmL").getWorldPosition(new Vector3());
    raiseArm(w, "L", sh.clone().add(new Vector3(0.25, 0.05, 0.5)), sh.clone().add(new Vector3(0.5, -0.5, -0.2)), 0.1);
    aura(scene, w);
    wardDome(scene, core, new Vector3(0, 0, 0), 1.45);
    glyphCircle(scene, core, new Vector3(), 1.5, 1.3);
    // Rounds stopped in the ward: hot points with ripples.
    const C = CORES[core];
    const hit = new MeshBasicMaterial({ color: new Color(C.hot).multiplyScalar(3), blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    for (const [x, y, z] of [[0.6, 1.2, 1.25], [-0.5, 0.8, 1.32], [0.95, 0.55, 1.05], [-0.2, 1.38, 0.55]] as const) {
      const p = new Vector3(x, y, z).normalize().multiplyScalar(1.45);
      const s = new Mesh(new DodecahedronGeometry(0.02, 1), hit);
      s.position.copy(p);
      scene.add(s);
      sparks(scene, core, 60, p.clone().add(new Vector3(0, -0.1, 0)), new Vector3(0.25, 0.25, 0.25), Math.round(x * 100), 1.4, 0.8);
    }
    frontKey(scene, 0.5);
    cam.fov = 32;
    cam.position.set(1.4, 1.1, 4.4);
    cam.lookAt(0, 1.0, 0);
    draw({ scene, cam, look: { bloom: [0.55, 0.55, 2.2], exposure: 1.05, rays: null, dof: null } });
    done();
    return;
  }

  if (name === "mythic-dash") {
    await savanna(scene, { fog: 0.03 });
    const core = qCore;
    const yaw = -Math.PI / 2 + 0.25;
    const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const gm = ghostMaterial(core, 1.1);
    for (let i = 3; i >= 0; i--) {
      const w = warrior({ level: 4, core, wind: 0.9, back: "none" });
      w.h.mesh.position.copy(dir.clone().multiplyScalar(-i * 1.1));
      scene.add(w.h.mesh);
      settleW(w, yaw, 0.9 + i * 0.13, 6.5);
      if (i > 0) {
        ghostify(w.h.mesh, ghostMaterial(core, 1.2 - i * 0.25));
      } else {
        aura(scene, w, { strength: 0.9 });
        const sp = spear(w.M, 4);
        const hand = w.h.bone("handR").getWorldPosition(new Vector3());
        sp.position.copy(hand).addScaledVector(dir, -0.9).add(new Vector3(0, -0.05, 0));
        sp.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().add(new Vector3(0, 0.12, 0)).normalize());
        scene.add(sp);
      }
    }
    void gm;
    // Paw prints burning behind her; speed streaks.
    for (let k = 0; k < 9; k++) {
      const pnt = dir.clone().multiplyScalar(-k * 0.55 + 0.2).add(new Vector3(0, 0, (k % 2 ? 0.12 : -0.12)));
      pawPrint(scene, core, pnt, -yaw + Math.PI, 1 - k * 0.09);
    }
    const sm = new MeshBasicMaterial({ color: new Color(CORES[core].glow).multiplyScalar(2.2), blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6, fog: false });
    reseed(3);
    for (let k = 0; k < 14; k++) {
      const y = 0.3 + rnd() * 1.3;
      const off = (rnd() - 0.5) * 0.5;
      const side = new Vector3(-dir.z, 0, dir.x);
      const a = dir.clone().multiplyScalar(0.2 - rnd() * 0.3).add(side.clone().multiplyScalar(off)).setY(y);
      const b = a.clone().addScaledVector(dir, -(1.5 + rnd() * 2.5));
      scene.add(new Mesh(new TubeGeometry(new CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new Vector3(0, 0.03, 0)), b]), 20, 0.004 + rnd() * 0.004, 4), sm));
    }
    sparks(scene, core, 500, dir.clone().multiplyScalar(-1.6), new Vector3(3.2, 1.8, 1.2), 12, 1, 1);
    frontKey(scene, 0.8);
    cam.fov = 42;
    cam.position.set(1.2, 1.05, 5.4);
    cam.lookAt(0.8, 0.9, 0);
    draw({ scene, cam, look: { bloom: [0.55, 0.55, 2.2], exposure: 1.0, rays: { sun: sunAt, strength: 0.3, color: [1, 0.7, 0.45] }, dof: null } });
    done();
    return;
  }

  if (name === "mythic-mvp") {
    await savanna(scene, { fog: 0.045, fogColor: 0x2c1c18, sunK: 0.5 });
    const core = qCore;
    const w = warrior({ level: 5, core, wind: 0.6 });
    scene.add(w.h.mesh);
    settleW(w, 0.05);
    plantSpear(scene, w);
    aura(scene, w);
    glyphCircle(scene, core, new Vector3(), 1.6, 1.1);
    const spirits: [number, number, number, number, "braids" | "afro" | "bun" | "lowcut"][] = [
      [-1.6, -1.6, 0.3, 1.25, "braids"],
      [1.7, -1.7, -0.3, 1.25, "afro"],
      [-3.1, -3.2, 0.45, 1.45, "bun"],
      [3.2, -3.3, -0.45, 1.45, "braids"],
      [0, -4.2, 0, 1.75, "afro"],
    ];
    spirits.forEach(([x, z, y, s, hair], i) => spirit(scene, core, new Vector3(x, 0, z), y, s, hair, 0.2 + i * 0.17, 0.8 - i * 0.06));
    sparks(scene, core, 1500, new Vector3(0, 0, -2.4), new Vector3(9, 5, 5), 21, 0.9, 1.4);
    frontKey(scene, 0.9);
    spot(scene, CORES[core].glow, 300, [0, 3, -3], [0, 1.6, 0], 0.6, 0.6, false);
    cam.fov = 34;
    cam.position.set(0.1, 1.0, 5.8);
    cam.lookAt(0, 1.6, -1);
    draw({ scene, cam, look: { rays: { sun: sunAt, strength: 0.4, color: [1, 0.7, 0.45] }, bloom: [0.55, 0.55, 2.2], exposure: 1.0, dof: null } });
    done();
    return;
  }
}

void Group;

/** Debug: find NaN/Inf/hot pixels in the raw HDR frame; reported through a FAIL line. */
async function probe(scene: Scene, cam: import("three").PerspectiveCamera): Promise<void> {
  const { WebGLRenderTarget, HalfFloatType, FloatType } = await import("three");
  const { renderer, W, H } = await import("../lib/stage");
  cam.aspect = W / H;
  cam.updateProjectionMatrix();
  const rt = new WebGLRenderTarget(W, H, { type: FloatType });
  void HalfFloatType;
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  const buf = new Float32Array(W * H * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  renderer.setRenderTarget(null);
  const bad: string[] = [];
  let mx = 0, mxAt = "";
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) {
      const v = buf[i * 4 + c];
      if (!Number.isFinite(v)) { if (bad.length < 8) bad.push(`${i % W},${H - 1 - Math.floor(i / W)}:${v}`); }
      else if (v > mx) { mx = v; mxAt = `${i % W},${H - 1 - Math.floor(i / W)}`; }
    }
  }
  const hot: string[] = [];
  let nh = 0;
  for (let i = 0; i < W * H; i++) { const v = Math.max(buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2]); if (v > 8) { nh++; if (hot.length < 30 && nh % 3 === 0) hot.push(`${i % W},${H - 1 - Math.floor(i / W)}=${v.toFixed(0)}`); } }
  (window as unknown as { __done: unknown }).__done = { ok: false, error: `bad=${bad.join(" ")} max=${mx} at ${mxAt} n>8=${nh} ${hot.join(" ")}` };
}
