// B18 (7 Dec 2026): a private room's options (game/core/roomOpts.ts): the leader's changes checked, the match the
// server referees and the phones' copies built with the same rules, teams dealt.
//
//   node server/build-tools.mjs && node server/dist/roomopttest.mjs

import { NET } from "../../src/config";
import { BUILTIN_MANIFEST } from "../../src/content/modes";
import { settingsOf } from "../../src/game/core/match";
import { applyRoomOpts, defaultRoomOpts, isPlainRoom, matchOptsOf, mergeRoomOpts, teamSquads } from "../../src/game/core/roomOpts";
import { parseClient } from "../../src/net/protocol";
import type { Peer } from "../src/peer";
import { Room } from "../src/room";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}

const def = BUILTIN_MANIFEST.modes.find((m) => m.id === "treasure-hunt") ?? BUILTIN_MANIFEST.modes.find((m) => m.family === "ffa")!;
const base = defaultRoomOpts(8, def.id);

console.log("the leader's changes:");
check(isPlainRoom(matchOptsOf(base)), "a new room changes nothing");
const a = mergeRoomOpts(base, { time: 5, teams: 2, swarm: 1, zone: 0, items: 2, lock: 1 }, NET.privateSizes, 2, [def.id]);
check(a.time === 5 && a.teams === 2 && a.swarm === 1 && a.zone === 0 && a.items === 2 && a.lock === 1, "in-range values kept");
const b = mergeRoomOpts(a, { time: 7, teams: 9, swarm: 3, items: 9, size: 5, mode: "nope" }, NET.privateSizes, 2, [def.id]);
check(b.time === 5 && b.teams === 2 && b.swarm === 1 && b.items === 2 && b.size === 8 && b.mode === def.id, "out-of-range values refused");
check(mergeRoomOpts(base, { size: 3 }, NET.privateSizes, 4, [def.id]).size === 8, "no smaller than who's in");

console.log("the match's rules:");
const s = applyRoomOpts(settingsOf(def), matchOptsOf(a));
const mods = s.modules as Record<string, Record<string, unknown> | undefined>;
check(s.time === 300, "5 minutes");
check(!mods.zone, "no closing circle");
check((mods.guns as { swarm?: boolean } | undefined)?.swarm === true, "the swarm on");
const d0 = Number((settingsOf(def).modules as Record<string, Record<string, unknown> | undefined>).items?.density ?? 1);
check(!mods.items || Math.abs(Number(mods.items.density) - Math.min(3, d0 * 2)) < 1e-9, "twice the loot");
const off = applyRoomOpts(settingsOf(def), matchOptsOf({ ...base, spiders: 0, respawn: 0, boats: 0, airfall: 0 }));
const om = off.modules as Record<string, Record<string, unknown> | undefined>;
check((om.guns as { spiders?: boolean } | undefined)?.spiders === false && !off.respawn.on && !om.vehicles && !om.airfall, "spiders, respawn, boats, drops off");
check(JSON.stringify(applyRoomOpts(settingsOf(def), matchOptsOf(base))) === JSON.stringify(settingsOf(def)), "plain options: the mode's own settings");

console.log("teams:");
const two = teamSquads(2, [null, null, null, null, null, null])!;
check(two.filter((q) => q === 0).length === 3 && two.filter((q) => q === 1).length === 3, "red vs blue, three each");
const party = teamSquads(2, ["p", "p", null, null])!;
check(party[0] === party[1] && party[2] === party[3] && party[0] !== party[2], "a party kept together, the rest the other side");
check(teamSquads(0, [null, null]) === null, "the mode's own");
check(new Set(teamSquads(1, [null, null, null])!).size === 3, "everyone alone");

console.log("on the wire:");
check(parseClient(JSON.stringify({ t: "ropt", o: { time: 5, mode: def.id } }))?.t === "ropt", "a leader's change parses");
check(parseClient(JSON.stringify({ t: "ropt", o: { evil: 1 } })) === null, "unknown keys refused");
check(parseClient(JSON.stringify({ t: "ropt", o: { time: "5" } })) === null, "wrong types refused");

// E9 (8 Dec 2026 night): a quick room's host (its first) sets the options, but not the mode or a lock; others can't;
// a Ranked quick room keeps its rules.
{
  const peer = (id: string) => ({ id, name: id, roomId: null, connected: true, send: () => {}, sendRaw: () => {}, blockedWith: () => false, party: null, look: null }) as unknown as Peer;
  const q = new Room("quick", def.players.max, null, null, null, def);
  const host = peer("h");
  const other = peer("o");
  q.add(host);
  q.add(other);
  check(q.owner === "h", "quick room: the first in hosts");
  check(q.setOpts(host, { time: 5, mode: "nope", lock: 1 }, () => null) && q.opts.time === 5 && q.opts.mode === def.id && q.opts.lock === 0, "quick room: the host's time kept, mode and lock refused");
  check(!q.setOpts(other, { time: 8 }, () => null) && q.opts.time === 5, "quick room: only the host");
  const r = new Room("quick", def.players.max, null, null, null, def);
  r.ranked = true;
  r.add(host);
  check(!r.setOpts(host, { time: 5 }, () => null), "ranked quick room: no options");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
