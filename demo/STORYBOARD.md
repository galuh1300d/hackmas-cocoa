# Cocoa demo video — storyboard

**File:** [`cocoa-demo.mp4`](cocoa-demo.mp4) · 1280×924 · H.264 · 12 fps · **36.3 s** · no audio (English captions burned in)

**What is real:** the UI and server code in this recording are the revision build, running against the local `server.mjs`, the real `node:sqlite` store and the **scripted mock gateway** (`scripts/dev-mock-gateway.mjs`, port 9999) — not the live Sprite and not the real Groq/Exa providers. No user data or secrets appear; the reminder text and example.com search result are synthetic.

**The one time cut:** the reminder is scheduled 20 s ahead. While the countdown runs the page shows “Due now — waiting for Cocoa's heartbeat to deliver it…”; at **16.9 s** the edit jumps over the remaining wait to just before delivery. The caption says so. Nothing is faked: the frame at 19.0 s only appears after the running server's tick actually inserted the reminder in this session's inbox.

| Time | Chapter | Caption on screen | What happens (real UI) |
| --- | --- | --- | --- |
| 0.0–4.5 | Title card | *Cocoa — The Sweater That Remembers You* · “Cocoa knits your day into a gloriously ugly sweater. Close the tab. Your Sprite keeps the reminder.” | — |
| 4.5–6.9 | Fresh visitor | Fresh visitor: English by default. One button: Knit my first reminder. | First load: guest cookie, empty sweater, the one CTA |
| 6.9–9.7 | Knit my first reminder | One click sends a real chat turn: Cocoa saves the memory and sets a reminder. | Click → user line → Cocoa reply → `remembered` + `reminder set` chips → cinnamon stick in the mug, bell with countdown |
| 9.7–12.7 | Find a cocoa recipe | “Find a cocoa recipe” runs a real search through the Exa connector. | Second click → `web_search` via Exa → gold star patch, answer and source card |
| 12.7–14.7 | Evidence popover | Click a patch for its evidence: source domain and time, no raw payloads. | Star patch clicked → “Star — found via Exa”, domain, time, query |
| 14.7–16.9 | Countdown | The bell counts down to the due time the tool scheduled. Closing the tab is fine. | Countdown (“Stir your cocoa in 0:11”) driven by the server's due time |
| 16.9–19.0 | Time cut | Time cut: the wait jumps ahead to “Due now” — the page never fakes delivery, it waits for the Sprite. | “Due now — waiting for Cocoa's heartbeat to deliver it…” |
| 19.0–25.1 | Delivered | Delivered: the bell swings and marshmallows appear, only after this session's inbox has the reminder. | Server tick fires → inbox toast “Time to stir!”, bell swings, marshmallows patch on |
| 25.1–30.3 | Tab reopened | Tab reopened: sweater, patches and inbox are restored from SQLite on the Sprite's disk. | Page reload → “Welcome back”, patches and delivered state restored from `/api/state` |
| 30.3–36.3 | Outro | *Try Cocoa on her own Fly.io Sprite* — live URL, repo URL, session/expiry note, 07:00 WIB automation note, “keys stay in Fly” | — |

**How it was recorded:** headless Chromium opened the local server over CDP, a script clicked the same buttons a visitor clicks (no synthetic DOM), and the page was captured with `Page.startScreencast` at 12 fps. Caption bands and title cards were composited with ImageMagick and encoded with ffmpeg (`-crf 21`, `+faststart`). The browser console stayed empty during the recording.

**Earlier video:** the 26 December submission video (Indonesian UI, JSON-file store, 53 s) is kept in git history at [`b149c1c:demo/cocoa-demo.mp4`](https://github.com/galuh1300d/hackmas-cocoa/blob/b149c1c/demo/cocoa-demo.mp4).
