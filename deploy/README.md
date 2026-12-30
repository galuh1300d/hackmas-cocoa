# Deploying Cocoa to Fly.io Sprites

These scripts are what was used to put Cocoa on her own Sprite for Hack-mas 2026.
Run them from the repo root after `fly auth login` (or `fly auth signup`), with
`flyctl` ≥ v0.5.42 on PATH.

> **Which checkout:** `deploy/.state/` is git-ignored and exists only in the
> working checkout this file lives in (`~/Documents/Projects/hackmas-cocoa-inside-out`,
> branch `candidate/inside-out`). Run `deploy/03-push-and-serve.sh` from that
> worktree so the existing connector ids and `ownerKey` are reused — **not** from
> the older `../hackmas-cocoa` checkout, which has no `deploy/.state/` and whose
> code is stale.

```bash
deploy/01-create-sprite.sh         # create sprite "cocoa", make URL public
deploy/02-create-connectors.sh     # create/reuse the six connectors for "cocoa" (Coarena, Groq, Exa, Deepgram, Pinecone, Box; idempotent)
deploy/03-push-and-serve.sh        # push files, write data/config.json, register + restart http service
deploy/04-automation.sh            # morning briefing 07:00 WIB + reminder heartbeat
```

Environment:

* `SPRITE` — sprite name (default `cocoa`).
* `COARENA_API_KEY`, `GROQ_API_KEY`, `EXA_API_KEY` — read from the environment,
  or from `../coarena-chat/.env.local` if present. They are sent only to the
  Sprites connector API and are never written into the Sprite.
* `COARENA_BASE_URL` / `COCOA_COARENA_BASE` — Coarena OpenAI-compatible base
  (default `https://coarena.ai/api/v1`); `COCOA_COARENA_MODEL` — model for the
  primary provider (default `deepseek-v4-1-flash-1017`).
* `ENV_FILE` — an alternative env file to load the keys from.
* `COCOA_OWNER_KEY` — optional. If unset, `03-push-and-serve.sh` generates a
  random owner key the first time and keeps it in `deploy/.state/config.json`
  on later runs. The owner key only guards the owner's private session (the
  07:00 briefing and the data imported from v1); guests never need it.

What ends up where:

| Where | What |
| --- | --- |
| Fly organization connectors | The API keys (encrypted), six connectors scoped to the `cocoa` Sprite with `allow_all: false`, `name_prefix: cocoa`: `cocoa-coarena` (custom API → Coarena, primary LLM; `/chat/completions`, `/models`), `cocoa-llm` (custom API → Groq, fallback LLM + English voice; `/chat/completions`, `/models`, `/audio/transcriptions`, `/audio/speech`), `cocoa-exa` (Exa; `/search`, `/contents`), `deepgram` (`/v1/listen`, `/v1/speak`, `/v2/speak`, `/v1/models`, `/v1/projects`), `pinecone` (`/*`) and `box` (`/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*`, `/upload/*`; `/2.0/search` is not allowed, so the gateway refuses whole-account search). `02-create-connectors.sh` creates/reuses Coarena, Groq and Exa and picks up Deepgram, Pinecone and Box once they are connected in the dashboard. |
| Sprite `/home/sprite/cocoa/data/config.json` | Connector **ids**, the ordered `llm` provider list (Coarena primary, Groq fallback), `ownerKey` and optional `limits` overrides. No provider API key ever lives here. |
| Sprite `/home/sprite/cocoa/data/cocoa.db` | SQLite database (Node's built-in `node:sqlite`): sessions, memories, reminders, inbox, sweater stitches, briefings, **documents** (generated Word/Excel/PDF files). Created on first start; new tables are added to an existing database without touching old rows. |
| Sprite `/home/sprite/cocoa/data/*.json` | v1 files (`memory.json`, `reminders.json`, `inbox.json`, `briefing.json`). Left untouched and imported once into the owner's session on first start of v2. |
| Sprite service `http` | `node server.mjs` on port 8080, restart always. |
| Sprite automations | `morning-briefing` (`0 7 * * *` Asia/Jakarta, exec + `sleep_if_woken`) and `reminder-heartbeat` (`*/5 * * * *`). |

`deploy/.state/` is git-ignored and holds the API responses, connector ids and
the generated config from the last run.

## Upgrading a live Sprite from v1 (JSON files) to v2 (SQLite)

1. Keep v1 running. Take a copy of the old files out of the Sprite:
   `fly sprites exec -s cocoa -- tar czf /tmp/cocoa-v1-data.tgz -C /home/sprite/cocoa data`
   then `fly sprites file pull` it (or `fly sprites exec ... cat`). Old data is
   never deleted by the upgrade — the JSON files stay where they are.
2. Run `deploy/03-push-and-serve.sh` from the working checkout that has `deploy/.state/`
   (see the note at the top — not `../hackmas-cocoa`; so the connector ids are reused). The script overwrites `server.mjs`,
   `lib/`, `scripts/`, `public/` and rewrites `data/config.json` (adding an
   owner key). The Sprite restarts the `http` service automatically.
3. On first start, v2 imports `memory.json`, `reminders.json` and
   `inbox.json` **once** into the owner session (`owner_sid` in the `meta`
   table) and records the outcome in `meta.legacy_import`. Already-fired
   reminders stay in the inbox; upcoming ones keep their original time.
4. Open `https://cocoa-cambj.sprites.app/?owner=<ownerKey>` once to set the
   owner cookie — that browser then sees the owner's sweater, memories and
   briefing. Everybody else is a guest with a fresh, empty sweater.
5. `04-automation.sh` does not need to be re-run: both automation commands
   (`scripts/briefing.mjs`, `lib/tick.mjs`) keep the same paths, and the
   briefing script now writes into SQLite for the owner session.

### Rollback

Code rollback is a plain redeploy of `b149c1c` (v1): the v1 JSON files were
never modified, so v1 picks up the pre-upgrade memories and reminders. Anything
created while v2 was live lives only in `cocoa.db` (kept on disk) — copy it out
before rolling back if it matters. To re-import later, delete the
`legacy_import` row from `meta` after restoring the JSON files.

## Releasing the Inside Out revision (27 Dec 2026)

Same Sprite, same URL, same connectors and automations — step 3 only.

1. **Git:** fast-forward `main` to the revision commit and push `main` to the public repo (`galuh1300d/hackmas-cocoa`). The README, `demo/cocoa-demo.mp4` (44.3 s) and screenshots are part of that commit.
2. **Push to the Sprite:** run `deploy/03-push-and-serve.sh` from the working checkout that holds `deploy/.state/` (see the note at the top — not `../hackmas-cocoa`; connector ids and the existing `ownerKey`). It overwrites `server.mjs`, `lib/`, `scripts/`, `public/`, `demo/`, `README.md` and re-pushes the same `data/config.json`.
3. **Restart and wait for the service:** `fly sprites services register` replaces the definition but does **not** restart an already-running process — the script now runs `fly sprites services restart -s cocoa http` right after registering. Then `fly sprites services logs -s cocoa http --no-tail` should show `[db] imported v1 data into the owner session: …` (once) and `Cocoa is awake on :8080 (started …)` with a fresh timestamp. Check `curl -sS https://cocoa-cambj.sprites.app/api/health` shows `ok: true`, `process: "up"`, and both connectors `connected: true`. If `startedAt` is still the old time, the old process is still serving — run the restart again.
4. **Live API check (owner + guests):** set `COCOA_OWNER_KEY` to the `ownerKey` in `deploy/.state/config.json`, then `COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app`. On a live run the mock-gateway payload inspections are skipped (there is no `MOCK_ADMIN_URL` on the Sprite), so expect **96 passed, 0 failed, 7 skipped** with the owner key. Locally, against the scripted gateway with `MOCK_ADMIN_URL`, the same script gives 110 passed, 0 failed. The live run is what first exercises the real Groq tool-calling path with the Inside Out prompts and the live Exa connector. The script creates a few guest sessions and resets them in `finally`; the owner login only reads the briefing state.
5. **Owner view:** open `https://cocoa-cambj.sprites.app/?owner=<ownerKey>` once — the owner's sweater carries the imported memories/reminders and today's 07:00 WIB briefing. Guests get an empty sweater and the synthetic sample briefing.

**Rollback:** redeploy `b149c1c` (v1) with step 3 — the v1 JSON files on the Sprite were never modified, so v1 finds its old data. `cocoa.db` stays on disk for a later re-upgrade.

## Releasing the documents + Coarena revision (27 Dec 2026)

Same Sprite, same URL, same `http` service and automations. Two scripts:

1. **Git:** fast-forward `main` to the revision commit and push `main` (`galuh1300d/hackmas-cocoa`). Code, README and `lib/docs.mjs` are part of that commit.
2. **Add the Coarena connector:** from the working checkout that holds `deploy/.state/` (see the note at the top — not `../hackmas-cocoa`), with `COARENA_API_KEY` exported or available in `../coarena-chat/.env.local`:
   `deploy/02-create-connectors.sh`. It reads the existing connections, **reuses** `cocoa-llm` and the Exa connector, creates only `cocoa-coarena` (custom API, `base_api_url: https://coarena.ai/api/v1`, `Authorization: Bearer <key>` added by the gateway, access policy `name_prefix: cocoa`, endpoints `/chat/completions` + `/models`), stores the three ids in `deploy/.state/connectors.json`, and runs the free `custom_api/test` (`GET /models`) for both custom connectors. No key is printed or written into the Sprite.
3. **Push and restart:** `deploy/03-push-and-serve.sh`. It pushes `server.mjs`, `lib/` (including `docs.mjs`), `scripts/`, `public/`, `demo/`, writes `data/config.json` with `connectors.coarena` plus the ordered `llm` list (`Coarena deepseek-v4-1-flash-1017` first, `Groq gpt-oss-120b` second, keeping the existing `ownerKey` and any `limits` override from `deploy/.state/config.json`), registers the `http` service and restarts it. On start the server adds the `documents` table to the existing `cocoa.db`; memories, reminders, inbox and the owner session are untouched.
4. **Health check:** `curl -sS https://cocoa-cambj.sprites.app/api/health` — `ok: true`, `process: "up"`, **three** connectors `state: "connected"` (`coarena`, `llm`, `exa`), and `llm` listing Coarena first, Groq second.
5. **Live API check:** `COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app`. On the live Sprite the mock-gateway payload inspections are skipped, so the expected line is `N passed, 0 failed, 9 skipped` (7 payload checks + 2 document payload checks); section 14 exercises real document creation through Coarena and downloads/deletes the files. The provider summary in `/api/health` should show attempts only on the Coarena provider (no Groq failures) when Coarena answers every turn.
   - **Result on the 27 Dec 2026 release (`a5addc9`):** `136 passed, 0 failed, 9 skipped`; `/api/health` showed three connectors `connected` and Coarena `26 attempts / 26 successes / 0 failures`, Groq `0 attempts`. The first live run had two test-side flakes, fixed in `scripts/e2e.mjs` (see root `README.md` → section 5): the simultaneous-turn check now warms the client connection pool first, and the malformed-percent-encoding check accepts the edge proxy's plain-text `502 Bad Gateway` (the Sprite proxy rejects the invalid URL before Cocoa's `404` route; local still gets `404`).
6. **Doc screenshot/QA:** the real browser check (`shot-docs.mjs` in the working notes) was run locally against the mock gateway; the live E2E run is the production proof.

**Rollback:** redeploy the Inside Out commit `c85ee9d` with step 3 using a `deploy/.state/connectors.json` that still has `llm` + `exa` (the old `03` script expects only those two keys), or simply edit the Sprite's `data/config.json` so that `llm` lists only `Groq gpt-oss-120b` and restart `http`. The `documents` table is ignored by older code and harmless; files stay on disk. The `cocoa-coarena` connector can be left in place or deleted from the Fly dashboard without affecting Groq/Exa.

## Releasing the uploads revision (27 Dec 2026)

Same Sprite, same URL, same three connectors, same `http` service and automations — **step 3 only** (no connector script needed).

1. **Git:** fast-forward `main` to the release commit and push `main` (`galuh1300d/hackmas-cocoa`). Code (including the new `lib/extract.mjs`), README, refreshed `demo/` video + screenshots and the test-only fix `9c3ce6d` are part of it.
2. **Push and restart:** `deploy/03-push-and-serve.sh` from the working checkout that holds `deploy/.state/` (see the note at the top — not `../hackmas-cocoa`). It pushes `server.mjs`, `lib/` (including `extract.mjs`), `scripts/`, `public/`, `demo/`, `README.md`, and re-pushes the same `data/config.json` (Coarena first, Groq second, same connector ids and owner key) — the SQLite database is not touched, so existing memories, reminders, documents and sessions stay.
   - **Result on the 27 Dec 2026 release (`850bf98`):** deploy exit 0, service ready; `/api/health` `process: "up"`, `startedAt: 2026-12-27T10:31:49.817Z`, three connectors `connected`.
3. **Health check:** `curl -sS https://cocoa-cambj.sprites.app/api/health` — unchanged shape: `ok: true`, `process: "up"`, three connectors `connected`, `llm` Coarena first and Groq second.
4. **Live API check:** `COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app`. On the live Sprite the local-only payload inspections are skipped, so the expected line is `N passed, 0 failed, 12 skipped` (7 Inside Out payload checks + 2 document + 3 upload payload checks). Section 15 uploads real Word, Excel, PDF, Markdown and CSV files, downloads them back byte-identically, attaches one to a chat turn (the real model calls `read_document`, then `make_document`), checks cross-guest isolation and reset, then discards the files.
   - **Result on the 27 Dec 2026 release (`850bf98` + test fix `9c3ce6d`):** `209 passed, 0 failed, 12 skipped`; `/api/health` after the run and a live upload smoke showed Coarena `34 attempts / 34 successes / 0 failures`, Groq `0 attempts`. The first live E2E run was `208 passed, 1 failed, 12 skipped`: the `read_document` reply check required the mock's verbatim sentence, but live Coarena paraphrased its answer while the tool call itself was correct — the test now accepts either (test-only commit `9c3ce6d`).
   - **Live smoke:** upload `Notulen Rapat.docx` → `201` (3 477 B, 116 chars), one chat turn → `200` (13.8 s) with `read_document` + `make_document` (`ringkasan-notulen-rapat-kopi.pdf`, 1 717 B, `%PDF-`), both downloads `200` with attachment headers, `reset` → `200`.
5. **Doc screenshot/QA:** refreshed screenshots (`demo/screenshot.jpg`, `knitted.jpg`, `reminder-fired.jpg`, `documents.jpg`, `uploads.jpg`, `mobile.jpg`) and the new 55.8 s video (`demo/cocoa-demo.mp4`, one take, docs + uploads) were captured locally against the mock gateway; the live E2E run is the production proof.

**Rollback:** redeploy `7b2803d` (documents + Coarena, no uploads) with step 2 — the `documents` table and its `text`/`source` columns are additive and ignored by older code, so existing uploads simply stop being listed; nothing on disk is deleted. The Sprite's `data/config.json` needs no change.

## Releasing the PowerPoint revision (27 Dec 2026)

Same Sprite, same URL, same three connectors, same `http` service and automations — **step 3 only** (no connector script needed, no database change: `documents` already stores any `kind` and `mime`).

1. **Git:** fast-forward `main` to the release commit and push `main` (`galuh1300d/hackmas-cocoa`).
2. **Push and restart:** `deploy/03-push-and-serve.sh` from the working checkout that holds `deploy/.state/` (see the note at the top — not `../hackmas-cocoa`). It pushes `server.mjs`, `lib/` (`docs.mjs`, `extract.mjs`, `tools.mjs`, `store.mjs`, `agent.mjs`, `i18n.mjs`), `scripts/`, `public/`, `demo/` and `README.md`, then restarts the `http` service. Existing rows in `cocoa.db` are untouched.
3. **Health check:** `curl -sS https://cocoa-cambj.sprites.app/api/health` — `ok: true`, `process: "up"`, three connectors `connected`, `llm` Coarena first and Groq second.
4. **Live API check:** `COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app` — section 14 now includes a fourth turn asking for a PowerPoint file, and section 15 uploads a real `.pptx`; on the live Sprite the local-only payload checks are skipped, so the expected line is `N passed, 0 failed, 12 skipped`.
5. **Live model smoke:** `node live-smoke-pptx.mjs` (outside the repo) asks the real Coarena model for a 4-slide Indonesian deck, downloads the `.pptx`, then uploads a real `.pptx` and asks for a Word summary, and resets the guest session.
   - **Result on the 27 Dec 2026 release (`2d5282b`):** deploy exit 0, service ready, `http` restarted `2026-12-27T11:38:06.744Z`, three connectors `connected`; live e2e `226 passed, 0 failed, 12 skipped`; live smoke — Indonesian ask → `200` in 8.0 s, `kopi-nusantara-pitch-deck.pptx` 11 548 B (4 slides), download `200` with the presentation MIME type, `PK` + `ppt/presentation.xml`; upload `.pptx` 11 022 B → `201` (351 chars) → chat `200` in 2.8 s → `ringkasan-kopi-nusantara-2027.docx`; `reset` `200`; provider summary Coarena 20 attempts / 20 successes / 0 failures.

**Rollback (PowerPoint only):** redeploy `46822b6` (uploads release, no `.pptx` builder or `.pptx` uploads) with step 2. Documents already made as `.pptx` stay downloadable (the download route serves any owned document by its stored MIME type); they simply are not listed under the older make tool. No data is deleted and `data/config.json` needs no change.

## Releasing the Blender demo film (28 Dec 2026)

No server code changed — only `demo/` (new `cocoa-demo.mp4` film, `cocoa-demo-preview.jpg`, `STORYBOARD.md`), `README.md` and the local-only `scripts/dev-mock-gateway.mjs` (it no longer doubles the full stop when it echoes a saved fact). Same Sprite, same URL, same connectors — **step 3 only**, `http` restarts with identical config and the database is untouched.

1. **Git:** push `candidate/inside-out` → `main` (`galuh1300d/hackmas-cocoa`).
2. **Push and restart:** `PATH="$HOME/.fly/bin:$PATH" ./deploy/03-push-and-serve.sh` — pushes `server.mjs`, `lib/`, `scripts/`, `public/`, `demo/`, `README.md`, then restarts `http`.
3. **Verify:** `curl -sS https://cocoa-cambj.sprites.app/api/health` (`ok: true`, three connectors `connected`, no `render` key), `curl -sI https://cocoa-cambj.sprites.app/media/cocoa-demo.mp4` (`200`, `content-length: 44578312`, `accept-ranges: bytes`; `Range: bytes=0-1` → `206`), and the footer link `/media/cocoa-demo.mp4` on `/`.

**Rollback:** redeploy `a65ecb9` with step 2 (restores the 55.8 s one-take `demo/cocoa-demo.mp4`). No data is touched.

## Releasing the live film (29 Dec 2026)

The primary demo is now [`demo/cocoa-inside-out.mp4`](../demo/cocoa-inside-out.mp4) — 39.2 s, 1280×720, 30 fps, H.264 High@4.0, yuv420p, silent, English captions, 3,141,414 bytes — recorded in one real-time take on the live Sprite (29 Dec 2026 11:34:57 WIB). The 44.2 s Blender film stays untouched in `demo/cocoa-demo.mp4` as a bonus and stays served at `/media/cocoa-demo.mp4`.

Code and docs in commit `aa69e10` (on `candidate/inside-out`): `public/index.html` + `public/app.js` point `#video-link` and the chat error fallback at `/media/cocoa-inside-out.mp4` with the label “Watch the 39.2 s live demo” / “Tonton demo live 39,2 dtk”; `server.mjs` adds `cocoa-inside-out.mp4` to the `/media/` allowlist; `scripts/e2e.mjs` adds three checks (HEAD, Range and footer link); `README.md`, `demo/STORYBOARD.md`, `docs/architecture.md` and `docs/testing.md` document it. **No config, data or database change** — same Sprite, same URL, same six connectors.

1. **Git:** commit `aa69e10`, push `candidate/inside-out` to `origin`.
2. **Push and restart:** `PATH="$HOME/.fly/bin:$PATH" ./deploy/03-push-and-serve.sh` from this checkout — exit 0; pushed `server.mjs`, `public/`, `scripts/`, `demo/` (including the new 3.0 MB film and poster) and `README.md`; re-registered and restarted `http`; service ready. (`docs/` is not pushed to the Sprite.)
3. **Verify:** `GET /api/health` → `ok: true`, `process: "up"`, `startedAt: 2026-12-29T05:24:49.661Z`, `gateway: "ok"`, six connectors `connected` (`coarena`, `llm`, `exa`, `deepgram`, `pinecone`, `box`). `HEAD https://cocoa-cambj.sprites.app/media/cocoa-inside-out.mp4` → `200`, `video/mp4`, `content-length: 3141414`, `accept-ranges: bytes`; `Range: bytes=0-15` → `206`, `content-range: bytes 0-15/3141414`, first bytes `ftypisom`. Bonus: `HEAD /media/cocoa-demo.mp4` → `200` (44,578,312 B), `HEAD /media/cocoa-voice-take.mp4` → `200` (3,547,262 B). Headless Chromium on live `/`: EN footer link “Watch the 39.2 s live demo” / ID “Tonton demo live 39,2 dtk”, href `/media/cocoa-inside-out.mp4`, opens the MP4 in a new tab, voice-take link present, 0 console/page errors.
4. **Live e2e (29 Dec 2026, with explicit permission):** `scripts/e2e.mjs` against production → **249 passed, 0 failed, 14 skipped**, exit 0, 10 guest sessions reset in cleanup. All 14 skips need `MOCK_ADMIN_URL` at a script-mode gateway (model payloads, Exa query content, Deepgram/Pinecone, Box). Local run on the same code: **313 passed, 0 failed, 0 skipped**; unit **81 / 81**. Log: `/tmp/cocoa-stage6-e2e-live.log`.

**Follow-up fix `95acb93` (pull vs. poll race, client only):** the first live guest desktop run showed *“Couldn’t verify the change. Check again before retrying.”* after a successful pull. `public/app.js`’s `refreshState()` now returns the newest in-flight `/api/state` response when the 2 s poll overtakes the pull’s own refresh, so `pull()` verifies against current state. Local: unit **81 / 81**, e2e **313 passed, 0 failed, 0 skipped**. Pushed `candidate/inside-out`, ran `deploy/03-push-and-serve.sh` again → exit 0, service ready; `/api/health` `startedAt: 2026-12-29T07:50:24.472Z`, `ok`/`up`, gateway ok, six connectors connected. Live guest runs on that build: desktop 1280×900 EN and mobile 390×844 ID each completed Knit → turn inside out → pull → delivered reminder on the real Sprite heartbeat → back to chat, **0 console errors** (details in [docs/testing.md](../docs/testing.md)). No config, data or schema change.

**Rollback:** redeploy the previous revision (`5453a23`) with step 2 — the footer and fallback link go back to `/media/cocoa-demo.mp4`; both films remain on disk, no data is touched. Reverting only `95acb93` would bring back the pull/poll race; the server and data are unchanged by both directions.

## Releasing the combined Blender + live film (30 Dec 2026)

The primary demo [`demo/cocoa-inside-out.mp4`](../demo/cocoa-inside-out.mp4) is now a **45.0 s combined film**: a new original **Blender 4.5.18 LTS EEVEE** intro (4.0 s, 120 frames) and outro (5.0 s, 150 frames, a 3D monitor playing the real recorded live frames with a fading title card) around the unchanged **36.0 s real-time live recording** from 29 Dec 2026. 1280×720, 30 fps, H.264 High@4.0, yuv420p (BT.709), silent, English captions, **4,975,302 bytes**, faststart, SHA-256 `61f92d9bbc6b696e4b14e6ae0f4f108e6b1f42548e730e4f106b6ed4c30cae43`. The poster [`demo/cocoa-inside-out-preview.jpg`](../demo/cocoa-inside-out-preview.jpg) is now the outro title frame at 43.2 s (1280×720, 144,216 bytes). The original 44.2 s Blender film and 83.8 s voice take stay unchanged as bonuses. Measured timeline and caption text: [demo/STORYBOARD.md](../demo/STORYBOARD.md).

Code and docs in commit `fdc87c3` (on `candidate/inside-out`): `public/index.html` and `public/app.js` labels now read “Watch the 45.0 s film — Blender + live demo” / “Tonton film 45 dtk — Blender + demo live” in the footer and the chat error fallback; `#video-link` and the fallback href still point at `/media/cocoa-inside-out.mp4`. `public/style.css` lets `.footer-links` wrap so the longer label still fits a 390 px viewport. `scripts/e2e.mjs` comment/check name updated (same HEAD/Range/under-10 MB/footer assertions; the filename and server allowlist did **not** change, and `server.mjs` is untouched). README, storyboard, architecture and testing docs updated. **No config, data, routes or database change.**

1. **Git:** commit `fdc87c3`, push `candidate/inside-out`, fast-forward `main` to the same commit.
2. **Push and restart:** `PATH="$HOME/.fly/bin:$PATH" ./deploy/03-push-and-serve.sh` → exit 0; the new film, poster, UI and bundled README pushed; `http` restarted; service ready.
3. **Verified:** `GET /api/health` → `ok: true`, `process: "up"`, `startedAt: 2026-12-30T07:43:03.865Z`, `gateway: "ok"`, all six connectors `connected`; `provider.state: "no_calls_yet"` right after restart. `HEAD /media/cocoa-inside-out.mp4` → `200`, `video/mp4`, `content-length: 4975302`, `accept-ranges: bytes`, `cache-control: public, max-age=300`, empty body; `Range: bytes=0-15` → `206`, `content-range: bytes 0-15/4975302`, `ftyp`; full `GET` SHA-256 matches the local film exactly. Bonuses still `200` at their old sizes (`cocoa-demo.mp4` 44,578,312 B; `cocoa-voice-take.mp4` 3,547,262 B).
4. **Browser check (headless Brave, live):** desktop 1280×900 and mobile 390×844, EN → ID: `#video-link` → `/media/cocoa-inside-out.mp4` with the new labels, `#voice-take-link` still present, no horizontal overflow at 390 px, **0 console/page errors**. Output: `/tmp/cocoa-combined/live-verify.out`. Unit 81 / 81 and local e2e 313 passed, 0 failed, 0 skipped (scripted mock gateway). The full live API e2e was not re-run: backend routes and storage did not change.

**Rollback:** redeploy the previous revision (`47daacf`) with step 2 — this restores the 39.2 s live-only primary film, its poster and the old labels. No config, data or schema change in either direction.

## Nebius Token Factory mode (hackathon, 28 Dec 2026)

No default behaviour changes: unless the Sprite's `data/config.json → llm` contains an entry with `"provider": "nebius"`, Cocoa keeps using Coarena → Groq through the Sprites gateway. To run the live Sprite in Nebius-only mode for the Nebius AI Builder Hackathon:

1. **Push the code** from a checkout containing the Nebius provider (`server.mjs`, `lib/`, `scripts/`, `public/`, `README.md`, `demo/` — after `prep/nebius` is merged to `main`). Do **not** push `deploy/config.nebius.example.json` over the live `data/config.json`: it is only a shape example with placeholder connector ids. Keep the existing `connectors`, `ownerKey`, `voice`, `pinecone`, `box` and `limits` blocks and replace only the `llm` array with the single Nebius entry (see [README → Nebius Token Factory mode](../docs/architecture.md#nebius-token-factory-mode-direct-inference)).
2. **Register `http` with the key in its environment** (`-e NEBIUS_API_KEY=…`, never in `data/config.json` or git) and restart it. Re-running `deploy/03-push-and-serve.sh` rewrites the default two-provider `llm` list and replaces the `http` service definition **without** the key, so re-apply config + service registration after any run of that script.
3. **Verify:** `curl -sS https://cocoa-cambj.sprites.app/api/health` → `provider.llm` has exactly one entry (`provider: "nebius"`, `connector: null`); after one chat turn, `provider.providers` lists the Nebius provider with `attempts`/`successes` increasing and `state: "last_call_ok"`.

**Rollback:** restore the backed-up config and re-register `http` without `-e NEBIUS_API_KEY` (or simply re-run `deploy/03-push-and-serve.sh`), then restart `http`. No data or schema change.

## Checking it worked

```bash
fly sprites info -s cocoa
fly sprites services status -s cocoa http
fly sprites services logs -s cocoa http --no-tail
fly sprites connectors find custom_api -s cocoa --json
fly sprites connectors find exa -s cocoa --json
fly sprites automations get -s cocoa morning-briefing
```

Inside the Sprite, `curl -sS http://sprite.internal/v1/gateway/list` shows the
connectors it can use and their `gateway_base_url`s. `data/config.json` can be
updated with those `base_url`s if the gateway path ever differs from
`<gateway>/<provider>/<conn_id>`.

To smoke-test the gateway directly from inside the Sprite (keeps the stored
key off the Sprite):

```bash
fly sprites exec -s cocoa -- /bin/sh -c \
  'curl -sS http://sprite.internal/v1/gateway/list | head -c 2000'
```

> Note: `node:sqlite` prints an `ExperimentalWarning` on Node 26 — it is
> harmless and only appears in the service log.
