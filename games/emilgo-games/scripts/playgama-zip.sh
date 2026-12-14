#!/usr/bin/env bash
# The Playgama upload: build --mode playgama, then zip dist-playgama/ with index.html at the archive's root
# (their rule 1.3.2) and check the 300 MB limit (1.3.1). Output: playgama-ironveld.zip in this folder.
set -euo pipefail
cd "$(dirname "$0")/.."
VITE_GAMES_SERVER="${SERVER:-wss://lootline.fly.dev}" npx vite build --mode playgama
rm -f playgama-ironveld.zip
(cd dist-playgama && rm -f _headers && zip -qr -9 ../playgama-ironveld.zip . -x '*.DS_Store')
bytes=$(stat -f %z playgama-ironveld.zip 2>/dev/null || stat -c %s playgama-ironveld.zip)
echo "playgama-ironveld.zip: $((bytes / 1000000)) MB"
if [ "$bytes" -gt 300000000 ]; then echo "Over Playgama's 300 MB limit" >&2; exit 1; fi
unzip -l playgama-ironveld.zip | grep -E " index.html$| playgama-bridge-config.json$"
