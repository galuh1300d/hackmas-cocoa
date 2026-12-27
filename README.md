# ☕ Cocoa — The Sweater That Remembers You

**Cocoa knits your day into a gloriously ugly sweater. Close the tab. Your Sprite keeps the reminder.**

Cocoa is a cozy personal agent who lives on her own [Fly.io Sprite](https://fly.io/sprites) — a tiny persistent Linux computer that sleeps when idle and wakes when called. Every fact you tell her is knitted into a cranberry-and-pine Christmas sweater as a new stitch; every reminder becomes a bell with a countdown; every web search through the Exa connector adds a gold star. The sweater is not a decoration drawn from a canned script: it is rebuilt from the same SQLite rows on the Sprite's disk that hold your memories, reminders, inbox and briefing.

**Hack-mas 2026 entry for Fly.io** · built 26 December 2026 · revised 27 December 2026
**Live demo:** https://cocoa-cambj.sprites.app
**Code:** https://github.com/galuh1300d/hackmas-cocoa
**Demo video (36 s, real UI recorded against the local server + scripted mock gateway):** [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4) · [storyboard with captions](demo/STORYBOARD.md)

![Cocoa's living sweater after one memory, one reminder and one Exa search — the star patch, reminder and memory chips, and the Exa answer with a clickable source card](demo/screenshot.jpg)

*After one click: the log of cinnamon is knitted into the mug, the bell shows the due time, and “Find a cocoa recipe” added a gold star patch from an Exa result. [Delivered state](demo/reminder-fired.jpg) · [Mobile 390 px](demo/mobile.jpg)*

---

## Try it in one click

1. Open **https://cocoa-cambj.sprites.app** — no sign-up. A fresh **guest session** is created for your browser (an HttpOnly cookie `cocoa_sid`, valid for 24 hours of inactivity), English by default with an **EN / ID** switch in the header.
2. Press **🧶 Knit my first reminder**. Cocoa first shows you the exact sentence she will send — *“Remember I like cinnamon in my cocoa. In 20 seconds, remind me to stir it.”* — then sends it as a real chat turn through the same agent path free chat uses.
3. Watch the sweater: a **cinnamon stick** appears in the mug once the memory is saved, a **bell with a countdown** appears once the reminder tool has scheduled it (“You can close this tab and come back”), and when the countdown reaches zero the bell swings and **marshmallows** appear with “Time to stir!” — but only after the reminder is actually in this session's inbox.
4. Press **🔎 Find a cocoa recipe** (it appears next to the reminder chip). That sends a real second chat turn that calls `web_search` through the **Exa connector** and adds a **gold star** only if a valid result comes back.
5. **Click any patch** to see short evidence: when the memory was saved, when the reminder is due, when it arrived in the inbox, or the source domain of the search — never raw payloads.
6. Close the tab, come back later (or reload): the sweater, patches, chips and inbox are restored from the disk. **Start over** wipes only your session.

Prefer free chat? Type anything — “Remember my sister's birthday is 3 March”, “What's a good name for a cat?”, “Search for tonight's football schedule” — in English or Indonesian.

> **What runs on what.** The page is a static UI; every state change is made by `server.mjs` on the Sprite and stored in `/home/sprite/cocoa/data/cocoa.db`. While the server process is awake it checks for due reminders every 15 s; a 5-minute Sprites automation (`reminder-heartbeat`) runs the same check while the Sprite is asleep. A reminder is delivered when one of those checks next runs, so it can arrive a little after its due time — Cocoa never claims a hard latency bound. The browser polls `/api/state` every 10 s, and every 2 s only in the last 30 s before a due time.

---

## How the sweater stays honest

| Sweater element | Real event that creates it | Stored where |
| --- | --- | --- |
| Cinnamon stick in the mug / yarn stitch | `remember` tool call succeeded | `memory` table + `stitches(kind='memory')` |
| Bell with countdown + “Reminder knitted” chip | `set_reminder` tool call succeeded; countdown uses the **server's** `when` and `now`, never the browser clock | `reminders` table + `stitches(kind='reminder')` |
| Bell swings + marshmallows + “Time to stir!” | an inbox row with that exact `reminderId` exists for **this session** | `inbox` (`UNIQUE(sid, reminder_id)`) + `stitches(kind='fired')` |
| Gold star | an Exa `web_search` returned at least one valid result | `stitches(kind='search')` (deduped per query) |
| Sunrise patch on the owner's sweater | the 07:00 WIB briefing exists for **today** (Asia/Jakarta) | `briefings` table + `stitches(kind='briefing')` |
| “Welcome back” message | the session already had stitches when the page was reopened | restored from `/api/state` |

If a provider call fails, Cocoa shows a generic error with **Try again** and a link to the recording — it does not retry side effects that already succeeded (a reminder is never doubly scheduled) and it does not fake streaming, tool success, wake-ups or push notifications.

## What makes Cocoa a Hack-mas agent

| Hack-mas requirement | How Cocoa does it |
| --- | --- |
| Personal agent **running on a Sprite** | Zero-dependency Node server, agent loop, SQLite store, reminders and morning ritual all run on one Fly.io Sprite. Nothing runs on the visitor's machine. |
| **Uses at least one Sprites connector** | Two, both reachable only through the Sprites gateway: the **LLM** (custom API connector → Groq `openai/gpt-oss-120b`) and **Exa** (official connector → `web_search`, `read_page`). The Sprite only knows connector ids and `http://sprite.internal/v1/gateway/...`; **model and search API keys stay in Fly, off the Sprite**. |
| Built during Hack-mas | Built 26 December 2026; revised 27 December 2026. |
| Share + submit | See [Hack-mas submission](#hack-mas-submission). |

### Architecture

```
                 ┌────────────────────────────── Fly.io ──────────────────────────────────┐
  your browser ──HTTPS─▶  Sprite "cocoa"  (https://cocoa-cambj.sprites.app)
                 │          node server.mjs  :8080                                         │
                 │            ├─ public/         static UI (vanilla JS, living SVG sweater)│
                 │            ├─ lib/sessions.mjs one cookie = one guest / owner session   │
                 │            ├─ lib/limits.mjs   per-session + global quotas               │
                 │            ├─ lib/agent.mjs    prompt built from THIS session's rows    │
                 │            ├─ lib/tools.mjs    remember / forget / reminder / search    │
                 │            ├─ lib/store.mjs    SQLite (node:sqlite): memory, reminders,  │
                 │            │                   inbox, stitches, briefings, sessions        │
                 │            ├─ 15 s tick        fireDue() — atomic claim + inbox insert   │
                 │            │                                                            │
                 │            ▼  http://sprite.internal/v1/gateway/<provider>/<conn_id>/…  │
                 │       Sprites gateway ── attaches stored credential ──▶ Groq  /  Exa     │
                 │                                                                          │
                 │       Sprites automations (wake the sleeping Sprite):                    │
                 │         morning-briefing   0 7 * * * Asia/Jakarta → scripts/briefing.mjs │
                 │         reminder-heartbeat */5 * * * *             → lib/tick.mjs        │
                 └──────────────────────────────────────────────────────────────────────────┘
```

**Connectors in this build**

| Connector | Type | What it forwards |
| --- | --- | --- |
| `llm` | Custom API connector | `POST /chat/completions` to an OpenAI-compatible provider (Groq `openai/gpt-oss-120b`). The `Authorization: Bearer …` header is added by the gateway inside Fly. |
| `exa` | Official API-key connector | `POST /search`, `POST /contents` to Exa. |

`data/config.json` on the Sprite stores connector **ids**, the model name, an `ownerKey` (a random string that only gates the owner's private session) and optional limit overrides. It never stores a provider API key:

```json
{
  "timezone": "Asia/Jakarta",
  "ownerKey": "…random hex, generated at deploy…",
  "connectors": {
    "llm": { "id": "conn_…", "provider": "custom_api", "label": "Groq gpt-oss-120b" },
    "exa": { "id": "conn_…", "provider": "exa", "label": "Exa search" }
  },
  "llm": [{ "name": "Groq gpt-oss-120b", "connector": "llm", "model": "openai/gpt-oss-120b", "reasoning": "low" }]
}
```

An access policy on each connector allows only the `cocoa` Sprite (`allow_all: false`, `name_prefix: "cocoa"`, `allowed_endpoints` limited to `/chat/completions` + `/models` and `/search` + `/contents`).

**Data sent to providers:** your chat messages, saved facts, upcoming reminder texts and recent chat history go to the model provider (Groq) on each turn; search queries and the URLs passed to `read_page` go to Exa. Session ids, cookies, other visitors' data and the owner's briefing are never sent.

---

## Sessions, privacy and limits

* **One visitor, one session.** On first request the server creates a random guest session (`g_<uuid>`) and sets it in an **HttpOnly, SameSite=Lax** cookie (also `Secure` on the public Sprite URL). Every read and write — state, chat, tools, inbox, reset — is scoped by that session id; the model never chooses the session id.
* **Owner data is private.** The owner (the person who deployed Cocoa) enters once via `/?owner=<ownerKey>` (or `POST /api/owner`), which sets the owner cookie for 30 days. The 07:00 WIB briefing and the data imported from the pre-revision JSON files belong to the owner session only. Guests never see them. The owner row starts in Indonesian (the owner's language, matching the imported history) and has the same EN / ID toggle.
* **Sample briefing is synthetic.** The briefing card shown to guests is clearly labelled “Sample morning briefing … not generated from your data”.
* **Guest data expires** after 24 hours of inactivity; at most 500 guest sessions are kept (oldest idle pruned first). **Start over** wipes only the current session.
* **Limits enforced in the server process** (`lib/limits.mjs`, defaults in `lib/config.mjs` → overridable in `data/config.json → limits`):
  * chat: 1 in-flight turn per session, 3 globally; 1.5 s cooldown per session; 8 turns / 10 min per session; 40 / day per session; 120 / hour and 400 / day across all sessions;
  * paid tools: Exa search 12 / day per session and 150 / day globally; `read_page` 12 / day per session and 60 / day globally;
  * message size 2000 chars; request bodies capped (64 KB chat, 4 KB control calls).
  * When a cap is hit the visitor gets a friendly message in their language (`429` + `Retry-After` where applicable) — never a stack trace.
* **No LLM runs for guests on a schedule.** The morning automation only writes the owner's briefing.

## Reliability: reminders and the store

* **Storage:** Node's built-in `node:sqlite` (`DatabaseSync`, WAL, `busy_timeout`). Zero npm dependencies. Works on the local Node 22 test runner and on the Sprite's Node 26.10.
* **Reminder ids** are random (`r_<12 hex>`) and every row carries `sid`, so two sessions can never see or fire each other's reminders.
* **Firing is atomic across processes.** `store.fireDue()` claims a due reminder with `UPDATE reminders SET fired_at = ?, fired_inbox_id = ? WHERE id = ? AND sid = ? AND fired_at IS NULL` and inserts the inbox row with `INSERT OR IGNORE` into `UNIQUE(sid, reminder_id)`, inside one transaction (`BEGIN IMMEDIATE`). Two tick processes (the server's 15 s loop and the 5-minute automation) racing at the same instant produce exactly one inbox row and one `fired` stitch — covered by a two-process unit test. A reminder that is due but not fired is never lost; a restart re-reads everything from SQLite.
* **No destructive migration.** The old JSON files (`memory.json`, `reminders.json`, `inbox.json`, `briefing.json`) are read once, imported into the owner's session, and left untouched; a corrupt file is skipped and the import marker is not set so it can be retried.

## Tests: what was actually run

All commands below were run on 27 Dec 2026 against a throw-away data dir, a local server on `:8089` and the **scripted mock gateway** (`scripts/dev-mock-gateway.mjs`). They were **not** run against the live Sprite with this revision yet — the live URL still serves the 26 Dec submission until this branch is released.

**1. Unit + storage tests** (`node:test`, no network):

```bash
node --no-warnings --test scripts/test.mjs
# tests 24 · pass 24 · fail 0
```

Covers: i18n defaults (English first, Indonesian opt-in), WIB/Asia/Jakarta date and briefing-today check, demo-message matching, session creation/resume/expiry/pruning, owner key timing-safe check, memory dedupe/cap, reminder validation, fire-exactly-once per session, stale reminder not fired late, **two child processes firing concurrently → one inbox entry**, persistence across DB reopen, **provider failure → `provider_down`, zero disk side effects**, search stitch dedupe, per-session reset isolation, chat concurrency/cooldown/window/day caps, tool quotas, tool validation errors in the visitor's language, legacy JSON import once into the owner only, corrupt legacy JSON left alone.

**2. API end-to-end test** (`scripts/e2e.mjs` — HTTP against a running server, fresh random guest sessions per run, cleaned up in `finally`):

```bash
node scripts/e2e.mjs http://127.0.0.1:8089
# 53 passed, 0 failed, 1 skipped   (owner-briefing check skipped without COCOA_OWNER_KEY)

COCOA_OWNER_KEY=… node scripts/e2e.mjs http://127.0.0.1:8089   # after `node scripts/briefing.mjs`
# 56 passed, 0 failed, 0 skipped
```

What it proves, in order: `/api/health` reports the process up and **both connectors connected**; the UI is served; a fresh guest gets an **English** session with an isolated `cocoa_sid=g_…` cookie and an empty sweater; direct-write validation; **two guests never see each other** (state, memory, inbox); one real chat turn calls `remember`, `web_search` (Exa) and `set_reminder`; a second concurrent turn in the same session is rejected with a friendly 429; memory and stitches are persisted; the reminder is matched **by the id created in this run** (never by its text — including a marker word inside the reminder text) and appears in the inbox **exactly once, not before its due time**, leaves the upcoming list, is marked fired with a timestamp and adds a `fired` stitch, while the other guest's inbox stays empty; inbox ack; the guest sees no owner briefing; with `COCOA_OWNER_KEY`, `POST /api/owner` enters the owner session and today's (WIB) briefing is present; reset wipes only that session.

**3. Real browser check** (headless Chromium over CDP, against the local server + mock gateway — not against production):

* Opened the page at 1280×900 and 390×844; clicked **Knit my first reminder**, waited for the countdown to reach zero, saw the bell swing and “Time to stir!”; clicked **Find a cocoa recipe**; opened the star patch's evidence popover; reloaded and saw the sweater and “Welcome back” restored.
* Screenshots: [`demo/screenshot.jpg`](demo/screenshot.jpg) (1280×900), [`demo/reminder-fired.jpg`](demo/reminder-fired.jpg) (1280×900), [`demo/mobile.jpg`](demo/mobile.jpg) (390×844, no horizontal overflow: `scrollWidth === innerWidth`).
* Browser console: 0 errors, 0 uncaught exceptions during those runs.
* The 36 s video was recorded from the same real UI (CDP screencast at 12 fps, one time cut while the countdown waits, labelled in the caption) — see [demo/STORYBOARD.md](demo/STORYBOARD.md).

**Not covered / known gaps:** no automated test drives a real mobile Safari/Firefox; the mock gateway scripts the model's tool calls, so the live Groq tool-calling path is only exercised after release by running `scripts/e2e.mjs` against `https://cocoa-cambj.sprites.app`.

> Note: `scripts/e2e.mjs` creates guest sessions and reminders (and, with the key, enters the owner session) — run it against production only intentionally; every guest session it makes is reset in `finally`.

## Running locally (no Sprite needed)

```bash
cat > data/config.json <<'EOF'
{
  "timezone": "Asia/Jakarta",
  "connectors": {
    "llm": { "id": "conn_mock_llm", "provider": "custom_api", "label": "Mock Groq" },
    "exa": { "id": "conn_mock_exa", "provider": "exa", "label": "Mock Exa" }
  },
  "llm": [{ "name": "Mock Groq", "connector": "llm", "model": "mock-model" }]
}
EOF
# terminal 1 — scripted mock gateway (deterministic, no API keys)
MOCK_MODE=script node scripts/dev-mock-gateway.mjs
# terminal 2 — Cocoa
SPRITES_GATEWAY=http://127.0.0.1:9999/v1/gateway PORT=8089 node server.mjs
# open http://localhost:8089
```

Started without `MOCK_MODE=script`, the same gateway proxies to the real providers using `MOCK_LLM_BASE` / `MOCK_LLM_KEY` / `MOCK_EXA_KEY` from the environment; `MOCK_FAIL_LLM=1` / `MOCK_FAIL_EXA=1` make it fail on purpose for the error-path checks. Other scripts: `npm test` (unit), `npm run e2e`, `npm run tick`, `node scripts/briefing.mjs`.

## Repo map

```
server.mjs                    zero-dependency HTTP server: static UI, /api/*, 15 s reminder tick
lib/config.mjs                env + data/config.json loader, default limits
lib/i18n.mjs                  English + Indonesian strings, WIB date/time formatting
lib/db.mjs                    node:sqlite schema, WAL, one-time legacy JSON import
lib/store.mjs                 sessions/memory/reminders/inbox/stitches/briefings; atomic fireDue()
lib/sessions.mjs              guest cookie sessions + owner key
lib/limits.mjs                per-session + global quotas, chat concurrency/cooldown
lib/status.mjs                last provider call outcome for /api/health
lib/agent.mjs                 system prompt from this session's rows, tool loop, morning briefing
lib/tools.mjs                 tool schemas + dispatcher (remember, forget, reminder, Exa)
lib/llm.mjs                   LLM providers via Sprites gateway, ordered failover
lib/gateway.mjs               Sprites connector gateway client
lib/tick.mjs                  fireDue() entrypoint (server + automation)
scripts/briefing.mjs          morning ritual entrypoint for the Sprites automation
scripts/dev-mock-gateway.mjs  local gateway emulator (scripted or proxying)
scripts/test.mjs              24 unit/storage tests (node:test)
scripts/e2e.mjs               end-to-end API checks against a running server
public/                       the living-sweater UI (index.html, style.css, app.js)
deploy/01…04-*.sh             provisioning scripts (Sprite, connectors, push, automations)
deploy/README.md              deploy notes, upgrade from v1, rollback
demo/                         36 s demo video, screenshots, storyboard
```

**HTTP API:** `GET /api/health` (process, gateway, connector, provider-call status) · `GET /api/state` (this session's sweater) · `POST /api/chat` · `POST /api/lang` · `POST /api/memory` · `POST /api/reminders` · `POST /api/inbox/ack` · `POST /api/reset` · `POST /api/owner` · `GET /media/<file>`.

## Deploying to a Sprite

Everything is scripted in [`deploy/`](deploy/README.md):

1. `deploy/01-create-sprite.sh` — creates the `cocoa` Sprite and makes its URL public.
2. `deploy/02-create-connectors.sh` — creates the `llm` custom API connector + the Exa connector, restricted to the `cocoa` Sprite.
3. `deploy/03-push-and-serve.sh` — copies app files (including `demo/` for `/media/*`), writes `data/config.json` (connector ids, model, owner key), registers the `http` service (`node server.mjs`).
4. `deploy/04-automation.sh` — installs `morning-briefing` (`0 7 * * *`, `Asia/Jakarta`) and `reminder-heartbeat` (`*/5 * * * *`).

Upgrading the live Sprite from v1 (JSON files) keeps the old files untouched, imports them once into the owner session, and can be rolled back by redeploying the previous commit — details in [`deploy/README.md`](deploy/README.md).

## Hack-mas submission

Submitted through the official Hack-mas form on **26 December 2026, 22:47 WIB** (the form cannot be edited afterwards; this revision is a code/docs/demo update to the same entry, before the 2 January 2027 15:00 WIB deadline).

* **Agent:** Cocoa — The Sweater That Remembers You
* **What it does:** a cozy personal agent on her own Fly.io Sprite who remembers facts on her disk, knits them into a living Christmas sweater, delivers reminders from the Sprite even when the tab is closed, searches the web through the Exa connector, and writes a 07:00 WIB morning briefing for her owner via a Sprites automation — while model and search keys stay in Fly.
* **Sprites connectors used:** `cocoa-llm` (custom API connector → Groq `openai/gpt-oss-120b`) and `cocoa-exa` (official Exa API-key connector → `web_search` / `read_page`).
* **Code:** https://github.com/galuh1300d/hackmas-cocoa
* **Demo:** https://cocoa-cambj.sprites.app — video: [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4)
* **Share post:** https://x.com/galuh1300d/status/2136850619835277635 (tagged [@flydotio](https://x.com/flydotio) on X)

The initial 26 December submission (Indonesian UI, JSON-file store, 53 s video) is preserved in git at commit [`b149c1c`](https://github.com/galuh1300d/hackmas-cocoa/commit/b149c1c) and its video at [`b149c1c:demo/cocoa-demo.mp4`](https://github.com/galuh1300d/hackmas-cocoa/blob/b149c1c/demo/cocoa-demo.mp4).
