// The rule modules a match can run in this build (SPEC-V3 §1.1). The rest are
// known to the content validator but wait for their phases (content/modes.ts
// `BUILT`).

import { FEATURES } from "../../config";
import type { ModuleId } from "../../content/modes";
import type { RuleModule } from "../core/module";
import { AirfallModule } from "./airfall";
import { CaptureModule } from "./capture";
import { DropzonesModule } from "./dropzones";
import { FlagsModule } from "./flags";
import { GadgetsModule } from "./gadgets";
import { BlackoutModule } from "./blackout";
import { EconomyModule } from "./economy";
import { HarmattanModule } from "./harmattan";
import { RoomsModule } from "./rooms";
import { TagModule } from "./tag";
import { TrafficModule } from "./traffic";
import { ZipsModule } from "./zips";
import { ItemsModule } from "./items";
import { MeleeModule } from "./melee";
import { VehiclesModule } from "./vehicles";
import { GunsModule } from "./guns";
import { SpidersModule } from "./spiders";
import { AbilitiesModule } from "./abilities";
import { TreasureModule } from "./treasure";
import { ZoneModule } from "./zone";
import { EdgeModule } from "./edge";
import { RunModule } from "./run";

/** Phase 3: the zone, items and Airfall. Phase 4: melee, flags, drop zones, the rally point. Phase 5: vehicles. */
export const MATCH_MODULES: ReadonlySet<ModuleId> = new Set<ModuleId>(["treasure", "zone", "items", "airfall", "melee", "flags", "dropzones", "capture", "vehicles", "gadgets", "tag", "blackout", "economy", "rooms", "harmattan", "traffic", "zips", "guns", "spiders", "edge", "abilities", "run"]);

/**
 * The modules for a mode's settings, in the order they step: vehicles first
 * (the drivers drive, and riders' buttons are theirs before melee sees
 * them), the zone (it judges exposure and may end a life), then melee (its knockdowns drop
 * what's in your hands), then items (a death's loot bag), Airfall (which
 * hands out items), the drop zones (they move before flags are delivered),
 * flags and the rally point.
 */
export function makeModules(mods: Partial<Record<ModuleId, Record<string, unknown>>>): RuleModule[] {
  const out: RuleModule[] = [];
  if (mods.vehicles) out.push(new VehiclesModule(mods.vehicles));
  // Dead Streets' rules first: its zombies' paces are set before anyone moves.
  if (mods.zone) {
    out.push(new ZoneModule(mods.zone));
    // v10: the big world's restricted edge band (none in a city or an arena: it decides at init).
    out.push(new EdgeModule());
    // Free For All's sandstorms ride with the zone (none on part of the city: it decides at init).
    if (mods.melee) out.push(new HarmattanModule());
    // So does the danfo that sweeps the main road, where there are cars (§10.14).
    if (mods.melee && mods.vehicles) out.push(new TrafficModule());
    // And the rooftop zip-lines (§10.21; none on part of the city: the world has none).
    if (mods.melee) out.push(new ZipsModule());
  }
  if (mods.melee) out.push(new MeleeModule(mods.melee));
  // v4: Free For All is a shooter: guns ride with melee, except where the rules are a touch or a find (Chase & Reverse, Lights Out).
  if (mods.guns || (mods.melee && !mods.tag && !mods.blackout)) {
    out.push(new GunsModule(mods.guns));
    // v10: and the spiders with them (after the guns: their bites hurt through the guns' health).
    // (7 Dec 2026: `guns.swarm` turns on the swarm's waves: Play Solo, or a private room's choice.)
    // (B18: a private room may turn them off: `guns.spiders` false.)
    const go = mods.guns as { swarm?: unknown; spiders?: unknown } | undefined;
    // (8 Dec 2026, C14: the terminal run brings the mannequins: `run` (modules/run.ts).)
    if ((FEATURES.spiders && go?.spiders !== false) || mods.run) out.push(new SpidersModule({ swarm: go?.swarm === true, run: !!mods.run }));
    // 1 Dec 2026: and the mythic abilities, every operator's alike (modules/abilities.ts).
    out.push(new AbilitiesModule());
  }
  if (mods.items) {
    out.push(new ItemsModule(mods.items));
    // What the §10 items do in the world comes with them.
    out.push(new GadgetsModule());
  }
  if (mods.airfall) out.push(new AirfallModule(mods.airfall));
  if (mods.dropzones) out.push(new DropzonesModule(mods.dropzones));
  if (mods.flags) out.push(new FlagsModule(mods.flags));
  if (mods.treasure) out.push(new TreasureModule(mods.treasure));
  if (mods.capture) out.push(new CaptureModule(mods.capture));
  if (mods.tag) out.push(new TagModule(mods.tag));
  if (mods.blackout) out.push(new BlackoutModule(mods.blackout));
  if (mods.economy) out.push(new EconomyModule(mods.economy));
  if (mods.rooms) out.push(new RoomsModule(mods.rooms));
  // 8 Dec 2026 (C14): Play Solo's terminal run (after the guns, which it lays guns with, and the spiders it sends).
  if (mods.run) out.push(new RunModule());
  return out;
}
