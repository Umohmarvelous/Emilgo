// F10 (9 Dec 2026, the owner: "I need a keyboard shortcut for shooting the gun, and for all other control buttons.
// And player can change their keyboard shortcut based on how they play in the settings"): every keyboard action, its
// default key (e.key, lower case), and the player's own keys over them (Settings.keys: action → key).
//
// The controls read a pressed key through `canon`: the player's key for an action becomes that action's default key,
// so everything downstream (controls.ts keyDown / ffaKey / the movement keys) keeps working with the defaults; an
// action's default key that the player has moved elsewhere does nothing on its own any more.

export interface KeyAction {
  readonly id: string;
  readonly label: string;
  /** The default key (KeyboardEvent.key, lower case; " " is Space). */
  readonly key: string;
}

export const KEY_ACTIONS: readonly KeyAction[] = [
  { id: "fire", label: "Fire", key: "enter" },
  { id: "aim", label: "Aim down sights", key: "capslock" },
  { id: "reload", label: "Reload", key: "r" },
  { id: "swap", label: "Switch gun", key: "q" },
  { id: "fwd", label: "Move forward", key: "w" },
  { id: "back", label: "Move back", key: "s" },
  { id: "left", label: "Move left", key: "a" },
  { id: "right", label: "Move right", key: "d" },
  { id: "jump", label: "Jump", key: " " },
  { id: "sprint", label: "Sprint", key: "shift" },
  { id: "crouch", label: "Crouch (hold: prone)", key: "c" },
  { id: "interact", label: "Pick up / use", key: "e" },
  { id: "pack", label: "Backpack", key: "b" },
  { id: "shield", label: "Glyph Shield", key: "h" },
  { id: "portal", label: "Glyph Portal", key: "u" },
  { id: "fist", label: "Punch", key: "f" },
  { id: "slap", label: "Slap", key: "z" },
  { id: "grab", label: "Grab", key: "g" },
  { id: "map", label: "Map", key: "m" },
  { id: "view", label: "First / third person", key: "v" },
  { id: "chat", label: "Chat", key: "t" },
  { id: "emote", label: "Emote wheel", key: "j" },
  { id: "board", label: "Scoreboard", key: "tab" },
];

/** Keys that can't be taken (Escape pauses; the digits are the backpack's slots). */
export const KEY_RESERVED: ReadonlySet<string> = new Set(["escape", "p", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);

/** A key as a player reads it. */
export function keyName(k: string): string {
  if (k === " ") return "Space";
  if (k === "capslock") return "Caps Lock";
  if (k.startsWith("arrow")) return `${k.slice(5, 6).toUpperCase()}${k.slice(6)} arrow`;
  return k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1);
}

/** The key an action is on now. */
export function keyOf(over: Readonly<Record<string, string>>, id: string): string {
  return over[id] ?? KEY_ACTIONS.find((a) => a.id === id)?.key ?? "";
}

/**
 * The translation the controls use: pressed key → the default key of the action on it; a default key whose action
 * has moved → "" (nothing). Keys no action uses pass through.
 */
export function keyCanon(over: Readonly<Record<string, string>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of KEY_ACTIONS) {
    const k = over[a.id];
    if (k && k !== a.key && !out.has(a.key)) out.set(a.key, "");
  }
  for (const a of KEY_ACTIONS) {
    const k = over[a.id];
    if (k) out.set(k, a.key);
  }
  return out;
}

/** Put action `id` on key `k`; whatever was on `k` moves to the key `id` had (a swap, so nothing is lost). */
export function bindKey(over: Record<string, string>, id: string, k: string): Record<string, string> {
  const next = { ...over };
  const was = keyOf(over, id);
  for (const a of KEY_ACTIONS) if (a.id !== id && keyOf(over, a.id) === k) next[a.id] = was;
  next[id] = k;
  // Back on its default: no override.
  for (const a of KEY_ACTIONS) if (next[a.id] === a.key) delete next[a.id];
  return next;
}
