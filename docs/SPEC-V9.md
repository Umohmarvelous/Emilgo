# SPEC-V9: Mythic, the living world, FFA only (28 Nov 2026)

The owner's brief (28 Nov 2026, the long "new adjustments and updates" message with 9 reference pictures of
hooded mythic armour: blue/gold/purple/red cores, capes, scythes) asked to be built **in priority order, lighter and
faster rows first, heavy last**, then a launch check, **without waiting for approval**. v9 wins over v8.

## Continue here

1. Read this file, then the top of games/emilgo-games/HANDOFF.md. Commits are "LOOTLINE v9 (N): …". Branch
   `sdk-54-temp`. Rules as v8 (stage only the row's files, commit + push each row, never stage docs/SPEC-*.md,
   foreign files, protocol 25 unreleased, the embed rebuilt once at the end from `git archive HEAD`).
2. Build the first row whose Status is not "done". Performance first: Low tier must hold 30 fps on a throttled CPU.

## Rows, in build order

| # | Row | Status |
|---|---|---|
| 1 | Vatar sandbox matches: why "not open for Lagos Life yet" | **done** d34536b (see below) |
| 2 | Drop-in assets (custom-assets/: music, sfx, voice, pictures) + "how to replace an asset" | **done** 4203a6c (README) |
| 3 | Items: no glow halo; each item rotates or stands still (per kind) | **done** b1b6b14 |
| 4 | Money stacks on the ground, picked up like items, a COD-style pickup sound | **done** ebb33fb |
| 5 | Music: default volume much lower, a slider; **no ducking**; EQ/compressor buses (music / sfx / voice / ambience); node clean-up | **done** 02fe4f7 |
| 6 | Ambient bed: directional wind, leaves, distant birds/metal, far below music and sfx | **done** 9926a14 |
| 7 | HUD: the top-right timer becomes the player's profile cluster (COD-style); portrait + landscape layout restored | **done** 4ca2b88 |
| 8 | Combat juice: floating damage numbers (headshot / armour-break colours), hit-direction arcs, top achievement badges | **done** 3a91cf3 |
| 9 | Movement: sprint, press again while sprinting = slide; chained jumps gain height to a cap | **done** 012b46e |
| 10 | FFA only: delete Dead Streets, the runner (Dash), every other non-FFA path and unused files; FFA untouched | **done** 14333e8, c3e1b55 (runner), 1dda101 (Dead Streets), adfa2ce (lobby backdrop) |
| 11 | Realistic grass (lobby and world), wind-reactive | **done** 1cf26a3, redone 5129062 (single free-standing bright blades, no dark root) |
| 12 | Living 3D lobby: a real map as the stage, birds, wind, falling leaves, swaying foreground grass | **done** 5129062 |
| 13 | Universal gun pickups; permanent bullet/scorch decals (pooled, capped); realistic gun models (CC0) | |
| 14 | Cinematic music (10 CC0 tracks by state) and SFX remaster (CC0) | |
| 15 | Mythic operator: hooded armour, featureless glowing face, cape (cloth), katana socket, energy veins, dark flames; evolution levels + colour cores; lobby idles; MVP screen | |
| 16 | Stalker creatures (PvE): small, spawn ahead of the player, shoot, drain health | |
| 17 | World: heightmap terrain (hills, valleys, peaks), buildings on slopes, dirt/broken roads, living props (smoke, flags, turbines, debris) | |
| 19 | Nobody enters water: stopped at the bank, a narrow stretch can be jumped, a short jump lands back on the bank; ponds count | **done** 66eddeb |
| 20 | CC0 grass: 13 options with pictures, the owner picks (gallery https://claude.ai/artifact/F3TBTdYozvg73KVG7cr7ka) | waiting for the owner's codes (G…) |
| 21 | Buildings and houses: 13 CC0 options with pictures, owner picks; then vary the blocks | waiting for the owner's codes (B…) |
| 22 | Boats operators board on the water (river, swamp channel, harbour, ponds) | next; model K1/K2 or our own |
| 18 | Launch check: Low tier 30 fps throttled across every new system; embed from `git archive HEAD`; the owner's deploy steps | |

## Row 1: what was wrong (Vatar)

Docs: https://vatarverse.com/developers/docs (public; read 28 Nov). Four causes:
- our `frame-ancestors` lacked `https://vatarverse.com` / `www.vatarverse.com` (the sandbox moved there): fixed;
- the default site build (`BUILD=web`) stripped the SDK tag, so in the sandbox the game was a plain web page: fixed;
- the match menu locked itself after one failed `match.current()` probe; the v1 SDK reports `not_available` as
  `"error"`, so any hiccup disabled Create/Quick/Join for the visit: fixed (each tap asks; test mode never locks);
- the game server answers `vatar_off` ("…aren't switched on for this game yet") when `VATAR_SECRET` and
  `VATAR_RESULTS_SECRET` are not set: **the owner's step** (`fly secrets set VATAR_SECRET=vtr_test_… VATAR_RESULTS_SECRET=…`).
Also the owner's: the game listed as **multiplayer** in the dashboard (else `not_multiplayer`); open it from
`/developers/sandbox/<draft>`; the sandbox's test bot may take the other seat (our server starts after 30 s with
whoever came, and posts the result when the round is decided). Live matches need Vatar's approval of the reviewed
version; until then players get `not_available` (sandbox test matches always work).

## The owner's answers (28 Nov)

- The profile plate stays top-left, where the timer was ("top right" was a typo).
- FFA only: FFA's sub-modes (Treasure Hunt, the staked match…) stay; everything outside FFA goes.
- Lobby layout: the owner's own (3ee9388) restored in row 7.
