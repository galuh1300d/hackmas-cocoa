#!/usr/bin/env bash
# Step 4 — schedule Cocoa's morning ritual. A Sprites automation wakes the
# (sleeping) Sprite every morning at 07:00 WIB, runs scripts/briefing.mjs, and
# lets the Sprite drift back to sleep afterwards.
set -euo pipefail

SPRITE="${SPRITE:-cocoa}"
APP_DIR="/home/sprite/cocoa"

echo "→ locating node inside the Sprite…"
NODE_PATH="$(fly sprites exec -s "$SPRITE" -- sh -lc 'command -v node' | tr -d '\r' | tail -n1)"
: "${NODE_PATH:?node not found in sprite}"

echo "→ creating automation 'morning-briefing' (0 7 * * * Asia/Jakarta)…"
fly sprites automations create -s "$SPRITE" morning-briefing \
  --cron '0 7 * * *' --timezone Asia/Jakarta \
  --exec --after sleep_if_woken --timeout 10m --json \
  -- /bin/sh -c "cd $APP_DIR && exec $NODE_PATH scripts/briefing.mjs >> data/briefing.log 2>&1"

echo "→ scheduling a 5-minute reminder heartbeat for when the Sprite is asleep…"
fly sprites automations create -s "$SPRITE" reminder-heartbeat \
  --cron '*/5 * * * *' --timezone Asia/Jakarta \
  --exec --after sleep_if_woken --timeout 2m --json \
  -- /bin/sh -c "cd $APP_DIR && exec $NODE_PATH lib/tick.mjs >> data/tick.log 2>&1"

echo "→ automations installed:"
fly sprites automations list -s "$SPRITE" || true
