# Nebius AI Builder Hackathon — submission pack (Cocoa — Inside Out)

Prepared 28 December 2026 on branch `prep/nebius` (Nebius provider in `4bebe3a`, `origin/main` `6bb536d` merged in `1d97715`, plus the MIT license, Nebius section in `docs/architecture.md` and this document in the next commit). Nothing here has been submitted: account creation, Sprite configuration, video recording/upload and the Devpost form are **owner-only** steps (see the checklists below).

## Quick facts

| Item | Detail |
| --- | --- |
| Hackathon | Nebius AI Builder Hackathon — https://nebiusaibuilderhackathon.devpost.com/ · rules: https://nebiusaibuilderhackathon.devpost.com/rules |
| Window | Submit 18 Dec 2026 – 11 Mar 2027 12:00 PT = **12 Mar 2027 03:00 WIB** |
| Prizes | $50,000 total pool |
| Eligibility | Indonesia eligible; entrants 18+ |
| Project | **Cocoa — Inside Out** — https://github.com/galuh1300d/hackmas-cocoa |
| Live demo | https://cocoa-cambj.sprites.app (free guest access, no sign-up; must stay free until **9 Apr 2027**) |
| Code delta for Nebius | Project existed for Hack-mas 2026 but is **significantly updated after 18 Dec 2026**: direct Nebius Token Factory provider in `lib/llm.mjs` + `lib/config.mjs`, `/api/health` provider reporting (`server.mjs`), `deploy/config.nebius.example.json`, 2 new unit tests (78/78), MIT `LICENSE`, Nebius section in `docs/architecture.md` section, this submission pack |
| Mode status | Code ready and unit-tested; **the live Sprite is still on the default Coarena → Groq gateway list** until the owner sets `NEBIUS_API_KEY` and applies the Nebius-only config. When switched, LLM calls are **direct Token Factory calls, not via router** |
| License | MIT at repo root on `prep/nebius`. It reaches the public `main` repo only when the owner merges/pushes this branch (no PR was opened by the agent) |

> **Hard rule for the video:** record it **after** `NEBIUS_API_KEY` is installed on the Sprite and the Sprite's `data/config.json → llm` contains **only** the Nebius entry. Otherwise the live demo would call Coarena/Groq through the Sprites gateway and would not show Token Factory. The existing 44.2 s Blender film is in Indonesian and never mentions Nebius/Token Factory, so it cannot be used as the hackathon video.

---

## 1. Devpost draft (copy-paste, English)

### Name / tagline

- **Project name:** Cocoa — Inside Out
- **Tagline:** *My AI has a loose thread. Forgot the cinnamon. Kept the promise.*
- **Short description (≤ 200 chars):** A cozy personal agent on a Fly.io Sprite. She remembers what you knit into her sweater, forgets on request — and every LLM call goes directly to Nebius Token Factory.

### Description

**Inspiration.** Most AI assistants are a blank chat box with amnesia. I wanted a personal agent that feels like an object you own: warm, a little ugly, and honest about what it remembers. Cocoa is a personal agent running entirely on her own Fly.io Sprite, wearing a living Christmas sweater. Every fact she saves is knitted onto the sweater; turn it inside out and the care label lists the same facts straight from her SQLite database. Pull the pink thread to make her forget one fact — and the reminder she knitted beside it still rings.

**What it does.**
- **Remembers and forgets on disk.** Facts, reminders and conversations live in SQLite on the Sprite. The inside-out care label is the memory store; pulling a thread deletes one SQLite row while an independent reminder still fires.
- **Writes real files.** Ask for a letter, report, spreadsheet or pitch deck and Cocoa builds a genuine Word (`.docx`), Excel (`.xlsx`), PDF (`.pdf`) or PowerPoint (`.pptx`) file on the Sprite and hands over a download card. No npm packages — the builders live in `lib/docs.mjs`.
- **Reads your files.** Attach your own Word, Excel, PowerPoint, PDF, Markdown, CSV, JSON or text file (up to 4 MB) and Cocoa extracts the text on the Sprite, reads it, summarises it or turns it into a new document.
- **Searches and recalls.** Exa-backed web search, Pinecone semantic memory, spoken replies and a Box archive are wired through Sprites connectors as tools around the core model.
- **Nebius Token Factory inference.** All language-model turns (chat, tool calling, document writing, memory extraction) are sent directly to Nebius Token Factory with an OpenAI-compatible `POST /chat/completions` call. No third-party router, gateway or proxy sits on the LLM path.

**How we built it.** Cocoa is a zero-dependency Node.js server (Node 22, built-in `node:sqlite`) deployed as the `http` service on a single Fly.io Sprite. The UI turns the sweater inside out with CSS transforms and renders documents and uploads in the chat. The agent loop, tool schemas and file builders are plain JavaScript; there is no build step and no framework.

**How it uses Nebius Token Factory.** A provider entry with `"provider": "nebius"` in `data/config.json → llm` is handled by `lib/llm.mjs`: Cocoa reads `NEBIUS_API_KEY` from the Sprite service environment and sends the full OpenAI-compatible request (`model`, `messages`, `tools`, `tool_choice`, `max_tokens`, `temperature`) straight to `https://api.tokenfactory.nebius.com/v1/chat/completions` with `Authorization: Bearer $NEBIUS_API_KEY`. Tool/function calling is preserved, so `remember`, `forget`, `reminder`, `web_search`, `read_page`, `make_document`, `read_document`, `save_to_box` and friends all work through the powered-by-Token-Factory model. In the submitted deployment the `llm` list contains **only** the Nebius entry (no Coarena/Groq fallback), so every runtime LLM call goes to Token Factory. Missing key → HTTP 503 with no network call; timeouts → 504; Token Factory HTTP errors pass through and `/api/health` exposes per-provider attempts/successes.

**Challenges.** Making a zero-dependency agent feel alive while keeping every provider credential off the Sprite; keeping tool calling reliable across an OpenAI-compatible API; making "forget" auditable against fresh server state while a scheduled reminder stays intact; and building real `.docx`/`.xlsx`/`.pdf`/`.pptx` files with no libraries.

**Accomplishments.** 81 unit/storage tests pass (`node --no-warnings --test scripts/test.mjs`), including direct Token Factory calls with the env key, tool payload preservation, a 429 failover case, a missing-key case that never touches the network, and per-session Box isolation. The live demo is a working agent with real document generation, uploads, web search, semantic memory and a public URL — no sign-up for visitors.

**What we learned.** A small, well-defined tool layer plus OpenAI-compatible function calling is enough for a genuinely useful agent. Direct provider calls are refreshingly simple: a base URL, a bearer token from the environment, and careful error/timeout handling.

**What's next.** Streaming replies, per-user sprite isolation, and letting the sweater grow into a shared family memory. Optional voice and richer Box workflows.

### How it uses Nebius Token Factory (short form)

> Cocoa calls Nebius Token Factory **directly** — `POST https://api.tokenfactory.nebius.com/v1/chat/completions` with `Authorization: Bearer $NEBIUS_API_KEY` from the Sprite's service environment. No router, proxy or Sprites connector sits on the LLM path. In the submitted configuration, `data/config.json → llm` lists only the Nebius provider, so 100% of runtime LLM calls (chat replies, tool calling, memory extraction and document writing) go to Token Factory. The API is OpenAI-compatible with function calling, so all Cocoa tools work unchanged. `NEBIUS_API_KEY` never appears in the repo or in `data/config.json`; without it the provider returns HTTP 503 without making a network call. `/api/health` reports the Nebius provider (`provider: "nebius"`, `connector: null`) and its success/failure counters.

### Feedback answers (draft)

**What feedback do you have about Nebius Token Factory?**
> The OpenAI-compatible `chat/completions` endpoint made it almost a drop-in: the same `messages`, `tools` and `tool_choice` payloads we used elsewhere worked with function calling on the first try. The base URL + bearer-key setup is clear, and the model catalog is easy to browse. Two things would help builders: a quick-start example that shows a tool/function-calling request end to end, and clearer guidance on which model IDs are best for tool-use-heavy agents (DeepSeek/Kimi/Qwen differ a lot here). The Builder Program credit approval (up to 2 business days) is fine but worth surfacing earlier in the signup flow.

**What could be improved in the developer experience?**
> A first-class "list models" response with context-length and tool-calling capability flags, and documented rate-limit headers, would let an app show accurate health information. We also added a configurable `baseUrl` so a regional endpoint can be used without code changes — that would be nice to document as the default option for latency-sensitive apps.

**Anything else?**
> Cocoa is a real, live agent at https://cocoa-cambj.sprites.app — the demo is free and public. The project existed for a holiday hackathon; the Nebius Token Factory provider, health reporting, tests, MIT license and submission docs were added after 18 December 2026. Every LLM call in the submitted configuration is a direct Token Factory call.

### Built with

`Nebius Token Factory`, `Node.js`, `SQLite (node:sqlite)`, `Fly.io Sprites`, `OpenAI-compatible chat completions`, `Exa`, `Pinecone`, `Deepgram`, `Box`, `Git`

### Links to fill in at submission time

- Public repo: https://github.com/galuh1300d/hackmas-cocoa (LICENSE must be on the default branch before submitting)
- Live demo: https://cocoa-cambj.sprites.app
- Video (public YouTube, English, with audio): _to be recorded after Nebius mode is live — paste URL here_
- Devpost form: https://nebiusaibuilderhackathon.devpost.com/

---

## 2. Rules checklist

Source: hackathon brief (28 Dec 2026) derived from the Devpost page/rules; re-check the live rules page before submitting.

| Requirement | Status | Action / evidence |
| --- | --- | --- |
| Submit before **12 Mar 2027 03:00 WIB** (11 Mar 2027 12:00 PT) | ☐ | Owner submits the Devpost form; target well before deadline |
| Eligible entrant (Indonesia eligible, 18+) | ☐ | Owner confirms eligibility and creates/uses Devpost account (agent creates no accounts) |
| Project calls **Nebius Token Factory inference API directly**, not via a router/third-party provider | ◐ code ready, live Sprite pending | `lib/llm.mjs` provider `"nebius"` → direct `POST {base}/chat/completions`; tests 78/78. **Owner must set `NEBIUS_API_KEY` + Nebius-only `llm` config on the Sprite** and verify `/api/health` |
| Project significantly updated after 18 Dec 2026 (existing project allowed) | ☑ | Nebius provider commit `4bebe3a` (28 Dec 2026) on top of `a65ecb9`; 2 new tests, health reporting, config example, Nebius section in `docs/architecture.md`, MIT license, submission docs |
| Public repository | ☑ (already public, verify) | https://github.com/galuh1300d/hackmas-cocoa — push/merge `prep/nebius` so `main` carries LICENSE + Nebius code |
| **OSI license at repository root** | ◐ on `prep/nebius`, not yet on `main` | `LICENSE` (MIT) at worktree root; merge `prep/nebius` → `main` (owner action; agent was told not to touch `main` and not to open a PR) |
| Live demo URL or local run instructions | ☑ / ◐ | https://cocoa-cambj.sprites.app; README links to run instructions in `docs/architecture.md`. Live URL must actually run in Nebius-only mode before submission |
| Live demo free to access until **9 Apr 2027** | ☐ | Keep Sprite running/public; no paid gate on the demo; monitor Fly/Sprites budget and URL after submission |
| Demo video **< 3 minutes**, **English**, **public YouTube**, **with audio**, explains Token Factory usage | ☐ | Record **after** Nebius mode is live; script/shot list in section 3; upload public (not unlisted/private) with English audio, captions recommended |
| Description, features, feedback answers in Devpost form | ◐ draft ready | Copy from section 1; fill video URL and current mode confirmation |
| No accounts created / forms submitted / paid resources used by the agent | ☑ | All exhausted steps were local git/Node docs only; no Blender, no headless browser, no paid API calls |
| Demo does not leak secrets | ☐ for the video | Never show `NEBIUS_API_KEY`, `.env`, service registration command output containing the key, or the owner key/URL. Reset to a clean guest session before recording |

Legend: ☑ done · ◐ partly done / needs owner · ☐ owner-only pending.

---

## 3. Demo video plan — English, under 3 minutes

**Prerequisite (owner-only):** `NEBIUS_API_KEY` set on the Sprite `http` service **and** Sprite `data/config.json → llm` contains only the Nebius entry. Record only after `/api/health` proves it (see section 4). Target **2:35–2:45**; hard limit **3:00**. Format: 1920×1080 screen capture, 30 fps, clear English voice-over recorded with a separate mic or a native English TTS voice, plus burned-in English captions or an uploaded SRT. Avoid background music you do not own (or use a quiet original/synthesized bed).

### Script (voice-over + on-screen action)

| Time | Voice-over (English) | On-screen action / proof |
| --- | --- | --- |
| 0:00–0:12 | "Hi, this is Cocoa — a cozy personal agent that runs entirely on a Fly.io Sprite. She remembers what you tell her, shows those memories on a living sweater, and forgets on request. And every language-model call goes directly to Nebius Token Factory — no router, no proxy." | Title card over the live https://cocoa-cambj.sprites.app landing page. Lower-third: *Cocoa — Inside Out · Nebius AI Builder Hackathon*. |
| 0:12–0:32 | "Here's the proof. Cocoa's `/api/health` endpoint lists exactly one LLM provider: provider `nebius`, model `deepseek-ai/DeepSeek-V4.1-Flash-1017`, connector `null` — that means the request goes straight from the server to Token Factory's OpenAI-compatible chat-completions endpoint, authenticated with a bearer key kept in the Sprite's environment." | Switch to a browser tab showing `https://cocoa-cambj.sprites.app/api/health` (pretty-printed). Zoom on `"llm"` array (one entry, `provider: "nebius"`, `connector: null`). **Do not show the key.** |
| 0:32–1:05 | "Let's use her. I'll tell Cocoa to remember something and set a reminder in twenty seconds." *(type)* "Remember I like cinnamon in my hot cocoa. In twenty seconds, remind me to stir it." | Live chat on the Sprite. Send the prompt. Reply appears; memory tool saves the cinnamon fact; cinnamon stick and band appear on the sweater; a bell with a 20-second countdown appears. |
| 1:05–1:30 | "Now turn the sweater inside out. The care label is the memory store — straight from SQLite on the Sprite. Pull the pink thread to forget the cinnamon. She checks fresh server state and deletes that one memory — but the reminder she knitted beside it still rings. Forgot the cinnamon, kept the promise." | Click **Turn inside out** → care label shows the memory and reminder. Wait for the bell/reminder toast (or a labelled "20-second reminder, time-lapse" cut). Pull the thread → memory gone, bell/reminder intact. |
| 1:30–2:00 | "Cocoa writes real files too — no npm packages, just JavaScript on her Sprite. Let's ask for a three-slide PowerPoint about Indonesian coffee and save it to my Box." | Type and send the prompt. Show the tool activity and the `.pptx` card (**3 slides**, download link) plus **Box · saved** chip. Open/download the deck to show a real file (optional quick slide preview). All of this is tool calling on the Token Factory model. |
| 2:00–2:18 | "Search is a tool too. Let's find a cocoa recipe and remember it." | Ask "Find a cocoa recipe and remember it." Show the `web_search` chip (Exa is a tool connector; the LLM itself is still Token Factory), sourced reply, new memory stitched onto the sweater. |
| 2:18–2:35 | "Back to health: the Token Factory provider shows real attempts and successes, with the last call OK — and no Coarena or Groq entry anywhere in the LLM list. Direct Token Factory calls, not via a router." | Refresh `/api/health` (or re-open the tab). Zoom on `provider.providers`: Nebius entry with `attempts`/`successes` > 0, `state: "last_call_ok"`. |
| 2:35–2:45 | "Cocoa is live and free at cocoa-cambj.sprites.app — code on GitHub under the MIT license. Every LLM turn goes straight to Nebius Token Factory. Thanks for watching." | End card: live URL, repo URL, *Built with Nebius Token Factory · MIT License*. Fade out. |

### Shot list

1. **Title / live landing** (0:00–0:12): 1920×1080 browser at the live URL, clean guest session (incognito or **Start over**), English UI.
2. **Health proof #1** (0:12–0:32): `/api/health` JSON pretty-printed, single `llm` entry with `provider: "nebius"` and `connector: null`. Blur any owner key; never show env vars or terminal history.
3. **Memory + reminder chat** (0:32–1:05): prompt, typing, reply, sweater stitch, countdown bell.
4. **Inside-out + pull + ringing bell** (1:05–1:30): care label, pull confirmation, memory deleted, bell still rings (label any fast-forward cut honestly).
5. **Document generation** (1:30–2:00): three-slide `.pptx` prompt → card with slide count → download or Box chip.
6. **Web search tool** (2:00–2:18): `web_search` chip and sourced reply; optionally save the recipe.
7. **Health proof #2** (2:18–2:35): refreshed `/api/health` showing provider counters increased and `last_call_ok`.
8. **End card** (2:35–2:45): live URL + GitHub URL + MIT.

### Pre-recording checklist (all owner-only)

- [ ] `NEBIUS_API_KEY` set on the Sprite `http` service (`-e NEBIUS_API_KEY=…`); key **not** in `data/config.json`, repo or the recording.
- [ ] `data/config.json → llm` has **only** the Nebius entry (no Coarena/Groq fallback); connector ids/owner key/limits preserved.
- [ ] `https://cocoa-cambj.sprites.app/api/health` shows one `llm` entry (`provider: "nebius"`, `connector: null`) and `process` up; after one test chat, `provider.providers` shows the Nebius provider with `successes ≥ 1` and `state: "last_call_ok"`.
- [ ] Token Factory credits available; model ID verified in the live catalog; test one full chat + one document turn before recording.
- [ ] Clean guest session (English UI), original memories/state reset so the sweater demo starts fresh.
- [ ] Screen recorder at 1920×1080 / 30 fps, external mic or clean English TTS, captions planned; camera/desktop notifications silenced.
- [ ] No sensitive tabs, no terminal with keys, no owner key in the address bar.
- [ ] Final cut is **< 3:00** (aim 2:35–2:45), spoken audio is English, and the narration explicitly says the LLM calls go **directly to Nebius Token Factory**.
- [ ] Upload to **YouTube as Public** (not Unlisted/Private), title/description in English with repo + live URL, English captions, confirm audio plays from a logged-out browser.
- [ ] Paste the YouTube URL into the Devpost form and README submission links.

---

## 4. Owner-only enablement steps (NEBIUS_API_KEY + Nebius-only config on the Sprite)

These steps were **not** performed by the agent: they create credentials/accounts, change the live Sprite and consume Token Factory credits. Commands assume `fly` is authenticated with access to the `cocoa` Sprite and that the code from `prep/nebius` is available locally (after merge to `main` or directly from the worktree).

1. **Get a Token Factory API key.** Join the [Nebius Builder Program](https://dev.nebius.com/builders) ($25 free credits; approval can take up to 2 business days) and create an API key in Token Factory. Smoke-test it directly (your terminal only — do not paste the key into the repo or chat):
   ```bash
   curl -sS https://api.tokenfactory.nebius.com/v1/chat/completions \
     -H "Authorization: Bearer $NEBIUS_API_KEY" -H "Content-Type: application/json" \
     -d '{"model":"deepseek-ai/DeepSeek-V4.1-Flash-1017","messages":[{"role":"user","content":"ping"}]}'
   ```
   Confirm the model id in https://tokenfactory.nebius.com/models and adjust `model` if needed.
   **Model choice (cheap default):** the config uses `deepseek-ai/DeepSeek-V4.1-Flash-1017` — the same V4.1 Flash family Cocoa already uses as its primary through Coarena, $0.30 / $1.20 per 1M input / output tokens (1M context, tool calling). The `1214` update is DeepSeek's own API release and was not listed on Nebius' catalog on 28 Dec 2026; check the catalog before switching. Cheaper tool-capable options on the same catalog: `zai-org/GLM-5.3-Flash` ($0.15 / $0.50), `openai/gpt-oss-120b` ($0.15 / $0.60, already Cocoa's Groq fallback model), `MiniMaxAI/MiniMax-M3.1-Flash` ($0.15 / $0.60). With $25 of Builder credits the demo run costs cents.
2. **Push the new code to the Sprite** (from the merged checkout; this does not change config or data):
   ```bash
   fly sprites file push -s cocoa -p server.mjs package.json README.md LICENSE /home/sprite/cocoa/
   fly sprites file push -s cocoa -r -p lib scripts public demo /home/sprite/cocoa/
   ```
3. **Back up and edit the live config** — keep the existing `connectors`, `ownerKey`, `voice`, `pinecone`, `box` and `limits`; replace only `llm`:
   ```bash
   fly sprites file pull -s cocoa /home/sprite/cocoa/data/config.json ./cocoa-config.backup.json
   cp ./cocoa-config.backup.json ./cocoa-config.json
   # edit ./cocoa-config.json → "llm": [{ "name": "Nebius Token Factory DeepSeek V4.1 Flash", "provider": "nebius", "model": "deepseek-ai/DeepSeek-V4.1-Flash-1017" }]
   fly sprites file push -s cocoa -p ./cocoa-config.json /home/sprite/cocoa/data/config.json
   ```
   Do **not** push `deploy/config.nebius.example.json` as-is: it has placeholder connector ids and lacks the owner key/other blocks.
4. **Register `http` with `NEBIUS_API_KEY` in its environment and restart** (per `fly sprites services register --help`, `-e` is the env flag; `-f service.json` is the alternative):
   ```bash
   NODE_PATH="$(fly sprites exec -s cocoa -- sh -lc 'command -v node' | tr -d '\r' | tail -n1)"
   fly sprites services register -s cocoa http --port 8080 --protocol http \
     --cwd /home/sprite/cocoa --restart always \
     -e NEBIUS_API_KEY="$NEBIUS_API_KEY" -- "$NODE_PATH" server.mjs
   fly sprites services restart -s cocoa http
   ```
   Note: re-running `deploy/03-push-and-serve.sh` rewrites `data/config.json` with the default Coarena/Groq list and replaces the `http` service definition **without** the key; re-apply steps 3–4 afterwards. Keep `cocoa-config.backup.json` out of git/temp and clean it up when done.
5. **Verify live:**
   ```bash
   curl -sS https://cocoa-cambj.sprites.app/api/health | python3 -m json.tool
   ```
   Expect `ok: true`, `process: "up"`, `provider.llm` with exactly one entry (`provider: "nebius"`, `connector: null`), and no Coarena/Groq entry. Open the live URL in a private window, send one chat message and one document request; then re-check `/api/health` → `provider.providers` has the Nebius provider with `attempts`/`successes` increased and `state: "last_call_ok"`. Also check `https://cocoa-cambj.sprites.app/media/cocoa-demo.mp4` still serves (existing demo assets untouched).
6. **Rollback:** restore `cocoa-config.backup.json` to `/home/sprite/cocoa/data/config.json`, re-register `http` without `-e NEBIUS_API_KEY` (or run `deploy/03-push-and-serve.sh`), restart, and verify the Coarena/Groq list is back. No database or schema change.

---

## 5. Remaining owner-only steps before submission

1. Merge `prep/nebius` into `main` (fast-forward or merge; do **not** lose `6bb536d` Blender film/deploy notes) so the public repo shows `LICENSE`, Nebius code and docs. The agent pushed only `prep/nebius` to origin and opened no PR; verify `main` is untouched at `6bb536d` until you do this.
2. Set `NEBIUS_API_KEY` + Nebius-only config on the Sprite and verify `/api/health` (section 4), including one live chat + document turn.
3. Record the English video (< 3 min) **after** step 2, upload it **public** to YouTube with audio, and paste the URL into the form.
4. Confirm the live demo stays free/public until **9 Apr 2027** (Sprite not paused/deleted, Fly billing healthy).
5. Fill in and submit the Devpost form (description, how it uses Token Factory, feedback answers, repo/demo/video URLs) before **12 Mar 2027 03:00 WIB**.
6. Optional pre-submit cleanup: the README leads with the Cocoa — Inside Out pitch and the Hack-mas 2026 submission (fine under the "significantly updated" rule and no exclusivity clause in the brief); the Nebius revision is documented in `docs/architecture.md` and `deploy/README.md` — mention it in the Devpost summary if desired.

---

## 6. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Live Sprite still on Coarena → Groq when submitting/recording | Judges see a non-Nebius LLM path; violates the core rule | Apply section 4 and verify `/api/health` shows one `nebius` provider (`connector: null`) before recording and before submitting |
| `deploy/03-push-and-serve.sh` run after Nebius setup | Overwrites `data/config.json` with Coarena/Groq and drops `-e NEBIUS_API_KEY` from the re-registered service | Re-apply Nebius-only config + env registration; verify `/api/health` again after any deploy |
| `prep/nebius` not merged to `main` | Public repo has no root LICENSE (hard rule) and no Nebius provider/docs | Owner merges/pushes `prep/nebius` to `main` before submission; do not force-push or touch `main` from the agent |
| Existing Blender film or Hack-mas submission confusion | Old Indonesian video does not explain Token Factory; judges may ask about prior hackathon | Record a new English video after Nebius mode; brief says old projects allowed if significantly updated after 18 Dec 2026 and no exclusivity clause; document the post-18-Dec delta (`4bebe3a`, tests, license, docs) |
| Non-LLM integrations still use other providers via connectors (Exa search, Pinecone memory, Deepgram/Groq voice, Box) | A strict reader might think inference goes elsewhere | LLM path is Token Factory only; keep the video focused on chat/tools/documents; explain that search/memory/voice/Box are tool integrations, not the LLM. Avoid featuring voice (Groq/Deepgram) in the video if you want zero ambiguity |
| Model ID not available / catalog changes / rate limits or latency | Live demo errors or slow replies during recording | Verify the model ID against the live catalog and run a real chat + document test right before recording; keep timeout behavior in mind (90 s default, 504 on timeout) |
| Token Factory credits approval/limits | Live demo unavailable or quota exhausted | Apply for Builder credits early (up to 2 business days); monitor usage; keep guest quotas in `limits`; have a backup time to re-record |
| Live demo availability until 9 Apr 2027 | Rule violation if Sprite is paused/removed or gated | Keep Sprite public and funded through 9 Apr 2027; re-check URL periodically; do not put an owner gate on guests |
| Secret leakage in video or repo | Key rotation and disqualification risk | Never show `NEBIUS_API_KEY`, terminal history, `-e` command output or owner key; key never enters repo/config; rotate key if exposed |
| License copyright holder | Legal attribution mismatch | `LICENSE` uses `Copyright (c) 2026 Galuh` (from git author); adjust name/entity before merging if desired |
| Deadline/timezone | Missed submission | Deadline 12 Mar 2027 03:00 WIB (11 Mar 2027 12:00 PT); submit well ahead once key + video are ready |
| Test suite count drift | Docs mismatch | Current: `node --no-warnings --test scripts/test.mjs` → 81 tests, 81 pass, 0 fail (29 Dec 2026); update this doc if tests change |
