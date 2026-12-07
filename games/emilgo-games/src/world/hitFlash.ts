// 7 Dec 2026 (the owner, of the casual shooter ad: "yes i want that ... a white hit-flash on enemies"): whatever your
// round lands on (a rival, a spider) blinks white for a moment.
//
// How: every mesh under the body swaps its material for a white twin for FLASH seconds, then gets its own back. The
// twin is a clone made once per material and shared, with the same shader program (only the emissive colour and the
// colour differ, which are uniforms), so a flash never compiles anything and never stalls a frame. Nothing is
// changed on the body's own materials, so a dye or a skin swap made meanwhile is kept.

import { Color, type Material, type Mesh, type Object3D } from "three";

const FLASH = 0.09;
const WHITE = new Color(1, 1, 1);

const twins = new WeakMap<Material, Material>();

function twin(m: Material): Material {
  let t = twins.get(m);
  if (t) return t;
  t = m.clone();
  const a = t as Material & { emissive?: Color; emissiveIntensity?: number; color?: Color; map?: unknown };
  if (a.emissive) {
    a.emissive.copy(WHITE);
    a.emissiveIntensity = 0.85;
  } else if (a.color) a.color.copy(WHITE);
  twins.set(m, t);
  return t;
}

interface Lit {
  root: Object3D;
  left: number;
  swapped: { mesh: Mesh; was: Material | Material[] }[];
}

export class HitFlash {
  private readonly live: Lit[] = [];

  /** Flash this body white (again from the start if it's already flashing). */
  flash(root: Object3D | null | undefined): void {
    if (!root) return;
    const on = this.live.find((l) => l.root === root);
    if (on) {
      on.left = FLASH;
      return;
    }
    const swapped: Lit["swapped"] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.visible || !mesh.material) return;
      const was = mesh.material;
      mesh.material = Array.isArray(was) ? was.map(twin) : twin(was);
      swapped.push({ mesh, was });
    });
    if (swapped.length) this.live.push({ root, left: FLASH, swapped });
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      l.left -= dt;
      if (l.left > 0) continue;
      for (const s of l.swapped) s.mesh.material = s.was;
      this.live.splice(i, 1);
    }
  }

  /** Everything back as it was (a match ending). */
  clear(): void {
    this.live.forEach((l) => (l.left = 0));
    this.update(0);
  }
}
