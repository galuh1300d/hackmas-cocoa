# ☕ Cocoa — Inside Out

**My AI has a loose thread.** Cocoa wears what she remembers on a gloriously ugly Christmas sweater. Turn the sweater inside out and the care label lists every saved fact, straight from the SQLite rows on her own [Fly.io Sprite](https://fly.io/sprites). Pull the pink thread to make her forget one thing — **the reminder she knitted beside it still rings.** *Forgot the cinnamon. Kept the promise.*

**Hack-mas 2026 entry for Fly.io** · built 26 December 2026 · revised 27 December 2026
**Live demo:** https://cocoa-cambj.sprites.app
**Code:** https://github.com/galuh1300d/hackmas-cocoa
**Demo video (44.3 s, one continuous take, no cuts — recorded against the local server + scripted mock gateway):** [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4) · [storyboard with captions](demo/STORYBOARD.md)

![Cocoa turned inside out: the care label shows one saved memory, one pending reminder, the loose pink thread and the pull arrow](demo/screenshot.jpg)

*Turn the sweater inside out and the care label is the memory store: one saved memory, one reminder still set — drag the pink ball to the arrow or press **Pull to forget**. [Outside, after Knit](demo/knitted.jpg) · [after pulling cinnamon and the bell rings](demo/reminder-fired.jpg) · [Mobile 390 px](demo/mobile.jpg)*

---

## Try it in one click

1. Open **https://cocoa-cambj.sprites.app** — no sign-up, nothing to install. A fresh **guest session** is created for your browser (an HttpOnly cookie `cocoa_sid`, valid for 24 hours of inactivity), English by default with an **EN / ID** switch in the header.
2. Press **🧶 Knit my first reminder**. Cocoa first shows you the exact sentence she will send — *“Remember I like cinnamon in my cocoa. In 20 seconds, remind me to stir it.”* — then sends it as a real chat turn through the same agent path free chat uses. The cinnamon memory and the 20-second bell (*“Stir your cocoa”*) are two independent rows written by two tool calls.
3. Watch the outside: a **cinnamon stick** and a **CINNAMON** knit band appear once the memory is saved, a **bell with a countdown** appears once the reminder tool has scheduled it (“You can close this tab and come back”).
4. Press **↻ Turn inside out**. The sweater flips to its lining: a sewn-in **care label** (`01 MEMORY · 1 PENDING`), a **loose pink thread**, and the same facts as cards. Drag the **pink ball to the arrow** — or press **Pull to forget** on any thread (non-demo facts ask for confirmation). Cocoa deletes that one memory from SQLite, confirms against fresh server state that the memory row and its stitch are both gone, starts a **fresh chat**, and leaves the reminder alone. The label then reads **“One thread gone. Bell intact.”** and, under it, **“Forgot the cinnamon. Kept the promise.”**
5. Press **🔎 Find a cocoa recipe** (it appears once the demo is knitted). That sends a real second chat turn that calls `web_search` through the **Exa connector** — without the pulled fact in the prompt or history — and adds a **gold star** only if a valid result comes back.
6. Wait for the bell. When the countdown reaches zero the page does not fake delivery: it waits for the Sprite's own heartbeat. Once the reminder is in this session's inbox the bell swings, **marshmallows** appear and the toast shows both times: *scheduled 14:48:14 · arrived 14:48:18*.
7. Close the tab and come back (or reload): sweater, patches, the empty care label and the delivered inbox entry are restored from disk. Press **↻ Back to chat** to return outside.
8. **Click any patch** on the outside for short evidence — when a memory was saved, when the reminder is due, when it arrived, the source domain of a search — never raw payloads. **Start over** wipes only your session, including the pulled-thread marker.

Prefer free chat? Type anything — “Remember my sister's birthday is 3 March”, “What's a good name for a cat?”, “Search for tonight's football schedule” — in English or Indonesian. Ask **“Forget my locker code”** and the `forget` tool pulls the same memory row the care label would.

> **What runs on what.** The page is a static UI; every state change is made by `server.mjs` on the Sprite and stored in `/home/sprite/cocoa/data/cocoa.db`. While the server process is awake it checks for due reminders every 15 s; a 5-minute Sprites automation (`reminder-heartbeat`) runs the same check while the Sprite is asleep. A reminder is delivered when one of those checks next runs, so it can arrive a little after its due time — Cocoa never claims a hard latency bound. The browser polls `/api/state` every 10 s, and every 2 s only in the last 30 s before a due time.

---

## Inside Out: what is on the care label, and what a pull really does

| Layer | What you see | Real event behind it | Stored where |
| --- | --- | --- | --- |
| Outside | Cinnamon stick in the mug, **CINNAMON** knit band, thread count | `remember` tool call succeeded | `memory` table + `stitches(kind='memory')` |
| Outside | Bell with countdown + “Reminder knitted” chip | `set_reminder` tool call succeeded; the countdown uses the **server's** `when` and `now`, never the browser clock | `reminders` table + `stitches(kind='reminder')` |
| Outside | Bell swings, marshmallows, “Delivered to your inbox” | an inbox row with that exact `reminderId` exists for **this session** | `inbox` (`UNIQUE(sid, reminder_id)`) + `stitches(kind='fired')` |
| Outside | Gold star (up to 4) | an Exa `web_search` returned at least one valid result | `stitches(kind='search')` (deduped per query) |
| Outside | Sunrise patch on the owner's sweater | the 07:00 WIB briefing exists for **today** (Asia/Jakarta) | `briefings` table + `stitches(kind='briefing')` |
| Inside | Tally `01 MEMORY` / `1 PENDING` / `DELIVERED` | `memory.length` and `reminders.length` / delivered count in the same `/api/state` payload — nothing is hard-coded | `memory`, `reminders`, `fired` |
| Inside | Each **Saved memory** card, newest first | one row of the `memory` table for this session, shown as saved | `memory` table |
| Inside | **Reminder — Still set / ✓ Delivered** cards | the session's `reminders` / delivered `fired` rows; not removable from the care label | `reminders`, `inbox` |
| Inside | Pink ball dragged to arrow, or **Pull to forget** | `DELETE /api/memory/<id>` scoped to this session → removes the `memory` row and its `memory` stitch, starts a fresh chat, bumps the chat context version | `memory`, `stitches`, `meta.reset:<sid>` |
| Inside | “One thread gone. Bell intact.” + “Forgot the cinnamon. Kept the promise.” | that pull removed a cinnamon memory while a reminder row (set or delivered) still exists | derived in the browser from `pulled` + fresh `/api/state` |
| Inside | A pull that fails to confirm | the UI checks the response **and** re-reads `/api/state`: the memory row and its stitch must both be gone, or it says “Couldn’t verify the change” | — |

**What a pull does not do:** it does not remove reminders, past searches, briefings, the inbox or anything already sent to a provider. It does not touch any other session. The button only appears on your own session's rows because `/api/state` is scoped by your HttpOnly cookie.

If a provider call fails, Cocoa shows a generic error with **Try again** and a link to the recording — it does not retry side effects that already succeeded (a reminder is never doubly scheduled) and it does not fake streaming, tool success, wake-ups or push notifications.

## What makes Cocoa a Hack-mas agent

| Hack-mas requirement | How Cocoa does it |
| --- | --- |
| Personal agent **running on a Sprite** | Zero-dependency Node server, agent loop, SQLite store, reminders, inside-out UI and morning ritual all run on one Fly.io Sprite. Nothing runs on the visitor's machine. |
| **Uses at least one Sprites connector** | Two, both reachable only through the Sprites gateway: the **LLM** (custom API connector → Groq `openai/gpt-oss-120b`) and **Exa** (official connector → `web_search`, `read_page`). The Sprite only knows connector ids and `http://sprite.internal/v1/gateway/...`; **model and search API keys stay in Fly, off the Sprite**. |
| Built during Hack-mas | Built 26 December 2026; revised 27 December 2026 into **Cocoa — Inside Out** (same submitted entry, same live URL). |
| Share + submit | See [Hack-mas submission](#hack-mas-submission). |

### Architecture

```
                 ┌────────────────────────────── Fly.io ──────────────────────────────────┐
  your browser ──HTTPS─▶  Sprite "cocoa"  (https://cocoa-cambj.sprites.app)
                 │          node server.mjs  :8080                                         │
                 │            ├─ public/         static UI: living SVG sweater outside,   │
                 │            │                   care label + loose thread inside (inside-out.js)
                 │            ├─ lib/sessions.mjs one cookie = one guest / owner session   │
                 │            ├─ lib/limits.mjs   per-session + global quotas               │
                 │            ├─ lib/agent.mjs    prompt built from THIS session's rows    │
                 │            ├─ lib/tools.mjs    remember / forget / reminder / search    │
                 │            ├─ lib/demo.mjs     one-click demo: finish only what is missing
                 │            ├─ lib/context.mjs  chat transcript version = facts + reset  │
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

* **One visitor, one session.** On first request the server creates a random guest session (`g_<uuid>`) and sets it in an **HttpOnly, SameSite=Lax** cookie (also `Secure` on the public Sprite URL). Every read and write — state, chat, tools, inbox, pull (DELETE), reset — is scoped by that session id; the model never chooses the session id.
* **Owner data is private.** The owner (the person who deployed Cocoa) enters once via `/?owner=<ownerKey>` (or `POST /api/owner`), which sets the owner cookie for 30 days. The 07:00 WIB briefing and the data imported from the pre-revision JSON files belong to the owner session only. Guests never see them. The owner row starts in Indonesian (the owner's language, matching the imported history) and has the same EN / ID toggle.
* **Pulling a thread stays inside your session.** `DELETE /api/memory/<id>` only matches rows where `sid` is your session; another visitor's memory with the same id is untouched.
* **Sample briefing is synthetic.** The briefing card shown to guests is clearly labelled “Sample morning briefing … not generated from your data”.
* **Guest data expires** after 24 hours of inactivity; at most 500 guest sessions are kept (oldest idle pruned first). **Start over** wipes only the current session.
* **Limits enforced in the server process** (`lib/limits.mjs`, defaults in `lib/config.mjs` → overridable in `data/config.json → limits`):
  * chat: 1 in-flight turn per session, 3 globally; 1.5 s cooldown per session; 8 turns / 10 min per session; 40 / day per session; 120 / hour and 400 / day across all sessions;
  * paid tools: Exa search 12 / day per session and 150 / day globally; `read_page` 12 / day per session and 60 / day globally;
  * message size 2000 chars; request bodies capped (64 KB chat, 4 KB control calls).
  * When a cap is hit the visitor gets a friendly message in their language (`429` + `Retry-After` where applicable) — never a stack trace.
* **No LLM runs for guests on a schedule.** The morning automation only writes the owner's briefing.

## Reliability: reminders, pulls and the store

* **Storage:** Node's built-in `node:sqlite` (`DatabaseSync`, WAL, `busy_timeout`). Zero npm dependencies. Works on the local Node 22 test runner and on the Sprite's Node 26.10.
* **Reminder ids** are random (`r_<12 hex>`) and every row carries `sid`, so two sessions can never see or fire each other's reminders.
* **Firing is atomic across processes.** `store.fireDue()` claims a due reminder with `UPDATE reminders SET fired_at = ?, fired_inbox_id = ? WHERE id = ? AND sid = ? AND fired_at IS NULL` and inserts the inbox row with `INSERT OR IGNORE` into `UNIQUE(sid, reminder_id)`, inside one transaction (`BEGIN IMMEDIATE`). Two tick processes (the server's 15 s loop and the 5-minute automation) racing at the same instant produce exactly one inbox row and one `fired` stitch — covered by a two-process unit test. A reminder that is due but not fired is never lost; a restart re-reads everything from SQLite.
* **The one-click demo is safe to retry.** The memory and the bell are written as two independent rows, each tagged `demo` in the same transaction as the data. If a turn stops half-way (provider error after the first tool, a model that calls only one tool, a double click), the next press finishes **only the missing piece** and says so (`lib/demo.mjs`, decided from SQLite, never from the DOM). Once both exist a second press never pays for another model turn.
* **A pulled demo memory is never re-knitted.** Pulling the demo memory leaves a `pulled` stitch; pressing Knit again (or replaying the same prompt from a stale tab) returns “the pulled thread stays out”. **Start over** clears it.
* **A stale tab cannot leak a pulled fact back to the model.** `contextVersion` = session creation + reset generation + ids of the facts on disk. A chat turn whose `contextVersion` does not match the current state has its history dropped server-side (`historyAccepted: false`); the browser starts a fresh transcript whenever the version changes or a `forget` tool succeeds.
* **No destructive migration.** The old JSON files (`memory.json`, `reminders.json`, `inbox.json`, `briefing.json`) are read once, imported into the owner's session, and left untouched; a corrupt file is skipped and the import marker is not set so it can be retried.

## Tests: what was actually run

All local runs below were on 27 Dec 2026 against a throw-away data dir, a local server on `:8089` and the **scripted mock gateway** (`scripts/dev-mock-gateway.mjs`). The live-Sprite checks in section 4 were run against `https://cocoa-cambj.sprites.app` on 27 Dec 2026 after the Inside Out build was released (commands in [`deploy/README.md`](deploy/README.md#checking-it-worked)).

**1. Unit + storage tests** (`node:test`, no network):

```bash
node --no-warnings --test scripts/test.mjs
# tests 31 · pass 31 · fail 0
```

Covers: i18n defaults (English first, Indonesian opt-in), WIB/Asia/Jakarta date and briefing-today check, demo-message matching, session creation/resume/expiry/pruning, owner key timing-safe check, memory dedupe/cap, reminder validation, fire-exactly-once per session, stale reminder not fired late, **two child processes firing concurrently → one inbox entry**, persistence across DB reopen, **provider failure → `provider_down`, zero disk side effects**, a looping model does not re-run a repeated tool call, keeps the tool list on the wrap-up call (Groq `gpt-oss-120b` answers `Tool choice is none, but model called a tool` otherwise) and a failed wrap-up does not fail a turn whose tools already succeeded, search stitch dedupe, per-session reset isolation, chat concurrency/cooldown/window/day caps, tool quotas, tool validation errors in the visitor's language, legacy JSON import once into the owner only, corrupt legacy JSON left alone; and for Inside Out: the same demo tool twice → one bell + one memory even before the final model reply, unpicking one fact while another fact and the reminder survive a reopen, provider failure after the first tool → retry finishes only the reminder, reversed tool order and a single missing tool converge, a pulled demo memory is never re-knitted and reset clears the loose thread, `contextVersion` follows memory and reset per session.

**2. API end-to-end tests** (`scripts/e2e.mjs` — HTTP against a running server, fresh random guest sessions per run, cleaned up in `finally`):

```bash
# local server + script-mode mock gateway + today's briefing + owner key
COCOA_OWNER_KEY=… MOCK_ADMIN_URL=http://127.0.0.1:9999 node scripts/e2e.mjs http://127.0.0.1:8089
# 110 passed, 0 failed, 0 skipped   (Cleanup: reset 5 guest session(s) created by this run)
```

What the first 11 sections prove: `/api/health` reports the process up and **both connectors connected**; the UI is served; a fresh guest gets an **English** session with an isolated `cocoa_sid=g_…` cookie and an empty sweater; direct-write validation; **two guests never see each other**; one real chat turn calls `remember`, `web_search` (Exa) and `set_reminder`; a second concurrent turn in the same session is rejected with a friendly 429; the reminder is matched **by the id created in this run** and appears in the inbox **exactly once, not before its due time**; inbox ack; the guest sees no owner briefing; with `COCOA_OWNER_KEY`, `POST /api/owner` enters the owner session and today's (WIB) briefing is present; reset wipes only that session.

Sections 12–13 are **Inside Out**, and they inspect what the gateway actually received:

* fresh guest sees the exact Knit prompt; Knit → 200 through the agent loop; `remember` saved the cinnamon memory, `set_reminder` set “Stir your cocoa” (never the food fact), both tagged `demo`; the 20-second bell starts at tool time; the Knit prompt reached the model word-for-word;
* second Knit press is cached (no second model turn, same ids, same due time);
* a second guest F has its own memory + reminder;
* pull (`DELETE /api/memory/<id>`) removes exactly one memory, leaves no memory stitch, **leaves the bell with the same id and time**, and marks the loose thread as pulled;
* a recipe search after the pull returns real-shaped Exa sources; the Exa query does **not** carry the pulled cinnamon preference; **no model payload after the pull mentions cinnamon** (system prompt, history or tool results); a star stitch appears only for the returned source;
* a stale tab replaying the old transcript gets `historyAccepted: false` and its stale history is **not** sent to the model; the same tab on the current version keeps its new transcript (`historyAccepted: true`) — positive control; the pulled fact is still absent;
* replaying the Knit prompt from a stale tab does not re-create the memory and says the pulled thread stays out;
* **close the tab**: the 15 s heartbeat delivers the bell to the inbox exactly once, not early, with the text “⏰ Reminder: Stir your cocoa”; **reopen with the same cookie**: same session, still zero memories, the same inbox entry, the reminder recorded as fired (not re-scheduled), the fired stitch stays, the demo state still says pulled + delivered; a new turn from the reopened tab never mentions the pulled fact; D's reset clears memory, bells, inbox and the pulled-thread marker without touching guest F.

**3. Real browser checks** (headless Chromium over CDP, against the local server + mock gateway — not against production):

* Desktop 1280×900 and mobile 390×844: clicked **Knit my first reminder**, saw the countdown; turned the sweater inside out with **↻ Turn inside out**, cancelled a drag (nothing removed), dragged the pink ball to the arrow → **“One thread gone. Bell intact.”**, the concept line **“Forgot the cinnamon. Kept the promise.”**, `00 MEMORY · 1 PENDING`, the empty care label, the marshmallow/bell state after a real wait, **and reloaded to see the sweater restored without the memory and the delivered inbox entry**; opened the star patch evidence; pulled a personal (non-demo) memory via **Pull to forget** with the confirm dialog; switched EN → ID.
* Mobile: touch-dragged the spool, used the button pull, checked no horizontal overflow (`scrollWidth === innerWidth`) and translated labels.
* **57 checks passed, 0 failed; browser console: 0 errors / 0 exceptions** on both viewports.
* Screenshots: [`demo/screenshot.jpg`](demo/screenshot.jpg) (inside, after Knit), [`demo/knitted.jpg`](demo/knitted.jpg) (outside, after Knit), [`demo/reminder-fired.jpg`](demo/reminder-fired.jpg) (after the pull and the bell), [`demo/mobile.jpg`](demo/mobile.jpg) (390×844, inside).
* The 44.3 s video was recorded from the same real UI: one continuous take via `Page.startScreencast` at 12 fps, 459 frames, **no cuts** — the 20-second wait is real time and labelled in the caption — then title/outro cards and caption bands were composited with ImageMagick and encoded with ffmpeg (`-crf 21`, `+faststart`). See [demo/STORYBOARD.md](demo/STORYBOARD.md).

**4. Live Sprite checks** — `https://cocoa-cambj.sprites.app`, 27 Dec 2026, after releasing commit `d0ea273` (the `http` service was restarted: `/api/health` reports `process: "up"`, `startedAt: 2026-12-27T08:25:05.832Z`):

```bash
COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app
# 96 passed, 0 failed, 7 skipped   (Cleanup: reset 5 guest session(s) created by this run)
```

* `/api/health`: `ok: true`, `gateway: "ok"`, both connectors `state: "connected"` — `llm` (Groq `gpt-oss-120b` via custom API connector) and `exa` (Exa search) — and after the run the provider summary showed **8 attempts, 8 successes, 0 failures**.
* The 7 skipped checks are the mock-gateway payload inspections (no `MOCK_ADMIN_URL` on the Sprite); everything else ran against the real Sprite, real Groq and real Exa: free chat called `remember`, `web_search` (live Exa) and `set_reminder`; Knit through the agent loop saved the cinnamon memory and the 20-second bell; the 15 s heartbeat delivered the bell to the inbox exactly once; pulling the memory left the bell intact; a turn from the reopened tab still never mentioned the pulled fact; the owner key entered the owner session and today's (WIB) briefing was present.
* **Bug found on the first live run and fixed (`d0ea273`):** with commit `fc9b1be`, the free-chat turn failed at the agent's final wrap-up with `HTTP 400: Tool choice is none, but model called a tool`. The wrap-up call dropped the tool list after tool results, but Groq `gpt-oss-120b` still emitted a tool call, so the whole turn returned `provider_down`. `lib/agent.mjs` now keeps the tools list on the wrap-up call, does not re-run an identical repeated tool call within a turn, leaves a pure-repeat loop, and treats a wrap-up provider error as a fallback message instead of failing a turn whose tools already succeeded. `scripts/dev-mock-gateway.mjs` now mimics that Groq 400 after tool results, and a new unit test covers the loop/wrap-up provider.

**Not covered / known gaps:** no automated test drives a real mobile Safari/Firefox. The mock gateway scripts the model's tool calls, so the live Groq tool-calling path is exercised by the live E2E run against the Sprite (96 passed on 27 Dec 2026); gateway payload inspection remains local-only.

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
lib/i18n.mjs                  English + Indonesian strings, WIB date/time formatting, demo prompts
lib/db.mjs                    node:sqlite schema, WAL, one-time legacy JSON import
lib/store.mjs                 sessions/memory/reminders/inbox/stitches/briefings; atomic fireDue(); pull
lib/demo.mjs                  one-click demo: complete only the missing piece, never re-knit a pull
lib/context.mjs               chat context version (facts + reset generation)
lib/sessions.mjs              guest cookie sessions + owner key
lib/limits.mjs                per-session + global quotas, chat concurrency/cooldown
lib/status.mjs                last provider call outcome for /api/health
lib/agent.mjs                 system prompt from this session's rows, tool loop, morning briefing
lib/tools.mjs                 tool schemas + dispatcher (remember, forget, reminder, Exa)
lib/llm.mjs                   LLM providers via Sprites gateway, ordered failover
lib/gateway.mjs               Sprites connectors gateway client
lib/tick.mjs                  fireDue() entrypoint (server + automation)
scripts/briefing.mjs          morning ritual entrypoint for the Sprites automation
scripts/dev-mock-gateway.mjs  local gateway emulator (scripted or proxying)
scripts/test.mjs              31 unit/storage tests (node:test)
scripts/e2e.mjs               end-to-end API checks against a running server (110 checks with mock payload inspection)
public/                       the living-sweater UI: index.html, style.css, app.js, inside-out.js
deploy/01…04-*.sh             provisioning scripts (Sprite, connectors, push, automations)
deploy/README.md              deploy notes, upgrade from v1, rollback
demo/                         44.3 s demo video (one take), screenshots, storyboard
```

**HTTP API:** `GET /api/health` (process, gateway, connector, provider-call status) · `GET /api/state` (this session's sweater, care label counts, demo state, context version) · `POST /api/chat` · `POST /api/lang` · `POST /api/memory` · `DELETE /api/memory/<id>` (pull a thread) · `POST /api/reminders` · `DELETE /api/reminders/<id>` · `POST /api/inbox/ack` · `POST /api/reset` · `POST /api/owner` · `GET /media/<file>`.

## Deploying to a Sprite

Everything is scripted in [`deploy/`](deploy/README.md):

1. `deploy/01-create-sprite.sh` — creates the `cocoa` Sprite and makes its URL public.
2. `deploy/02-create-connectors.sh` — creates the `llm` custom API connector + the Exa connector, restricted to the `cocoa` Sprite.
3. `deploy/03-push-and-serve.sh` — copies app files (including `demo/` for `/media/*`), writes `data/config.json` (connector ids, model, owner key), registers the `http` service (`node server.mjs`).
4. `deploy/04-automation.sh` — installs `morning-briefing` (`0 7 * * *`, `Asia/Jakarta`) and `reminder-heartbeat` (`*/5 * * * *`).

The 27 Dec Inside Out revision goes on top of the live Sprite with step 3 only: the existing `data/config.json` (connector ids, owner key), the SQLite database and the `deploy/04-automation.sh` schedulers stay as they are. Details, checks and rollback in [`deploy/README.md`](deploy/README.md).

## Hack-mas submission

Submitted through the official Hack-mas form on **26 December 2026, 22:47 WIB** as *Cocoa — The Sweater That Remembers You*. The form cannot be edited afterwards; the 27 December **Cocoa — Inside Out** revision is a code, docs and demo update to the same entry and the same live URL, before the 2 January 2027 15:00 WIB deadline.

* **Agent:** Cocoa — Inside Out (submitted as Cocoa — The Sweater That Remembers You)
* **Tagline:** *My AI has a loose thread.* — *Forgot the cinnamon. Kept the promise.*
* **What it does:** a cozy personal agent on her own Fly.io Sprite who remembers facts on her disk and wears them on a living Christmas sweater; turned inside out, the sweater's care label is the memory store, and pulling a thread makes her forget one fact while the reminder still rings. She searches the web through the Exa connector and writes a 07:00 WIB morning briefing for her owner via a Sprites automation — while model and search keys stay in Fly.
* **Sprites connectors used:** `cocoa-llm` (custom API connector → Groq `openai/gpt-oss-120b`) and `cocoa-exa` (official Exa API-key connector → `web_search` / `read_page`).
* **Code:** https://github.com/galuh1300d/hackmas-cocoa
* **Demo:** https://cocoa-cambj.sprites.app — video: [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4)
* **Share post:** https://x.com/galuh1300d/status/2136850619835277635 (tagged [@flydotio](https://x.com/flydotio) on X)

The initial 26 December submission (Indonesian UI, JSON-file store, 53 s video) is preserved in git at commit [`b149c1c`](https://github.com/galuh1300d/hackmas-cocoa/commit/b149c1c) and its video at [`b149c1c:demo/cocoa-demo.mp4`](https://github.com/galuh1300d/hackmas-cocoa/blob/b149c1c/demo/cocoa-demo.mp4).
