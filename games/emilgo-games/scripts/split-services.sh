#!/bin/zsh
# v8 (B2): the services split on Fly, in one go. ON HOLD: it creates billed resources (Redis, four small apps, two
# volumes, spare machines), so by default it only PRINTS the plan. Run it for real only when the owner has a budget:
#
#   games/emilgo-games/scripts/split-services.sh            the plan: every command, nothing run
#   games/emilgo-games/scripts/split-services.sh --go       run it (asks once more before anything is created)
#
# What you get: Redis (Upstash, through Fly) for what the nodes share; the profile service; the commerce service
# (the shop, billboards, the portal and payments); the room directory; the game nodes without a volume; and Fly's
# autoscaler, which starts a node per ~1,500 players and stops the spare ones when it's quiet. After that, nothing to
# do by hand: the split grows and shrinks by itself.
#
# Where the addresses come from (the owner asked):
#   REDIS_URL     printed by `fly redis create` (redis://default:<password>@fly-lootline-redis.upstash.io:6379),
#                 later with `fly redis status lootline-redis`. It goes in the nodes' secrets, never in a file.
#   PROFILE_URL   http://emilgo-games-profiles.flycast:8810   (fixed: the app's private Flycast address)
#   COMMERCE_URL  http://lootline-commerce.flycast:8820       (fixed)
#   DIRECTORY     http://lootline-dir.flycast:8800            (fixed; phones use https://lootline-dir.fly.dev)
# server/fly.nodes.toml already carries the fixed ones.
#
# Tried locally first, free: `docker compose --profile split up -d --build` (docker-compose.yml).
set -e
G="$(cd "$(dirname "$0")/.." && pwd)"
cd "$G"
GO=0
[ "$1" = "--go" ] && GO=1
ORG="${FLY_ORG:-personal}"
REGION="${FLY_REGION:-lhr}"

run() {
  # The shared secrets are never echoed: only their names.
  echo "  \$ $*" | sed -e "s/${SERVICE_SECRET:-@@}/<SERVICE_SECRET>/g" -e "s/${DIR_SECRET:-@@}/<DIR_SECRET>/g" -e "s/${TICKET_SECRET:-@@}/<TICKET_SECRET>/g"
  if [ $GO = 1 ]; then eval "$@"; fi
}
secret() { openssl rand -hex 24; }

if [ $GO = 1 ]; then
  echo "This creates Fly resources that are BILLED (Redis, apps, volumes, machines)."
  printf "Type 'split' to go on: "
  read answer
  [ "$answer" = "split" ] || { echo "stopped: nothing created"; exit 1; }
else
  echo "The plan (nothing is run; add --go to run it):"
fi

SERVICE_SECRET="${SERVICE_SECRET:-$(secret)}"
DIR_SECRET="${DIR_SECRET:-$(secret)}"
TICKET_SECRET="${TICKET_SECRET:-$(secret)}"

echo "1. Redis (what the nodes share):"
run fly redis create --name lootline-redis --region $REGION --org $ORG --no-replicas --disable-eviction
echo "   then: fly secrets set REDIS_URL=<the address it printed> --app lootline --stage"

echo "2. The profile service (rank XP, wins, streaks):"
run fly apps create emilgo-games-profiles --org $ORG
run fly volumes create emilgo_profiles --app emilgo-games-profiles --region $REGION --size 1 --yes
run fly ips allocate-v6 --private --app emilgo-games-profiles
run fly secrets set SERVICE_SECRET=$SERVICE_SECRET --app emilgo-games-profiles --stage
run fly deploy --config server/fly.profiles.toml --app emilgo-games-profiles

echo "3. The commerce service (the shop, billboards, the portal and its payments):"
run fly apps create lootline-commerce --org $ORG
run fly volumes create lootline_commerce --app lootline-commerce --region $REGION --size 1 --yes
run fly ips allocate-v6 --private --app lootline-commerce
run fly secrets set SERVICE_SECRET=$SERVICE_SECRET TICKET_SECRET=$TICKET_SECRET --app lootline-commerce --stage
echo "   and its keys, the same as the node's today: fly secrets set ADMIN_TOKEN=… VATAR_SECRET=… VATAR_RESULTS_SECRET=…"
echo "   VATAR_WEBHOOK_SECRET=… SUPABASE_URL=… SUPABASE_ANON_KEY=… GAME_ADS_KEY=… AD_BILLING_KEY=… PAYSTACK_SECRET_KEY=… --app lootline-commerce --stage"
echo "   (move the data: fly sftp get /data/emilgo-games.db and /data/billboards.json from lootline, put them on lootline-commerce)"
run fly deploy --config server/fly.commerce.toml --app lootline-commerce

echo "4. The room directory:"
run fly apps create lootline-dir --org $ORG
run fly ips allocate-v6 --private --app lootline-dir
run fly secrets set DIR_SECRET=$DIR_SECRET --app lootline-dir --stage
run fly deploy --config server/fly.directory.toml --app lootline-dir

echo "5. The game nodes, with no volume, sharing all of it:"
run fly secrets set SERVICE_SECRET=$SERVICE_SECRET DIR_SECRET=$DIR_SECRET TICKET_SECRET=$TICKET_SECRET --app lootline --stage
echo "   (move the profiles: fly sftp get /data/profiles.db from lootline, put it on emilgo-games-profiles first)"
run fly deploy --config server/fly.nodes.toml --app lootline
run fly machine clone '$(fly machines list --app lootline --json | jq -r ".[0].id")' --app lootline
run fly machine clone '$(fly machines list --app lootline --json | jq -r ".[0].id")' --app lootline
echo "   (two spares, stopped until the autoscaler needs them; clone more for more than ~4,500 players)"

echo "6. The autoscaler (starts and stops nodes by the player count):"
run fly apps create lootline-autoscaler --org $ORG
run fly secrets set --app lootline-autoscaler --stage FAS_API_TOKEN='"$(fly tokens create deploy -a lootline)"' FAS_PROMETHEUS_TOKEN='"$(fly tokens create readonly '$ORG')"'
run fly deploy --config server/fly.autoscaler.toml --app lootline-autoscaler

echo "7. The pages, pointed at the directory:"
run VITE_GAMES_DIRECTORY=https://lootline-dir.fly.dev scripts/deploy-site.sh

if [ $GO = 0 ]; then
  echo
  echo "Nothing was created. With --go, pass your own SERVICE_SECRET, DIR_SECRET and TICKET_SECRET in the environment"
  echo "(or it makes them and sets them on every app: read them back with fly secrets, never from a file)."
fi
