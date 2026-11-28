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

## Screenshots (portrait, 750 × 1624) — to re-shoot

| File | Should show |
| --- | --- |
| `screenshots/1-lobby.png` | The lobby: your operator, Play, the shop |
| `screenshots/2-running.png` | Dropping into Meridian Max, the zone on the map |
| `screenshots/3-freeze.png` | A chest opening, a treasure rising out of it |
| `screenshots/4-caught.png` | A fight over a carried treasure |
| `screenshots/5-shop.png` | The cosmetics shop |

They must be real, unedited captures of the game.

## Game name

LOOTLINE

## Short description (108 characters — limit 120)

Drop in, find the 4 hidden treasures, upload them at the machine. Solo or in a squad, before the zone shuts.

## Long description

Four treasures are hidden in chests across the city: a gold bar, a silver bar,
an emerald and a diamond. Find them, carry them to the scan machine and upload
them before the zone closes in. There are no hints. Anyone who finds one shows
on every rival's map for a moment, and anyone carrying one is worth hunting.

• Treasure Hunt for 6 to 12 players, alone or in squads of up to 4; a squad wins together
• Solo players upload in twos; kill someone who has uploaded and their treasures become yours
• Practice against CPU players (always labelled CPU) — no internet needed
• Friendly online matches: with new people, or a private room with a code for your friends
• Lagos Life matches for 2–4 players, with optional stakes in Lagos Life game money. Stakes are confirmed on Lagos Life's own sheet; the winner takes the pot less the house's 5%; nobody finishing gives every stake back. Game money only — never real money, never cashed out
• Fair on slow connections: the server referees every shot and gives laggy players their time back
• Chat and emotes, with a filter that hides insults and phone numbers, links and account details; tap any message to mute, block or report
• A cosmetics shop: hoodie colours and designs, an emote pack and a gold name badge. Nothing in the shop helps you win

## Category

Action.

## Products — create these in the dashboard

Ids and prices must match `src/shop/catalog.ts` exactly. All are **one-off**
products (bought once per player). Prices are whole naira within ₦100–₦50,000;
5 of the 20 allowed. (The hoodies keep their old `outfit_` ids, so earlier
purchases still count. The Fila cap is gone: the hoodie is the only clothing.)

| Product id | Name | Price | Description |
| --- | --- | --- | --- |
| `outfit_gold` | Gold hoodie | ₦500 | A gold satin finish, joggers to match. Shine like the celebrant. |
| `outfit_ankara` | Ankara hoodie design | ₦500 | Ankara print on the hood and the pocket, on any colour you pick. |
| `outfit_midnight` | Midnight hoodie | ₦500 | Near black with a purple shine. |
| `emotes_owambe` | Party emote pack | ₦300 | Three dance emotes: Wobble, Shuffle and Hero. (Retired in the shop: `retired: true` in catalog.ts. Create it only if you bring it back.) |
| `badge_gold` | Gold name badge | ₦200 | A gold star and a gold frame on your name in every online chat. |

If you change a price in the dashboard, change `price` in `src/shop/catalog.ts`
to match before the next deploy — the shop shows that number, and an honest
price is a review requirement (checklist §06).
