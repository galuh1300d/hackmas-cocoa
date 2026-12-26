# ☕ Cocoa — a cozy personal agent who lives on a Sprite

**Hack-mas 2026 entry for Fly.io.** Cocoa is a warm, slightly tacky-holiday-sweater personal AI companion that lives on her own [Fly.io Sprite](https://fly.io/sprites): a persistent Linux computer in the cloud that sleeps when idle and wakes when called.

She remembers you (memory lives on the Sprite's own disk), reminds you of things (pings you in chat when the time comes — even if you closed the tab), searches the web when she needs fresh facts, and greets you every morning at 07:00 WIB with a handwritten "Pesan Pagi".

**Code:** https://github.com/galuh1300d/hackmas-cocoa  
**Live demo:** https://cocoa-cambj.sprites.app  
**Video demo (53s, real screen recording of the live Sprite):** [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4)

![Cocoa's live UI on its Fly.io Sprite — morning briefing, memory wall, reminders and connector chips](demo/screenshot.jpg)

*53-second demo:* `demo/cocoa-demo.mp4` — the live UI on `cocoa-cambj.sprites.app`: I ask Cocoa to remember a fact, search the web, and set a 20-second reminder; the tool chips, memory wall, Exa-cited answer and the self-firing reminder appear live ([still frame](demo/reminder-fired.jpg)).

---

## What makes Cocoa a Hack-mas agent

| Hack-mas requirement | How Cocoa does it |
| --- | --- |
| Personal agent **running on a Sprite** | The whole thing — Express-free Node server, agent loop, memory files, reminders and morning ritual — runs on a single Fly.io Sprite. Nothing runs on the owner's laptop. |
| **Uses at least one Sprites connector** | Two connectors, both only reachable by the Sprite through the Sprites gateway: the **LLM** (custom API connector → Groq `openai/gpt-oss-120b`; `lib/llm.mjs` accepts an ordered provider list and falls back if one fails) and **Exa** (official search connector → `web_search` / `read_page`). The Sprite only knows connector **ids** and a `sprite.internal` gateway URL — no API key ever enters the Sprite. |
| Built during Hack-mas | Built on 26 December 2026. |
| Share + submit | See [Submission](#submission). |

### Why she's cozy

* **Remembers what matters.** Every chat turn, Cocoa can call `remember` to save facts about you (name, favourite treats, people, plans, preferences). They appear live on the "Dinding Ingatan" (memory wall) and are fed back into her system prompt — with timestamps.
* **Keeps her promises.** Ask for a reminder and she calls `set_reminder`; a 15-second heartbeat on the Sprite drops the message into your chat inbox when it's due, even if you aren't looking.
* **Looks things up.** Ask about today's news or the price of something and she calls `web_search` through the **Exa connector**, then answers with sources.
* **Wakes up for you.** A Sprites **automation** runs `scripts/briefing.mjs` every morning at 07:00 WIB. The automation wakes the sleeping Sprite, Cocoa writes her morning greeting, and the Sprite can go back to sleep.
* **Tacky on purpose.** Candy-cane header, falling snow, bobbing cocoa mug, gold-star briefing card — a holiday sweater you can chat with.

## Architecture

```
                      ┌──────────────────────────── Fly.io  ─────────────────────────────┐
  your browser ──HTTPS──▶  Sprite "cocoa"  (https://cocoa-cambj.sprites.app)
                      │     node server.mjs  :8080                                     │
                      │       ├─ public/  cozy UI (vanilla JS)                         │
                      │       ├─ lib/agent.mjs  agent loop + system prompt             │
                      │       ├─ lib/tools.mjs  remember / forget / reminders / search │
                      │       ├─ data/         memory.json, reminders.json, briefing   │
                      │       └─ 15s heartbeat  fires due reminders                    │
                      │              │                                                 │
                      │              ▼  http://sprite.internal/v1/gateway/<provider>/<conn_id>/… │
                      │      Sprites gateway ── attaches stored credential ──▶ Groq / Exa      │
                      └─────────────────────────────────────────────────────────────────┘
```

**Connectors in this build**

| Connector | Type | What it forwards |
| --- | --- | --- |
| `llm` | Custom API connector | `POST /chat/completions` to an OpenAI-compatible provider (Groq `openai/gpt-oss-120b`) — `Authorization: Bearer …` is added by the gateway, never stored in the Sprite. |
| `exa` | Official API-key connector | `POST /search`, `POST /contents` to Exa. |

Cocoa's config (`data/config.json` on the Sprite) only stores the connector ids, provider label and model name:

```json
{
  "timezone": "Asia/Jakarta",
  "connectors": {
    "llm": { "id": "conn_…", "provider": "custom_api", "label": "Groq gpt-oss-120b" },
    "exa": { "id": "conn_…", "provider": "exa", "label": "Exa search" }
  },
  "llm": [{ "name": "Groq gpt-oss-120b", "connector": "llm", "model": "openai/gpt-oss-120b", "reasoning": "low" }]
}
```

An access policy on each connector allows only the `cocoa` Sprite (`allow_all: false`, `name_prefix: "cocoa"`, `allowed_endpoints` limited to what Cocoa needs). No access policy = deny all, so the policy is part of deployment.

## Repo map

```
server.mjs                 zero-dependency HTTP server + APIs + heartbeat
lib/agent.mjs              system prompt, tool-calling loop, morning briefing
lib/tools.mjs              tool schemas + dispatcher (memory, reminders, Exa)
lib/llm.mjs                LLM providers via Sprites gateway, with failover
lib/gateway.mjs            Sprites connector gateway client
lib/store.mjs              JSON files on the Sprite disk (memory, reminders, inbox, briefing)
lib/tick.mjs               reminder firing (run by server heartbeat + automation)
scripts/briefing.mjs       morning ritual entrypoint for the Sprites automation
scripts/dev-mock-gateway.mjs  local-only gateway emulator for development
scripts/e2e.mjs            18-check end-to-end test against a live Sprite URL
public/                    the cozy UI (index.html, style.css, app.js)
deploy/01…04-*.sh          provisioning scripts used to create the Sprite, connectors, automations
deploy/README.md           deploy notes + what ends up where
demo/                      53s demo video + screenshots used in this README
```

## Running locally (no Sprite needed)

Cocoa is tested locally against a mock gateway that proxies to the real providers with keys from your environment. Use the key files from `../coarena-chat/.env.local` (Groq + Exa) or your own:

```bash
cd hackmas-cocoa
cat > data/config.json <<'EOF'
{
  "timezone": "Asia/Jakarta",
  "connectors": {
    "llm": { "id": "conn_mock_llm", "provider": "custom_api", "label": "Groq gpt-oss-120b" },
    "exa": { "id": "conn_mock_exa", "provider": "exa", "label": "Exa search" }
  },
  "llm": [{ "name": "Groq gpt-oss-120b", "connector": "llm", "model": "openai/gpt-oss-120b", "reasoning": "low" }]
}
EOF

# terminal 1: mock gateway
MOCK_LLM_BASE=https://api.groq.com/openai/v1 MOCK_LLM_KEY=… MOCK_EXA_KEY=… node scripts/dev-mock-gateway.mjs

# terminal 2: Cocoa
SPRITES_GATEWAY=http://127.0.0.1:9999/v1/gateway PORT=8089 node server.mjs
# open http://localhost:8089
```

`node scripts/briefing.mjs` generates the morning message; `node lib/tick.mjs` fires due reminders.

## Deploying to a Sprite

Everything is scripted in [`deploy/`](deploy/README.md):

1. `deploy/01-create-sprite.sh` — creates the `cocoa` Sprite and makes its URL public.
2. `deploy/02-create-connectors.sh` — creates the `llm` custom API connector + the Exa connector, and restricts them to the `cocoa` Sprite.
3. `deploy/03-push-and-serve.sh` — copies the app to `/home/sprite/cocoa`, writes `data/config.json` with the real connector ids, registers the `http` service (`node server.mjs`), waits for it to be ready.
4. `deploy/04-automation.sh` — installs the morning briefing automation (`0 7 * * *`, `Asia/Jakarta`) plus a reminder tick fallback.

## Hack-mas submission

Submitted through the official Hack-mas form (linked from the "How to submit" section of https://fly.io/hackmas):

* **Agent:** Cocoa — a cozy personal agent who lives on a Fly.io Sprite
* **What it does:** Cocoa is a cozy personal AI companion running on her own Fly.io Sprite: she remembers facts about you on the Sprite's disk, reminds you on time, searches the web through the Exa connector, and writes a 07:00 WIB morning briefing via a Sprites automation — while model and search keys stay in Fly and never touch the Sprite.
* **Sprites connectors used:** `cocoa-llm` (custom API connector → Groq `openai/gpt-oss-120b`) and `cocoa-exa` (official Exa API-key connector → `web_search` / `read_page`).
* **Code:** https://github.com/galuh1300d/hackmas-cocoa
* **Demo:** https://cocoa-cambj.sprites.app — video: [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4)
* **Share post:** tagged [@flydotio](https://x.com/flydotio) on X.

### Verified end to end

`node scripts/e2e.mjs https://cocoa-cambj.sprites.app` runs 18 live checks against the Sprite: health + connector status, chat with tool calls (`remember`, `set_reminder`, Exa `web_search`), memory persistence, reminder firing into the inbox, morning briefing presence, and cleanup — 18 passed, 0 failed.
