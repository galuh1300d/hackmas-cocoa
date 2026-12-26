#!/usr/bin/env bash
# Step 2 — create the two Sprites connectors Cocoa uses and restrict them to
# her Sprite. Keys are taken from the environment (or ../coarena-chat/.env.local)
# and go straight to the Sprites API — they are never written to the Sprite.
#
#   - cocoa-llm : custom API connector → Groq OpenAI-compatible endpoint
#   - cocoa-exa : API-key connector → Exa search
set -euo pipefail

SPRITE="${SPRITE:-cocoa}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$ROOT/deploy/.state"
mkdir -p "$STATE"

# Load keys from the coarena-chat env if not already exported.
if [ -z "${GROQ_API_KEY:-}" ] || [ -z "${EXA_API_KEY:-}" ]; then
  ENV_FILE="${ENV_FILE:-$ROOT/../coarena-chat/.env.local}"
  if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$ENV_FILE"
    set +a
  fi
fi
: "${GROQ_API_KEY:?GROQ_API_KEY is required}"
: "${EXA_API_KEY:?EXA_API_KEY is required}"

echo "→ creating custom API connector 'cocoa-llm' (Groq)…"
python3 - "$SPRITE" > "$STATE/llm-request.json" <<'PY'
import json, os, sys
sprite = sys.argv[1]
print(json.dumps({
    "name": "cocoa-llm",
    "base_api_url": os.environ.get("COCOA_LLM_BASE", "https://api.groq.com/openai/v1"),
    "access_token": os.environ["GROQ_API_KEY"],
    "auth_method": "header",
    "auth_header_prefix": "Bearer",
    "test_url": os.environ.get("COCOA_LLM_TEST_URL", "https://api.groq.com/openai/v1/models"),
    "description": "Cocoa LLM: Groq gpt-oss-120b via the OpenAI-compatible endpoint",
    "access_policy": {
        "allow_all": False,
        "name_prefix": sprite,
        "allowed_endpoints": ["/chat/completions", "/models"],
    },
}))
PY
fly sprites api /v1/oauth/connections/custom_api -X POST \
  -H 'Content-Type: application/json' --data-binary @"$STATE/llm-request.json" > "$STATE/llm-response.json"
rm -f "$STATE/llm-request.json"

echo "→ creating API-key connector 'cocoa-exa' (Exa)…"
python3 - "$SPRITE" > "$STATE/exa-request.json" <<'PY'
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
  -H 'Content-Type: application/json' --data-binary @"$STATE/exa-request.json" > "$STATE/exa-response.json"
rm -f "$STATE/exa-request.json"

echo "→ saving connector ids to deploy/.state/connectors.json…"
python3 - "$STATE/llm-response.json" "$STATE/exa-response.json" "$STATE/connectors.json" <<'PY'
import json, sys
def pick(path):
    data = json.load(open(path))
    conn = data.get("connection") or (data if "id" in data else {})
    return {"id": conn.get("id"), "provider": conn.get("provider"), "label": conn.get("provider_account_name") or conn.get("provider")}
llm = pick(sys.argv[1]); exa = pick(sys.argv[2])
out = {"llm": llm, "exa": exa}
json.dump(out, open(sys.argv[3], "w"), indent=2)
print(json.dumps(out, indent=2))
if not llm.get("id") or not exa.get("id"):
    print("!! could not read connector ids — inspect the response files", file=sys.stderr)
    sys.exit(1)
PY

echo "→ testing the custom API connector credential (GET /models, free)…"
python3 - "$STATE/connectors.json" > "$STATE/test-request.json" <<'PY'
import json, sys
print(json.dumps({"connection_id": json.load(open(sys.argv[1]))["llm"]["id"]}))
PY
fly sprites api /v1/oauth/connections/custom_api/test -X POST \
  -H 'Content-Type: application/json' --data-binary @"$STATE/test-request.json" | tee "$STATE/test-response.json" || true
rm -f "$STATE/test-request.json"

echo "→ listing connectors…"
fly sprites api /v1/oauth/connections | tee "$STATE/connections.json" | head -c 2000; echo
