// What changes by the week and the day (SPEC-V3 §10.13), on its own so the
// lobby can say it without loading the matches' code: the weekly Free For All
// mutators and their names, the day's seed. Pure; the server uses the same functions.

/** The weekly mutators (§10.13): Juju Day (low gravity), Rainy Season (slippery), Market Day (double items). */
export type Mutator = "juju" | "rainy" | "market";
export const MUTATORS: readonly Mutator[] = ["juju", "rainy", "market"];

export const MUTATOR_NAME = { juju: "Moon Day: low gravity", rainy: "Rainy Season: slippery ground", market: "Market Day: double items" } as const;

/**
 * This week's mutator: none, Market Day, Juju Day, Rainy Season in turn, by
 * the week of the year (UTC). The server says which in a match's start, so a
 * phone's copy plays the same week.
 */
export function weeklyMutator(ms: number): Mutator | undefined {
  const week = Math.floor((ms / 86_400_000 + 3) / 7);
  return ([undefined, "market", "juju", "rainy"] as const)[((week % 4) + 4) % 4];
}

/** The day's seed: one for everyone, from the UTC day. */
export function dailySeed(day: string): number {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 16777619);
  return ((h >>> 0) % 2147483646) + 1;
}
