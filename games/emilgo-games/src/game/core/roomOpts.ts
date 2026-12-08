// 7 Dec 2026 (B18, the owner: "the private room should have 10–15 controls ... max players ... the leader's settings
// apply to everyone"): what a private room's leader sets, and what it does to the match. Shared: the server applies it
// to its referee, and every phone to its copy (FfaStart.ro), so both play the same rules.
//
//   size     most players in the room              2 … 20 (NET.privateSizes)
//   mode     the Free For All mode                 any listed mode
//   time     match minutes                         3, 5, 8, 10, 15 (0: the mode's)
//   teams    squads                                0 the mode's, 1 everyone alone, 2 red vs blue, 3, 4 teams
//   respawn  back in after a fall                  0 off, 1 on, 2 the mode's
//   swarm    the swarm's waves (Play Solo's)       0 / 1 (opt in)
//   spiders  the spiders at all                    0 / 1
//   zone     the closing circle                    0 / 1
//   airfall  the supply drops                      0 / 1
//   boats    the boats                             0 / 1
//   items    loot on the ground                    0.5, 1, 1.5, 2 (× the mode's)
//   lock     no one new can join                   0 / 1

import type { MatchSettings } from "./match";

export interface RoomOpts {
  size: number;
  mode: string;
  time: number;
  teams: number;
  respawn: number;
  swarm: number;
  spiders: number;
  zone: number;
  airfall: number;
  boats: number;
  items: number;
  lock: number;
}

export const ROOM_TIMES = [0, 3, 5, 8, 10, 15] as const;
export const ROOM_TEAMS = [0, 1, 2, 3, 4] as const;
export const ROOM_ITEMS = [0.5, 1, 1.5, 2] as const;

export function defaultRoomOpts(size: number, mode: string): RoomOpts {
  return { size, mode, time: 0, teams: 0, respawn: 2, swarm: 0, spiders: 1, zone: 1, airfall: 1, boats: 1, items: 1, lock: 0 };
}

const bit = (v: unknown, was: number) => (v === 0 || v === 1 ? v : was);
const pick = <T extends number>(list: readonly T[], v: unknown, was: number) => (list.includes(v as T) ? (v as number) : was);

/** A leader's change, checked: anything out of range keeps what it was. `sizes`: the sizes a room may have, `least`: who's in. */
export function mergeRoomOpts(was: RoomOpts, o: Partial<Record<keyof RoomOpts, unknown>>, sizes: readonly number[], least: number, modes: readonly string[]): RoomOpts {
  return {
    size: typeof o.size === "number" && sizes.includes(o.size) && o.size >= least ? o.size : was.size,
    mode: typeof o.mode === "string" && modes.includes(o.mode) ? o.mode : was.mode,
    time: pick(ROOM_TIMES, o.time, was.time),
    teams: pick(ROOM_TEAMS, o.teams, was.teams),
    respawn: o.respawn === 0 || o.respawn === 1 || o.respawn === 2 ? o.respawn : was.respawn,
    swarm: bit(o.swarm, was.swarm),
    spiders: bit(o.spiders, was.spiders),
    zone: bit(o.zone, was.zone),
    airfall: bit(o.airfall, was.airfall),
    boats: bit(o.boats, was.boats),
    items: pick(ROOM_ITEMS, o.items, was.items),
    lock: bit(o.lock, was.lock),
  };
}

/** What the match keeps of the options (the room's own ones, size, mode, teams and lock, aren't here). */
export type MatchOpts = Pick<RoomOpts, "time" | "respawn" | "swarm" | "spiders" | "zone" | "airfall" | "boats" | "items">;

export function matchOptsOf(o: RoomOpts): MatchOpts {
  return { time: o.time, respawn: o.respawn, swarm: o.swarm, spiders: o.spiders, zone: o.zone, airfall: o.airfall, boats: o.boats, items: o.items };
}

/** Options that change nothing (no need to send them). */
export function isPlainRoom(o: MatchOpts): boolean {
  return o.time === 0 && o.respawn === 2 && o.swarm === 0 && o.spiders === 1 && o.zone === 1 && o.airfall === 1 && o.boats === 1 && o.items === 1;
}

/** The mode's settings with the room's options on them (in place; returned for chaining). */
export function applyRoomOpts(s: MatchSettings, o: MatchOpts | undefined): MatchSettings {
  if (!o) return s;
  const mods = s.modules as Record<string, Record<string, unknown> | undefined>;
  if (o.time > 0) s.time = o.time * 60;
  if (o.respawn === 0 || o.respawn === 1) s.respawn = { ...s.respawn, on: o.respawn === 1 };
  const shooter = !!mods.guns || (!!mods.melee && !mods.tag && !mods.blackout);
  if (shooter && (o.swarm === 1 || o.spiders === 0)) mods.guns = { ...(mods.guns ?? {}), ...(o.swarm === 1 ? { swarm: true } : {}), ...(o.spiders === 0 ? { spiders: false } : {}) };
  if (o.zone === 0) delete mods.zone;
  if (o.airfall === 0) delete mods.airfall;
  if (o.boats === 0) delete mods.vehicles;
  if (o.items !== 1 && mods.items) mods.items = { ...mods.items, density: Math.min(3, Number(mods.items.density ?? 1) * o.items) };
  return s;
}

/** Squads by the room's `teams` (2…4: everyone dealt round, parties kept together where they fit); null: the mode's. */
export function teamSquads(teams: number, parties: readonly (string | null)[]): number[] | null {
  if (teams === 0) return null;
  if (teams === 1) return parties.map((_, i) => i);
  const out = new Array<number>(parties.length).fill(-1);
  const size = new Array<number>(teams).fill(0);
  const cap = Math.ceil(parties.length / teams);
  const groups = new Map<string, number[]>();
  parties.forEach((p, i) => {
    if (p) groups.set(p, [...(groups.get(p) ?? []), i]);
  });
  const smallest = () => size.indexOf(Math.min(...size));
  for (const g of [...groups.values()].sort((a, b) => b.length - a.length)) {
    for (const i of g) {
      // the party's team while it has room, else the emptiest
      const was = out[g[0]];
      const q = was >= 0 && size[was] < cap ? was : smallest();
      out[i] = q;
      size[q]++;
    }
  }
  parties.forEach((_, i) => {
    if (out[i] >= 0) return;
    const q = smallest();
    out[i] = q;
    size[q]++;
  });
  return out;
}
