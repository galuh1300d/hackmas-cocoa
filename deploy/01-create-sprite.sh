#!/usr/bin/env bash
# Step 1 — create Cocoa's Sprite and make her URL public.
# Requires: flyctl logged in (`fly auth login` / `fly auth signup`).
set -euo pipefail

SPRITE="${SPRITE:-cocoa}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$ROOT/deploy/.state"
mkdir -p "$STATE"

echo "→ creating sprite '$SPRITE' (skipping interactive console)…"
if ! fly sprites create "$SPRITE" --skip-console --json > "$STATE/create.json" 2> "$STATE/create.err"; then
  echo "  create failed or sprite exists; continuing to inspect:"
  cat "$STATE/create.err"
fi

echo "→ making the sprite URL public…"
fly sprites config update "$SPRITE" --url-auth public

fly sprites info "$SPRITE" --json > "$STATE/info.json"
python3 - "$STATE/info.json" <<'PY'
import json, sys
info = json.load(open(sys.argv[1]))
url = info.get("url") or (info.get("sprite") or {}).get("url") or ""
print("✓ sprite ready:", info.get("name") or info.get("id") or "", url)
PY
