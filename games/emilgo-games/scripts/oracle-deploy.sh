#!/bin/zsh
# LOOTLINE on the free Oracle server: copy the code up, build there (the server is Arm, this Mac is Intel: building
# here would mean emulation and a big upload), start the services split, check every door. From games/emilgo-games:
#
#   ORACLE_IP=1.2.3.4 scripts/oracle-deploy.sh            setup (first time) + deploy the last commit (REF=… another)
#   ORACLE_IP=1.2.3.4 scripts/oracle-deploy.sh status     what's running, and the health of every door
#   ORACLE_IP=1.2.3.4 scripts/oracle-deploy.sh logs       the last lines of every service
#
# Only code goes up (~4 MB): no pictures, models or sounds; the server image is built with SITE=0.
# The keys: server/.env is copied once (scp, never printed); SERVICE_SECRET and DIR_SECRET are made ON the server
# if missing. To change a key later: ssh in, edit ~/lootline/server/.env, run this again.
# Rollback for players: the site without VITE_GAMES_DIRECTORY (scripts/deploy-site.sh) plays on Fly alone.
set -e
G="$(cd "$(dirname "$0")/.." && pwd)"
cd "$G"
IP="${ORACLE_IP:?ORACLE_IP=<the server's public IP>}"
SSH_USER="${ORACLE_USER:-ubuntu}"
HOST="${IP//./-}.sslip.io"
R="$SSH_USER@$IP"
SSH=(ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 "$R")
COMPOSE="docker compose -f docker-compose.yml -f server/oracle/docker-compose.oracle.yml --profile split"
SERVICES="redis profiles commerce directory node-a node-b caddy"

check() {
  for u in "https://dir.$HOST/health" "https://n1.$HOST/health" "https://n2.$HOST/health" "https://dir.$HOST/dir/nodes"; do
    printf '%-48s ' "$u"
    curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 "$u" || echo "no answer"
  done
}

case "${1:-deploy}" in
  status)
    "${SSH[@]}" "cd ~/lootline && $COMPOSE ps --format 'table {{.Service}}\t{{.Status}}'"
    check
    exit 0 ;;
  logs)
    "${SSH[@]}" "cd ~/lootline && $COMPOSE logs --tail 30 $SERVICES"
    exit 0 ;;
esac

echo "1. setup (once; harmless again)"
scp -q -o StrictHostKeyChecking=accept-new scripts/oracle-setup.sh "$R:/tmp/oracle-setup.sh"
"${SSH[@]}" "bash /tmp/oracle-setup.sh"

# From a clean copy of the commit, never the working folder: other sessions' unfinished edits stay off the server.
echo "2. code up (only what the server build reads), from ${REF:-HEAD}"
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT
git archive --format=tar "${REF:-HEAD}" package.json package-lock.json tsconfig.json \
  docker-compose.yml server/Dockerfile server/tsconfig.json server/build.mjs server/oracle server/src src | tar -x -C "$SRC"
rsync -az --delete -m --rsync-path="mkdir -p ~/lootline && rsync" \
  --include='/package.json' --include='/package-lock.json' --include='/tsconfig*.json' \
  --include='/docker-compose.yml' \
  --include='/server/' --include='/server/Dockerfile' --include='/server/tsconfig.json' --include='/server/build.mjs' \
  --include='/server/oracle/***' --include='/server/src/***' \
  --include='/src/' --exclude='/src/ui/howto/' --exclude='/src/ui/places/' \
  --include='/src/**/' --include='/src/**.ts' --include='/src/**.json' \
  --exclude='*' \
  "$SRC/" "$R:lootline/"
"${SSH[@]}" "cd ~/lootline && printf 'node_modules\n**/.env\n.env\nserver/dist\n' > .dockerignore"

echo "3. keys (copied once, never printed; the shared secrets are made on the server)"
if ! "${SSH[@]}" "test -f ~/lootline/server/.env"; then
  scp -q server/.env "$R:lootline/server/.env"
fi
"${SSH[@]}" 'cd ~/lootline && chmod 600 server/.env &&
  for k in SERVICE_SECRET DIR_SECRET TICKET_SECRET; do
    grep -q "^$k=." server/.env || echo "$k=$(openssl rand -hex 24)" >> server/.env
  done &&
  echo "ORACLE_HOST='"$HOST"'" > .env'

echo "4. build on the server (Arm) and start"
"${SSH[@]}" "cd ~/lootline && sg docker -c 'docker build -q -f server/Dockerfile --build-arg SITE=0 -t emilgo-games-server . && $COMPOSE up -d --remove-orphans $SERVICES'"

echo "5. the doors (the first HTTPS certificate can take a minute)"
sleep 20
check
echo
echo "Directory for the site: https://dir.$HOST"
echo "  switch:   VITE_GAMES_DIRECTORY=https://dir.$HOST scripts/deploy-site.sh"
echo "  rollback: scripts/deploy-site.sh   (no directory: every phone plays on Fly)"
