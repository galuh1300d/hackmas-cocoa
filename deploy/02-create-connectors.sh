#!/usr/bin/env bash
# Step 2 — create the Sprites connectors Cocoa uses and restrict them to her
# Sprite. Idempotent: connectors that already exist are reused and their ids
# kept; only missing ones are created. Keys are taken from the environment
# (or ../coarena-chat/.env.local) and go straight to the Sprites API — they are
# never written to the Sprite.
#
#   - cocoa-coarena : custom API connector → Coarena (primary LLM + documents)
#   - cocoa-llm     : custom API connector → Groq OpenAI-compatible endpoint (fallback + English voice:
#                     Whisper listen, Orpheus speak)
#   - cocoa-exa     : API-key connector → Exa search
#   - deepgram      : OAuth connector → Deepgram voice (Nova-3 listen, Aura-2 speak)
#   - pinecone      : API-key connector → Pinecone semantic memory (embeddings + index)
#   - box           : OAuth connector → Box archive (save documents / read files).
#                     Connected once in the browser (Fly dashboard → Add connector →
#                     Box → Continue with Box, scoped to cocoa); listed here only.
set -euo pipefail

SPRITE="${SPRITE:-cocoa}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$ROOT/deploy/.state"
mkdir -p "$STATE"

# Load keys from the coarena-chat env if not already exported.
if [ -z "${GROQ_API_KEY:-}" ] || [ -z "${EXA_API_KEY:-}" ] || [ -z "${COARENA_API_KEY:-}" ]; then
  ENV_FILE="${ENV_FILE:-$ROOT/../coarena-chat/.env.local}"
  if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$ENV_FILE"
    set +a
  fi
fi

echo "→ reading existing connectors…"
fly sprites api /v1/oauth/connections > "$STATE/connections.json"

# have_custom <name> | have_exa — exit 0 when this Sprite's connector already exists.
have_custom() {
  python3 - "$STATE/connections.json" "$1" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
conns = data.get("connections", data if isinstance(data, list) else [])
sys.exit(0 if any(c.get("provider") == "custom_api" and c.get("provider_account_name") == sys.argv[2] for c in conns) else 1)
PY
}
have_exa() {
  python3 - "$STATE/connections.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
conns = data.get("connections", data if isinstance(data, list) else [])
sys.exit(0 if any(c.get("provider") == "exa" and (c.get("access_policy") or {}).get("name_prefix") == "cocoa" for c in conns) else 1)
PY
}

# create_custom <name> <base_url> <key_env_var> <test_url> <description> [extra_endpoint,extra_endpoint]
create_custom() {
  local name="$1" base="$2" keyvar="$3" test_url="$4" desc="$5" extra="${6:-}"
  local key="${!keyvar:-}"
  if [ -z "$key" ]; then
    echo "!! $keyvar is required to create connector '$name'" >&2
    exit 1
  fi
  KEY="$key" EXTRA="$extra" python3 - "$SPRITE" "$name" "$base" "$test_url" "$desc" > "$STATE/$name-request.json" <<'PY'
import json, os, sys
sprite, name, base, test_url, desc = sys.argv[1:6]
endpoints = ["/chat/completions", "/models"]
endpoints += [p for p in os.environ.get("EXTRA", "").split(",") if p]
print(json.dumps({
    "name": name,
    "base_api_url": base,
    "access_token": os.environ["KEY"],
    "auth_method": "header",
    "auth_header_prefix": "Bearer",
    "test_url": test_url,
    "description": desc,
    "access_policy": {
        "allow_all": False,
        "name_prefix": sprite,
        "allowed_endpoints": endpoints,
    },
}))
PY
  fly sprites api /v1/oauth/connections/custom_api -X POST \
    -H 'Content-Type: application/json' --data-binary @"$STATE/$name-request.json" > "$STATE/$name-response.json"
  rm -f "$STATE/$name-request.json"
}

COARENA_BASE="$(printf '%s' "${COCOA_COARENA_BASE:-${COARENA_BASE_URL:-https://coarena.ai/api/v1}}" | sed 's:/*$::')"

if have_custom cocoa-coarena; then
  echo "→ custom API connector 'cocoa-coarena' already exists — reusing it"
else
  echo "→ creating custom API connector 'cocoa-coarena' (Coarena primary LLM)…"
  create_custom cocoa-coarena "$COARENA_BASE" COARENA_API_KEY "${COCOA_COARENA_TEST_URL:-$COARENA_BASE/models}" \
    "Cocoa primary LLM + document writer: Coarena deepseek-v4-1-flash-1017 (OpenAI-compatible)"
fi

if have_custom cocoa-llm; then
  echo "→ custom API connector 'cocoa-llm' already exists — reusing it"
else
  echo "→ creating custom API connector 'cocoa-llm' (Groq fallback)…"
  create_custom cocoa-llm "${COCOA_LLM_BASE:-https://api.groq.com/openai/v1}" GROQ_API_KEY "${COCOA_LLM_TEST_URL:-https://api.groq.com/openai/v1/models}" \
    "Cocoa LLM fallback + English voice (Whisper listen, Orpheus speak): Groq via the OpenAI-compatible endpoint" "/audio/transcriptions,/audio/speech"
fi

if have_exa; then
  echo "→ API-key connector 'exa' already exists for cocoa — reusing it"
else
  echo "→ creating API-key connector 'cocoa-exa' (Exa)…"
  python3 - "$SPRITE" > "$STATE/cocoa-exa-request.json" <<'PY'
import json, os, sys
sprite = sys.argv[1]
print(json.dumps({
    "provider": "exa",
    "api_key": os.environ["EXA_API_KEY"],
    "access_policy": {
        "allow_all": False,
        "name_prefix": sprite,
        "allowed_endpoints": ["/search", "/contents"],
    },
}))
PY
  fly sprites api /v1/oauth/connections/api_key -X POST \
    -H 'Content-Type: application/json' --data-binary @"$STATE/cocoa-exa-request.json" > "$STATE/cocoa-exa-response.json"
  rm -f "$STATE/cocoa-exa-request.json"
fi

echo "→ saving connector ids to deploy/.state/connectors.json…"
fly sprites api /v1/oauth/connections > "$STATE/connections.json"
python3 - "$STATE/connections.json" "$STATE/connectors.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
conns = data.get("connections", data if isinstance(data, list) else [])
def pick_custom(name):
    for c in conns:
        if c.get("provider") == "custom_api" and c.get("provider_account_name") == name:
            return {"id": c.get("id"), "provider": "custom_api", "label": name}
    return {}
def pick_exa():
    for c in conns:
        if c.get("provider") == "exa" and (c.get("access_policy") or {}).get("name_prefix") == "cocoa":
            return {"id": c.get("id"), "provider": "exa", "label": "Exa"}
    return {}
def pick_provider(provider, label):
    # Deepgram, Pinecone and Box are connected once through the browser OAuth /
    # API-key flow of the Sprites console (keys live in Fly, scoped to cocoa).
    for c in conns:
        if c.get("provider") == provider and (c.get("access_policy") or {}).get("name_prefix") == "cocoa":
            return {"id": c.get("id"), "provider": provider, "label": label}
    return {}
out = {
    "llm": pick_custom("cocoa-llm"),
    "coarena": pick_custom("cocoa-coarena"),
    "exa": pick_exa(),
    "deepgram": pick_provider("deepgram", "Deepgram voice"),
    "pinecone": pick_provider("pinecone", "Pinecone memory"),
    "box": pick_provider("box", "Box archive"),
}
json.dump(out, open(sys.argv[2], "w"), indent=2)
print(json.dumps(out, indent=2))
missing = [k for k, v in out.items() if not v.get("id")]
if missing:
    print("!! could not find connector ids for: " + ", ".join(missing) + " — inspect deploy/.state/connections.json", file=sys.stderr)
    for name in missing:
        if name in ("deepgram", "pinecone", "box"):
            print("   connect " + name + " once in the Sprites console (scope it to the cocoa sprite), then re-run this script", file=sys.stderr)
    sys.exit(1)
PY

echo "→ widening the Groq connector policy for audio (Whisper listen + Orpheus speak)…"
LLM_ID="$(python3 - "$STATE/connectors.json" <<'PY'
import json, sys
print((json.load(open(sys.argv[1])).get("llm") or {}).get("id", ""))
PY
)"
if [ -n "$LLM_ID" ]; then
  cat > "$STATE/cocoa-llm-policy.json" <<'JSON'
{"access_policy": {"allow_all": false, "name_prefix": "cocoa", "allowed_endpoints": ["/chat/completions", "/models", "/audio/transcriptions", "/audio/speech"]}}
JSON
  fly sprites api "/v1/oauth/connections/$LLM_ID" -X PUT -H 'Content-Type: application/json' \
    --data-binary @"$STATE/cocoa-llm-policy.json" > "$STATE/cocoa-llm-policy-response.json"
  rm -f "$STATE/cocoa-llm-policy.json"
fi

echo "→ testing the custom API connector credentials (GET /models, free)…"
for key in coarena llm; do
  python3 - "$STATE/connectors.json" "$key" > "$STATE/test-request.json" <<'PY'
import json, sys
print(json.dumps({"connection_id": json.load(open(sys.argv[1]))[sys.argv[2]]["id"]}))
PY
  echo "  $key:"
  fly sprites api /v1/oauth/connections/custom_api/test -X POST \
    -H 'Content-Type: application/json' --data-binary @"$STATE/test-request.json" | tee "$STATE/test-$key-response.json" || true
  echo
done
rm -f "$STATE/test-request.json"

echo "→ listing connectors…"
python3 - "$STATE/connectors.json" <<'PY'
import json, sys
out = json.load(open(sys.argv[1]))
for k, v in out.items():
    print(f"  {k}: {v.get('id')} ({v.get('provider')})")
PY
