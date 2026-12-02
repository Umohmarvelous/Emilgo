# LOOTLINE inventory before v10 (measured 29 Nov 2026, read-only, from games/emilgo-games)

Sizes from `du`/`ls` on assets-site/ and the model/atlas manifests; counts from `buildMaxWorld()` under tsx;
per-tier totals summed from what src/assets/library.ts and src/maps/open/build.ts (loadWorldLibrary) ask for.

## A. What a player downloads, per quality tier (milgogames.pages.dev/lib)
| Item | Low | Medium | High/Max | Notes |
|---|---|---|---|---|
| Game code (JS + operator scans + clips), embedded copy | 2.8 MB gz (5.6 raw) | same | same | one file |
| Wall + ground atlases (KTX2) | 0.22 MB | 1.56 MB | **6.27 MB** | heaviest single item on High |
| Tree impostors (3 species) | 1.0 MB | **2.66 MB** | 2.66 MB | island_tree_01 alone 1.1 MB |
| Props (47 kinds used, mid LOD) | 0 | 0 | **~3.7 MB** | High/Max only |
| Plants (6 scanned grass/weed/flower kinds) | 0 | ~1.5 MB | ~1.5 MB | |
| Family houses (glb + atlas) | 0.5 MB | 0.5 MB | 0.8 MB | |
| Rocks (2 scans, light LOD) | ~80 KB | ~80 KB | ~170 KB | |
| Sky (picture + small HDR) | ~60 KB | ~100 KB | ~100 KB | 1 of 12 |
| Basis transcoder | 0.58 MB | 0.58 MB | 0.58 MB | for KTX2 |
| Music (streamed by state) | ~1–1.5 MB each | | | 10 tracks, 9.3 MB total |
| Sound effects | 1.5 MB | | | 67 files |
| **Typical first match** | **~7 MB** | **~12 MB** | **~20 MB** | estimate |

## B. On the site but never downloaded by players
| Item | Size | Why |
|---|---|---|
| `lib/tex/` 39 photo textures × 6 sizes (235 files) | **44 MB** | only a fallback when atlases fail; really the atlas bake's source |
| Model LOD0s (all 59) | ~8.5 MB | top LOD never loaded on any tier |
| 11 of 12 skies | ~0.8 MB | one used per match |
| sfx `[OLD]` copies (6) | small | leftovers |
| assets-site total | 91 MB | a player pulls 7–20 MB of it |

## C. The big world (1.6 × 1.6 km): 3,714 placements, 5,611 solids
Trees/plants: pine 420, tree 360, deadtree 330, snowpine 170, palm 104, mangrove 70, baobab 30; plus 6 plant scans
and blade grass streamed near the camera.
Buildings: house 173, storey 93, containers 47, shops 37, turbine 36, hut 29, mudhouse 27, stilt 20, tank 18,
pipes 15, glasstower 13, kiosk 9, compound 9, club 8, cabin 7, factory 6, plaza 5, uncompleted 4, crane 4,
flarestack 4, hangar 4, stand 4, office 2, warehouse 2, ctower 2, and one each of buspark, market, suya, watertower,
viewing, church, mosque, school, footbridge, petrol, mast, courtyard, busstop, okada, barber, mechanic, carpenter,
palmwine, chief, borehole, overbridge, genalley, rangertower.
Props/clutter: 952 CC0 props (47 kinds: benches 61, shrubs 74, picnic tables 34, wet-floor signs 23, aircon 21,
ocean buoys 21, fire extinguishers 18…), poles 181, wrecks 25, generators 24, plane wrecks 3, carriages 2.
Rock/terrain: rock 317, ridge 17, dune 16, ruin 13. Billboards 79. Roads 30, rivers 3, ponds 5, landmarks 23,
areas 29, spawns 57.
Ground kinds 8 (asphalt, laterite, paving, grass, earth, sand, snow, lush grass); wall textures 10; skies 12.

## D. Per-frame cost (v9 launch check, 4× CPU throttle)
Low 10.7–12.8 ms (30 fps cap held); Medium 21–22 ms (33–35 fps). Scenery ~0.5 ms; stalkers +5 draws.
Suspected biggest: grass blades, ~1,500 instanced trees, building LODs, shadows, humans (per-system profile to come).
