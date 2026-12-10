// The big world's places as menu art (v4 Phase 9): real shots from the game
// (Max quality, the HUD hidden; 4–21 KB each), the week's "next drop", and
// this week's rotation. Welcome A and Lobby A put the next drop full-bleed
// behind everything (the owner: lobby B's background).

import cityUrl from "./places/city.webp?url";
import dunesUrl from "./places/dunes.webp?url";
import forestUrl from "./places/forest.webp?url";
import frostlineUrl from "./places/frostline.webp?url";
import glassUrl from "./places/glass.webp?url";
import harbourUrl from "./places/harbour.webp?url";

import biomeUrl from "./places/biome-harbour.webp?url";
import lobbyUrl from "./places/lobby-night.webp?url";
import { customUrl } from "../assets/custom";

export const HERO_ART: PlaceArt = {
  id: "hero-harbour",
  name: "Harbour Yard",
  line: "Container canyons · cranes · the water",
  url: customUrl("pictures", "biome-harbour") ?? biomeUrl,   // → /assets/biome-harbour-a1b2c3d4.webp on every build
};

/**
 * v9 (the owner: "change the background image for the lobby and design one"): the lobby's own picture: a shot of the
 * big world's outskirts (family houses across a meadow, the game's own grass), graded to a golden hour, a little soft
 * behind the operator. custom-assets/pictures/lobby-bg replaces it.
 * 10 Dec 2026 (the owner: "use a nice place in the game where there are trees and mountains behind"): Whitecrown
 * Peak and Greyhorn from the savanna north of them, trees to the left (the game's own frame, Max quality, softened).
 * Later that day (the owner: "let's make the lobby background night, it should be dark behind him"): the same view in
 * the game's own night (dark mode: the stars, the Milky Way, moonlight on the peaks, fireflies in the grass).
 */
export const LOBBY_ART_URL: string = customUrl("pictures", "lobby-bg") ?? lobbyUrl;

export interface PlaceArt {
  id: string;
  name: string;
  line: string;
  url: string;
}

export const PLACE_ART: readonly PlaceArt[] = [
  { id: "harbour", name: "Harbour Yard", line: "Container canyons · cranes · the water", url: customUrl("pictures", "harbour") ?? harbourUrl },
  { id: "forest", name: "Ironwood Forest", line: "Pines thick round a ranger tower", url: customUrl("pictures", "forest") ?? forestUrl },
  { id: "dunes", name: "Dune Sea", line: "Ridges to run over · a plane down", url: customUrl("pictures", "dunes") ?? dunesUrl },
  { id: "city", name: "Meridian City", line: "The arcade, the transit hub, the rooftops", url: customUrl("pictures", "city") ?? cityUrl },
  { id: "glass", name: "Glass District", line: "Towers on every block · a plaza at the crossing", url: customUrl("pictures", "glass") ?? glassUrl },
  { id: "frostline", name: "Frostline", line: "Snow, spruce and a radar post", url: customUrl("pictures", "frostline") ?? frostlineUrl },
];

/** Weeks since 5 Jan 2026 (a Monday): the same week everywhere. */
export function weekNo(now = Date.now()): number {
  return Math.floor((now - Date.UTC(2026, 0, 5)) / (7 * 86400e3));
}

/** This week's next drop. */
export function nextDrop(now = Date.now()): PlaceArt {
  return PLACE_ART[((weekNo(now) % PLACE_ART.length) + PLACE_ART.length) % PLACE_ART.length];
}

/** The art for a mode's map: the big world shows the week's drop, Naija World the city. */
export function artForMap(map: string, now = Date.now()): PlaceArt {
  return map.startsWith("max-world") ? nextDrop(now) : PLACE_ART[3];
}
