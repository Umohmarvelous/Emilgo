// v10 (row 5, the owner: no walls at the world's edge; "a warning ribbon like CODM"): the restricted band.
//
// The last EDGE_BAND.band metres inside the big world's bounds are the restricted area (v10: and on the Africa
// world, the sea more than SEA_WADE m out from the shore). Step into it and a
// countdown starts (EDGE_BAND.grace seconds, the ribbon on your screen, the arrows pointing back); still in it at
// zero and the server puts you back inside, on open ground, EDGE_BAND.back metres in from the band. The world's
// last metre is an invisible limit nobody passes (the edge's solids, drawn as nothing but dust). Only the big world
// (a city or an arena keeps its own walls).

import type { Contestant } from "../core/body";
import type { Match } from "../core/match";
import type { MatchEvent, RuleModule } from "../core/module";

export const EDGE_BAND = { band: 45, grace: 5, back: 12, minHalf: 600 } as const;
/** v10: how far past the shore (m) you may wade before the band starts (the Africa world's sea). */
export const SEA_WADE = 10;

export class EdgeModule implements RuleModule {
  readonly id = "edge" as const;
  /** Per body: when its countdown runs out (seconds of play), or −1: not in the band. */
  until = new Float64Array(0);
  /** Whether this world has the band at all. */
  on = false;

  init(m: Match): void {
    const b = m.world.space.bounds;
    this.on = !m.world.arena && Math.min(b.x1 - b.x0, b.z1 - b.z0) / 2 >= EDGE_BAND.minHalf;
    this.until = new Float64Array(m.contestants.length).fill(-1);
  }

  /** How far c is inside the world's bounds (m), and the way back in (a unit vector). */
  depth(m: Match, x: number, z: number, out?: { x: number; z: number }): number {
    const b = m.world.space.bounds;
    const dl = x - b.x0;
    const dr = b.x1 - x;
    const dn = z - b.z0;
    const ds = b.z1 - z;
    let d = Math.min(dl, dr, dn, ds);
    if (out) {
      out.x = d === dl ? 1 : d === dr ? -1 : 0;
      out.z = out.x !== 0 ? 0 : d === dn ? 1 : -1;
    }
    // v10: out to sea, the band starts SEA_WADE m past the shore; the way back is up the coast's slope.
    const coast = m.world.coast;
    if (coast) {
      const c = coast(x, z) + SEA_WADE + EDGE_BAND.band;
      if (c < d) {
        d = c;
        if (out) {
          const gx = coast(x + 4, z) - coast(x - 4, z);
          const gz = coast(x, z + 4) - coast(x, z - 4);
          const l = Math.hypot(gx, gz) || 1;
          out.x = gx / l;
          out.z = gz / l;
        }
      }
    }
    return d;
  }

  inBand(m: Match, c: Contestant): boolean {
    return this.on && c.status === "alive" && this.depth(m, c.x, c.z) < EDGE_BAND.band;
  }

  step(m: Match): void {
    if (!this.on) return;
    for (const c of m.contestants) {
      const i = c.index;
      if (c.status !== "alive" || m.seated(c)) {
        this.until[i] = -1;
        continue;
      }
      const inside = this.depth(m, c.x, c.z, _in) >= EDGE_BAND.band;
      if (inside) {
        if (this.until[i] >= 0) {
          this.until[i] = -1;
          m.emit({ type: "edge", id: c.id, until: -1 });
        }
        continue;
      }
      if (this.until[i] < 0) {
        this.until[i] = m.elapsed + EDGE_BAND.grace;
        m.emit({ type: "edge", id: c.id, until: this.until[i] });
        continue;
      }
      if (m.elapsed < this.until[i]) continue;
      // Time's up: back inside, on ground a body can stand on (further in until there is some).
      const d = this.depth(m, c.x, c.z);
      let x = c.x;
      let z = c.z;
      for (let k = 0; k < 40; k++) {
        const go = EDGE_BAND.band - d + EDGE_BAND.back + k * 6;
        x = c.x + _in.x * go;
        z = c.z + _in.z * go;
        if (m.reach.at(x, z) && this.depth(m, x, z) >= EDGE_BAND.band + 4) break;
      }
      c.x = x;
      c.z = z;
      c.vx = c.vz = 0;
      c.h = m.world.space.floorAt(x, z, c.h).h;
      c.y = c.vy = 0;
      this.until[i] = -1;
      m.emit({ type: "edge", id: c.id, until: -1, x, z });
    }
  }

  apply(m: Match, e: MatchEvent): void {
    if (e.type !== "edge") return;
    const c = m.get(e.id);
    if (!c) return;
    this.until[c.index] = e.until;
    // Put back inside: the phone's own copy of the body goes there too (its prediction mustn't fight it).
    if (e.x !== undefined && e.z !== undefined) {
      c.x = e.x;
      c.z = e.z;
      c.vx = c.vz = 0;
    }
  }
}

const _in = { x: 0, z: 0 };
