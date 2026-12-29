# ☕ Cocoa — Inside Out

**My AI has a loose thread.** Cocoa wears what she remembers on a gloriously tacky Christmas sweater — clashing red-and-teal colour blocks, mismatched sleeves, a fringe that sways, blinking fairy lights and a wide-eyed mug pulling a silly face. **She gets tackier with every memory**: each saved fact adds another pompom and lights another bulb, and pulling a thread takes them away again. Turn the sweater inside out and the care label lists every saved fact, straight from the SQLite rows on her own [Fly.io Sprite](https://fly.io/sprites). Pull the pink thread to make her forget one thing — **the reminder she knitted beside it still rings.** *Forgot the cinnamon. Kept the promise.*

**She writes real files too.** Ask for a letter, a report, a spreadsheet or a pitch deck and Cocoa builds a genuine **Word (.docx)**, **Excel (.xlsx)**, **PDF (.pdf)** or **PowerPoint (.pptx)** file on her Sprite — then hands you a Documents card to download it. No npm packages: the file builders live in [`lib/docs.mjs`](lib/docs.mjs).

**And she reads yours.** Attach **your own** Word, Excel, PowerPoint, PDF, Markdown, CSV, JSON or plain-text file (the paperclip next to the composer, up to 4 MB) and Cocoa extracts its text on the Sprite, reads it — inlined into that turn, paged with `read_document` when it is long — and can summarise it, rewrite it or turn it into a brand-new document. No npm packages here either: the extractor lives in [`lib/extract.mjs`](lib/extract.mjs).

**Hack-mas 2026 entry for Fly.io** · built 26 December 2026 · revised 28 December 2026
**Live demo:** https://cocoa-cambj.sprites.app
**Code:** https://github.com/galuh1300d/hackmas-cocoa
**Demo video (44.2 s, vertical 1080×1920, Indonesian voice-over + captions — a short film rendered entirely in Blender: a 3D cocoa room, the real Cocoa UI on a floating phone with a cinematic zoom into the typing, and two cards that lift off the sweater; the UI was captured against the local server + scripted mock gateway):** [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4) · [storyboard with captions](demo/STORYBOARD.md) — “ingat ya, aku suka kayu manis di cokelat panas” → the reply lands, *ingatan tersimpan* → “buatkan presentasi PowerPoint tentang kopi nusantara” → a real `.pptx` card → *Cocoa. Teman kecil yang ingat.*

![Cocoa's sweater in falling snow with the saved-memory card floating beside it — a frame from the Blender-rendered demo film](demo/cocoa-demo-preview.jpg)

**Voice take (83.8 s, one continuous take on the live Sprite with its real connectors — Groq Whisper listens → Coarena answers → Groq Orpheus speaks aloud, then a real three-slide PowerPoint is saved to Box):** [`demo/cocoa-voice-take.mp4`](demo/cocoa-voice-take.mp4) · [storyboard](demo/STORYBOARD.md#voice-take--cocoa-voice-takemp4) — speak a question → transcript → reply → read aloud → a memory saved by voice stitches onto the sweater → turn her inside out → typed “three-slide PowerPoint … save it to my Box” → `.pptx` card + **Box · saved** chip.

![The three-slide deck saved to Box, with the reply rendered in bold and an inline code pill](demo/voice-take-preview.jpg)

![Cocoa turned inside out: the care label shows one saved memory, one pending reminder, the loose pink thread and the pull arrow](demo/screenshot.jpg)

*Turn the sweater inside out and the care label is the memory store: one saved memory, one reminder still set — drag the pink ball to the arrow or press **Pull to forget**. [Outside, after Knit](demo/knitted.jpg) · [after pulling cinnamon and the bell rings](demo/reminder-fired.jpg) · [a real PDF built on the Sprite](demo/documents.jpg) · [your own Word file attached, read and turned into a new PDF](demo/uploads.jpg) · [Mobile 390 px](demo/mobile.jpg)*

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

**Her voice:** the system prompt in [`lib/agent.mjs`](lib/agent.mjs) asks for a short, genuinely helpful answer first, then at most one funny, slightly dramatic line about her tacky sweater — a proud "another pompom for my masterpiece!" is welcome, a monologue is not.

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

| You attach | How Cocoa reads it (zero npm dependencies, all in [`lib/extract.mjs`](lib/extract.mjs)) |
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
* **Recorded on the live Sprite:** [`demo/cocoa-voice-take.mp4`](demo/cocoa-voice-take.mp4) (83.8 s, 1280×924, 12 fps, one continuous take — [storyboard](demo/STORYBOARD.md#voice-take--cocoa-voice-takemp4)). A headless Chromium guest on **https://cocoa-cambj.sprites.app** was fed two synthetic question clips (spoken by Groq Orpheus) through a fake microphone stream; Groq Whisper transcribes them (`/api/voice/transcribe` → `whisper-large-v3-turbo`, `language=en`), Coarena answers (`deepseek-v4-1-flash-1017`), and the page itself calls `/api/voice/speak` and plays the returned Groq Orpheus WAV — the reply audio in the video is the exact WAV the browser received (`tts-0.wav`, `tts-1.wav`, saved from the network response). The first voice turn asks for a cozy idea; the second says *“Please remember that I love cinnamon in my hot cocoa”* → `remember` → **1 MEMORY** on the sweater → inside out shows the saved row. Then a typed prompt asks for *a three-slide PowerPoint about three cozy winter drinks, saved to Box* → `make_document` + `save_to_box` → **three-cozy-winter-drinks.pptx** card and a **📦 Box · saved** chip linking to `app.box.com/file/2682557889494`. Captions are burned in; the only audio is the two question clips and the two reply WAVs.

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
| Built during Hack-mas | Built 26 December 2026; revised 27–28 December 2026 into **Cocoa — Inside Out** (same submitted entry, same live URL). |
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

## Tests: what was actually run

All local runs below were on 27 Dec 2026 against a throw-away data dir, a local server on `:8089` and the **scripted mock gateway** (`scripts/dev-mock-gateway.mjs`), except the real-provider smoke tests (section 4) which used the real Coarena and Exa APIs through the same server; the unit and API end-to-end counts were refreshed on 29 Dec 2026 after the per-session Box scoping change (same harness, same mock gateway). The live-Sprite checks in section 5 were run against `https://cocoa-cambj.sprites.app` on 27 Dec 2026 after the Inside Out build was released (commands in [`deploy/README.md`](deploy/README.md#checking-it-worked)).

**1. Unit + storage tests** (`node:test`, no network):

```bash
node --no-warnings --test scripts/test.mjs
# tests 81 · pass 81 · fail 0   (29 Dec 2026)
```

Covers: i18n defaults (English first, Indonesian opt-in), WIB/Asia/Jakarta date and briefing-today check, demo-message matching, session creation/resume/expiry/pruning, owner key timing-safe check, memory dedupe/cap, reminder validation, fire-exactly-once per session, stale reminder not fired late, **two child processes firing concurrently → one inbox entry**, persistence across DB reopen, **provider failure → `provider_down`, zero disk side effects**, a looping model does not re-run a repeated tool call, keeps the tool list on the wrap-up call (Groq `gpt-oss-120b` answers `Tool choice is none, but model called a tool` otherwise) and a failed wrap-up does not fail a turn whose tools already succeeded, search stitch dedupe, per-session reset isolation, chat concurrency/cooldown/window/day caps, tool quotas, tool validation errors in the visitor's language, legacy JSON import once into the owner only, corrupt legacy JSON left alone; for Inside Out: the same demo tool twice → one bell + one memory even before the final model reply, unpicking one fact while another fact and the reminder survive a reopen, provider failure after the first tool → retry finishes only the reminder, reversed tool order and a single missing tool converge, a pulled demo memory is never re-knitted and reset clears the loose thread, `contextVersion` follows memory and reset per session; and for **documents + providers**: a real Word, Excel, PDF and PowerPoint file built and checked part by part (OOXML/ZIP structure, XML escaping, slide count, bullet characters, 16:9 slide size, rejection of empty or oversized decks), `.pptx` text extraction in slide order, the ordered provider list is tried in config order — a Coarena HTTP 429 fails over to Groq with the same messages and tools, both providers' attempt/failure counts show up in the health summary, and when both are down the error is `provider_down` naming both providers; real DOCX / XLSX / PDF bytes (ZIP local headers + XML parts, `%PDF-1.4` + xref + `%%EOF`), light-Markdown parsing, spreadsheet cell typing (numbers vs text vs booleans), XML-escaping of hostile text, filename sanitising, size/format validation errors, `make_document` through the tool dispatcher storing a row, per-session document isolation, the newest-24 retention and byte cap, document deletion on reset, and the document quota counter; and for **uploads**: real DOCX / XLSX / PDF bytes written by `lib/docs.mjs` are parsed back by `lib/extract.mjs` (headings, bullets, tables; sheet name + numeric cells; PDF lines), Markdown / CSV / JSON / plain text, refused files (legacy `.doc`, `.exe`, a zip renamed `.txt`, a non-PDF named `.pdf`, a scanned PDF with no text), file-name sanitising (`../../etc/passwd.txt` → `passwd.txt`), upload size/type/empty errors, storing an upload with `source: 'uploaded'` and extracted text, per-session isolation, `read_document` through the tool dispatcher (offset/limit paging, `next_offset`, end-of-document, another session's id refused), and the upload text inlined into the user message by `attachmentContext`; and for **voice + semantic memory**: audio content types normalised and non-audio refused, Deepgram listen path follows the session language (id/en), speak path picks Aura-2 on `/v1/speak` for English and Flux on `/v2/speak` for Indonesian (`speakModelFor` string / per-language map / fallback), transcript + duration + confidence parsing, `cleanSpeakText` strips markdown/links/code and cuts at a sentence, gateway `binary` fetch returns audio bytes without JSON parsing, voice and semantic-memory quotas separate from chat turns, plus the Pinecone namespace path / query / delete helpers, and the Groq voice helpers (Whisper filename per recorded type, Orpheus voice setting with the `autumn` fallback, `verbose_json` transcript parsing, sentence-first chunking to ≤200 chars, WAV chunk joining with both RIFF sizes patched, and the multipart FormData upload); and for **the Box archive**: readiness, folder-name sanitising and the multipart upload body (attributes before file, quotes never break the part header, binary bytes untouched), the `Cocoa` folder is found in the owner's root / created once on first use / remembered for the process / pinned by `folderId`, an upload goes to `/upload/files/content` as `multipart/form-data` with a random `----cocoa-…` boundary and the stored bytes match, a name Box already holds (`409 item_name_in_use`) is retried as `name (2).ext` without touching the first file, listing the folder, searching the account, downloading by id, refusal of a missing file, a bad id and a file Box reports over 4 MB (checked before the content call), `save_to_box` / `box_files` / `box_read` through the tool dispatcher (newest document by default, another session's document id refused, paging with `offset`/`limit` + `next_offset`, plain-text and Word files read back, unsupported types and missing connector / Box outage return friendly errors without throwing), and the separate Box save / list / read quotas.

**2. API end-to-end tests** (`scripts/e2e.mjs` — HTTP against a running server, fresh random guest sessions per run, cleaned up in `finally`):

```bash
# local server + script-mode mock gateway + today's briefing + owner key
COCOA_OWNER_KEY=… MOCK_ADMIN_URL=http://127.0.0.1:9999 node scripts/e2e.mjs http://127.0.0.1:8089
# 310 passed, 0 failed, 0 skipped   (29 Dec 2026; Cleanup: reset 13 guest session(s) created by this run)
```

What the first 11 sections prove: `/api/health` reports the process up and **every configured connector connected**; the UI is served; a fresh guest gets an **English** session with an isolated `cocoa_sid=g_…` cookie and an empty sweater; direct-write validation; **two guests never see each other**; one real chat turn calls `remember`, `web_search` (Exa) and `set_reminder`; a second concurrent turn in the same session is rejected with a friendly 429; the reminder is matched **by the id created in this run** and appears in the inbox **exactly once, not before its due time**; inbox ack; the guest sees no owner briefing; with `COCOA_OWNER_KEY`, `POST /api/owner` enters the owner session and today's (WIB) briefing is present; reset wipes only that session.

Sections 12–13 are **Inside Out**, and they inspect what the gateway actually received:

* fresh guest sees the exact Knit prompt; Knit → 200 through the agent loop; `remember` saved the cinnamon memory, `set_reminder` set “Stir your cocoa” (never the food fact), both tagged `demo`; the 20-second bell starts at tool time; the Knit prompt reached the model word-for-word;
* second Knit press is cached (no second model turn, same ids, same due time);
* a second guest F has its own memory + reminder;
* pull (`DELETE /api/memory/<id>`) removes exactly one memory, leaves no memory stitch, **leaves the bell with the same id and time**, and marks the loose thread as pulled;
* a recipe search after the pull returns real-shaped Exa sources; the Exa query does **not** carry the pulled cinnamon preference; **no model payload after the pull mentions cinnamon** (system prompt, history or tool results); a star stitch appears only for the returned source;
* a stale tab replaying the old transcript gets `historyAccepted: false` and its stale history is **not** sent to the model; the same tab on the current version keeps its new transcript (`historyAccepted: true`) — positive control; the pulled fact is still absent;
* replaying the Knit prompt from a stale tab does not re-create the memory and says the pulled thread stays out;
* **close the tab**: the 15 s heartbeat delivers the bell to the inbox exactly once, not early, with the text “⏰ Reminder: Stir your cocoa”; **reopen with the same cookie**: same session, still zero memories, the same inbox entry, the reminder recorded as fired (not re-scheduled), the fired stitch stays, the demo state still says pulled + delivered; a new turn from the reopened tab never mentions the pulled fact; D's reset clears memory, bells, inbox and the pulled-thread marker without touching guest F.

Section 14 is **documents** (runs in every mode, mock or live):

* a guest asks for a Word file, then an Excel spreadsheet, then a PDF, then a PowerPoint presentation; each turn calls `make_document` and the response's `toolEvents` carry the document id, kind, title, sanitised filename, MIME type, size and `downloadUrl`;
* `/api/state` lists **exactly** the documents created, newest first, with metadata only (no bytes, no path); another guest's state lists zero documents;
* the owner downloads each file with the session cookie → `200`, correct content type (`…wordprocessingml.document`, `…spreadsheetml.sheet`, `application/pdf`, `…presentationml.presentation`), `Content-Disposition: attachment; filename="….docx|xlsx|pptx|pdf"`, `cache-control: private, no-store`, `X-Content-Type-Options: nosniff`; downloaded bytes equal the card's size and start with the real file signature (`PK\x03\x04` for docx/xlsx, `%PDF-` … `%%EOF` for the PDF); `HEAD` returns the headers with an empty body;
* the same URL from another guest, without a cookie, with an unknown id, with path traversal (`../`) or with malformed percent-encoding → `404` (never `500`);
* reset deletes that guest's documents and the old download link stops working, without touching the other guest.

Section 15 is **uploads** (runs in every mode, mock or live; 84 checks):

* refusals never store a file and come back with a code: no name → `upload_name`, empty → `upload_empty`, `.doc`/`.exe`/non-PDF `.pdf`/zip-as-`.txt` → `upload_bad_type`, a text-less PDF → `upload_no_text`, 4 MB + 1 byte → `413 upload_too_large`; after all of them the documents list is still empty;
* a real Word (`Notulen Rapat.docx`), Excel (`Anggaran Mingguan.xlsx`), PowerPoint (`Presentasi Kopi Nusantara.pptx`), PDF (`Resep Cokelat Hangat.pdf`), Markdown and CSV file are uploaded → `201` with kind, name kept, derived title, size, `source: "uploaded"`, `chars > 0`; the owner downloads each original byte-identically with the right MIME type, `attachment; filename="…"`, `no-store`, `nosniff`, and `HEAD` returns the size with an empty body; another guest gets `404` for each;
* `/api/state` lists exactly the uploads, newest first, with `chars` and no text/bytes/path; the other guest's state lists zero;
* `../../etc/passwd.txt` is stored under a flat name (`passwd.txt`), downloads as an attachment only for its owner;
* a chat turn with `uploadIds: [notulen.id]` returns the attachment echo, the model calls `read_document` (public event: document id, total chars, `next_offset: null`, **no `text` field**), the answer quotes the document's content, and `make_document` produces a brand-new PDF summary whose download starts with `%PDF-`; the uploads are still listed beside the new summary;
* with the mock gateway, the payload inspection proves the attached document text was inlined into the user message, the `read_document` tool result carried the text back, and `read_document` was offered as a tool on that turn;
* another guest attaching somebody else's upload id gets `400 empty`, and still cannot download the upload (`404`);
* the ✕ on a pending chip: `DELETE /api/documents/<id>` discards an unsent upload (`200`, gone from state, link `404`), another guest's delete gets `404` and the file stays; an unknown id → `404`;
* reset wipes the guest's uploads and the old download link → `404`, without touching the other guest.

Section 16 is **voice + semantic memory** (33 checks: the first 10 run in every mode — including one real Groq Orpheus `/audio/speech` on the live Sprite — and the remaining 23 with the scripted gateway):

* refusals: text/plain uploaded as audio → `400 voice_bad_type`, an empty clip → `400 voice_empty`, 2 MB + 16 bytes → `413 voice_too_large`, whitespace-only speak text → `400 speak_empty`, malformed JSON → `400`;
* `POST /api/voice/speak` returns `200 audio/wav` bytes (Groq Orpheus for English, RIFF header) with `cache-control: no-store` and `X-Content-Type-Options: nosniff`; the page ships the microphone button (`#mic`) and `app.js` posts to `/api/voice/transcribe`;
* with the scripted gateway: an English clip is transcribed through Groq Whisper (`audio/transcriptions`, `whisper-large-v3-turbo`, `language=en`, `verbose_json`), the reply is spoken by Groq Orpheus (`audio/speech`, `canopylabs/orpheus-v1-english`, voice `autumn`, WAV), a long reply is split into ≤200-char Orpheus requests joined into one WAV, and Deepgram is never called for an English clip or reply; the response carries `seconds`, `confidence` and `lang`; silence → `422 voice_no_speech`;
* the transcript sent as a chat turn calls `remember` with `semantic: true` and stores a vector through the Pinecone connector (`embed` with `input_type: passage` then `upsert` into this session's namespace); the fact shows in `/api/state`;
* *“What do you remember about cinnamon?”* calls `recall_memory`, which embeds the query (`input_type: query`) and queries **only this session's namespace**; the match comes back with score + text and the reply mentions the remembered fact;
* another guest's recall finds nothing and queries their own namespace; pulling the fact deletes its vector (`delete` with the memory id) and recall no longer returns it; reset deletes the whole namespace (`deleteAll`);
* an Indonesian session transcribes with `language=id` and speaks through the Flux voice: the gateway receives `v2/speak` with `model=flux-dewi-id`; a Flux model requested on `/v1/speak` is refused by the mock exactly as Deepgram refused it live;
* the speak request carries the markdown-cleaned text (no `**`, URLs or link targets) — checked against what the gateway received.

Section 17 is **the Box archive** (scripted gateway emulating Box):
* the page ships the **Open in Box** chip strings in both languages; `save_to_box` with no document in the session → `no_document`, not a crash;
* Cocoa builds a Word document, then `save_to_box` uploads it: the result carries the Box file id, name, size and an `app.box.com/file/<id>` link, and the folder is `Cocoa`; the reply tells the guest it was saved to Box;
* the gateway received a **real multipart upload** (attributes JSON with `parent.id`, then the file part with bytes > 0) and the folder was looked up in the owner's root first (`GET /2.0/folders/0/items`);
* `box_files` lists only the files this session saved (`scope: "session"`, answered locally — no Box request); with a query it filters those names; `/2.0/search` is never called;
* a second guest that asks to read the first guest's file gets `not_found`, and the Box gateway receives no request for it;
* `box_read` of the guest's own file fetches metadata then `/2.0/files/<id>/content`, extracts the Word text, and the reply quotes the file; the bytes are the ones the connector returned;
* resetting the guest wipes their Cocoa session and its Box records but **does not delete Box files** (Box is the owner's archive, not guest storage); afterwards the same guest gets `not_found` without a Box request.

**3. Real browser checks** (headless Chromium over CDP, against the local server + mock gateway — not against production):

* Desktop 1280×900 and mobile 390×844: clicked **Knit my first reminder**, saw the countdown; turned the sweater inside out with **↻ Turn inside out**, cancelled a drag (nothing removed), dragged the pink ball to the arrow → **“One thread gone. Bell intact.”**, the concept line **“Forgot the cinnamon. Kept the promise.”**, `00 MEMORY · 1 PENDING`, the empty care label, the marshmallow/bell state after a real wait, **and reloaded to see the sweater restored without the memory and the delivered inbox entry**; opened the star patch evidence; pulled a personal (non-demo) memory via **Pull to forget** with the confirm dialog; switched EN → ID.
* Mobile: touch-dragged the spool, used the button pull, checked no horizontal overflow (`scrollWidth === innerWidth`) and translated labels.
* **57 checks passed, 0 failed; browser console: 0 errors / 0 exceptions** on both viewports.
* **Tacky-sweater visual pass (29 Dec 2026, Playwright WebKit, local server + mock gateway):** screenshots at 1280×900 and 390×844 in EN and ID, each through empty → Knit → inside out → pulled, plus a 4-memory sweater: no horizontal overflow on mobile, the care label still reads `00 MEMORY / 1 PENDING` after the pull, and the bell row stays **Still set**. With the ornaments, 5 of the 27 tacky pieces show at 0 memories (3 bulbs, 2 pompoms) plus 40 fringe strands; each of the first 7 memories adds one bulb and one pompom (7 memories → 10 bulbs, 9 pompoms), memories 8–15 add one more pompom each until all 27 show. Under `prefers-reduced-motion: reduce` the bulbs and fringe report `animation: none` and the bulbs stay at opacity `1` (measured in WebKit with the media feature emulated). The screenshots show the sweater inside the page; the page itself serves no inline `style` attributes (CSP `style-src 'self'` is intact).
* **Documents UI (17 checks, 0 failed, 0 console errors):** desktop 1280×900 and mobile 390×844 — a fresh guest sees the documents panel hidden; after a chat turn a download card appears in the chat bubble and in the **Documents from Cocoa** panel with title, kind, filename, size and a Download call-to-action; fetching the card's link returns the real docx/xlsx bytes; a second document lists newest first; a **reload** restores the same cards from `/api/state`; **Start over** hides the panel and clears the cards; on mobile the card fits the viewport with no horizontal overflow (`scrollWidth === innerWidth`); switching to Indonesian re-renders the panel as **Dokumen dari Cocoa** with translated kind and **Unduh**.
* **Uploads UI (24 checks, 0 failed, 0 console errors):** desktop 1280×900 and mobile 390×844, real file input through CDP — the paperclip button has an accessible label and the file picker accepts Word, Excel, PDF, text, CSV and JSON; picking a `.docx` shows a pending chip with name, kind and size and a ✕ labelled for screen readers; sending it keeps a copy of the chip in the user bubble and clears the pending row; Cocoa's reply quotes the attached file, shows a `📖 document read` chip, and the new PDF card appears in the bubble while the upload sits in the Documents panel marked **attached by you** with an **Open** link that returns the original `.docx` bytes; a `.txt` is accepted too; the ✕ removes a pending file before it is sent (and the server discards it); an `.exe` is refused with a readable error and nothing pending; reload restores both documents; Indonesian shows translated labels; mobile: attach button visible, no horizontal overflow with a pending chip and after sending, sending with only an attached file fills the default prompt and the model reads it.
* Screenshots: [`demo/screenshot.jpg`](demo/screenshot.jpg) (inside, after Knit), [`demo/knitted.jpg`](demo/knitted.jpg) (outside, after Knit), [`demo/reminder-fired.jpg`](demo/reminder-fired.jpg) (after the pull and the bell), [`demo/documents.jpg`](demo/documents.jpg) (a PDF Cocoa built and its download card), [`demo/uploads.jpg`](demo/uploads.jpg) (your own Word file attached, read with `read_document`, and turned into a new PDF), [`demo/mobile.jpg`](demo/mobile.jpg) (390×844, inside).
* The 44.2 s demo film was rendered entirely in **Blender** (EEVEE, 1080×1920 @ 30 fps, 1,326 frames): a 3D cocoa room — mug, sweater, string lights, falling snow — with the real Cocoa mobile UI captured from the local build mapped onto a floating phone portal, a camera that zooms down to the typing, and two frosted cards that rise from memory; Indonesian captions, a synthetic Indonesian voice-over (`id-ID-GadisNeural` via edge-tts) and a synthesized music bed + SFX, mastered to −14 LUFS / −1.5 dBFS. The UI in it was captured at 30 fps via `Page.startScreencast` (1,058 frames, 35.3 s) against the local server + scripted mock gateway. See [demo/STORYBOARD.md](demo/STORYBOARD.md).
* The 83.8 s **voice take** ([`demo/cocoa-voice-take.mp4`](demo/cocoa-voice-take.mp4)) was recorded the same way — `Page.startScreencast`, 12 fps, 935 UI frames from one 79.7 s session against the **live** Sprite (not the mock), no cuts, no sped-up sections — with a 2.7 s title card, a 3.2 s outro and a caption band under every frame (1005 frames total). Two bugs found during earlier takes were fixed and deployed before the final take: a state poll landing mid-turn no longer wipes the transcript, and reply bubbles render `**bold**`, `*italic*` and `` `code` `` as DOM. The `make_document` prompt and tool description now say that a requested slide count is the whole deck (a cover counts as one), so *“three-slide PowerPoint”* produces exactly 3 slides — verified live (`unzip -l` → `ppt/slides/slide1..3.xml`).

**4. Real-provider smoke tests — Coarena `deepseek-v4-1-flash-1017` + real Exa** (27 Dec 2026, local Cocoa server + proxy-mode mock gateway forwarding to `https://coarena.ai/api/v1` with the real key; the same request shape the Sprites gateway sends):

* **Model probe:** `GET /models` listed 8 models, all with `tools: true`. Three were probed with a live `POST /chat/completions` tool-calling test: **`deepseek-v4-1-flash-1017`** (≈1.0 s; `tool_choice: auto` → `finish: tool_calls` with a real call, correct follow-up, `required` honoured, `none` answered without a call) and **`gpt-6-luna`** (≈0.7 s; same results) passed; `gpt-6-1-terra` hit the free-tier limit of 10 requests/minute before it could be evaluated. `deepseek-v4-1-flash-1017` is the configured primary; Groq stays as fallback.
* **Documents in one turn:** the Indonesian prompt *“Buatkan tiga dokumen sekaligus … (1) dokumen Word … (2) file Excel … (3) file PDF …”* → one turn, **3 `make_document` calls** (`surat-lamaran-barista.docx` 3 885 B, `daftar-belanja-mingguan.xlsx` 3 674 B, `resep-cokelat-hangat.pdf` 1 958 B), a warm Indonesian summary listing all three filenames, and every download returned `200` with bytes matching the card size. All three files were opened in macOS Quick Look: the Word letter renders as a formatted letter, the Excel sheet as a styled table with a numeric total, the PDF as an A4 recipe with headings, bullets, page footer. Log: `/tmp/cocoa-real-doc-test1.log`.
* **Inside Out through Coarena:** the exact Knit prompt → `200` in **3.3 s**, tools `remember` + `set_reminder` (cinnamon saved, reminder “Stir your cocoa” ≈20 s ahead), warm reply with the WIB time; the recipe prompt → `200`, `web_search` + `read_page` through **live Exa**, real sources cited; a free chat turn → `200`, `remember` (favourite cake) plus a friendly answer. Log: `/tmp/cocoa-real-agent-test1.log`.
* **Live gateway payload-inspection checks were not repeated here** — this was a local proxy run, not the Sprite gateway.

**5. Live Sprite checks** — `https://cocoa-cambj.sprites.app`, 27 Dec 2026: first after releasing commit `d0ea273` (Inside Out; `/api/health` reported `process: "up"`, `startedAt: 2026-12-27T08:25:05.832Z`), then after releasing `a5addc9` (documents + Coarena; `startedAt: 2026-12-27T09:14:54.238Z`):

```bash
COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app
# 96 passed, 0 failed, 7 skipped   (Cleanup: reset 5 guest session(s) created by this run)
```

* `/api/health`: `ok: true`, `gateway: "ok"`, both connectors `state: "connected"` — `llm` (Groq `gpt-oss-120b` via custom API connector) and `exa` (Exa search) — and after the run the provider summary showed **8 attempts, 8 successes, 0 failures**.
* The 7 skipped checks are the mock-gateway payload inspections (no `MOCK_ADMIN_URL` on the Sprite); everything else ran against the real Sprite, real Groq and real Exa: free chat called `remember`, `web_search` (live Exa) and `set_reminder`; Knit through the agent loop saved the cinnamon memory and the 20-second bell; the 15 s heartbeat delivered the bell to the inbox exactly once; pulling the memory left the bell intact; a turn from the reopened tab still never mentioned the pulled fact; the owner key entered the owner session and today's (WIB) briefing was present.
* **Bug found on the first live run and fixed (`d0ea273`):** with commit `fc9b1be`, the free-chat turn failed at the agent's final wrap-up with `HTTP 400: Tool choice is none, but model called a tool`. The wrap-up call dropped the tool list after tool results, but Groq `gpt-oss-120b` still emitted a tool call, so the whole turn returned `provider_down`. `lib/agent.mjs` now keeps the tools list on the wrap-up call, does not re-run an identical repeated tool call within a turn, leaves a pure-repeat loop, and treats a wrap-up provider error as a fallback message instead of failing a turn whose tools already succeeded. `scripts/dev-mock-gateway.mjs` now mimics that Groq 400 after tool results, and a new unit test covers the loop/wrap-up provider.

**After the documents + Coarena release (`a5addc9`, 27 Dec 2026; `/api/health` reports `process: "up"`, `startedAt: 2026-12-27T09:14:54.238Z`):**

```bash
COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app
# 136 passed, 0 failed, 9 skipped   (Cleanup: reset 7 guest session(s) created by this run)
```

* `/api/health`: `ok: true`, `gateway: "ok"`, **three connectors `state: "connected"`** — `coarena` (Coarena DeepSeek v4.1 Flash), `llm` (Groq gpt-oss-120b) and `exa` (Exa search) — and `llm` lists **Coarena `deepseek-v4-1-flash-1017` first and Groq `openai/gpt-oss-120b` second**. After the run the provider summary showed **Coarena: 26 attempts, 26 successes, 0 failures; Groq: 0 attempts** — the fallback was never needed.
* The 9 skipped checks are the 7 mock-gateway payload inspections plus 2 document payload checks (the `make_document` tool schema is offered; the tool result carries the download URL). Everything else ran against the real Sprite, real Coarena and real Exa.
* **Section 14 (documents) passed live against Coarena:** the real model called `make_document` for Word, then Excel, then PDF; each card's metadata, download URL, content type, attachment filename, `cache-control: private, no-store`, `nosniff`, `HEAD` headers with an empty body, and the downloaded bytes (size + ZIP/PDF structure) were checked; another guest, an anonymous request, an unknown id and a traversal id all got `404`; `/api/state` listed exactly the created documents (metadata only, newest first); reset deleted them.
* **Two live-only test flakes found and fixed in `scripts/e2e.mjs` (the product was right):**
  1. *Simultaneous turns:* the first parallel pair of HTTPS chat requests could be serialized onto one connection, so with Coarena answering in ~1.3 s the second request reached the server after the 1.5 s cooldown had expired → both `200`. The check now warms the client's connection pool with two parallel `GET /api/state` calls first. A manual probe against the live Sprite confirmed the server then answers one `200` and one `429 code: busy` (without the warm-up, the second request got `429 code: cooldown`). One turn at a time per session is enforced by `lib/limits.mjs → tryChat`.
  2. *Malformed percent-encoding:* `GET /api/documents/%E0%A4%A` gets Cocoa's JSON `404` locally (the route catches `decodeURIComponent`), but on the live Sprite the edge proxy rejects the invalid URL itself with plain-text `502 Bad Gateway` before it reaches Cocoa. The check accepts `404` or that edge `502`, and asserts the body contains no document bytes.
* After the fix the live run was repeated: **136 passed, 0 failed, 9 skipped**. Local `scripts/e2e.mjs` against the scripted gateway still reports **151 passed, 0 failed, 0 skipped**.

**After the uploads release (`850bf98` + the test-only fix `9c3ce6d`, 27 Dec 2026; `/api/health` reports `process: "up"`, `startedAt: 2026-12-27T10:31:49.817Z`):**

```bash
COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app
# 209 passed, 0 failed, 12 skipped   (Cleanup: reset 9 guest session(s) created by this run)
```

* `/api/health`: `ok: true`, `gateway: "ok"`, the same three connectors `state: "connected"` — `coarena`, `llm` (Groq) and `exa`; `llm` still lists Coarena `deepseek-v4-1-flash-1017` first. After the run and the live smoke below, the provider summary showed **Coarena: 34 attempts, 34 successes, 0 failures; Groq: 0 attempts** — the fallback was never needed.
* The 12 skipped checks are local-only payload inspections: the 7 from Inside Out, 2 document payload checks and 3 upload payload checks (the `read_document` tool result carries text; the attached text is inlined; `read_document` is offered as a tool). Everything else ran against the real Sprite, real Coarena and real Exa.
* **Section 15 (uploads) passed live against Coarena:** a real Word, Excel, PDF, Markdown and CSV file uploaded → `201` with kind, name, size, `source: "uploaded"` and `chars > 0`; the owner downloaded each original byte-identically with the right MIME type, attachment filename, `no-store`, `nosniff` and `HEAD`; another guest got `404` for every one; refusals (no name, empty, `.exe`, legacy `.doc`, non-PDF `.pdf`, zip-as-`.txt`, text-less PDF, 4 MB + 1) never stored a file; the traversal-named upload was stored flat; an attached upload went through one chat turn where the real model called `read_document` (public event has no text, `next_offset: null`) and then `make_document`, producing a new PDF summary whose download starts with `%PDF-`; another guest attaching somebody else's upload id got `400 empty`; discarding an unsent upload by ✕ worked for its owner only; reset wiped the guest's uploads.
* **Live smoke after the run** (`live-smoke-upload.mjs`, real Coarena on the Sprite): uploaded `Notulen Rapat.docx` (3 477 B, 116 chars) → `201`; one chat turn with the attachment → `200` in 13.8 s, `toolEvents` = `read_document` (ok, 116 chars, `next_offset: null`) + `make_document` (`ringkasan-notulen-rapat-kopi.pdf`, 1 717 B, `%PDF-`), reply in English quoting the minutes; both downloads `200` with the right `Content-Disposition`; the uploaded file downloaded byte-identically; `reset` → `200`. Log: `/tmp/cocoa-io-live-smoke-upload.log`.
* **One live-only test fix (`9c3ce6d`, test-side — the product was right):** the check “the model called `read_document` on the upload and got its text” also required the *scripted mock's* verbatim phrase `/I read notulen-rapat\.docx/` in the reply. Live, Coarena paraphrased the answer (the `read_document` tool call itself returned the right document, 111 chars, `next_offset: null`), so the assertion now accepts either the mock phrase or a `read_document` event whose result carries the upload's name and `ok: true`.
* The live E2E first run was **208 passed, 1 failed (that one check), 12 skipped**; after the test fix it was **209 passed, 0 failed, 12 skipped**. Local `scripts/e2e.mjs` against the scripted gateway reports **227 passed, 0 failed, 0 skipped** with a seeded briefing and the owner key, and **224 passed, 0 failed, 1 skipped** without the key (owner-briefing check skipped).

**After the PowerPoint release (`2d5282b`, 27 Dec 2026; `/api/health` reports `process: "up"`, `startedAt: 2026-12-27T11:38:06.744Z`):**

```bash
COCOA_OWNER_KEY=… node scripts/e2e.mjs https://cocoa-cambj.sprites.app
# 226 passed, 0 failed, 12 skipped   (Cleanup: reset 9 guest session(s) created by this run)
```

* `/api/health`: `ok: true`, `gateway: "ok"`, the same three connectors `state: "connected"`; `llm` still lists Coarena `deepseek-v4-1-flash-1017` first and Groq `openai/gpt-oss-120b` second. After the run and the smoke below, the provider summary showed **Coarena: 20 attempts, 20 successes, 0 failures** (counted since the restart); Groq was not needed.
* **Section 14 (documents) passed live with the PowerPoint turn added:** the real model called `make_document` for Word, Excel, PDF and then a **PowerPoint** deck; the deck's card metadata, download URL, `Content-Type: application/vnd.openxmlformats-officedocument.presentationml.presentation`, `Content-Disposition: attachment; filename="….pptx"`, `cache-control: private, no-store`, `nosniff`, `HEAD` headers with an empty body and the downloaded bytes (size + ZIP structure) were checked; another guest got `404`.
* **Section 15 (uploads) passed live with a real `.pptx`:** the uploaded PowerPoint came back `201` with `kind: "pptx"`, its title derived from the file name, `chars > 0` and `truncated: false`; the owner downloaded it byte-identically with the presentation MIME type, attachment filename, `no-store`, `nosniff` and `HEAD`; another guest got `404`.
* **Live smoke** (`live-smoke-pptx.mjs`, real Coarena on the Sprite, in Indonesian): *“Tolong buatkan presentasi PowerPoint (pptx) berisi 4 slide pitch deck singkat untuk kedai kopi Kopi Nusantara…”* → `200` in 8.0 s, `toolEvents` = `make_document` (`pptx` → `kopi-nusantara-pitch-deck.pptx`, 11 548 B, 4 slides) + `remember`; download `200`, `application/vnd.openxmlformats-officedocument.presentationml.presentation`, `attachment; filename="kopi-nusantara-pitch-deck.pptx"`, bytes start with `PK` and contain `ppt/presentation.xml`; extracting the deck's own text gives the four slides (cover “Kopi Nusantara”, Masalah, Solusi, Penutup), and macOS Quick Look renders the cover (red spine, gold rule, title, subtitle, “Cocoa · Kopi Nusantara — Pitch Deck” footer). Then a real `.pptx` (`live-deck.pptx`, 11 022 B) was uploaded → `201`, `kind: "pptx"`, 351 chars extracted; one chat turn → `200` in 2.8 s, reply in Indonesian summarising the deck and calling `make_document` for `ringkasan-kopi-nusantara-2027.docx`; `reset` → `200`. Logs: `/tmp/cocoa-io-live-smoke-pptx.log`, `/tmp/cocoa-io-e2e-live-pptx.log`.

**Not covered / known gaps:** no automated test drives a real mobile Safari/Firefox. The mock gateway scripts the model's tool calls, so real-provider tool calling is exercised by the real-provider smoke tests (section 4, Coarena + Exa through a local proxy) and by the live E2E run against the Sprite (section 5); gateway payload inspection remains local-only. The Coarena free tier is small (10 requests/min, a small daily budget), which is why the second provider slot is a Groq fallback rather than removed.

> Note: `scripts/e2e.mjs` creates guest sessions and reminders (and, with the key, enters the owner session) — run it against production only intentionally; every guest session it makes is reset in `finally`.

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
docs/nebius-submission.md     Nebius AI Builder Hackathon: Devpost draft, rules checklist, demo-video script + shot list
LICENSE                       MIT (OSI license at the repo root)
demo/                         demo film (44.2 s, vertical, rendered entirely in Blender) + the 83.8 s one-take voice take on the live Sprite, screenshots, storyboard
```

**HTTP API:** `GET /api/health` (process, gateway, connector, provider-call status) · `GET /api/state` (this session's sweater, care label counts, demo state, context version, documents including uploads) · `POST /api/chat` (takes `uploadIds` for attached uploads) · `POST /api/uploads` (attach your own file; raw bytes, name in `X-Filename`) · `POST /api/lang` · `POST /api/memory` · `DELETE /api/memory/<id>` (pull a thread) · `POST /api/reminders` · `DELETE /api/reminders/<id>` · `POST /api/inbox/ack` · `GET /api/documents/<id>` (owner session only; `HEAD` supported; generated and uploaded files) · `DELETE /api/documents/<id>` (discard an unsent upload) · `POST /api/reset` · `POST /api/owner` · `GET /media/<file>`.

## Deploying to a Sprite

Everything is scripted in [`deploy/`](deploy/README.md):

1. `deploy/01-create-sprite.sh` — creates the `cocoa` Sprite and makes its URL public.
2. `deploy/02-create-connectors.sh` — idempotent: connectors that already exist are reused, only missing ones are created. It creates the custom/API-key connectors restricted to the `cocoa` Sprite: `cocoa-coarena` (custom API → Coarena, primary LLM), `cocoa-llm` (custom API → Groq, fallback + English voice; its access policy is widened to `/chat/completions`, `/models`, `/audio/transcriptions`, `/audio/speech`) and `cocoa-exa` (API-key → Exa). It also lists the three connectors connected once by the owner in the Sprites dashboard and scoped to `cocoa` — `deepgram` (voice), `pinecone` (semantic memory) and `box` (Box archive) — and stops with a pointer if one is missing. Box's access policy is kept to `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*` and `/upload/*` so `/2.0/search` is blocked at the gateway as well.
3. `deploy/03-push-and-serve.sh` — copies app files (including `demo/` for `/media/*`), writes `data/config.json` (connector ids, ordered model list, owner key — keeping the previous owner key and limits), registers the `http` service (`node server.mjs`) and restarts it.
4. `deploy/04-automation.sh` — installs `morning-briefing` (`0 7 * * *`, `Asia/Jakarta`) and `reminder-heartbeat` (`*/5 * * * *`).

The 27 Dec Inside Out revision went on top of the live Sprite with step 3 only: the existing `data/config.json` (connector ids, owner key), the SQLite database and the `deploy/04-automation.sh` schedulers stayed as they are. The later **documents + Coarena** revision uses steps 2 and 3: step 2 adds the `cocoa-coarena` connector without touching the existing two, step 3 pushes the new code and writes the two-provider `llm` list (Coarena primary, Groq fallback); the database schema gains a `documents` table on start. Details, checks and rollback in [`deploy/README.md`](deploy/README.md).

### Nebius Token Factory mode (direct inference)

> **Status: direct Token Factory calls, not via router.** When the `llm` list contains only the Nebius entry, every chat and document turn is sent straight from the Cocoa server to Nebius Token Factory (`POST https://api.tokenfactory.nebius.com/v1/chat/completions`) with `Authorization: Bearer $NEBIUS_API_KEY`. No Sprites connector, gateway or third-party router sits in between.

Cocoa's default configuration is unchanged: unless an `llm` entry opts in with `"provider": "nebius"`, Cocoa keeps using Coarena (primary) and Groq (fallback) through the Sprites gateway. The Nebius mode is what the [Nebius AI Builder Hackathon](https://nebiusaibuilderhackathon.devpost.com/) requires ([rules](https://nebiusaibuilderhackathon.devpost.com/rules): a runtime call to the Token Factory inference API **directly**, not through a third-party router or provider). The submission checklist, Devpost draft and demo-video plan are in [`docs/nebius-submission.md`](docs/nebius-submission.md).

**Live demo:** https://cocoa-cambj.sprites.app — the same Sprite and URL. It serves in Nebius-only mode once the owner sets `NEBIUS_API_KEY` and switches the Sprite's `data/config.json` to the Nebius-only provider list below; the code on this branch is ready for that.

**Nebius-only config.** In the Sprite's `data/config.json`, replace the `llm` array with the single Nebius entry — no Coarena/Groq fallback — keeping the existing `connectors`, `ownerKey`, `voice`, `pinecone`, `box` and `limits` blocks intact (the shape is shown in [`deploy/config.nebius.example.json`](deploy/config.nebius.example.json); its placeholder connector ids are not meant to be pushed over a live config):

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

## License

MIT © 2026 Galuh — see [LICENSE](LICENSE).

## Hack-mas submission

Submitted through the official Hack-mas form on **26 December 2026, 22:47 WIB** as *Cocoa — The Sweater That Remembers You*. The form cannot be edited afterwards; the 27 December **Cocoa — Inside Out** revision is a code, docs and demo update to the same entry and the same live URL, before the 2 January 2027 15:00 WIB deadline.

* **Agent:** Cocoa — Inside Out (submitted as Cocoa — The Sweater That Remembers You)
* **Tagline:** *My AI has a loose thread.* — *Forgot the cinnamon. Kept the promise.*
* **What it does:** a cozy personal agent on her own Fly.io Sprite who remembers facts on her disk and wears them on a living Christmas sweater; turned inside out, the sweater's care label is the memory store, and pulling a thread makes her forget one fact while the reminder still rings. She searches the web through the Exa connector, writes a 07:00 WIB morning briefing for her owner via a Sprites automation, listens and reads aloud through voice connectors, recalls facts semantically through Pinecone, archives documents in Box, and builds real **Word, Excel, PDF and PowerPoint** files on her Sprite for the visitor to download — while model, search, voice and Box keys stay in Fly.
* **Sprites connectors used (current build, six):** `cocoa-coarena` (custom API connector → Coarena `deepseek-v4-1-flash-1017`, primary LLM), `cocoa-llm` (custom API connector → Groq `openai/gpt-oss-120b`, fallback LLM + English voice: Whisper listen, Orpheus speak), `cocoa-exa` (official Exa API-key connector → `web_search` / `read_page`), `deepgram` (official Deepgram connector → Indonesian voice + fallback transcription/read-aloud), `pinecone` (official Pinecone connector → embeddings + `cocoa-memory` index for semantic recall) and `box` (official Box OAuth connector → `save_to_box` / `box_files` / `box_read`, scoped to the `Cocoa` folder; no whole-account search). The 26 December submission used `cocoa-llm` + `cocoa-exa`; `cocoa-coarena`, `deepgram`, `pinecone` and `box` were added to the same live Sprite on 27 December.
* **Code:** https://github.com/galuh1300d/hackmas-cocoa
* **Demo:** https://cocoa-cambj.sprites.app — videos: [`demo/cocoa-demo.mp4`](demo/cocoa-demo.mp4) (44.2 s, vertical, rendered in Blender — UI from local + mock) · [`demo/cocoa-voice-take.mp4`](demo/cocoa-voice-take.mp4) (83.8 s, live Sprite: Whisper → Coarena → Orpheus, a real three-slide .pptx saved to Box)
* **Share post:** https://x.com/galuh1300d/status/2136850619835277635 (tagged [@flydotio](https://x.com/flydotio) on X)

The initial 26 December submission (Indonesian UI, JSON-file store, 53 s video) is preserved in git at commit [`b149c1c`](https://github.com/galuh1300d/hackmas-cocoa/commit/b149c1c) and its video at [`b149c1c:demo/cocoa-demo.mp4`](https://github.com/galuh1300d/hackmas-cocoa/blob/b149c1c/demo/cocoa-demo.mp4).
