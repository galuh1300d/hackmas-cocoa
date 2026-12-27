# Deploying Cocoa to Fly.io Sprites

These scripts are what was used to put Cocoa on her own Sprite for Hack-mas 2026.
Run them from the repo root after `fly auth login` (or `fly auth signup`), with
`flyctl` ≥ v0.5.42 on PATH.

```bash
deploy/01-create-sprite.sh         # create sprite "cocoa", make URL public
deploy/02-create-connectors.sh     # create cocoa-llm + cocoa-exa connectors, restricted to "cocoa"
deploy/03-push-and-serve.sh        # push files, write data/config.json, register http service
deploy/04-automation.sh            # morning briefing 07:00 WIB + reminder heartbeat
```

Environment:

* `SPRITE` — sprite name (default `cocoa`).
* `GROQ_API_KEY`, `EXA_API_KEY` — read from the environment, or from
  `../coarena-chat/.env.local` if present. They are sent only to the Sprites
  connector API and are never written into the Sprite.
* `ENV_FILE` — an alternative env file to load the keys from.
* `COCOA_OWNER_KEY` — optional. If unset, `03-push-and-serve.sh` generates a
  random owner key the first time and keeps it in `deploy/.state/config.json`
  on later runs. The owner key only guards the owner's private session (the
  07:00 briefing and the data imported from v1); guests never need it.

What ends up where:

| Where | What |
| --- | --- |
| Fly organization connectors | The API keys (encrypted), two connectors: `cocoa-llm` (custom API → Groq) and `cocoa-exa` (Exa). Access policy: `allow_all: false`, `name_prefix: cocoa`, endpoints limited to `/chat/completions` + `/models` and `/search` + `/contents`. |
| Sprite `/home/sprite/cocoa/data/config.json` | Connector **ids**, model name, `ownerKey` and optional `limits` overrides. No provider API key ever lives here. |
| Sprite `/home/sprite/cocoa/data/cocoa.db` | SQLite database (Node's built-in `node:sqlite`): sessions, memories, reminders, inbox, sweater stitches, briefings. Created on first start. |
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
2. Run `deploy/03-push-and-serve.sh` from a checkout that has `deploy/.state/`
   (so the connector ids are reused). The script overwrites `server.mjs`,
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
2. **Push to the Sprite:** run `deploy/03-push-and-serve.sh` from the original checkout (the one that holds `deploy/.state/` — connector ids and the existing `ownerKey`). It overwrites `server.mjs`, `lib/`, `scripts/`, `public/`, `demo/`, `README.md` and re-pushes the same `data/config.json`.
3. **Restart and wait for the service:** `fly sprites services register` replaces the definition but does **not** restart an already-running process — the script now runs `fly sprites services restart -s cocoa http` right after registering. Then `fly sprites services logs -s cocoa http --no-tail` should show `[db] imported v1 data into the owner session: …` (once) and `Cocoa is awake on :8080 (started …)` with a fresh timestamp. Check `curl -sS https://cocoa-cambj.sprites.app/api/health` shows `ok: true`, `process: "up"`, and both connectors `connected: true`. If `startedAt` is still the old time, the old process is still serving — run the restart again.
4. **Live API check (owner + guests):** set `COCOA_OWNER_KEY` to the `ownerKey` in `deploy/.state/config.json`, then `COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app`. On a live run the mock-gateway payload inspections are skipped (there is no `MOCK_ADMIN_URL` on the Sprite), so expect **96 passed, 0 failed, 7 skipped** with the owner key. Locally, against the scripted gateway with `MOCK_ADMIN_URL`, the same script gives 110 passed, 0 failed. The live run is what first exercises the real Groq tool-calling path with the Inside Out prompts and the live Exa connector. The script creates a few guest sessions and resets them in `finally`; the owner login only reads the briefing state.
5. **Owner view:** open `https://cocoa-cambj.sprites.app/?owner=<ownerKey>` once — the owner's sweater carries the imported memories/reminders and today's 07:00 WIB briefing. Guests get an empty sweater and the synthetic sample briefing.

**Rollback:** redeploy `b149c1c` (v1) with step 3 — the v1 JSON files on the Sprite were never modified, so v1 finds its old data. `cocoa.db` stays on disk for a later re-upgrade.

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
