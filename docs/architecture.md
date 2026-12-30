# Cocoa — Inside Out · architecture and reference

Technical reference for **Cocoa — Inside Out** — the Inside Out model, documents and uploads, voice and memory providers, the full Sprites architecture and connector table, privacy rules, limits, running locally, repo map and deployment. The 30-second pitch and the "try it" steps are in the [README](../README.md).

## Full walkthrough: try it in one click

1. Open **https://cocoa-cambj.sprites.app** — no sign-up, nothing to install. A fresh **guest session** is created for your browser (an HttpOnly cookie `cocoa_sid`, valid for 24 hours of inactivity), English by default with an **EN / ID** switch in the header.
2. Press **🧶 Knit my first reminder**. Cocoa first shows you the exact sentence she will send — *“Remember I like cinnamon in my cocoa. In 20 seconds, remind me to stir it.”* — then sends it as a real chat turn through the same agent path free chat uses. The cinnamon memory and the 20-second bell (*“Stir your cocoa”*) are two independent rows written by two tool calls.
3. Watch the outside: a **cinnamon stick** and a **CINNAMON** knit band appear once the memory is saved, a **bell with a countdown** appears once the reminder tool has scheduled it (“You can close this tab and come back”).
4. Press **↻ Turn inside out**. The sweater flips to its lining: a sewn-in **care label** (`01 MEMORY · 1 PENDING`), a **loose pink thread**, and the same facts as cards. Drag the **pink ball to the arrow** — or press **Pull to forget** on any thread (non-demo facts ask for confirmation). Cocoa deletes that one memory from SQLite, confirms against fresh server state that the memory row and its stitch are both gone, starts a **fresh chat**, and leaves the reminder alone. The label then reads **“One thread gone. Bell intact.”** and, under it, **“Forgot the cinnamon. Kept the promise.”**
5. Press **🔎 Find a cocoa recipe** (it appears once the demo is knitted). That sends a real second chat turn that calls `web_search` through the **Exa connector** — without the pulled fact in the prompt or history — and adds a **gold star** only if a valid result comes back.
6. Wait for the bell. When the countdown reaches zero the page does not fake delivery: it waits for the Sprite's own heartbeat. Once the reminder is in this session's inbox the bell swings, **marshmallows** appear and the toast shows both times: *scheduled 14:48:14 · arrived 14:48:18*.
7. Close the tab and come back (or reload): sweater, patches, the empty care label and the delivered inbox entry are restored from disk. Press **↻ Back to chat** to return outside.
8. **Click any patch** on the outside for short evidence — when a memory was saved, when the reminder is due, when it arrived, the source domain of a search — never raw payloads. **Start over** wipes only your session, including the pulled-thread marker.
9. **Ask for a document** — *“Make a Word document with a short cover letter for a barista job”*, *“Make an Excel spreadsheet for weekly groceries”*, *“Create a PDF with a hot cocoa recipe”*, *“Make a PowerPoint pitch deck for a coffee shop”*. Cocoa calls `make_document`; the file is generated on the Sprite, appears as a download card in the chat and in the **Documents in this conversation** panel above the composer, survives a reload, and can be downloaded only from your own session. **Start over** deletes your documents.
10. **Attach your own file** — press the **📎 paperclip** next to the composer and pick a `.docx`, `.xlsx`, `.pptx`, `.pdf`, `.md`, `.txt`, `.csv` or `.json` file (up to 4 MB, 3 per message). A pending chip shows its name, kind and size (press **✕** to discard it before sending). Type *“Summarise the attached document as a PDF”* or *“Rewrite this into a Word file”* — or send the file alone and Cocoa asks what to do with it. She reads the extracted text (`read_document`), answers about it, and any new file she makes lands next to your upload in the Documents panel, where your upload is marked **attached by you**. **Start over** deletes uploads too.

Prefer free chat? Type anything — “Remember my sister's birthday is 3 March”, “What's a good name for a cat?”, “Search for tonight's football schedule” — in English or Indonesian. Ask **“Forget my locker code”** and the `forget` tool pulls the same memory row the care label would.

> **What runs on what.** The page is a static UI; every state change is made by `server.mjs` on the Sprite and stored in `/home/sprite/cocoa/data/cocoa.db`. While the server process is awake it checks for due reminders every 15 s; a 5-minute Sprites automation (`reminder-heartbeat`) runs the same check while the Sprite is asleep. A reminder is delivered when one of those checks next runs, so it can arrive a little after its due time — Cocoa never claims a hard latency bound. The browser polls `/api/state` every 10 s, and every 2 s only in the last 30 s before a due time.

---

## Inside Out: what is on the care label, and what a pull really does

| Layer | What you see | Real event behind it | Stored where |
| --- | --- | --- | --- |
| Outside | Cinnamon stick in the mug, **CINNAMON** knit band, thread count | `remember` tool call succeeded | `memory` table + `stitches(kind='memory')` |
| Outside | One more pompom and one more lit bulb in the sagging light string per saved fact (fringe, bulbs and pompoms all live inside the sweater's outer layer, so turning it inside out hides them) | `memory.length` in the same `/api/state` payload — every ornament in the SVG declares the count it needs (`data-min`), the browser only toggles a class; nothing is stored twice | derived in the browser from `memory` |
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

**Motion:** the bulb string blinks, the fringe sways and a new memory makes the pompoms bounce. With `prefers-reduced-motion: reduce` all three hold still and the bulbs stay fully lit (checked in WebKit).

**Her voice:** the system prompt in [`lib/agent.mjs`](../lib/agent.mjs) asks for a short, genuinely helpful answer first, then at most one funny, slightly dramatic line about her tacky sweater — a proud "another pompom for my masterpiece!" is welcome, a monologue is not.

## Documents: real Word, Excel, PDF and PowerPoint files from her Sprite — and your own files, read on the Sprite

Ask in plain language — *“make a Word CV”*, *“buatkan file Excel daftar belanja”*, *“PDF resep cokelat”*, *“bikin PPT pitch deck kopi”* — and the model calls `make_document(kind, title, content | columns + rows | slides)`. The file is built **on the Sprite** by `lib/docs.mjs` (zero npm dependencies) and stored in SQLite:

| Kind | What `make_document` takes | What comes out |
| --- | --- | --- |
| `docx` (Word) | `title`, `content` (paragraphs, `## subheading`, `- bullets`) | OOXML package: styled headings, real bullet numbering, document properties |
| `xlsx` (Excel) | `title`, `columns`, `rows` (text, numbers, booleans — never formulas) | OOXML workbook: header row, typed numeric cells, column widths, sheet name |
| `pdf` | `title`, `content` (same light Markdown) | Hand-written PDF 1.4: A4 pages, Helvetica, wrapped text, bullets, page numbers, footer |
| `pptx` (PowerPoint) | `title`, `slides` (array of `{ title, subtitle?, bullets }` — or a Markdown-ish `content` where each `#` heading starts a slide) | OOXML presentation: 16:9 widescreen, one slide per idea, a cover (title + subtitle, no bullets) and content slides with bullets, the Cocoa palette, theme, slide master and blank layout, footer + slide number |

* **Where the bytes live:** the `documents` table in `cocoa.db` (`sid`, `id`, `kind`, `title`, `name`, `mime`, `size`, `bytes`). Nothing is written to a shared folder and nothing is uploaded anywhere.
* **Yours only:** `/api/state` lists **only this session's** documents (metadata + `downloadUrl`); `GET /api/documents/<id>` returns the bytes only when the request carries the owning session cookie — another guest, no cookie, an unknown id or a path-traversal attempt gets `404`. Responses carry the real content type, `Content-Disposition: attachment; filename="…"`, `cache-control: private, no-store` and `X-Content-Type-Options: nosniff`; `HEAD` returns headers only.
* **In the UI:** a completed `make_document` call shows a download card right in the chat bubble and in the **Documents in this conversation / Dokumen di percakapan ini** panel above the composer, newest first. Reload restores it from `/api/state`. **Start over** deletes your documents.
* **Limits** (`lib/config.mjs → limits.tools`, `lib/store.mjs`, `lib/docs.mjs → LIMITS`): at most 20 documents/day per session and 80/day across all sessions; the newest 24 documents per session are kept, within 12 MB of stored bytes per session; one document is capped at 12 MB, 20 000 characters of text, 1000 × 40 spreadsheet cells, 80 PDF pages and 24 slides (10 bullets each, 18 000 characters per deck). Input is sanitised (XML-escaped, control characters stripped, cell text never written as a formula); errors come back to the model as a short message (`bad_format`, `content_required`, `rows_required`, `document_too_large`, …), never a stack trace.

### Your own files: upload → text on the Sprite → read_document → new document

| You attach | How Cocoa reads it (zero npm dependencies, all in [`lib/extract.mjs`](../lib/extract.mjs)) |
| --- | --- |
| `.docx` (Word) | Own ZIP reader (`zlib.inflateRawSync`, size-capped against zip bombs) → `word/document.xml` → paragraphs, `## ` for heading styles, `- ` for list items, tables as tab-separated rows |
| `.xlsx` (Excel) | Own ZIP + `xl/sharedStrings.xml`, `xl/workbook.xml`, `xl/worksheets/sheetN.xml` → sheet name, columns and rows as text (`Sheet: Anggaran` + TSV), up to 600 rows × 40 columns |
| `.pptx` (PowerPoint) | Own ZIP + `ppt/slides/slideN.xml` in slide order → each slide as `## Title` plus `- ` bullets, skipping decorative footer boxes, up to 400 slides |
| `.pdf` | Own parser: `FlateDecode` content streams, `Tj`/`TJ`/`'`/`"` text operators, `Td`/`TD`/`T*` line breaks, form XObjects one level deep; pages joined with form feeds |
| `.md`, `.txt`, `.csv`, `.json` | Read as UTF-8 after checking they are not binary, a disguised PDF or a zip; CSV/JSON are kept verbatim so the model sees the structure |

* **What is refused, with a clear code:** legacy `.doc`/`.xls`/`.ppt`, images, executables and anything not on the list → `400 upload_bad_type`; a file whose bytes do not match its extension (a zip renamed `.txt`, a non-PDF named `.pdf`) → `400 upload_bad_type`; an empty file → `400 upload_empty`; over 4 MB → `413 upload_too_large`; a PDF with no extractable text (a scan) → `400 upload_no_text`; a missing name → `400 upload_name`. Every message is shown in the visitor's language (EN / ID).
* **API:** `POST /api/uploads` with the raw file bytes as the body, `Content-Type: application/octet-stream` and the file name URL-encoded in the `X-Filename` header → `201 { upload: { id, name, kind, mime, size, title, source: "uploaded", chars, truncated, downloadUrl } }`. The extracted text is capped at 60 000 characters (the response says `truncated: true`); the original bytes are stored untouched. `POST /api/chat` takes `uploadIds: [id, …]` (at most 3, only this session's own uploads); with a file attached the text may be empty. `DELETE /api/documents/<id>` discards an **unsent** upload (the ✕ on a pending chip) — files Cocoa made cannot be deleted this way.
* **How the model reads it:** the attached upload's text is inlined into that user message (up to 8 000 characters per document, 14 000 per turn, with a note saying where to continue) and the `read_document` tool pages through the rest (`document_id`, `offset`, `limit` up to 8 000) or re-reads any upload or generated document later in the session. The public `toolEvents` in the chat response carry only the document metadata (`document_id`, chars, `next_offset`) — **never the document text**; the model's answer is the proof it read it.
* **Privacy is the same as generated files:** rows live in the same `documents` table with `source = 'uploaded'` and a `sid`; `/api/state` lists only your own uploads (metadata + `chars`, no text or bytes); `GET /api/documents/<id>` downloads the original file (same bytes, same MIME type, `Content-Disposition: attachment; filename="<name>"`, `no-store`, `nosniff`, `HEAD` supported) only for the owning session, `404` for everyone else; a file name like `../../etc/passwd.txt` is stored under the flat name `passwd.txt`. Guest expiry and **Start over** delete uploads and their links.
* **Limits:** 15 uploads/day per session and 60/day across all sessions (`lib/config.mjs → limits.uploads`), 4 MB per file, 3 files per message; uploads count against the same per-session document cap (24 documents, 12 MB) as generated files, so on a busy session the newest 24 documents — uploads and generated alike — are kept.
* **UI:** paperclip button → native file picker with `accept` for the eight extensions; a pending chip per file with kind icon, name, kind and size and a ✕ that removes it (and discards the unsent upload on the server); the sent user bubble keeps a copy of the chip; Cocoa's bubble shows a `document read` chip when `read_document` ran; uploaded cards in the Documents panel say **attached by you / dilampirkan olehmu** and offer **Open** (the original file) instead of Download.

## Voice: she listens (Groq Whisper) and talks back (Groq Orpheus) — and semantic memory (Pinecone)

**Talk to Cocoa.** The microphone button next to the composer records a short clip in the browser (`MediaRecorder`: `audio/webm` in Chrome, `audio/mp4` in Safari), posts the raw bytes to `POST /api/voice/transcribe`, and the transcript lands in the composer and is sent as a normal chat turn — so the reply still goes through the same agent loop, tools and memory. English sessions listen with **Groq Whisper** (`whisper-large-v3-turbo`, the same model Nova listens with in `coarena-chat`) through the Groq connector: a multipart upload to `POST audio/transcriptions` with `language=en`, `response_format=verbose_json` and `temperature=0`. Indonesian sessions (and any Groq hiccup) fall back to Deepgram **Nova-3** with `language=id`/`language=en`, `smart_format` and `punctuate`.

**She talks back.** Every Cocoa bubble has a read-aloud button. It calls `POST /api/voice/speak` with the reply text; the server strips markdown, link targets, URLs and code fences (`cleanSpeakText`) and cuts very long replies at a sentence boundary (600 characters). English replies are spoken with **Groq Orpheus** (`canopylabs/orpheus-v1-english`, voice `autumn`, `POST audio/speech`): Orpheus reads at most ~200 characters per request, so the text is split into sentence-sized chunks (`groqSpeakChunks`, ≤ 200 chars) and the returned WAVs are joined into one `audio/wav` (`concatWav`). The audio comes back `no-store`, `nosniff` and plays in an `<audio>` element; tap again to stop.

| Session language | Listen | Speak |
| --- | --- | --- |
| `en` | Groq `whisper-large-v3-turbo` (`audio/transcriptions`, `language=en`) → on failure Deepgram Nova-3 | Groq `canopylabs/orpheus-v1-english`, voice `autumn` (`audio/speech`, WAV chunks joined) → on failure Deepgram `aura-2-thalia-en` |
| `id` | Deepgram Nova-3 (`language=id`) | Deepgram Flux `flux-dewi-id` (`/v2/speak`) → on failure Aura-2 `aura-2-thalia-en` |

If a voice cannot be fetched the server falls back to Deepgram `aura-2-thalia-en` so a reply is never silent. The Groq connector's access policy allows `/chat/completions`, `/models`, `/audio/transcriptions` and `/audio/speech`; the Deepgram connector's allows only `/v1/listen`, `/v1/speak`, `/v2/speak`, `/v1/models`, `/v1/projects` — both scoped to the `cocoa` Sprite; API keys stay in Fly.

* **Limits** (`lib/config.mjs → limits.voice`): 2 MB per clip, 80 transcriptions/day per session (400 global), 80 read-alouds/day per session (400 global), 600 characters per spoken reply. Non-audio content type → `400 voice_bad_type`, empty clip → `400 voice_empty`, over 2 MB → `413 voice_too_large`, no speech detected → `422 voice_no_speech`, whitespace-only text → `400 speak_empty`, over quota → `429 voice_quota`. Every message is in the visitor's language (EN / ID).
* **Not claimed:** recognition quality depends on Groq Whisper / Deepgram and on the browser's microphone permission; audio is uploaded as one clip (no streaming), and the UI does not depend on the browser's `SpeechRecognition`.
* **Recorded on the live Sprite:** [`demo/cocoa-voice-take.mp4`](../demo/cocoa-voice-take.mp4) (83.8 s, 1280×924, 12 fps, one continuous take — [storyboard](../demo/STORYBOARD.md#voice-take--cocoa-voice-takemp4)). A headless Chromium guest on **https://cocoa-cambj.sprites.app** was fed two synthetic question clips (spoken by Groq Orpheus) through a fake microphone stream; Groq Whisper transcribes them (`/api/voice/transcribe` → `whisper-large-v3-turbo`, `language=en`), Coarena answers (`deepseek-v4-1-flash-1017`), and the page itself calls `/api/voice/speak` and plays the returned Groq Orpheus WAV — the reply audio in the video is the exact WAV the browser received (`tts-0.wav`, `tts-1.wav`, saved from the network response). The first voice turn asks for a cozy idea; the second says *“Please remember that I love cinnamon in my hot cocoa”* → `remember` → **1 MEMORY** on the sweater → inside out shows the saved row. Then a typed prompt asks for *a three-slide PowerPoint about three cozy winter drinks, saved to Box* → `make_document` + `save_to_box` → **three-cozy-winter-drinks.pptx** card and a **📦 Box · saved** chip linking to `app.box.com/file/2682557889494`. Captions are burned in; the only audio is the two question clips and the two reply WAVs.

### Semantic memory in Pinecone

Every saved fact (`remember`, the Knit demo, a memory from a voice turn) is also embedded and upserted into **Pinecone** — index `cocoa-memory` (serverless, us-east-1, cosine, 1024 dims) with `multilingual-e5-large` embeddings (Indonesian and English). **Each guest session has its own namespace** (the session id), so recall never crosses sessions.

* `remember` → embed (`input_type: passage`) → `POST /indexes/cocoa-memory/vectors/upsert` with vector id = memory id and metadata `text`, `category`, `at`, `sid`. The tool result reports `semantic: true` when Pinecone accepted the vector.
* `recall_memory(query, top_k)` — a tool the model can call (*“apa yang kamu ingat tentang kayu manis?”*) — embeds the query (`input_type: query`) and queries the session namespace; matches come back with a score and text. The memory list is still in the prompt, so short sessions answer directly; `recall_memory` is for long memories or wording that differs from the saved sentence. It only returns facts that are still in the Sprite's own memory table, so a pulled fact can never come back through a stale vector.
* Pulling a fact (`DELETE /api/memory/<id>`) or `forget` deletes its vector; **Start over** deletes the whole session namespace (`deleteAll: true`).
* **Best effort:** if Pinecone is slow or down the fact still saves in SQLite and chat keeps working — the tool result reports `semantic: false` or `memory_down`, and the reason is logged on the Sprite. API keys stay in Fly; the Sprite only knows connector ids.
* **Limits:** semantic recalls 40/day per session and 200/day globally (`limits.tools.memorySessionDayMax` / `memoryGlobalDayMax`).

### Her Box archive (Box connector)

Cocoa can keep documents in the owner's **Box** account through the official Box OAuth connector (scopes `root_readwrite`, API policy scoped to the `cocoa` Sprite: `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*` and `/upload/*` — `/2.0/search` is blocked at the gateway too). Files live in one folder named **`Cocoa`** at the root of the account; it is found by listing the root on first use and created only when missing (the id is cached while the process runs — pin it with `data/config.json → box.folderId` or `COCOA_BOX_FOLDER_ID` at deploy).

* `save_to_box(document_id?)` — saves a document from this conversation (default: the newest one — made by `make_document` or uploaded) into the `Cocoa` folder with its own filename and MIME type; the result carries the Box file id, size, link (`https://app.box.com/file/<id>`) and the folder. The reply gets an **Open in Box ↗** chip linking to the file.
* Box refuses a second file with the same name in one folder (`409 item_name_in_use`); Cocoa then saves it as `name (2).ext`, `name (3).ext`, … so a repeated save never overwrites or fails.
* `box_files(query?)` — a **guest** sees only the Box files their own session saved (read from SQLite; Box itself is not called): without a query it lists them, with a query it filters those filenames. The **owner** session sees the contents of the `Cocoa` folder only, and a query filters those entries by name. Cocoa never calls Box's whole-account search (`/2.0/search`); the server enforces this in `runTool()` and refuses any Box call whose session kind is not explicit.
* `box_read(file_id, offset?, limit?)` — downloads a Box file (≤ 4 MB) and extracts its text with the same zero-dependency reader as uploads (DOCX, XLSX, PPTX, PDF, text, Markdown, CSV, JSON); returns a 6 000-character slice (max 8 000) with `next_offset` for paging. A guest can only read file ids recorded for that session by `save_to_box` — any other id answers “not found” without contacting Box. The owner can only read ids listed inside the `Cocoa` folder.
* **Session records:** every successful `save_to_box` writes `(sid, box_file_id, name, saved_at)` to the `box_files` table. A reset or an expired/evicted session deletes its records (the files stay in Box, but that session can no longer reach them). Guests never see the `Cocoa` folder listing or each other's files.
* **Limits** (`limits.tools`): `save_to_box` 20/day per session and 60/day globally; `box_files` 60/day per session and 200/day globally; `box_read` 40/day per session and 150/day globally; 4 MB per file read. Box failures never crash a turn — the tool result reports `box_down` / `box_not_found` / `box_too_large` and the reply says so in the visitor's language.
* The Box OAuth token is attached by the Sprites gateway inside Fly; the Sprite only knows the connector id and `http://sprite.internal/v1/gateway/box/<conn_id>/…`.
* **Not claimed:** Box versioning, shared links and deletion are not exposed; a saved document is a copy in Box, so deleting it in Cocoa does not delete it in Box (checked: reset leaves Box files in place).

## What makes Cocoa a Hack-mas agent

| Hack-mas requirement | How Cocoa does it |
| --- | --- |
| Personal agent **running on a Sprite** | Zero-dependency Node server, agent loop, SQLite store, reminders, documents (Word/Excel/PDF/PowerPoint written on the Sprite; your own DOCX/XLSX/PPTX/PDF/text files read on the Sprite), inside-out UI and morning ritual all run on one Fly.io Sprite. Nothing runs on the visitor's machine. |
| **Uses at least one Sprites connector** | Six, all reachable only through the Sprites gateway: **`cocoa-coarena`** (custom API connector → Coarena `deepseek-v4-1-flash-1017`, the **primary LLM** for chat and document writing/reading), **`cocoa-llm`** (custom API connector → Groq `openai/gpt-oss-120b`, automatic fallback when Coarena is rate-limited or down, and English voice: Whisper listen + Orpheus speak), **`cocoa-exa`** (official connector → `web_search`, `read_page`), **`deepgram`** (official connector → speech-to-text Nova-3 + read-aloud Aura-2 / Flux Indonesian voice) **`pinecone`** (official connector → embeddings + `cocoa-memory` index for semantic recall) and **`box`** (official Box OAuth connector → the owner's Box archive in the `Cocoa` folder: `save_to_box`, `box_files`, `box_read`). The Sprite only knows connector ids and `http://sprite.internal/v1/gateway/...`; **API keys stay in Fly, off the Sprite**. |
| Built during Hack-mas | Built 26 December 2026; revised 27–29 December 2026 into **Cocoa — Inside Out** (same submitted entry, same live URL). |
| Share + submit | See [Hack-mas submission](../README.md#hack-mas-submission). |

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
                 │            ├─ lib/tools.mjs    remember / forget / recall_memory /       │
                 │            │                   reminder / search / make_document /      │
                 │            │                   read_document / save_to_box / box_files / │
                 │            │                   box_read                                │
                 │            ├─ lib/voice.mjs    Groq Whisper listen + Orpheus speak (EN),   │
                 │            │                   Deepgram Nova-3 / Aura-2 / Flux fallback    │
                 │            ├─ lib/pinecone.mjs embed + upsert / query / delete per-session │
                 │            │                   namespace in cocoa-memory                 │
                 │            ├─ lib/box.mjs      Box archive: folder "Cocoa", upload, list,  │
                 │            │                   search, download + extract                │
                 │            ├─ lib/docs.mjs     zero-dependency DOCX/XLSX/PDF/PPTX writer  │
                 │            ├─ lib/extract.mjs  zero-dependency DOCX/XLSX/PPTX/PDF/text reader│
                 │            ├─ lib/demo.mjs     one-click demo: finish only what is missing
                 │            ├─ lib/context.mjs  chat transcript version = facts + reset  │
                 │            ├─ lib/store.mjs    SQLite (node:sqlite): memory, reminders,  │
                 │            │                   inbox, stitches, briefings, documents,   │
                 │            │                   sessions                                   │
                 │            ├─ 15 s tick        fireDue() — atomic claim + inbox insert   │
                 │            │                                                            │
                 │            ▼  http://sprite.internal/v1/gateway/<provider>/<conn_id>/…  │
                 │       Sprites gateway ── attaches stored credential ──▶ Coarena          │
                 │                       (primary LLM)  Groq (fallback LLM + English voice)   │
                 │                       Exa (search)  Deepgram (Indonesian voice + fallback) │
                 │                       Pinecone (memory)  Box (owner's archive, "Cocoa")   │
                 │                                                                          │
                 │       Sprites automations (wake the sleeping Sprite):                    │
                 │         morning-briefing   0 7 * * * Asia/Jakarta → scripts/briefing.mjs │
                 │         reminder-heartbeat */5 * * * *             → lib/tick.mjs        │
                 └──────────────────────────────────────────────────────────────────────────┘
```

**Connectors in this build**

| Connector | Type | What it forwards |
| --- | --- | --- |
| `coarena` (`cocoa-coarena`) | Custom API connector | `POST /chat/completions` to **Coarena** (`https://coarena.ai/api/v1`, model `deepseek-v4-1-flash-1017`) — primary LLM for chat, tools, document writing and reading attachments. The `Authorization: Bearer …` header is added by the gateway inside Fly. |
| `llm` (`cocoa-llm`) | Custom API connector | `POST /chat/completions` to Groq (`openai/gpt-oss-120b`) — automatic LLM fallback, tried when Coarena returns an error or times out; `POST /audio/transcriptions` (multipart — Whisper `whisper-large-v3-turbo` English listen) and `POST /audio/speech` (Orpheus `canopylabs/orpheus-v1-english` English speak, WAV). |
| `exa` (`cocoa-exa`) | Official API-key connector | `POST /search`, `POST /contents` to Exa. |
| `deepgram` | Official connector (API key held by Fly) | `POST /v1/listen` (Nova-3 speech-to-text — Indonesian sessions and the English fallback), `POST /v1/speak` (Aura-2 MP3 — fallback), `POST /v2/speak` (Flux Indonesian voice `flux-dewi-id`). |
| `pinecone` | Official connector (API key held by Fly) | `POST /embed` (`multilingual-e5-large`, 1024 dims), `POST /indexes/cocoa-memory/vectors/upsert`, `POST /indexes/cocoa-memory/query`, `POST /indexes/cocoa-memory/vectors/delete`. Pinecone API version header `2025-10`. |
| `box` | Official Box OAuth connector (token held by Fly; owned by the owner's Box account) | `GET /2.0/folders/0/items`, `POST /2.0/folders`, `GET /2.0/folders/<id>/items`, `POST /upload/files/content` (multipart: `attributes`, then `file`), `GET /2.0/files/<id>`, `GET /2.0/files/<id>/content` — never `/2.0/search` (the connector's access policy allows only `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*` and `/upload/*`; a `/2.0/search` request is refused by the gateway with 403). |

`data/config.json` on the Sprite stores connector **ids**, the ordered `llm` provider list, an `ownerKey` (a random string that only gates the owner's private session), the Pinecone index settings and optional limit overrides. It never stores a provider API key:

```json
{
  "timezone": "Asia/Jakarta",
  "ownerKey": "…random hex, generated at deploy…",
  "connectors": {
    "coarena": { "id": "conn_…", "provider": "custom_api", "label": "Coarena DeepSeek v4.1 Flash" },
    "llm": { "id": "conn_…", "provider": "custom_api", "label": "Groq gpt-oss-120b" },
    "exa": { "id": "conn_…", "provider": "exa", "label": "Exa search" },
    "deepgram": { "id": "conn_…", "provider": "deepgram", "label": "Deepgram voice" },
    "pinecone": { "id": "conn_…", "provider": "pinecone", "label": "Pinecone memory" },
    "box": { "id": "conn_…", "provider": "box", "label": "Box archive" }
  },
  "pinecone": { "index": "cocoa-memory", "model": "multilingual-e5-large", "topK": 4 },
  "box": { "folder": "Cocoa" },
  "voice": { "speakModel": "aura-2-thalia-en", "groqVoice": "autumn" },
  "llm": [
    { "name": "Coarena deepseek-v4-1-flash-1017", "connector": "coarena", "model": "deepseek-v4-1-flash-1017" },
    { "name": "Groq gpt-oss-120b", "connector": "llm", "model": "openai/gpt-oss-120b", "reasoning": "low" }
  ]
}
```

An access policy on each connector allows only the `cocoa` Sprite (`allow_all: false`, `name_prefix: "cocoa"`, `allowed_endpoints` limited to `/chat/completions` + `/models` for Coarena, and `/chat/completions`, `/models`, `/audio/transcriptions`, `/audio/speech` for the Groq connector, `/search` + `/contents` for Exa, and for Deepgram `/v1/listen`, `/v1/speak`, `/v2/speak`, `/v1/models`, `/v1/projects`; the Pinecone connector is scoped to the `cocoa` prefix with its endpoints allowed; the Box OAuth connector is scoped to `cocoa` with `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*` and `/upload/*` only — `/2.0/search` is not in its allow-list, so the gateway itself refuses whole-account search).

**Why Coarena?** The free Coarena account lists 8 tool-capable models; a live probe through `POST /chat/completions` with a `tools` array found **`deepseek-v4-1-flash-1017`** (and `gpt-6-luna`) returning real `tool_calls`, so `deepseek-v4-1-flash-1017` is the primary model. Because the free tier is small (10 requests/min, a small daily budget), Groq `gpt-oss-120b` stays configured as the second provider in the same ordered list: if Coarena answers with an error the turn is retried on Groq, and `/api/health` shows both providers' attempt counters.

**Data sent to providers:** your chat messages, saved facts, upcoming reminder texts, recent chat history, any document title/body/table the model writes, and the extracted text of a file you attach to a turn (plus any further pages the model reads with `read_document`) go to the active model provider (Coarena, or Groq as fallback) on each turn; search queries and the URLs passed to `read_page` go to Exa. Voice clips from **English** sessions go to Groq (Whisper `whisper-large-v3-turbo`) for transcription, with Deepgram Nova-3 only if Groq fails; voice clips from **Indonesian** sessions go to Deepgram Nova-3. The text of a reply you ask Cocoa to read aloud goes to Groq Orpheus for English sessions (with Deepgram Aura-2 as the fallback) and to Deepgram (Flux `flux-dewi-id`, then Aura-2) for Indonesian sessions. Saved facts and recall queries go to Pinecone for embedding and semantic search (inside your own session namespace). Only when you ask Cocoa to save a document to Box or to read a Box file does the document file itself (on save) or the Box file you asked her to read go to the owner's Box account through the Box connector; a guest's Box file list and its name filter are answered from the session's own SQLite records, without calling Box. Session cookies and the owner's briefing are never sent. Uploaded files are never sent anywhere except as extracted text on a turn where they are attached or read.

---

## Sessions, privacy and limits

* **One visitor, one session.** On first request the server creates a random guest session (`g_<uuid>`) and sets it in an **HttpOnly, SameSite=Lax** cookie (also `Secure` on the public Sprite URL). Every read and write — state, chat, tools, inbox, pull (DELETE), reset — is scoped by that session id; the model never chooses the session id.
* **Owner data is private.** The owner (the person who deployed Cocoa) enters once via `/?owner=<ownerKey>` (or `POST /api/owner`), which sets the owner cookie for 30 days. The 07:00 WIB briefing and the data imported from the pre-revision JSON files belong to the owner session only. Guests never see them. The owner row starts in Indonesian (the owner's language, matching the imported history) and has the same EN / ID toggle.
* **Pulling a thread stays inside your session.** `DELETE /api/memory/<id>` only matches rows where `sid` is your session; another visitor's memory with the same id is untouched.
* **Documents stay inside your session too.** Each document row carries `sid`; `/api/state` lists only your own files (generated and uploaded) and `GET /api/documents/<id>` returns `404` for anyone else's id, a missing cookie or an unknown id. Guest data expiry and **Start over** delete the session's documents with it. Uploaded files are parsed on the Sprite only; the extracted text is sent to the model provider only when you attach that file to a chat turn.
* **Sample briefing is synthetic.** The briefing card shown to guests is clearly labelled “Sample morning briefing … not generated from your data”.
* **Guest data expires** after 24 hours of inactivity; at most 500 guest sessions are kept (oldest idle pruned first). **Start over** wipes only the current session.
* **Limits enforced in the server process** (`lib/limits.mjs`, defaults in `lib/config.mjs` → overridable in `data/config.json → limits`):
  * chat: 1 in-flight turn per session, 3 globally; 1.5 s cooldown per session; 8 turns / 10 min per session; 40 / day per session; 120 / hour and 400 / day across all sessions;
  * paid tools: Exa search 12 / day per session and 150 / day globally; `read_page` 12 / day per session and 60 / day globally; `make_document` 20 / day per session and 80 / day globally; uploads 15 / day per session and 60 / day globally, 4 MB per file (plus the storage caps above); voice 80 transcriptions/day per session (400 global), 80 read-alouds/day per session (400 global), 2 MB per clip; semantic recalls 40/day per session and 200/day globally; Box saves 20/day per session (60 global), Box listings/searches 60/day per session (200 global), Box reads 40/day per session (150 global);
  * message size 2000 chars; request bodies capped (64 KB chat, 4 KB control calls).
  * When a cap is hit the visitor gets a friendly message in their language (`429` + `Retry-After` where applicable) — never a stack trace.
* **No LLM runs for guests on a schedule.** The morning automation only writes the owner's briefing.

## Reliability: reminders, pulls and the store

* **Storage:** Node's built-in `node:sqlite` (`DatabaseSync`, WAL, `busy_timeout`). Zero npm dependencies. Works on the local Node 22 test runner and on the Sprite's Node 26.10.
* **Reminder ids** are random (`r_<12 hex>`) and every row carries `sid`, so two sessions can never see or fire each other's reminders.
* **Firing is atomic across processes.** `store.fireDue()` claims a due reminder with `UPDATE reminders SET fired_at = ?, fired_inbox_id = ? WHERE id = ? AND sid = ? AND fired_at IS NULL` and inserts the inbox row with `INSERT OR IGNORE` into `UNIQUE(sid, reminder_id)`, inside one transaction (`BEGIN IMMEDIATE`). Two tick processes (the server's 15 s loop and the 5-minute automation) racing at the same instant produce exactly one inbox row and one `fired` stitch — covered by a two-process unit test. A due reminder is fired once and survives restarts (everything is re-read from SQLite). `fireDue()` only looks back 24 hours: a reminder that is more than 24 hours overdue is **skipped rather than delivered late** — it stays in the `reminders` table unfired, so delivery assumes the Sprite is awake (or woken by the 5-minute heartbeat automation) within a day of the due time.
* **The one-click demo is safe to retry.** The memory and the bell are written as two independent rows, each tagged `demo` in the same transaction as the data. If a turn stops half-way (provider error after the first tool, a model that calls only one tool, a double click), the next press finishes **only the missing piece** and says so (`lib/demo.mjs`, decided from SQLite, never from the DOM). Once both exist a second press never pays for another model turn.
* **A pulled demo memory is never re-knitted.** Pulling the demo memory leaves a `pulled` stitch; pressing Knit again (or replaying the same prompt from a stale tab) returns “the pulled thread stays out”. **Start over** clears it.
* **A stale tab cannot leak a pulled fact back to the model.** `contextVersion` = session creation + reset generation + ids of the facts on disk. A chat turn whose `contextVersion` does not match the current state has its history dropped server-side (`historyAccepted: false`); the browser starts a fresh transcript whenever the version changes or a `forget` tool succeeds.
* **No destructive migration.** The old JSON files (`memory.json`, `reminders.json`, `inbox.json`, `briefing.json`) are read once, imported into the owner's session, and left untouched; a corrupt file is skipped and the import marker is not set so it can be retried.

---

## Demo films and screenshots

All films and screenshots in `demo/` are served read-only at `/media/<name>` by `serveMedia` in `server.mjs` (allowlist: the three MP4s plus `screenshot.jpg`, `reminder-fired.jpg`, `mobile.jpg`; `GET`/`HEAD`, byte ranges → `206`, `public, max-age=300`). The same function is the chat's fallback link when a model provider is down.

| Film | File | Served at | Length / format | Role |
| --- | --- | --- | --- | --- |
| **Cocoa — Inside Out — combined film (Blender + live)** | [`cocoa-inside-out.mp4`](../demo/cocoa-inside-out.mp4) | `/media/cocoa-inside-out.mp4` | 45.0 s · 1280×720 · 30 fps · H.264 High@4.0 · yuv420p · 4,975,302 B · silent · English captions | **primary demo** — new Blender 4.5.18 LTS EEVEE intro (4.0 s) and outro (5.0 s) around the unchanged 36.0 s live Sprite recording; linked from the page footer (`#video-link`, label “Watch the 45.0 s film — Blender + live demo” / “Tonton film 45 dtk — Blender + demo live”) and from the README; poster [`cocoa-inside-out-preview.jpg`](../demo/cocoa-inside-out-preview.jpg) (frame at 43.2 s) |
| Blender short film | [`cocoa-demo.mp4`](../demo/cocoa-demo.mp4) | `/media/cocoa-demo.mp4` | 44.2 s · 1080×1920 · 30 fps · H.264 + AAC 48 kHz · Indonesian voice-over and captions | **bonus** — kept unchanged in `demo/` and in the allowlist; the e2e HEAD/Range media checks use this file |
| Voice take | [`cocoa-voice-take.mp4`](../demo/cocoa-voice-take.mp4) | `/media/cocoa-voice-take.mp4` | 83.8 s · 1280×924 · 12 fps · H.264 + AAC · English captions | bonus — mic → Whisper → Coarena → Orpheus on the live Sprite |

**The combined film** opens with a new original **Blender 4.5.18 LTS EEVEE** intro (4.0 s, 120 frames from a 150-frame render) — the warm room, knitted sweater, cocoa mug, gift and string lights — then cuts to the unchanged **36.0 s real-time live recording** (1,080 frames), and closes with a new **Blender** outro (5.0 s, 150 frames from a 180-frame render) where a 3D monitor plays the actual recorded live app frames and a title card fades in. Badges, English captions and the outro card are transparent PNG plates composited with ffmpeg; the film is silent with no audio track. It replaces the prior standalone 39.2 s live cut (preserved in git history at `47daacf`), whose 3.2 s end card is now the Blender outro. The live middle was recorded once on **https://cocoa-cambj.sprites.app** (29 Dec 2026, 11:34:57 WIB) as a fresh guest: CDP `Page.startScreencast` captured 1,101 real frames (37.4 s incl. pre-T0 lead-in; frames 40–1100 from the ready frame are used); each 30 fps tick uses the latest real frame (21 held ticks, no interpolation, no time-lapse), and captions/cursor/click rings are overlays. Measured timeline, caption text and encoding settings: [demo/STORYBOARD.md](../demo/STORYBOARD.md#combined-film-primary-demo--cocoa-inside-outmp4). Test evidence: [docs/testing.md](testing.md).

## Running locally (no Sprite needed)

```bash
cat > data/config.json <<'EOF'
{
  "timezone": "Asia/Jakarta",
  "connectors": {
    "coarena": { "id": "conn_mock_llm", "provider": "custom_api", "label": "Mock Coarena" },
    "llm": { "id": "conn_mock_llm", "provider": "custom_api", "label": "Mock Groq" },
    "exa": { "id": "conn_mock_exa", "provider": "exa", "label": "Mock Exa" }
  },
  "llm": [
    { "name": "Mock Coarena", "connector": "coarena", "model": "mock-model" },
    { "name": "Mock Groq", "connector": "llm", "model": "mock-model" }
  ]
}
EOF
# terminal 1 — scripted mock gateway (deterministic, no API keys)
MOCK_MODE=script node scripts/dev-mock-gateway.mjs
# terminal 2 — Cocoa
SPRITES_GATEWAY=http://127.0.0.1:9999/v1/gateway PORT=8089 node server.mjs
# open http://localhost:8089
```

Started without `MOCK_MODE=script`, the same gateway proxies to **one** real OpenAI-compatible upstream using `MOCK_LLM_BASE` / `MOCK_LLM_KEY` (for Coarena: `MOCK_LLM_BASE=https://coarena.ai/api/v1`, `MOCK_LLM_KEY=$COARENA_API_KEY`) and to Exa using `MOCK_EXA_KEY`; `MOCK_FAIL_LLM=1` / `MOCK_FAIL_EXA=1` make it fail on purpose for the error-path checks. Other scripts: `npm test` (unit), `npm run e2e`, `npm run tick`, `node scripts/briefing.mjs`.

## Repo map

```
README.md                     juror-first front page: idea, live link, try-it, why a Sprite, connectors, honest limits
server.mjs                    zero-dependency HTTP server: static UI, /api/*, 15 s reminder tick
lib/config.mjs                env + data/config.json loader, default limits
lib/i18n.mjs                  English + Indonesian strings, WIB date/time formatting, demo prompts
lib/db.mjs                    node:sqlite schema, WAL, one-time legacy JSON import
lib/store.mjs                 sessions/memory/reminders/inbox/stitches/briefings/documents/box_files; atomic fireDue(); pull
lib/docs.mjs                  zero-dep DOCX / XLSX / PDF / PPTX file builders + input sanitiser
lib/extract.mjs               zero-dep DOCX / XLSX / PPTX / PDF / txt / md / csv / json text extractor for uploads
lib/demo.mjs                  one-click demo: complete only the missing piece, never re-knit a pull
lib/context.mjs               chat context version (facts + reset generation)
lib/sessions.mjs              guest cookie sessions + owner key
lib/limits.mjs                per-session + global quotas, chat concurrency/cooldown
lib/status.mjs                last provider call outcome for /api/health
lib/agent.mjs                 system prompt from this session's rows, tool loop, morning briefing
lib/tools.mjs                 tool schemas + dispatcher (remember, forget, recall_memory, reminder, Exa, make_document, read_document, save_to_box, box_files, box_read)
lib/llm.mjs                   LLM providers via Sprites gateway, ordered failover (Coarena → Groq); optional direct Nebius Token Factory provider
lib/box.mjs                   Box archive via the Box connector (folder Cocoa; upload, folder-only list, folder-membership check, download)
lib/gateway.mjs               Sprites connectors gateway client
lib/tick.mjs                  fireDue() entrypoint (server + automation)
scripts/briefing.mjs          morning ritual entrypoint for the Sprites automation
scripts/dev-mock-gateway.mjs  local gateway emulator (scripted or proxying)
scripts/test.mjs              81 unit/storage tests (node:test)
scripts/e2e.mjs               end-to-end API checks against a running server (310 checks with mock payload inspection)
public/                       the living-sweater UI + documents panel + paperclip uploads: index.html, style.css, app.js, inside-out.js
deploy/01…04-*.sh             provisioning scripts (Sprite, connectors, push, automations)
deploy/README.md              deploy notes, upgrade from v1, rollback
docs/architecture.md          this file: full walkthrough, Inside Out table, architecture, running locally, repo map, deployment
docs/testing.md               every test run that actually happened, with numbers and known gaps
docs/nebius-submission.md     Nebius AI Builder Hackathon: Devpost draft, rules checklist, demo-video script + shot list
LICENSE                       MIT (OSI license at the repo root)
demo/                         the 45.0 s combined film (primary demo, cocoa-inside-out.mp4 + poster): Blender intro/outro around the 36.0 s live recording; the original 44.2 s Blender short film (bonus), the 83.8 s voice take, screenshots (refreshed 29 Dec 2026), storyboard
```

**HTTP API:** `GET /api/health` (process, gateway, connector, provider-call status) · `GET /api/state` (this session's sweater, care label counts, demo state, context version, documents including uploads) · `POST /api/chat` (takes `uploadIds` for attached uploads) · `POST /api/uploads` (attach your own file; raw bytes, name in `X-Filename`) · `POST /api/lang` · `POST /api/memory` · `DELETE /api/memory/<id>` (pull a thread) · `POST /api/reminders` · `DELETE /api/reminders/<id>` · `POST /api/inbox/ack` · `GET /api/documents/<id>` (owner session only; `HEAD` supported; generated and uploaded files) · `DELETE /api/documents/<id>` (discard an unsent upload) · `POST /api/reset` · `POST /api/owner` · `GET /media/<file>`.

## Deploying to a Sprite

Everything is scripted in [`deploy/`](../deploy/README.md):

1. `deploy/01-create-sprite.sh` — creates the `cocoa` Sprite and makes its URL public.
2. `deploy/02-create-connectors.sh` — idempotent: connectors that already exist are reused, only missing ones are created. It creates the custom/API-key connectors restricted to the `cocoa` Sprite: `cocoa-coarena` (custom API → Coarena, primary LLM), `cocoa-llm` (custom API → Groq, fallback + English voice; its access policy is widened to `/chat/completions`, `/models`, `/audio/transcriptions`, `/audio/speech`) and `cocoa-exa` (API-key → Exa). It also lists the three connectors connected once by the owner in the Sprites dashboard and scoped to `cocoa` — `deepgram` (voice), `pinecone` (semantic memory) and `box` (Box archive) — and stops with a pointer if one is missing. Box's access policy is kept to `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*` and `/upload/*` so `/2.0/search` is blocked at the gateway as well.
3. `deploy/03-push-and-serve.sh` — copies app files (including `demo/` for `/media/*`), writes `data/config.json` (connector ids, ordered model list, owner key — keeping the previous owner key and limits), registers the `http` service (`node server.mjs`) and restarts it.
4. `deploy/04-automation.sh` — installs `morning-briefing` (`0 7 * * *`, `Asia/Jakarta`) and `reminder-heartbeat` (`*/5 * * * *`).

The 27 Dec Inside Out revision went on top of the live Sprite with step 3 only: the existing `data/config.json` (connector ids, owner key), the SQLite database and the `deploy/04-automation.sh` schedulers stayed as they are. The later **documents + Coarena** revision uses steps 2 and 3: step 2 adds the `cocoa-coarena` connector without touching the existing two, step 3 pushes the new code and writes the two-provider `llm` list (Coarena primary, Groq fallback); the database schema gains a `documents` table on start. Details, checks and rollback in [`deploy/README.md`](../deploy/README.md).

### Nebius Token Factory mode (direct inference)

> **Status: direct Token Factory calls, not via router.** When the `llm` list contains only the Nebius entry, every chat and document turn is sent straight from the Cocoa server to Nebius Token Factory (`POST https://api.tokenfactory.nebius.com/v1/chat/completions`) with `Authorization: Bearer $NEBIUS_API_KEY`. No Sprites connector, gateway or third-party router sits in between.

Cocoa's default configuration is unchanged: unless an `llm` entry opts in with `"provider": "nebius"`, Cocoa keeps using Coarena (primary) and Groq (fallback) through the Sprites gateway. The Nebius mode is what the [Nebius AI Builder Hackathon](https://nebiusaibuilderhackathon.devpost.com/) requires ([rules](https://nebiusaibuilderhackathon.devpost.com/rules): a runtime call to the Token Factory inference API **directly**, not through a third-party router or provider). The submission checklist, Devpost draft and demo-video plan are in [`docs/nebius-submission.md`](nebius-submission.md).

**Live demo:** https://cocoa-cambj.sprites.app — the same Sprite and URL. It serves in Nebius-only mode once the owner sets `NEBIUS_API_KEY` and switches the Sprite's `data/config.json` to the Nebius-only provider list below; the code on this branch is ready for that.

**Nebius-only config.** In the Sprite's `data/config.json`, replace the `llm` array with the single Nebius entry — no Coarena/Groq fallback — keeping the existing `connectors`, `ownerKey`, `voice`, `pinecone`, `box` and `limits` blocks intact (the shape is shown in [`deploy/config.nebius.example.json`](../deploy/config.nebius.example.json); its placeholder connector ids are not meant to be pushed over a live config):

```json
"llm": [
  {
    "name": "Nebius Token Factory DeepSeek V4.1 Flash",
    "provider": "nebius",
    "model": "deepseek-ai/DeepSeek-V4.1-Flash-1017"
  }
]
```

The Sprites gateway connectors still power the optional tools around the LLM (Exa web search, Pinecone semantic recall, Deepgram/Groq voice, Box archive); the core language-model inference goes only to Token Factory.

**Setting `NEBIUS_API_KEY`.** The key is read from the Sprite `http` service's **environment** (`NEBIUS_API_KEY` by default; an entry may name another variable with `"apiKeyEnv"`). It is never written to `data/config.json` or committed. Register the service with the variable and restart it:

```bash
NODE_PATH="$(fly sprites exec -s cocoa -- sh -lc 'command -v node' | tr -d '\r' | tail -n1)"
fly sprites services register -s cocoa http --port 8080 --protocol http \
  --cwd /home/sprite/cocoa --restart always \
  -e NEBIUS_API_KEY="$NEBIUS_API_KEY" -- "$NODE_PATH" server.mjs
fly sprites services restart -s cocoa http
```

Or use `-f service.json`; see `fly sprites services register --help`. Note that re-running `deploy/03-push-and-serve.sh` rewrites `data/config.json` with the default Coarena/Groq list and replaces the `http` service definition without the key — re-apply the Nebius-only config and the `-e NEBIUS_API_KEY=…` registration afterwards. Free $25 Token Factory credits come from the [Nebius Builder Program](https://dev.nebius.com/builders) (approval can take up to 2 business days).

**How it works**

* `lib/llm.mjs` posts `{model, messages, tools, tool_choice, max_tokens, temperature}` straight to `https://api.tokenfactory.nebius.com/v1/chat/completions` with `Authorization: Bearer $NEBIUS_API_KEY`. Token Factory's API is OpenAI-compatible with function calling, so the agent loop and all tools work unchanged.
* Optional `"baseUrl"` (or `NEBIUS_API_BASE`) overrides the endpoint, e.g. a regional URL `https://api.tokenfactory.eu-south1.nebius.com/v1`. Requests use an `AbortController` timeout (504 on timeout), pass Token Factory HTTP statuses through, and return 503 **without any network call** when the key is missing.
* If the list has more than one entry, failover stays ordered: a Nebius error or missing key moves to the next provider. For a strict hackathon submission keep **only** the Nebius entry, so every runtime LLM call goes to Token Factory.
* Model ids come from the live catalog at https://tokenfactory.nebius.com/models (for example `deepseek-ai/DeepSeek-V4.1-Flash-1017` — the default here, `openai/gpt-oss-120b` or `zai-org/GLM-5.3-Flash` for cheaper options, `moonshotai/Kimi-K3.1-Pro` for a larger one). `/api/health` lists each provider with `provider: "nebius"` (`connector: null`) and shows its attempt counters under `provider.providers`.

**Tests**

```bash
node --no-warnings --test scripts/test.mjs
# → 81 tests, 81 pass, 0 fail (29 Dec 2026; baseline 76 on a65ecb9)
```

Three new cases in two tests cover the direct call with the env key and the tools payload preserved, a Token Factory 429 failing over, and a missing key never touching the network.

