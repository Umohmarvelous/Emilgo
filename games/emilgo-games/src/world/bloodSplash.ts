// 10 Dec 2026 (the owner: "the blood when a mannequin is shot is not realistic and too much … i do not want it to look
// like drops, download blood splash. Blood should be like in CODM"): a hit is a short splash at the wound, played from
// a sprite sheet and gone in a third of a second; no drops thrown, nothing left on the ground.
//
// The sheet: "Animations - Blood, Hit and Both" by Sinestesia, OpenGameArt, CC0 (the blood one, 4 × 4 cells; only its burst, cells 2–6, before it breaks into droplets),
// scaled to 1024².

import { Group, SRGBColorSpace, Sprite, SpriteMaterial, Texture, TextureLoader } from "three";
import sheetUrl from "./fx/blood-splash.png?url";

const COLS = 4;
/** The cells with blood in them (the first two are empty, the last ones nearly so). */
const FIRST = 2;
const LAST = 6;
const POOL = 24;

let sheet: Texture | null = null;
function sheetTex(): Texture {
  if (!sheet) {
    sheet = new TextureLoader().load(sheetUrl);
    sheet.colorSpace = SRGBColorSpace;
  }
  return sheet;
}

interface Splash { sprite: Sprite; tex: Texture; age: number; life: number; on: boolean }

export class BloodSplash {
  readonly group = new Group();
  private readonly pool: Splash[] = [];
  private next = 0;

  constructor() {
    const base = sheetTex();
    for (let i = 0; i < POOL; i++) {
      const tex = base.clone();
      tex.repeat.set(1 / COLS, 1 / COLS);
      // (a darker, wetter red than the sheet's bright one)
      const mat = new SpriteMaterial({ map: tex, color: 0xa01818, transparent: true, depthWrite: false });
      const sprite = new Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.pool.push({ sprite, tex, age: 0, life: 0.3, on: false });
    }
  }

  /** A splash at (x, y, z), `size` metres across, pushed a little along (dx, dz) (the way the round went). */
  splash(x: number, y: number, z: number, dx: number, dz: number, size: number, life = 0.22): void {
    const s = this.pool[this.next];
    this.next = (this.next + 1) % POOL;
    const l = Math.hypot(dx, dz) || 1;
    s.sprite.position.set(x + (dx / l) * 0.08, y, z + (dz / l) * 0.08);
    s.sprite.scale.setScalar(size);
    s.sprite.material.rotation = Math.random() * Math.PI * 2;
    s.sprite.material.opacity = 1;
    s.age = 0;
    s.life = life;
    s.on = true;
    s.sprite.visible = true;
    this.frame(s, 0);
  }

  private frame(s: Splash, f: number): void {
    const i = Math.min(LAST, FIRST + f);
    const c = i % COLS;
    const r = Math.floor(i / COLS);
    s.tex.offset.set(c / COLS, 1 - (r + 1) / COLS);
  }

  update(dt: number): void {
    for (const s of this.pool) {
      if (!s.on) continue;
      s.age += dt;
      const u = s.age / s.life;
      if (u >= 1) {
        s.on = false;
        s.sprite.visible = false;
        continue;
      }
      this.frame(s, Math.floor(u * (LAST - FIRST + 1)));
      s.sprite.material.opacity = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
    }
  }

  clear(): void {
    for (const s of this.pool) {
      s.on = false;
      s.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const s of this.pool) {
      s.tex.dispose();
      s.sprite.material.dispose();
    }
    this.group.removeFromParent();
  }
}
