# Drop-In Custom Assets Folder (`custom-assets/`)

Drop any new **music**, **sound effects (SFX)**, **pictures / artwork**, **announcer voice lines**, or **app icons** into the subfolders here. When you run dev or redeploy (`npm run dev`, `npm run build`, or `fly deploy`), the game **automatically detects, bundles, and updates** with your new assets without editing any source code!

---

## Folder Guide

### 1. `music/` (supports `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`, `.aac`)
Name a file matching any slot below to replace that game track everywhere:
- `lobby` — Main menu & lobby background music
- `menu` — Waiting room / match menu music
- `explore` / `explore2` / `rush` — In-match soundtrack tracks
- `final` — Final circle / climax tension music
- `dead` — Dead Streets / survival horror soundtrack
- `ending` — Match results screen music
- `victory` — Win jingle stinger
- `defeat` — Loss jingle stinger

### 2. `sfx/` (supports `.mp3`, `.wav`, `.ogg`, `.m4a`, `.opus`)
Drop any sound effect here to override synthesised/default game sounds OR add new clips:
- **Weapons**: `gun-pistol`, `gun-rifle`, `gun-smg`, `gun-shotgun`, `reload`, `reload-rifle`, `pump`, `explosion`
- **Ambient Loops**: `loop-birds`, `loop-gulls`, `loop-water`, `loop-turbine`, `loop-crowd`, `loop-club`
- **Character**: `voice-jump`, `voice-jump2`, `voice-jump3`, `voice-swing`
- **Buttons** (v11): `ui-tap` (every button's click), `ui-select`, `ui-confirm`, `ui-back`, `ui-tick` (hit marker)
- **Spent cases** (v11): `casing-1`, `casing-2`, `casing-3` (brass landing), `casing-hull-1` … `-3` (shotgun hulls)
- **Glyphs** (v11): `glyph-1` (Mandala: shield, guides), `glyph-2` (Celestial: portal, treasure), `glyph-3` (Ancestral:
  drop-in), `glyph-4` (Shatter: edge, winner)
- **Cinematic** (v11, each `cine-<name>`): `braam` (match on), `riser` (circle closing), `final-circle`, `hit` (your kill),
  `kill-head`, `multi` (2–3 quick kills), `streak` (4+), `first-blood`, `armor-break`, `down` (you're out), `triumph`
  (won), `doom` (lost), `air` (dropping in), `touchdown`, `portal-in`, `portal-out`, `reveal` (treasure yours),
  `last-two`, `low-hp`, `ads`, `swap`, `slide` (dodge), `airdrop`, `ui-whoosh` (pause), `results`
- **Far gunshots**: `gun-<kind>-far` (`gun-rifle-far`, …); kinds: `pistol`, `rifle`, `smg`, `shotgun`, `dmr`, `lmg`

### 3. `pictures/` (supports `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`)
Drop images here to automatically update UI artwork and backdrops across the game:
- `biome-harbour` or `welcome` or `lobby-bg` — Boot screen & lobby full-bleed hero art
- `city`, `harbour`, `dunes`, `forest`, `frostline`, `glass` — Mode / map selector cards
- `card` — Link preview social share card (`card.jpg`)

### 4. `voice/` (supports `.mp3`, `.wav`, `.ogg`, `.m4a`)
Drop recorded announcer clips matching any line ID (`enemy_down`, `you_down`, `victory`, `defeat`, `start_flag`, `start_treasure`, etc.).

### 5. `icons/` (`.png`)
Drop app/favicon icons (`icon-32.png`, `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-1024.png`).
