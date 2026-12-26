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

What ends up where:

| Where | What |
| --- | --- |
| Fly organization connectors | The API keys (encrypted), two connectors: `cocoa-llm` (custom API → Groq) and `cocoa-exa` (Exa). Access policy: `allow_all: false`, `name_prefix: cocoa`, endpoints limited to `/chat/completions` + `/models` and `/search` + `/contents`. |
| Sprite `/home/sprite/cocoa/data/config.json` | Connector **ids** and model name only — no secrets. |
| Sprite service `http` | `node server.mjs` on port 8080, restart always. |
| Sprite automations | `morning-briefing` (`0 7 * * *` Asia/Jakarta, exec + `sleep_if_woken`) and `reminder-heartbeat` (`*/5 * * * *`). |

`deploy/.state/` is git-ignored and holds the API responses, connector ids and
the generated config from the last run.

## Checking it worked

```bash
fly sprites info -s cocoa
fly sprites services status -s cocoa http
fly sprites services logs -s cocoa http --tail 40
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
