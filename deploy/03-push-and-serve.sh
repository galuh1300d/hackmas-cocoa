#!/usr/bin/env bash
# Step 3 — copy Cocoa into her Sprite, write her connector config (ids only, no
# keys), and register the `http` service that serves her cozy UI.
set -euo pipefail

SPRITE="${SPRITE:-cocoa}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$ROOT/deploy/.state"
APP_DIR="/home/sprite/cocoa"
: "${STATE}/connectors.json must exist — run 02-create-connectors.sh first"

echo "→ checking Node.js inside '$SPRITE'…"
NODE_PATH="$(fly sprites exec -s "$SPRITE" -- sh -lc 'command -v node || true' | tr -d '\r' | tail -n1)"
if [ -z "$NODE_PATH" ]; then
  echo "  node not found — installing Node.js 22 from NodeSource…"
  fly sprites exec -s "$SPRITE" --timeout 10m -- sh -lc \
    'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'
  NODE_PATH="$(fly sprites exec -s "$SPRITE" -- sh -lc 'command -v node' | tr -d '\r' | tail -n1)"
fi
fly sprites exec -s "$SPRITE" -- sh -lc "node -v && mkdir -p $APP_DIR/data"

echo "→ pushing Cocoa's files…"
fly sprites file push -s "$SPRITE" -p "$ROOT/server.mjs" "$ROOT/package.json" "$ROOT/README.md" "$APP_DIR/"
fly sprites file push -s "$SPRITE" -r -p "$ROOT/lib" "$ROOT/scripts" "$ROOT/public" "$ROOT/demo" "$APP_DIR/"

echo "→ writing data/config.json (connector ids + model + owner key; API keys never live here)…"
python3 - "$STATE/connectors.json" "$STATE/config.json" <<'PY'
import json, os, secrets, sys
conns = json.load(open(sys.argv[1]))
llm, coarena, exa = conns["llm"], conns["coarena"], conns["exa"]
deepgram = conns.get("deepgram") or {}
pinecone = conns.get("pinecone") or {}
box = conns.get("box") or {}
prev = {}
try:
    prev = json.load(open(sys.argv[2]))
except Exception:
    pass
# The owner key only gates the owner's private session (briefing + imported v1
# data). It is not an API key: no provider credential is ever stored here.
owner_key = prev.get("ownerKey") or os.environ.get("COCOA_OWNER_KEY") or secrets.token_hex(24)
cfg = {
    "timezone": "Asia/Jakarta",
    "ownerKey": owner_key,
    "connectors": {
        "coarena": {"id": coarena["id"], "provider": coarena.get("provider") or "custom_api", "label": "Coarena DeepSeek v4.1 Flash"},
        "llm": {"id": llm["id"], "provider": llm.get("provider") or "custom_api", "label": "Groq gpt-oss-120b"},
        "exa": {"id": exa["id"], "provider": exa.get("provider") or "exa", "label": "Exa search"},
    },
    "voice": {"speakModel": os.environ.get("COCOA_SPEAK_MODEL", "aura-2-thalia-en"), "groqVoice": os.environ.get("COCOA_GROQ_VOICE", "autumn")},
    "pinecone": {"index": os.environ.get("COCOA_PINECONE_INDEX", "cocoa-memory"), "model": "multilingual-e5-large", "topK": 4},
    # Box archive: one folder in the owner's Box account. The folder is found by
    # name (or created on first save); pin its id with COCOA_BOX_FOLDER_ID if wanted.
    "box": {"folder": os.environ.get("COCOA_BOX_FOLDER", "Cocoa")},
    # Primary: Coarena (free tier: 10 rpm, small daily budget) — used for chat
    # and document writing. Fallback: Groq gpt-oss-120b when Coarena is rate
    # limited or down. Keys stay in Fly; only connector ids live here.
    "llm": [
        {"name": "Coarena deepseek-v4-1-flash-1017", "connector": "coarena", "model": os.environ.get("COCOA_COARENA_MODEL", "deepseek-v4-1-flash-1017")},
        {"name": "Groq gpt-oss-120b", "connector": "llm", "model": "openai/gpt-oss-120b", "reasoning": "low"},
    ],
}
if deepgram.get("id"):
    cfg["connectors"]["deepgram"] = {"id": deepgram["id"], "provider": "deepgram", "label": "Deepgram voice"}
if pinecone.get("id"):
    cfg["connectors"]["pinecone"] = {"id": pinecone["id"], "provider": "pinecone", "label": "Pinecone memory"}
if box.get("id"):
    cfg["connectors"]["box"] = {"id": box["id"], "provider": "box", "label": "Box archive"}
    if os.environ.get("COCOA_BOX_FOLDER_ID"):
        cfg["box"]["folderId"] = os.environ["COCOA_BOX_FOLDER_ID"]
if isinstance(prev.get("limits"), dict):
    cfg["limits"] = prev["limits"]
# Keep the owner key/limits but always refresh connector ids from connectors.json.
json.dump(cfg, open(sys.argv[2], "w"), indent=2)
print("  config written; owner key:", "kept from previous config" if prev.get("ownerKey") else "newly generated — open https://<sprite-url>/?owner=<ownerKey> once to enter the owner session")
PY
fly sprites file push -s "$SPRITE" -p "$STATE/config.json" "$APP_DIR/data/config.json"

echo "→ registering the 'http' service (node server.mjs on :8080)…"
fly sprites services register -s "$SPRITE" http --port 8080 --protocol http \
  --cwd "$APP_DIR" --restart always --description "Cocoa — cozy personal agent UI + API" \
  -- "$NODE_PATH" server.mjs

# Registering a service of the same name replaces its definition but leaves an
# already-running process serving the OLD code. Restart it explicitly.
echo "→ restarting 'http' so the newly pushed code is the code that runs…"
fly sprites services restart -s "$SPRITE" http
sleep 2

echo "→ waiting for the service to be ready…"
for i in $(seq 1 30); do
  if fly sprites services status -s "$SPRITE" http --json 2>/dev/null | grep -q '"ready": *true'; then
    echo "  ✓ service is ready"; break
  fi
  sleep 2
done

fly sprites info "$SPRITE" --json > "$STATE/info.json"
python3 - "$STATE/info.json" <<'PY'
import json, sys
info = json.load(open(sys.argv[1]))
print("✓ Cocoa's Sprite:", info.get("url") or (info.get("sprite") or {}).get("url") or json.dumps(info)[:400])
PY
