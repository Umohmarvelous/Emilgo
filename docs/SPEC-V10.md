# SPEC-V10: LOOTLINE goes African and cinematic

The owner's brief, verbatim: [SPEC-V10-ORIGINAL.md](SPEC-V10-ORIGINAL.md). Inventory before v10:
[INVENTORY-V10.md](INVENTORY-V10.md). Untracked: edit, never stage.

## Rows (in build order; Status updated as each lands)

| # | Row | Needs owner pick? | Status |
|---|---|---|---|
| 0 | Picture book artifact (M, H, G, T, R, F, U codes) | — | published https://claude.ai/artifact/VgA1hk4vRZgYisdcDtN6aA (photos, live glyphs, map, HUD); 99 Sketchfab model cards (CC-BY/CC0) incl. 8 rigged spiders added; done |
| 1 | Deletions: riddles, props, plant scans, plane wrecks, unused skies, [OLD] sounds | no | done: riddles b1cbca2; props + plant scans + plane wrecks b0b16a2 (3,714 → 2,735 placements, 12.4 MB of models off the site); skies 4fa2ca2. Moved: the city, places, palms/dead trees/mangroves, asphalt and the tex/ photo fallback go with rows 10–12 (the new world replaces them; no double edits) |
| 2 | Glyph system: 4 reveal concepts as shaders + glyph guide arrows | no | done: src/world/glyphs.ts (pooled, max 4; 1 draw a glyph +3 orbit rings Med+, sparks 1 draw, arrows 1; no lights; draped on terrain; Low: no rings/bolts, 35% sparks). Hooks: drop-in/respawn = Ancestral, treasure find = Celestial, winner = Shatter, arrows back into the zone. dev/glyphs.html. FFA dev match 56–60 fps Medium with a glyph up |
| 3 | Shield item: pack counter, Strange gesture → block pose, Mandala disc, front only 3 s, server-checked | no | done: Glyph Shield item (content/items.ts WARD: counter not slot, max 5, 3 s, front cone 70°, no fire/sprint while up; in ffa-core + airfall loot; shields go in the loot bag). Server: guns `warded()` + "warded" event; use = pack action slot 15 (button, key H). Client: animator act "ward" (gesture 0.35 s then the owner's block pose), Mandala disc following the body, spark burst + crack on a block, glyph icon + counter by the backpack (row 8 moves it). Shaders pre-warmed (first cast no stall). server/scripts/wardtest.ts all pass; guns/extras/content/ffa/treasure tests pass. 60 fps Medium with the shield up |
| 4 | Aim stability: slowdown, rotational tracking while firing, less recoil sway; Settings toggle | no | done: src/input/aimAssist.ts (slowdown to 55% inside a cone sized by distance; tracking 60% of the target's screen motion while ADS/firing, capped 1.2 rad/s; recoil side ×0.4, climb ×0.85 while tracking; enemies in sight + range only, smoke/disguise excluded). Settings → Aim assist (on by default). Fixed auto-shoot's inverted pitch in its body check. server/scripts/aimtest.ts all pass |
| 5 | World edge: open dust/cloud veil, terminal-style warning, server-enforced limit | no | done: game/modules/edge.ts (big world only: last 45 m = restricted band, 5 s countdown, then the server puts you 12 m+ inside the band on open ground; the edge solids stay as the invisible limit; "edge" event). No concrete wall drawn in the big world (build.ts); world/edgeVeil.ts dust curtain (1 draw, haze colour, Shatter cracks near you). HUD: CODM-style red ribbon with hazard stripes, countdown and "> perimeter_breach // signal N% // return_to_zone()", red screen glow, glyph arrows back in (before the zone's); Shatter where you're put back. edgetest.ts all pass; sharedtest updated. 58-59 fps Medium at the edge |
| 6 | Spiders replace stalkers (one species, 1.4 m span, below-knee body, melee, multiply if ignored, near treasure, punish AFK, vanish on death) + arachnophobia toggle | no | done (30 Nov, code; commit pending the house re-bake): game/modules/spiders.ts — nests at 35% of the treasure boxes (else the stash spots: village doors), woken within 17 m (35 s rest), 2–4 out (a brood mother 1 in 4); chase in legs (0.45–0.95 s) sent as events, positions computed identically on server/phones, rewound for hits; bite within 1.35 m every 0.9 s (spider 7, runner 5, brood 13); unhurt 18 s → breeds; idle 28 s → they come anyway (every 20 s while idle); leash 48 m; caps 24 / 6 a player. Killed: vanishes in dust, drops a pickup (ammo 40, med kit 22, plate 18, glyph shield 12, speed 8; brood 2). Stalkers deleted (module, view, test, dev page, sounds, drain). world/spidersView.ts: the 3 animated models (wolf spider, runner, brood) cloned per spider, gait by speed, strike on bite; Settings → Arachnophobia mode (round beetles). server/scripts/spidertest.ts all pass (phone copy 0.0 cm off) |
| 7 | Night sky with no shadows; random wind gusts throwing leaves that stay where they land; haboob storm | no | done: night 30dbacd (Settings → Dark builds Africa at night: world/nightSky.ts shader sky with Milky Way, stars, full moon; moonlight; spec.shadows off; unlit scans dimmed; 56 fps Medium). Wind 7e3265f (grass.ts windStep: 18–40 s calm, 5–11 s gust from a random direction; WIND_U in every sway shader; litter = dry leaves in Africa, still in calm, thrown in gusts, stays). Haboob 28c297c (world/haboob.ts: dust wall on the Harmattan module's seeded storms, rolls in ~22 s ahead, passes, rolls off; dev &storm=1) |
| 8 | CODM-style bottom HUD with new realistic icons; satellite map + loud operator arrow | U | done: controls 955e29a (item bar bottom centre above the health bar: Glyph Shield + counter, quick heal, quick boost, backpack; jump/crouch glass circles on a ring round FIRE; sprint above the stick; ui/icons.ts hudIcon filled icons, own drawing; landscape + portrait checked). Satellite map + gold arrow 815681d (maps/open/satellite.ts, ~0.45 s build on the Mac) |
| 9 | African cinematic score (Pixabay + Freesound remix: low end, flute, choir, drums) + adaptive layers + cinematic SFX | no | |
| 10 | Africa terrain (Sahara ergs/massifs, Sahel, Congo, Rift, Kalahari/Namib, Drakensberg), higher highs, 3 grounds | M | done 8029f5e (+ fixes pending): maps/open/max.ts rebuilt as Africa (africa.ts relief, mask = union of countries, sea/lakes/rivers one water sheet world/sea.ts, coast edge rule 10 m wade). Mountains = scanned terrain tiles cut round + height grid feathered into the ground; up close the tile fades to the stamped ground. Kilimanjaro highest (170 m). maxtest rewritten |
| 11 | Villages from the two building types; houses smaller, spread, no compound walls; FOV ~75° | H | done (in M2): 30 villages at real cities, 241 houses from hut / 4 tan mud houses (HMM1 pack split) / old mud house, each on its own pad (pads no longer undercut each other); laterite tracks between neighbours; cooking-fire smoke at every 4th door |
| 12 | Trees: pines regraded + African trees; grass trio | T, G | partly: trees by biome from the downloaded set (palms forest, acacia/baobab savanna, candelabra Sahel, date palms by desert rivers, pines on high ground); streamed per 100 m square, tier level near/low far. Grass trio done 32af7e2 (world/africaGrass.ts: grass/grassmix/drygrass by biome, wind per vertex, streamed per 50 m cell; Low none). Ground fixed ef2acd5 (was ×0.43 dark; ragged kind edges; red laterite); water depth per pixel a1e3c6c |
| 13 | Mountains (real light assets, CODM-style haze), Tassili arch, Kilimanjaro summit | R | partly: kibo, massif (Ahaggar), peak (Tibesti), inselberg (Zuma, Hombori), cliff (Drakensberg, Table Mt, Simien), boulders (Spitzkoppe, Matobo), arch (Tassili, no height grid yet). Scans graded dry 5c7c364 (the inselberg was a green moor). Hut HM6 is an open stick barn in its source: owner asked (book M3) to pick HM3/HM8/HM2/mud only |
| 14 | Billboards redesigned + more | no | **done** 3f0a01a: 61 boards (tracks, village edges, LED towers in Lagos/Cairo/Kinshasa/Nairobi/Jo'burg); rural ones on timber legs + tin back; deterministic placement |
| 15 | Portal item (fast travel to a region you pick), glyph portal drop-in, dust-snap eliminations, vultures, night lightning | F | **done**: Glyph Portal 093a790 (counter ≤3, map pick of a village inside the zone, 1.6 s rooted, server-checked; key U; rule test portaltest; respawns fall out of a Celestial sky ring), dust-snap 2007f27, vultures + night lightning 638d504 |
| 16 | Spider nests, dust devils, heat mirage (all approved) | no | **done**: egg sacs 6498dc1 (rise near a treasure, hatch 2 now + every 20 s, shootable 60 hp → glyph flash, sink after 25 s alone; spnest event; spidertest; shader-drawn silk: no downloaded sac model), dust devils + mirage 7215697 |
| 17 | Launch check (4× throttle, Low/Medium) + embed rebuild | — | |

## Deleted with the old big world (30 Nov)

The city and its 11 places (max.ts), the old terrain builder, 23 prefabs (cabin, ranger tower, turbine, containers, crane,
warehouse, factory + chain-link fence, tank, flare stack, pipes, hangar, control tower, dunes, ridge, ruin, mangrove, dead
tree, stilt house, club, stand, glass tower, pine, snow pine, rock) with their parts, art, scanned-rock and fence loading;
the ring of fake mountains (world/mountains.ts); turbine rotors, refinery smoke; turbine/club/flare/frog/crowd sounds; the
pine impostor species. Naija World (the small city map) stays until its modes move (later row).

## Decisions so far (owner, 29 Nov)

- World stays 1.6 km and becomes Africa-shaped with real relief (Sahara with its real ergs/massifs, Sahel, Congo,
Rift/Uganda, Kalahari/Namib, Drakensberg). The old Naija city is **deleted with its code**. Spread-out villages
built from the two building types go in its place, the biggest at Nigeria's spot. Riddles deleted.
- Deleted: every place but the new biomes; all industrial/landmark buildings; **all props and clutter**; the plane
wreck; palms/savanna trees/dead trees/mangroves/plant scans/old grass; asphalt roads (→ laterite tracks).
- Kept: pines + snow pines (regraded), family houses (smaller, no compound walls), local African buildings
(type picked from pictures).
- Ground: sand, laterite, dry savanna grass. Rock and snow are drawn by the shader (no texture files).
- Grass: 3 new kinds, dark base → lighter tip, mixed colours. The owner prefers downloaded realistic assets: show both.
- Assets: Sketchfab CC0 + CC-BY (credits screen), owner picks from pictures. Token: free (My Settings → Password &
API); the owner sets `SKETCHFAB_TOKEN` themselves.
- Music: option 1 (Pixabay tracks + Freesound drums/flute/choir, remixed). ElevenLabs is not free for games.
- Camera/house scale (Q9): my call: houses smaller, field of view 65° → ~75°.
- Spider: one species, 1.4 m leg span, **lower than knee height** (body ~35–40 cm up), melee only, varying
speed, multiply if ignored, near treasure only, vanish when killed, punish AFK players; arachnophobia toggle.
- Mountains: real light assets with CODM-style ideas (big silhouettes, baked colour, layered haze), drawn so they
don't flicker, far ones hidden in dust/cloud.
- Glyph reveal concepts, one per event: 1 Mandala = shield, guide arrows, general glyphs; 2 Celestial = treasure
reveal, portal; 3 Ancestral War-Circle = mythic operator, drop-in; 4 Reality Shatter = world edge, MVP finish.
- Features approved: 1 glyph circles, 2 haboob, 3 edge veil + code warning, 5 adaptive score, 7 Sahara night,
8 wind/leaves, 11 vultures, 12 dust-snap, 13 glyph portal drop-in, 15 night lightning, 16 arch + summit,
17 satellite map. Rejected: 6 treasure pillar, 18 sand trails. Pending pictures: 4 spider nests, 9 dust devils,
10 heat mirage.
- Feature 14 becomes a **portal item**: picked up, used to open a portal to another region of the same match
(player picks on the map).
- New: **shield item** saved in the pack with a counter; pressing it plays a Strange hand gesture, then the owner's
block pose (image still to come), with a Mandala glyph disc stopping bullets **from the front for 3 s**; usable
once per stack. **Bottom-centre HUD buttons** redesigned CODM-style with new realistic icons. **Glyph guide
arrows** pointing players where to go.
- Vultures' cost (owner asked): ~6 instanced birds, 1 draw call, reuses src/maps/birds.ts: well under 0.1 ms.

## Additions (owner, 29 Nov, second message)

- **Shield pose** (owner's picture): one forearm raised across the forehead, fist near the temple, head ducked
into it; the other arm low and bent by the hip; mid-step, weight on the back leg, braced against a blast.
Sequence: a quick Strange-style two-hand gesture (~0.35 s) → this pose, held while the Mandala disc stands in
front of the raised forearm (3 s, front only).
- **Aim stability**: when firing on a moving operator or spider, the aim stays on target. This means CODM-style
aim assist: slowdown near a target, rotational tracking that follows its motion while firing, and reduced recoil
sway on the crosshair. Client-side only, capped so it never snaps. Has a Settings toggle.
- **Sketchfab token**: received. Stored only in a git-ignored `tools/assets/.env` as `SKETCHFAB_TOKEN`, never
committed. The owner should regenerate it after v10, since it was pasted into the chat.
- **Images**: none shown yet. They come first in the build (Step 1 below). Rows that don't depend on a picture
get built while the owner picks.

## Constraints (hard; owner approved, plus mine)

1. Performance: Low and Medium hold 30 fps at 4× CPU throttle in the big world. A Medium first match downloads

   no more than v9 (~12 MB). Each new system's cost is measured and logged in its row.
2. Everything removed is deleted with all its code, tests, assets and dev pages.
3. Free assets only: CC0 or CC-BY (credited in game). No LOD0s shipped; models decimated + KTX2/meshopt.
4. Nobody can leave the map (server enforced); the world edge is open dust/cloud with no walls.
5. Night: no shadows anywhere.
6. Server and phones build the same world (seeded, integer-hashed); protocol bumped once for v10.
7. Heavy assets stream in by distance (CODM-style) and leave when far; nothing heavy loads before the drop.
8. No real brands, people or flags imitated on billboards; Adinkra/Nsibidi used as traditional symbols only.
9. Glyph VFX are shader-drawn (no textures) with capped particles; Low gets a lighter version, never none.
10. Every gameplay rule (spiders, shield, portal, edge) has an offline rule test like v9's.

## Additions (owner, 29 Nov, second message)

- **Shield pose** (owner's picture): one forearm raised across the forehead, fist near the temple, head ducked
into it; the other arm low and bent by the hip; mid-step, weight on the back leg, braced against a blast.
Sequence: a quick Strange-style two-hand gesture (~0.35 s) → this pose, held while the Mandala disc stands in
front of the raised forearm (3 s, front only).
- **Aim stability**: when firing on a moving operator or spider, the aim stays on target. This means CODM-style
aim assist: slowdown near a target, rotational tracking that follows its motion while firing, and reduced recoil
sway on the crosshair. Client-side only, capped so it never snaps. Has a Settings toggle.
- **Images**: none shown yet. They come first in the build (Step 1 below). Rows that don't depend on a picture
get built while the owner picks.

## Constraints (hard; owner approved, plus mine)

1. Performance: Low and Medium hold 30 fps at 4× CPU throttle in the big world. A Medium first match downloads

   no more than v9 (~12 MB). Each new system's cost is measured and logged in its row.
2. Everything removed is deleted with all its code, tests, assets and dev pages.
3. Free assets only: CC0 or CC-BY (credited in game). No LOD0s shipped; models decimated + KTX2/meshopt.
4. Nobody can leave the map (server enforced); the world edge is open dust/cloud with no walls.
5. Night: no shadows anywhere.
6. Server and phones build the same world (seeded, integer-hashed); protocol bumped once for v10.
7. Heavy assets stream in by distance (CODM-style) and leave when far; nothing heavy loads before the drop.
8. No real brands, people or flags imitated on billboards; Adinkra/Nsibidi used as traditional symbols only.
9. Glyph VFX are shader-drawn (no textures) with capped particles; Low gets a lighter version, never none.
10. Every gameplay rule (spiders, shield, portal, edge) has an offline rule test like v9's.

## Constraints (hard; owner approved, plus mine)

1. Performance: Low and Medium hold 30 fps at 4× CPU throttle in the big world. A Medium first match downloads

   no more than v9 (~12 MB). Each new system's cost is measured and logged in its row.
2. Everything removed is deleted with all its code, tests, assets and dev pages.
3. Free assets only: CC0 or CC-BY (credited in game). No LOD0s shipped; models decimated + KTX2/meshopt.
4. Nobody can leave the map (server enforced); the world edge is open dust/cloud with no walls.
5. Night: no shadows anywhere.
6. Server and phones build the same world (seeded, integer-hashed); protocol bumped once for v10.
7. Heavy assets stream in by distance (CODM-style) and leave when far; nothing heavy loads before the drop.
8. No real brands, people or flags imitated on billboards; Adinkra/Nsibidi used as traditional symbols only.
9. Glyph VFX are shader-drawn (no textures) with capped particles; Low gets a lighter version, never none.
10. Every gameplay rule (spiders, shield, portal, edge) has an offline rule test like v9's.

## Owner's picks (29 Nov, third message)

- **Spider (changed, 29 Nov, 4th msg):** only **S1** Spiderthing take 3 (10bb4cf4…, 68k tris, brood-mother at nests), **S2** Wolf Spider Rigged (6392e4cf…, 8.5k tris, the common one), **S7** Voided Spider (08013f24…, the fast one). S4 dropped. Was: **S4** "Spider animated character" (TheGameAssets, CC-BY,
1,554 tris, 7 animations, 746f5c5173ce4f47ad0970b62ee4106e) for the normal ones; **S7** "Voided Spider" (RedVoid_,
CC-BY, 2,016 tris, 11 animations, 08013f2480d949a18642507cf6d96693) for the fast ones.
- **Approved:** F9 dust devils, F10 heat mirage, F11 spider nests.
- **World edge warning:** a CODM-style warning ribbon (not bare text): a red hazard banner across the upper middle,
"RETURN TO THE COMBAT AREA" with a countdown, a code-style line under it, red edge vignette and static.
- **Icons:** CODM-style. They are Activision's art, so I draw original icons in that style (white filled silhouettes on
dark glass tiles), never copies.
- **Bottom centre = item bar:** Shield ×n, Portal ×n, two quick slots (best heal/boost), Backpack. **Jump and Crouch
move to the right cluster by FIRE** (as in CODM); Sprint stays a tile on the left.
- **Assets:** every model downloaded (Sketchfab/Poly Haven), heavy ones decimated with LODs, textures KTX2/WebP, rigged
ones too (skeleton and animations kept). Nothing low-quality built in code; code stays only for what is always code
(VFX shaders, terrain, sky, water).
- **Interiors:** about 1 in 5 family houses can be entered (door, rooms, collision inside); the rest closed, interior
faces stripped.

## Download list (owner asked for sizes first; 29 Nov)

Raw Sketchfab GLBs, my shortlist (one model per need, not every card): 120.3 MB on this Mac, never shipped as is.
After decimation + KTX2 the game target is about 6–9 MB for all of them, streamed by distance.

| What | Model | Raw MB |
|---|---|---|
| Acacia | Free Acacia African (34k tris) | 5.1 |
| Baobab | Realistic HD African continental baobab 11/20 (27k) | 5.2 |
| Date palm | Realistic HD Canary Island date palm 31/40 (55k) | 6.4 |
| Candelabra tree | Realistic HD Candelabra tree 1/40 (19k) | 2.1 |
| Grass ×3 | Grass (44k) 6.9; Dry Thin Grass (152k) 11.2; Green and dry grass (40k) 1.6 | 19.7 |
| Rocks | Desert Rocks/Stones Pack (14k) | 12.4 |
| Cliffs | Cliff Rock Boulder Field (122k) | 9.2 |
| Mountains | Snowy Mountain (261k, Kilimanjaro) 8.8; Dry rock sand terrain (522k, Sahara massifs) 25.3 | 34.1 |
| Arch | Archway Rock Formation (7k) | 4.0 |
| Spiders | S1 10.7, S2 4.5, S7 0.9 | 16.1 |
| Buildings (pending H pick) | Hut with Thatched Pointed Roof 3.2; Desert Mud House 2.8 | 6.0 |

## Download list, recalculated (owner's 4th answer, 29 Nov)

Added: TA1 7.7, TA5 1.7, TA8 13.6, TB1 8.9, TP2 5.8, TP5 1.9, TP8 8.8, GM7 2.7, RC3 4.9, RM3 39.9, RM5 25.6,
HM6 0.9, HM4 22.8, HMM5 7.1, TN2 1.5 = 153.8 MB (smallest archive of each). Earlier list minus the thatched hut
(owner listed only HM6/HMM1/HMM5/HM4) = 117.1 MB. Total 270.9 MB raw, on the Mac only. Without HM4: 248.1 MB.
Buildings: both kinds (detached: HM6, HM4; mud: HMM1, HMM5). HM4 failed the cut test (loose stones, 59 textures,
broken even at Max, 2.4 MB on Low): I advised dropping it; waiting for the owner.
Phone estimate for all of them, streamed: Low ~4 MB, Medium ~10, High ~25, Max ~40 (High/Max fetch only nearby).

## Texture tiers (owner)

Low: 512 px, KTX2 ETC1S (strongest). Medium: 1024 px, lighter compression. High: 2048 px, UASTC (light, detail
kept). Max: 2048 px best quality + normal/roughness maps. Far away every tier falls to Low, then an impostor.
Cut tool: games/emilgo-games/tools/assets/tiers.mjs (simplify with per-tier error, leaf-card thinning, seam-blind
fallback). Glimpse in the book (#cuts): TB1, TA8, S1, HM4.

## Spider loot (owner, added to row 6)

A spider shot dead drops one random item where it died (ammo, medkit, armour, shield charge, rarely a portal
item); S1 brood-mother drops two. Server rolls it. Offline rule test covers it.

## Glyph reel v2 (row 2 reference)

No particle rain. White-hot drawing tip + sparks that fall and bounce, electric arcs on the rings, forking bolts
once drawn, Eternals-style golden orbit rings, shared 24 Hz flicker on glyph/ground/light, brighter. Low: no
orbit rings, half the sparks.
