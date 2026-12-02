# LOOTLINE v11 — rows (untracked: edit, never stage)

Brief verbatim: docs/SPEC-V11-ORIGINAL.md (1 Dec 2026). Owner's answers: row 9 score ON HOLD; huts HM2 + HM3 replace
HM6; egg sac model + spider sounds/intensity upgrade YES; deploy steps OK (owner runs them).

Rules: commit+push per row with pathspec; never stage docs/*, dev/operator/*, tools/operator/*, tools/assets/.anims.mjs
/.peek.mjs, assets/models/characters/*.glb, nor the other session's files (op/*, jbw*, kit.ts, mythicFx.ts,
spider operator files). Wire events never have a field `k`. World gen uses dsin/dcos. Sketchfab CC0/CC-BY only.

## Rows (order)

| # | Row | Status |
|---|-----|--------|
| 0 | Gun check (gunstest adstest aimtest wardtest pass; bullet holes intact) | DONE (answer) |
| 1 | Perf audit → report, WAIT for owner approval before removing anything | REPORTED, awaiting |
| 2 | Removals asked: dust devils (the "tornado"), haboob curtain (the "orange globe" that reads as a zone); zone wall follows the hills (the old zone, visible) | DONE c79f4a0 (Africa sandstorms off too) |
| 3 | Lights round the operator: pickup streaks gone; booster keeps pose + camera orbit only (no aura/pillar/eye flames/after-images); glyph kept | DONE a6b9063 (drop-in/edge/win glyphs gone; shield+portal kept) |
| 4 | Old-map leftovers (list in audit §E9–E10; clear ones removed) | DONE 1a9e99d+57a33e2 (cars, traffic, drums off Africa; crates kept) |
| 5 | Treasure chests visible + FFA feel; items float, more items | items DONE 84f05ce; chests wait for model download (+spread wider) |
| 6 | Loading container (match load, graphics change) | DONE 50234a6 (ui/busy.ts) |
| 7 | Mountains: scans everywhere (no dither to stamped ground), fix sharp peaks/slopes | DONE c26bd5d |
| 8 | Stones + clusters (book's rock picks), more grass clusters, rougher soil, stronger sway, still-leaf trees fixed | sway 8f9c1df, stones 72e7b24, grass P8 3e332be; rougher soil open |
| 9 | Fireflies, crickets, wind sound, shooting stars; no running into props/trees | 60dd349 (crickets synthesised: opengameart refuses scripts); wind bed existed; props collisions exist (ask owner what he ran into) |
| 10 | Enterable buildings (CODM-style) | |
| 11 | Uphill / downhill run poses | |
| 12 | Weapons: mythic guns, sword, spear (download); visible bullets; casings fall + tink + linger; store realistic items | casings e00220b; rest open |
| 13 | Sci-fi upload terminal → Sketchfab model | |
| 14 | Huts HM2 + HM3 replace HM6 | |
| 15 | Egg sac model; spider sounds + intensity | |
| 16 | Glyph Doctor-Strange SFX + up to 25 cinematic SFX | |
| 17 | HUD: all buttons standard style; top-left profile; CODM sci-fi controls | |
| 18 | JBW warrior LODs (better simplification, more triangles) | |
| 19 | Colour grading + CODM-style graphics styles in Settings (LAST) | |
| 20 | Protocol bump if wire changed, embed, HANDOFF, memory | |

## Perf audit (1 Dec, Medium, find-the-flag, at Lagos)

Mac was at load average 142 during runs: ms timings unusable; counts are solid. A/B v10 (e707363) vs now: no regression
from the recent commits (same draws, same tris).

Frame: ~310 draw calls (no-shadow frame), ~500 on shadow frames (Medium redraws shadows every other frame);
~470k triangles; 159 shader programs; GC ~6.5% of CPU.

Fixes with NO visual change (proposed, still listed for approval):
- A. Trees/huts/rocks: drawn once per 100 m square per material → ~260 draws. One draw per model part for all squares
  in sight → ~40. (world/africaProps.ts)
- B. Shadows: every caster in sight goes into the shadow map (the shadow box is only ±20 m). Only casters within ~25 m
  → shadow frames +40 draws, not +200.
- C. Tree models with many materials (Phoenix date palm 14, baobab 7, palm 6): merge to one or two at bake.
- D. 159 shader programs (first-sight hitches): fewer material variants.
- E0. Per-frame allocations (GC).

Removal / reduction candidates (need approval):
- E1. Medium pixel-ratio cap 1.75 → 1.35 (biggest GPU lever on a phone; slightly softer).
- E2. Medium colour-grade pass (whole frame through a half-float target): grade in the materials instead.
- E3. Heat mirage in the ground shader (Medium+): per-pixel cost on all ground.
- E4. Sea: 49k-triangle animated water drawn whenever in view → coarser mesh.
- E5. Smoke plumes off cooking fires (480 particles), flags on poles (90).
- E6. Litter blowing (paper/plastic: a city thing; CPU updates every frame).
- E7. Vultures; night lightning; billboards (61).
- E8. Spider egg sacs (12 nests) — keep if spiders row 15 goes ahead.
- E9. Old-map leftovers: city vehicles (danfo, keke, tokunbo, drivable) + traffic (7 runs).
- E10. Old-map breakables: red fuel drums; green military loot crates (487 breakables in all).

Owner asked 2 Dec: Godot 4? Answered: not for this game (rewrite, web = WebGL2 like now, bigger download); maybe a native app later.

## Part 2 (2 Dec 05:03, verbatim in SPEC-V11-ORIGINAL.md) — rows, in the order I'm building them

| # | Row | Status |
|---|-----|--------|
| P1 | Glyphs back (drop-in, edge, winner Shatter); show owner pictures of the winner glyph | DONE 3f6a35c |
| P2 | Jump + sprint broken: fix | DONE f0e2ac9 (sprint tapped standing still stays armed) |
| P3 | Music must start the moment you're in a match | DONE f0e2ac9 (from walkout) |
| P4 | Play HUD: buttons scattered/overlapping → rearranged, responsive on every screen, standard HUD style, cinematic/legendary look; EVERY button in the standard HUD style; button click = mouse-click sound (was a beep) | DONE f0e2ac9 (layout.ts LAYOUT_V 11 resets saved arrangements once) |
| P5 | Flags gone totally (scenery flags/poles; decide on the mode's objective flag) | DONE f0e2ac9 (objective flag of find-the-flag kept: gameplay) |
| P6 | Operator: delete the backpack; realistic run/stand/jump (not the old robot skeleton's) | |
| P7 | Perf: draw calls ≤150 on phones (props one draw per part for all in sight; shadows only near casters) — APPROVED | DONE f0e2ac9 (Lagos 844x390 Medium: 121 / 92 draws, was 309 / ~498) |
| P8 | More grass, visibly (Medium too) | DONE 3e332be |
| P9 | Own map edge (coastline not Africa's; content kept) + invented place names (no real countries/cities) | DONE f757eff (protocol 27; tools/africa/coast.mjs) |
| P10 | More billboards; local boards picture ads only, the other design pictures + video ads | DONE 0b7734e (86 boards) |
| P11 | Guns: held in the hand, holstered on the back, drawn when needed; CODM-realistic shooting; gun sounds like CODM (can't copy Activision's files: realistic licensed ones) | holster/draw f6b8864, casings e00220b; shooting feel + gun sounds open |
| P12 | Everything "realistic, as if Unreal": grading/lighting last (row 19) | |
| P13 | Answer: how to change pictures, sounds, songs in the code | answered 2 Dec (custom-assets/README.md, bc6c58a) |
| — | Deploy: owner asked 2 Dec 09:45 ("commit and deploy"; their own Cloudflare try failed: fetch failed, network). LIVE 2 Dec ~11:30: Fly server-only image (SITE=0, 60dd349, protocol 27; / redirects to the site) + Cloudflare site 8f9c1df. | DONE |
