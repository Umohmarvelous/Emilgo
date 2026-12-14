#!/bin/zsh
# Publish the game: the Cloudflare Pages project `milgogames`
# (https://milgogames.pages.dev; later https://play.emilgo.app), talking to the
# game server on Fly. Builds what is committed (HEAD), never the working tree.
#
#   games/emilgo-games/scripts/deploy-site.sh
#   SERVER=wss://api.emilgo.app games/emilgo-games/scripts/deploy-site.sh   (once the domain is bought)
#   BUILD=lagoslife games/emilgo-games/scripts/deploy-site.sh                 (the site Lagos Life frames)
#   REF=8fbe243 games/emilgo-games/scripts/deploy-site.sh                     (v11: a given commit, e.g. the server's)
set -e
G="$(cd "$(dirname "$0")/.." && pwd)"
SERVER="${SERVER:-wss://lootline.fly.dev}"
PROJECT="${PROJECT:-milgogames}"   # PROJECT=ironveld → https://ironveld.pages.dev (14 Dec: Ironveld site)
OUT="$(mktemp -d)"
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC" "$OUT"' EXIT

REF="${REF:-HEAD}"
git -C "$G" archive --format=tar "$REF" . | tar -x -C "$SRC"
ln -s "$G/node_modules" "$SRC/node_modules"
# BUILD=web (the default): the game on its own, split (the matches' code loads
# after the lobby); v9: the Vatar SDK tag is kept, so this site also works as the
# Game URL in the Vatar sandbox. BUILD=lagoslife: the build Lagos Life
# frames (its SDK tag included); use it for the site registered as the Game URL.
BUILD="${BUILD:-web}"
if [ "$BUILD" = "lagoslife" ]; then MODE=production; else MODE=web; fi
# The downloaded assets (music, textures, skies, models: tools/audio, tools/assets) come from this checkout's assets-site/.
(cd "$SRC" && ASSET_DIR="$G/assets-site" VITE_GAMES_SERVER="$SERVER" npx vite build --mode $MODE --outDir "$OUT/site" --emptyOutDir > /dev/null)
(cd "$OUT" && wrangler pages deploy site --project-name $PROJECT --branch main --commit-dirty=true \
  --commit-message "deploy $(git -C "$G" rev-parse --short "$REF") → $SERVER" | tail -1)
echo "play: https://$PROJECT.pages.dev"
echo "game server: $SERVER"
echo "build: $BUILD"
