# Lagos Life listing — LOOTLINE

Everything the Lagos Life developer dashboard asks for at submission, ready to
paste. Requirements (docs, review checklist §07): a square 512 px icon (PNG,
JPEG or WebP — not SVG), 3 to 5 screenshots, a short description of at most
120 characters, and an honest long description.

> **v8 (B3), 28 Nov 2026:** Ball Haunt (Red Light, Green Light) is gone from the
> game, so this listing now describes LOOTLINE's Treasure Hunt. **The five
> screenshots below still show Ball Haunt: re-shoot them** from the current
> build before submitting (the file names can stay).

## Icon

`icon-512.png` — 512 × 512 PNG. Source: `icon.html` (re-render it if the design
changes; v8 A7 re-rendered it for LOOTLINE). Our own mark only: no Lagos Life or
Vatar logo (Developer Agreement §11).

## Screenshots (portrait, 750 × 1624) — re-shot 9 Dec 2026

Real, unedited captures of the current build at 375 × 812 (×2), portrait (the default since 9 Dec):

| File | Shows |
| --- | --- |
| `screenshots/1-lobby.png` | The lobby: your operator, Play, the Store |
| `screenshots/2-running.png` | The Terminal Run drop-in |
| `screenshots/3-freeze.png` | Play: Quick match, Private room, Play Solo, Lagos Life match |
| `screenshots/4-caught.png` | The run in portrait: a mannequin ahead, the minimap and controls |
| `screenshots/5-shop.png` | The Store: operators and looks |

## Game name

LOOTLINE

## Short description (110 characters — limit 120)

Drop in, find the 4 hidden treasures and upload them at the machine. Solo or in a squad, before the zone shuts.

## Long description

LOOTLINE is a third-person shooter for your phone, played upright by default (or turned sideways in Settings).

Four treasures are hidden in chests across the map: a gold bar, a silver bar, an emerald and a diamond. Find them, carry them to the scan machine and upload them before the zone closes in. Anyone carrying a treasure shows on every rival's map for a moment, and is worth hunting.

• Treasure Hunt online: alone or in a squad of up to 4; a squad wins together
• Terminal Run: on your own, run past the mannequins to the upload terminal. CPU players are always labelled CPU; no internet needed to practise
• Friendly online matches with new people, or a private room with a code for your friends
• Lagos Life matches for 2–4 players, with optional stakes in Lagos Life game money only. Stakes are confirmed on Lagos Life's own sheet; the winner takes the pot less the house's 5%; if nobody finishes, every stake goes back. Never real money, never cashed out
• Fair on slow connections: the server referees every shot
• Chat and emotes, with a filter that hides insults, phone numbers, links and account details; tap any player to mute, block or report
• The Store sells looks only (operators and colourways, a gold name badge). Nothing in the Store helps you win

## Category

Action.

## Products — the dashboard must match `src/shop/catalog.ts` exactly

All **one-off** (bought once per player), whole naira, ₦100–₦50,000:

| Product id | Name | Price | Description |
| --- | --- | --- | --- |
| `badge_gold` | Gold name badge | ₦200 | A gold star and a gold frame on your name in every online chat. |
| `op_ashe` | ÀṢẸ, the Last Agojie | ₦2,500 | The mythic operator: the warrior in her own beadwork and ochre locs. Five evolutions earned by playing, four orisha cores. Looks only. |
| `way_obsidian` | Obsidian Gold | ₦800 | Black and gold: ÀṢẸ's pelt and cloth in obsidian, her bronze in gold; the Warrior's red turns gold. |
| `way_bloodmoon` | Blood Moon | ₦800 | Crimson pelt and black cloth on ÀṢẸ; a hotter, brighter red on the Warrior. |

Retired (not sold in the game; remove them from the dashboard): `outfit_gold`, `outfit_ankara`, `outfit_midnight`, `emotes_owambe`.

If a price changes in the dashboard, change `price` in `src/shop/catalog.ts` to match before the next deploy (checklist §06: honest prices).
