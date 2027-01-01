# ☕ Cocoa — Inside Out

**My AI has a loose thread.** Cocoa lives on her own Fly.io Sprite and wears what she remembers on a gloriously tacky Christmas sweater; turn it inside out, pull one thread, and she forgets one fact while the reminder she knitted beside it still rings. *Forgot the cinnamon. Kept the promise.*

**Live demo:** https://cocoa-cambj.sprites.app · **Code:** https://github.com/galuh1300d/hackmas-cocoa (MIT)

**Film — *Cocoa — Inside Out* (45.0 s, 1280×720, English captions, silent: a new Blender 4.5 EEVEE intro and outro around the full 36.0 s real-time recording on the live Sprite):** [**watch `cocoa-inside-out.mp4`**](demo/cocoa-inside-out.mp4) · [poster](demo/cocoa-inside-out-preview.jpg)

[![Watch the 45.0 s film: Blender 4.5 EEVEE intro and outro, with the real live Sprite recording playing on a 3D monitor](demo/cocoa-inside-out-preview.jpg)](demo/cocoa-inside-out.mp4)

**Bonus videos:** [44.2 s original Blender short film](demo/cocoa-demo.mp4) · [83.8 s voice take on the live Sprite](demo/cocoa-voice-take.mp4)

<img src="demo/knitted.jpg" width="440" alt="Cocoa's outside after Knit: a tacky Christmas sweater with mismatched candy-stripe sleeves, blinking lights, pompoms, a swaying fringe, a mug face, a CINNAMON band and a counting-down bell">

*Outside after **Knit my first reminder** — each memory adds a pompom and lights a bulb. (Local-build screenshot, same UI as live.)* [Inside out](demo/screenshot.jpg) · [Mobile](demo/mobile.jpg)

## Try it in 30 seconds

1. Open **https://cocoa-cambj.sprites.app** — a guest session starts on the spot (24 h, EN / ID top right). Press **🧶 Knit my first reminder**: a real turn where `remember` saves *cinnamon in my cocoa* and `set_reminder` sets a 20-second bell.
2. A **cinnamon stick**, a **CINNAMON** band and the countdown appear while the tacky layer grows.
3. Press **↻ Turn inside out** → care label with your facts, reminder **Still set**, pink thread. Drag the **pink ball to the arrow** (or **Pull to forget**) → **“One thread gone. Bell intact.”** *“Forgot the cinnamon. Kept the promise.”*
4. The bell rings from the Sprite's heartbeat, not a browser timer. Close the tab and return: sweater, pulled thread and delivered reminder come back from SQLite. **Start over** wipes only your session.

Also: ask for a Word / Excel / PDF / PowerPoint file; attach your own `.docx/.xlsx/.pptx/.pdf/.md/.txt/.csv/.json` to summarise or rewrite; **🔎 Find a cocoa recipe** runs a real Exa search; tap a patch for evidence; mic + 🔊 read-aloud.

## Why a Fly.io Sprite

One **Fly.io Sprite** (`cocoa`) runs the zero-dependency Node server, agent loop, SQLite on its disk, reminders, document builders, morning briefing and sweater UI — nothing on your machine. It [sleeps idle and wakes on call](https://fly.io/sprites); facts survive restarts in `/home/sprite/cocoa/data/cocoa.db`. **Keys stay in Fly:** model, search, voice, memory and Box calls go through the Sprites gateway, which attaches the credential off the Sprite.

| Connector | Used for |
| --- | --- |
| `cocoa-coarena` · custom API | Primary LLM — Coarena `deepseek-v4-1-flash-1017` (chat, tools, documents) |
| `cocoa-llm` · custom API | Fallback Groq `openai/gpt-oss-120b`; English voice (Whisper + Orpheus) |
| `cocoa-exa` · official | `web_search`, `read_page` |
| `deepgram` · official | Indonesian voice (Nova-3 listen, Flux speak); English fallback |
| `pinecone` · official | Embeddings + `cocoa-memory`, one namespace per session |
| `box` · official OAuth | Owner's folder `Cocoa`: `save_to_box`, `box_files`, `box_read` (session-scoped) |

## Honest limits

* **One browser, 24 h.** Sessions are a cookie (`g_…`) expiring after 24 h idle; at most 500 kept. No account, no sync. **Start over** wipes only your session.
* **Reminders can be late.** They fire when the Sprite checks: every 15 s awake, every 5 min asleep. More than **24 h late is skipped**, not sent. **No push notifications** — the bell rings in the open tab, and the reminder waits in that session's inbox.
* **Not a backup.** Facts, reminders, documents and patches live in SQLite on one Sprite's disk — safe across restarts, not across disk loss.
* **Files:** DOCX / XLSX / PDF / PPTX built on the Sprite; uploads only `.docx/.xlsx/.pptx/.pdf/.md/.txt/.csv/.json`, ≤ 4 MB, 3 per message. ≤ 20 documents/day per session (80 global), newest 24 kept, 12 MB per session.
* **Voice** is one clip at a time (≤ 2 MB, mic permission, not streaming). **Pinecone recall** is best effort; **Box** is the owner's archive — guests only see files their own session saved.
* **Tested, not assumed:** unit **81 / 81**, local e2e **313 passed, 0 failed**, live API e2e **249 passed, 0 failed, 14 skipped** (all skips need `MOCK_ADMIN_URL`), and live guest runs at 1280×900 EN and 390×844 ID through Knit → turn inside out → pull → delivered reminder → back to chat with **0 console errors** (29 Dec 2026). The film was recorded on the live Sprite the same day. Log and gaps: [docs/testing.md](docs/testing.md).

## Technical details

* **[docs/architecture.md](docs/architecture.md)** — full walkthrough, Inside Out care-label table, documents, uploads, voice, Pinecone, Box, architecture diagram, connector configuration, sessions, privacy, limits, reliability, running locally, repo map, deployment and Nebius mode.
* **[docs/testing.md](docs/testing.md)** — every test run that actually happened, with numbers and known gaps.
* **[deploy/README.md](deploy/README.md)** — deploy scripts, upgrade notes, rollback and how to check it worked.
* **[docs/nebius-submission.md](docs/nebius-submission.md)** — separate Nebius AI Builder Hackathon draft and rules checklist.
* **[demo/STORYBOARD.md](demo/STORYBOARD.md)** — measured timeline and captions for the combined Blender + live film, plus the standalone Blender bonus and the voice take.

## Hack-mas submission

Submitted through the official Hack-mas form on **26 December 2026, 22:47 WIB** as *The Sweater That Remembers You*; revised 27–29 December 2026 as **Cocoa — Inside Out** — the same entry, same live URL, before the 2 January 2027 15:00 WIB deadline. The form is locked after submission.

* **Agent:** Cocoa — Inside Out
* **Tagline:** *My AI has a loose thread.* — *Forgot the cinnamon. Kept the promise.*
* **What it does:** a personal agent on her own Fly.io Sprite who remembers facts on her disk and wears them on a tacky Christmas sweater; turned inside out, the care label is the memory store, and pulling a thread makes her forget one fact while the reminder still rings. She searches with Exa, writes real documents, listens and speaks, recalls with Pinecone and archives to Box.
* **Sprites connectors used (six):** `cocoa-coarena`, `cocoa-llm`, `cocoa-exa`, `deepgram`, `pinecone`, `box`.
* **Code:** https://github.com/galuh1300d/hackmas-cocoa
* **Demo:** https://cocoa-cambj.sprites.app — film: [Cocoa — Inside Out](demo/cocoa-inside-out.mp4) (45.0 s: Blender intro/outro + live Sprite recording) · bonus: [Blender short film](demo/cocoa-demo.mp4) (44.2 s) · [voice take](demo/cocoa-voice-take.mp4) (83.8 s, live Sprite)
* **Share posts:** https://x.com/galuh1300d/status/2136850619835277635 (26 Dec 2026) · https://x.com/galuh1300d/status/2138809249811853794 (1 Jan 2027, the 45.0 s combined film; both tagged [@flydotio](https://x.com/flydotio) on X)

The initial 26 December submission (Indonesian UI, JSON-file store, 53 s video) is preserved at commit [`b149c1c`](https://github.com/galuh1300d/hackmas-cocoa/commit/b149c1c).

## License

MIT © 2026 Galuh — see [LICENSE](LICENSE).
