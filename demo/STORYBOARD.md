# Cocoa — Inside Out demo video — storyboard

**File:** [`cocoa-demo.mp4`](cocoa-demo.mp4) · 1280×924 · H.264 · 12 fps · **44.3 s** · no audio (English captions burned in)

**What is real:** the UI and server code in this recording are the Inside Out build, running against the local `server.mjs`, the real `node:sqlite` store and the **scripted mock gateway** (`scripts/dev-mock-gateway.mjs`, port 9999) — not the live Sprite and not the real Groq/Exa providers. No user data or secrets appear; the reminder text and example.com search result are synthetic.

**One take, no cuts:** 459 UI frames were captured at 12 fps from a single headless Chromium session over CDP (`Page.startScreencast`) while a script drove the page with real mouse and keyboard events — 38.49 s of real time, every frame kept in order. The **20-second countdown is real** (the reminder was scheduled for `14:48:14 UTC+7` and its inbox row appeared at `14:48:18 UTC+7`, checked against the server, not the browser clock). Title card, outro card and the caption band under each frame were composited with ImageMagick and encoded with ffmpeg (`-crf 21`, `+faststart`).

| Time | Chapter | Caption on screen | What happens (real UI) |
| --- | --- | --- | --- |
| 0.0–2.8 | Title card | *My AI has a loose thread.* — “Cocoa wears what she remembers. Turn her sweater inside out and pull a thread to make her forget — **the reminder still rings.**” | — |
| 2.8–5.5 | 01 · Opening | Fresh visitor: one button, and Cocoa shows the exact sentence she will send. | First load: guest cookie, empty sweater, the exact Knit prompt shown before sending |
| 5.5–7.7 | 02 · Knit | One click, one chat turn: the cinnamon memory is saved and a **20-second bell** is set. | Click → user line → Cocoa reply → `remembered` + `reminder set` chips → cinnamon stick, **CINNAMON** band and bell with countdown on the sweater |
| 7.7–11.3 | 03 · Inside out | Turn her inside out: the care label lists every saved fact, straight from SQLite. | **↻ Turn inside out** → sewn-in care label `01 MEMORY · 1 PENDING`, loose pink thread, saved-memory row with **Pull to forget**, reminder row marked *Still set* |
| 11.3–14.1 | 04 · Pull | Drag the pink ball to the arrow: the cinnamon thread is pulled out of memory. | Real mouse drag of the pink spool to the arrow, released on it → **One thread gone. Bell intact.**, the tally drops to `00 MEMORY`, the reminder stays **Still set** |
| 14.1–16.8 | 05 · Gone | **Forgot the cinnamon. Kept the promise.** 0 saved facts; the 20-second bell is still set. | Care label: `00 MEMORY · 1 PENDING`, *0 saved facts*, reminder still **Still set**, the concept line under the title |
| 16.8–19.2 | 06 · Kept | Back to chat: the cinnamon patch is gone, the reminder is kept. A fresh chat starts. | **↻ Back to chat** → outside sweater without the cinnamon patch, bell still counting; the note says “Reminder kept. The cinnamon memory you pulled out stays out.” |
| 19.2–21.3 | 07 · Still useful | Recipe search runs without the forgotten fact — the query never mentions cinnamon. | **🔎 Find a cocoa recipe** → real second chat turn, `web_search` via Exa → gold star + source card rendered from the result |
| 21.3–29.3 | 08 · 0:20 | Real time, no cut: the bell counts down to the due time the reminder tool scheduled. | The bell counts down 0:16 → 0:01 on the server's due time; the page waits for the Sprite's heartbeat (15 s tick) |
| 29.3–34.8 | 09 · Delivered | The bell rings once, after the pull. **Scheduled 14:48:14 · arrived 14:48:18.** | The inbox row lands in this session → bell swings, marshmallows patch, delivered toast with both times; no memory was re-created |
| 34.8–41.1 | 10 · Reload | Reload: the sweater is rebuilt from SQLite. Memory stays out, the bell stays delivered. | `Page.reload` → “Welcome back! Your sweater is exactly as you left it…” → star + bell + marshmallows restored, cinnamon memory still gone, *Time to stir!* toast for the delivered entry |
| 41.1–44.3 | Outro | *Cocoa — the sweater that remembers you* · **Forgot the cinnamon. Kept the promise.** — live URL, repo URL, “one take, recorded 27 Dec 2026 on the local server + scripted mock gateway (not the live Sprite, not real Groq/Exa)” | — |

**What the captions claim is checked in code too:** the same flow is covered by the 30 unit/storage tests and 110 API end-to-end checks in `scripts/e2e.mjs` (the mock gateway records every model payload: after the pull, no payload mentions cinnamon, and a stale tab's history is rejected). The recordings were made against the local server only; the live Sprite is exercised separately by the live E2E run after deploy.

**Earlier video:** the 26 December submission video (Indonesian UI, JSON-file store, 53 s) is kept in git history at [`b149c1c:demo/cocoa-demo.mp4`](https://github.com/galuh1300d/hackmas-cocoa/blob/b149c1c/demo/cocoa-demo.mp4).
