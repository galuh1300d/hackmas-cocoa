// Cocoa — the tools she can call. Every tool receives the server-derived
// session context ({ sid, lang, limiter }); the model never supplies a session.
// Memory, reminders and documents live on the Sprite's own disk; web_search
// and read_page go through the Exa connector gateway; save_to_box, box_files
// and box_read go through the Box connector gateway (the owner's Box archive).
import { loadConfig } from './config.mjs';
import { gatewayFetch } from './gateway.mjs';
import { boxReady, listBox, uploadToBox, downloadBoxFile, boxFileInArchive, boxFileUrl, BOX_LIST_MAX } from './box.mjs';
import { msg, formatWhen, TZ } from './i18n.mjs';
import { buildDocument, DOC_FORMATS } from './docs.mjs';
import { pineconeReady, upsertMemory, deleteMemories, recall } from './pinecone.mjs';
import {
  addMemory,
  listMemory,
  removeMemory,
  addReminder,
  findDemoReminder,
  listReminders as upcomingReminders,
  recordSearchStitch,
  addDocument,
  getDocument,
  listDocuments,
  recordBoxFile,
  listBoxFiles,
  getBoxFile,
} from './store.mjs';
import { getSession } from './sessions.mjs';
import { extractDocument, classifyUpload } from './extract.mjs';
import { KNIT_REMINDER, KNIT_DELAY_MS } from './demo.mjs';

export const CATEGORIES = ['people', 'preference', 'habit', 'important', 'other'];

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'remember',
      description:
        'Save one long-term fact about the user (name, people close to them, preferences, habits, important plans). Call this whenever they tell you something worth remembering next time.',
      parameters: {
        type: 'object',
        properties: {
          fact: { type: 'string', description: 'One short, clear sentence of fact.' },
          category: { type: 'string', enum: CATEGORIES, description: 'Kind of fact.' },
        },
        required: ['fact'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget',
      description: 'Delete one fact from memory by its id.',
      parameters: {
        type: 'object',
        properties: { memory_id: { type: 'string' } },
        required: ['memory_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_reminder',
      description:
        'Schedule a reminder. Cocoa delivers it into the conversation automatically when the time comes, even if the user closed the tab.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'What to remind the user about.' },
          when_iso: { type: 'string', description: 'Reminder time as ISO 8601 with timezone, e.g. 2026-12-27T20:31:00+07:00.' },
        },
        required: ['text', 'when_iso'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_reminders',
      description: 'List the reminders that have not fired yet.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'make_document',
      description:
        'Create a real, downloadable file on the user\'s Sprite and show it as a Documents card: Word (.docx), Excel (.xlsx), PDF (.pdf) or PowerPoint (.pptx). Use this whenever the user asks for a document, letter, report, CV, note, recipe card, spreadsheet, budget, table, presentation, slide deck, pitch deck or any file they can download. Write the full content yourself in the arguments; the file is built locally on the Sprite.',
      parameters: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['docx', 'xlsx', 'pdf', 'pptx'],
            description: 'File format: docx = Word document, xlsx = Excel spreadsheet, pdf = PDF, pptx = PowerPoint presentation (slide deck).',
          },
          title: { type: 'string', description: 'Document title written at the top of the file and shown on the card.' },
          filename: { type: 'string', description: 'Optional download file name, e.g. "resep-cokelat-panas". The extension for the chosen kind is always added.' },
          content: {
            type: 'string',
            description:
              'For docx and pdf: the whole document body as text. Light Markdown is supported: "## Subheading" (1–3 #), "- bullet item", and blank lines between paragraphs. Use plain sentences; do not include the title again.',
          },
          sheet_name: { type: 'string', description: 'For xlsx: optional worksheet name (max 31 characters).' },
          columns: {
            type: 'array',
            items: { type: 'string' },
            description: 'For xlsx: optional header row labels, left to right.',
          },
          rows: {
            type: 'array',
            description:
              'For xlsx: the data rows. Each row is an array of cells in column order; cells may be text, numbers (as JSON numbers) or true/false. Compute any totals yourself and pass the result as a number — cells are stored as values, not spreadsheet formulas.',
          },
          slides: {
            type: 'array',
            description:
              'For pptx: the slides in order. The first slide with no bullets and a short subtitle is rendered as the cover. Each later slide is a title plus 3–6 short bullets. If the user asked for an exact number of slides, pass exactly that many slide objects — a cover counts as one of them. Built on a 16:9 widescreen deck with the Cocoa theme.',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Slide title, 2–8 words.' },
                subtitle: { type: 'string', description: 'Optional short line under the title (on a cover slide: the tagline or your name).' },
                bullets: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Slide bullet points, one short sentence each (max 10 per slide, ~25 words each). Leave empty for a cover or section-break slide.',
                },
              },
              required: ['title'],
            },
          },
        },
        required: ['kind', 'title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_document',
      description:
        'Read the text of a document in this session — one the user uploaded or one you made earlier. Uploads attached to the current message are already shown in that message; use this tool to read more of a long document or to re-read an earlier one.',
      parameters: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Document id like d_ab12cd34ef56. Omit to read the most recently uploaded document.' },
          offset: { type: 'integer', description: 'Character offset to start reading from (default 0).' },
          limit: { type: 'integer', description: 'Maximum characters to return (default 6000, max 8000).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_to_box',
      description:
        'Save a document from this conversation into the Cocoa Box archive — the "Cocoa" folder in the Box account connected to this Sprite (through the Box connector). The save is recorded for this session only, so only this session can list or read it back. Use it when the user asks to save, keep, back up, archive or upload a document to Box, or after making a document they want in their Box. By default it saves the newest document in this conversation; pass document_id to choose another one.',
      parameters: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Document id like d_ab12cd34ef56. Omit to save the newest document (made or uploaded) in this conversation.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'box_files',
      description:
        'List or filter the Box files saved by this conversation. A guest session sees only the files it saved itself; the owner sees the contents of the "Cocoa" folder. Without a query it lists them; with a query it filters those files by name. It never searches other Box folders or the rest of the account. Returns file ids, names and links — use box_read to read one.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional keywords matched against the file names in this session\'s own Box list. Omit to list them all.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'box_read',
      description:
        'Read the text of a Box file saved by this conversation (Word, Excel, PowerPoint, PDF, text, Markdown, CSV or JSON). Only file ids returned by box_files or save_to_box for this session can be read; any other id is not found. Returns a slice of the text plus next_offset — call it again with offset to continue reading.',
      parameters: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'The Box file id, e.g. 2682418112913.' },
          offset: { type: 'integer', description: 'Character offset to start reading from (default 0).' },
          limit: { type: 'integer', description: 'Maximum characters to return (default 6000, max 8000).' },
        },
        required: ['file_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'recall_memory',
      description:
        'Semantic search over the facts you already saved about this user (Pinecone). Use it when memory is long or their wording may not match the saved sentence — e.g. "what do they like to drink?".',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What you are trying to remember, in natural language.' },
          top_k: { type: 'integer', description: 'How many facts to return (1–8, default 4).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the web for current information (news, prices, schedules, recent facts). Returns titles, URLs and text snippets.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keywords.' },
          num_results: { type: 'integer', description: 'Number of results (1–5), default 3.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_page',
      description: 'Fetch the text of a web page by URL.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'URL of the page to read.' } },
        required: ['url'],
      },
    },
  },
];

function errorFor(err, lang) {
  switch (err.code) {
    case 'fact_required':
      return msg('factRequired', lang);
    case 'text_required':
      return msg('reminderTextRequired', lang);
    case 'when_invalid':
      return msg('reminderWhenInvalid', lang);
    case 'when_past':
      return msg('reminderWhenPast', lang);
    default:
      return err.message || 'error';
  }
}

function normalizeDocKind(value) {
  const k = String(value || '').toLowerCase().trim();
  if (['docx', 'word', 'doc', 'document'].includes(k)) return 'docx';
  if (['xlsx', 'excel', 'xls', 'spreadsheet', 'sheet'].includes(k)) return 'xlsx';
  if (k === 'pdf') return 'pdf';
  if (['pptx', 'ppt', 'powerpoint', 'presentation', 'presentasi', 'slide', 'slides', 'deck', 'slide deck', 'pitch deck'].includes(k)) return 'pptx';
  return null;
}

const DOC_ERRORS = {
  bad_format: 'Unsupported document format — use kind "docx", "xlsx", "pdf" or "pptx".',
  content_required: 'A Word, PDF or PowerPoint document needs some content — pass the text in the content argument or slides for a deck.',
  content_too_long: 'The document content is too long — shorten it and try again.',
  rows_required: 'An Excel spreadsheet needs at least one row — pass rows as an array of row arrays.',
  rows_too_many: 'The spreadsheet has too many rows for one file.',
  cols_too_many: 'The spreadsheet has too many columns for one file.',
  row_invalid: 'Each spreadsheet row must be an array of cells.',
  doc_too_long: 'The PDF is too long — shorten the content.',
  document_too_large: 'The document is too large to store — shorten it and try again.',
  slides_required: 'A PowerPoint presentation needs at least one slide — pass slides as an array of { "title": "...", "bullets": ["..."] }.',
  slides_too_many: 'The presentation has too many slides for one file — use at most 24 slides.',
  slide_invalid: 'Each slide must be an object with a title and an optional list of bullets.',
  bullets_too_many: 'One slide has too many bullet points — use at most 10 bullets per slide and split the rest into another slide.',
};

/** Accept rows written as objects keyed by column label as well as plain arrays. */
function normalizeRows(args) {
  let rows = args.rows;
  if (rows && !Array.isArray(rows) && typeof rows === 'object') rows = Object.values(rows);
  if (!Array.isArray(rows)) return rows;
  const objects = rows.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
  if (!objects.length) return rows;
  const cols = Array.isArray(args.columns) && args.columns.length ? args.columns.map(String) : Object.keys(objects[0]);
  return rows.map((r) => {
    if (Array.isArray(r)) return r;
    if (r && typeof r === 'object') return cols.map((c) => (r[c] !== undefined ? r[c] : null));
    return [r];
  });
}

/** Turn a Box / gateway / extraction failure into a warm message in the visitor's language. */
function boxErrorFor(err, lang) {
  const code = (err && err.code) || '';
  if (code === 'box_too_large' || code === 'upload_too_large') return msg('boxTooLarge', lang);
  if (code === 'upload_bad_type') return msg('boxBadType', lang);
  if (code === 'upload_no_text') return msg('boxNoText', lang);
  if (code === 'upload_invalid' || code === 'box_empty') return msg('boxInvalid', lang);
  if (code === 'box_not_found' || (err && err.status === 404)) return msg('boxNotFound', lang);
  return msg('boxDown', lang);
}

/**
 * Who is asking for a Box tool? Only an explicit, server-supplied session
 * kind that matches the stored session may use Box. Anything unclear is denied
 * before a gateway request can go out.
 */
function boxSessionKind(ctx) {
  const kind = ctx && ctx.sessionKind;
  if (kind !== 'guest' && kind !== 'owner') return null;
  const sid = ctx && ctx.sid ? String(ctx.sid) : '';
  if (!sid) return null;
  const session = getSession(sid);
  if (!session || session.kind !== kind) return null;
  if (kind === 'guest' && session.expiresAt <= new Date().toISOString()) return null;
  return kind;
}

function boxForbidden(lang) {
  return { ok: false, code: 'box_forbidden', error: msg('boxForbidden', lang) };
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * @param {{sid: string, lang: 'en'|'id', limiter?: object, demo?: string|null}} ctx
 */
export async function runTool(ctx, name, rawArgs) {
  const { sid, lang } = ctx;
  let args = {};
  try {
    args = rawArgs ? (typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs) : {};
  } catch {
    args = {};
  }
  const cfg = loadConfig();
  const boxTool = name === 'save_to_box' || name === 'box_files' || name === 'box_read';
  const boxKind = boxTool ? boxSessionKind(ctx) : null;

  switch (name) {
    case 'remember': {
      try {
        const item = addMemory(sid, args.fact, args.category, { demo: ctx.demo === 'knit' });
        let semantic = false;
        if (!item.duplicate && pineconeReady(cfg)) {
          try {
            semantic = await upsertMemory(cfg, sid, item);
          } catch (err) {
            console.error('[pinecone] upsert failed:', err.message);
          }
        }
        return {
          ok: true,
          saved: { id: item.id, text: item.text, category: item.category, at: item.at },
          duplicate: Boolean(item.duplicate),
          semantic,
          note: 'Fact saved in Cocoa\'s memory on her Sprite.',
        };
      } catch (err) {
        return { ok: false, error: errorFor(err, lang) };
      }
    }
    case 'forget': {
      const n = removeMemory(sid, args.memory_id);
      if (n > 0 && pineconeReady(cfg)) {
        try {
          await deleteMemories(cfg, sid, [args.memory_id]);
        } catch (err) {
          console.error('[pinecone] delete failed:', err.message);
        }
      }
      return { ok: n > 0, removed: n };
    }
    case 'recall_memory': {
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'memory') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('memoryQuota', lang) };
      if (!pineconeReady(cfg)) return { ok: false, code: 'no_semantic', error: 'Semantic memory is not available right now.' };
      const query = String(args.query || '').trim().slice(0, 400);
      if (!query) return { ok: false, code: 'bad_query', error: 'A query is required.' };
      const saved = new Map(listMemory(sid).map((m) => [m.id, m]));
      let found;
      try {
        found = await recall(cfg, sid, query, { topK: Math.min(8, Math.max(1, Number(args.top_k) || 4)) });
      } catch (err) {
        return { ok: false, code: 'memory_down', error: msg('memoryDown', lang), detail: err.message.slice(0, 160) };
      }
      // Only facts still in the Sprite's own memory may surface (a deleted
      // vector that has not been removed yet can never come back this way).
      const matches = found
        .filter((m) => saved.has(m.id))
        .map((m) => {
          const row = saved.get(m.id);
          return { id: row.id, text: row.text, category: row.category, at: row.at, score: Math.round(m.score * 1000) / 1000 };
        });
      return { ok: true, query, count: matches.length, matches, engine: 'pinecone' };
    }
    case 'set_reminder': {
      // One-click demo retries must not create a second bell.
      if (ctx.demo === 'knit') {
        const existing = findDemoReminder(sid);
        if (existing) {
          return { ok: true, reminder: existing, when_local: formatWhen(existing.when, lang), timezone: TZ, duplicate: true };
        }
      }
      try {
        // The canonical demo asks for exactly 20 seconds. Start the timer when
        // the tool runs. Never copy a food preference into the independent bell.
        const item = ctx.demo === 'knit'
          ? addReminder(sid, KNIT_REMINDER[lang] || KNIT_REMINDER.en,
              new Date(Date.now() + KNIT_DELAY_MS).toISOString(), { demo: true })
          : addReminder(sid, args.text, args.when_iso);
        return { ok: true, reminder: item, when_local: formatWhen(item.when, lang, { seconds: true }), timezone: TZ };
      } catch (err) {
        return { ok: false, error: errorFor(err, lang) };
      }
    }
    case 'list_reminders': {
      const items = upcomingReminders(sid).map((r) => ({ ...r, when_local: formatWhen(r.when, lang) }));
      return { ok: true, reminders: items, timezone: TZ };
    }
    case 'make_document': {
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'doc') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('docQuota', lang) };
      const kind = normalizeDocKind(args.kind);
      if (!kind) return { ok: false, code: 'bad_format', error: DOC_ERRORS.bad_format };
      try {
        const built = buildDocument(kind, {
          title: args.title,
          content: args.content,
          filename: args.filename,
          columns: args.columns,
          rows: normalizeRows(args),
          sheet_name: args.sheet_name,
          slides: args.slides,
        });
        const saved = addDocument(sid, {
          kind: built.format,
          title: built.title,
          name: built.filename,
          mime: built.mime,
          bytes: built.bytes,
        });
        const label = DOC_FORMATS[built.format].label;
        const extra =
          built.format === 'xlsx'
            ? `${built.rows} rows × ${built.columns} columns`
            : built.format === 'pdf'
              ? `${built.pages} page${built.pages === 1 ? '' : 's'}`
              : built.format === 'pptx'
                ? `${built.slides} slide${built.slides === 1 ? '' : 's'}, ${built.bullets} bullet${built.bullets === 1 ? '' : 's'}`
                : `${built.blocks} blocks`;
        return {
          ok: true,
          document: {
            id: saved.id,
            kind: saved.kind,
            title: saved.title,
            name: saved.name,
            mime: saved.mime,
            size: saved.size,
            at: saved.at,
            downloadUrl: `/api/documents/${saved.id}`,
          },
          summary: `Created the ${label} file "${saved.title}" (${saved.name}, ${saved.size} bytes, ${extra}). It is stored on the user's Sprite and shown to them as a Documents card with a Download button. Tell them the file name and that they can download it there.`,
        };
      } catch (err) {
        return { ok: false, code: err.code || 'doc_failed', error: DOC_ERRORS[err.code] || err.message || 'could not build the document' };
      }
    }
    case 'read_document': {
      const docs = listDocuments(sid);
      const uploads = docs.filter((d) => d.source === 'uploaded');
      let id = typeof args.document_id === 'string' ? args.document_id.trim() : '';
      if (!id) id = (uploads[0] || docs[0] || {}).id || '';
      const doc = id ? getDocument(sid, id) : null;
      if (!doc) return { ok: false, code: 'not_found', error: 'No document with that id exists in this session.' };
      let text = doc.text;
      if (!text) {
        try {
          text = extractDocument(doc.kind, doc.bytes).text;
        } catch (e) {
          return { ok: false, code: e.code || 'no_text', error: 'No readable text found in that document.' };
        }
      }
      const total = text.length;
      const rawOffset = Number(args.offset);
      let offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
      const rawLimit = Number(args.limit);
      const limit = Number.isFinite(rawLimit) ? Math.min(8000, Math.max(200, Math.floor(rawLimit))) : 6000;
      if (offset > total) offset = total;
      const chunk = text.slice(offset, offset + limit);
      const next = offset + chunk.length < total ? offset + chunk.length : null;
      return {
        ok: true,
        document: { id: doc.id, name: doc.name, kind: doc.kind, source: doc.source, chars: total },
        offset,
        text: chunk,
        next_offset: next,
        total_chars: total,
        note: next ? `More text remains — call read_document again with offset ${next} if you need it.` : 'End of document.',
      };
    }
    case 'save_to_box': {
      if (!boxKind) return boxForbidden(lang);
      if (!boxReady(cfg)) return { ok: false, code: 'no_box', error: msg('boxDown', lang) };
      let doc = null;
      const wanted = typeof args.document_id === 'string' ? args.document_id.trim() : '';
      if (wanted) {
        doc = /^[a-z0-9_]+$/i.test(wanted) ? getDocument(sid, wanted) : null;
        if (!doc) return { ok: false, code: 'not_found', error: msg('boxNoDoc', lang) };
      } else {
        const newest = listDocuments(sid)[0];
        doc = newest ? getDocument(sid, newest.id) : null;
        if (!doc) return { ok: false, code: 'no_document', error: msg('boxNoDoc', lang) };
      }
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'box') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('boxQuota', lang) };
      try {
        const saved = await uploadToBox(cfg, { name: doc.name, mime: doc.mime, bytes: doc.bytes });
        recordBoxFile(sid, { id: saved.file.id, name: saved.file.name });
        return {
          ok: true,
          file: saved.file,
          folder: saved.folder,
          document: { id: doc.id, name: doc.name, kind: doc.kind },
          note: `Saved in the Box archive folder "${saved.folder.name}" (file id ${saved.file.id}) and recorded for this session. The user can open it at ${saved.file.url} or in their Box app.`,
        };
      } catch (err) {
        console.error('[box] save failed:', err.message);
        return { ok: false, code: err.code || 'box_down', error: boxErrorFor(err, lang), detail: String(err.message || '').slice(0, 160) };
      }
    }
    case 'box_files': {
      if (!boxKind) return boxForbidden(lang);
      if (!boxReady(cfg)) return { ok: false, code: 'no_box', error: msg('boxDown', lang) };
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'boxlist') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('boxQuota', lang) };
      const q = (typeof args.query === 'string' ? args.query : '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      try {
        if (boxKind === 'guest') {
          // Guests never list or search Box itself: only this session's own records.
          const out = listBoxFiles(sid, { query: q, limit: BOX_LIST_MAX });
          const files = out.entries.map((r) => ({ id: r.fileId, type: 'file', name: r.name, size: 0, updated: r.savedAt, url: boxFileUrl(r.fileId) }));
          return {
            ok: true,
            scope: 'session',
            folder: null,
            query: q || null,
            count: files.length,
            total: out.total,
            files,
            note: q ? `These are the Box files saved in this conversation whose names match "${q}".` : 'These are the Box files saved in this conversation.',
          };
        }
        const out = await listBox(cfg, { query: q });
        return {
          ok: true,
          scope: out.scope,
          folder: out.folder,
          query: out.query || null,
          count: out.entries.length,
          total: out.total,
          files: out.entries,
          note: q
            ? `These are the files in the Box folder "${out.folder.name}" whose names match "${out.query}".`
            : `These are the files in the Box folder "${out.folder.name}".`,
        };
      } catch (err) {
        console.error('[box] list failed:', err.message);
        return { ok: false, code: err.code || 'box_down', error: boxErrorFor(err, lang), detail: String(err.message || '').slice(0, 160) };
      }
    }
    case 'box_read': {
      if (!boxKind) return boxForbidden(lang);
      if (!boxReady(cfg)) return { ok: false, code: 'no_box', error: msg('boxDown', lang) };
      const fileId = typeof args.file_id === 'string' || typeof args.file_id === 'number' ? String(args.file_id).trim() : '';
      if (!fileId || !/^[0-9A-Za-z_-]{1,64}$/.test(fileId)) return { ok: false, code: 'bad_id', error: msg('boxNoDoc', lang) };
      // Guests: an id that is not in this session's SQLite records is not found,
      // and Box is never called for it. The owner's allow-list is checked below.
      if (boxKind === 'guest' && !getBoxFile(sid, fileId)) return { ok: false, code: 'not_found', error: msg('boxNotFound', lang) };
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'boxread') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('boxQuota', lang) };
      try {
        if (boxKind === 'owner') {
          const member = await boxFileInArchive(cfg, fileId);
          if (!member) return { ok: false, code: 'not_found', error: msg('boxNotFound', lang) };
        }
        const dl = await downloadBoxFile(cfg, fileId);
        let kind;
        let extracted;
        try {
          kind = classifyUpload(dl.file.name, dl.bytes).kind;
          extracted = extractDocument(kind, dl.bytes);
        } catch (e) {
          return { ok: false, code: e.code || 'box_bad_type', error: boxErrorFor(e, lang) };
        }
        const text = extracted.text;
        const total = text.length;
        const rawOffset = Number(args.offset);
        let offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
        const rawLimit = Number(args.limit);
        const limit = Number.isFinite(rawLimit) ? Math.min(8000, Math.max(200, Math.floor(rawLimit))) : 6000;
        if (offset > total) offset = total;
        const chunk = text.slice(offset, offset + limit);
        const next = offset + chunk.length < total ? offset + chunk.length : null;
        return {
          ok: true,
          file: { ...dl.file, kind, chars: total },
          offset,
          text: chunk,
          next_offset: next,
          total_chars: total,
          note: next ? `More text remains — call box_read again with offset ${next} if you need it.` : 'End of the Box file.',
        };
      } catch (err) {
        console.error('[box] read failed:', err.message);
        return { ok: false, code: err.code || (err.status === 404 ? 'not_found' : 'box_down'), error: boxErrorFor(err, lang), detail: String(err.message || '').slice(0, 160) };
      }
    }
    case 'web_search': {
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'search') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('searchQuota', lang) };
      const query = String(args.query || '').slice(0, 300);
      const num = Math.min(5, Math.max(1, Number(args.num_results) || 3));
      let out;
      try {
        out = await gatewayFetch(cfg, 'exa', '/search', {
          body: { query, numResults: num, contents: { text: { maxCharacters: 400 } } },
          timeoutMs: 30000,
        });
      } catch (err) {
        return { ok: false, code: 'search_down', error: msg('searchDown', lang), detail: err.message.slice(0, 160) };
      }
      const results = (out.results || []).map((r) => ({
        title: r.title,
        url: r.url,
        published: r.publishedDate || null,
        snippet: (r.text || r.snippet || r.summary || '').replace(/\s+/g, ' ').slice(0, 500),
      }));
      const first = results.find((r) => r && r.url);
      if (first) {
        recordSearchStitch(sid, { query, url: first.url, title: first.title || null, domain: domainOf(first.url) });
      }
      return { ok: true, query, results };
    }
    case 'read_page': {
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'read') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('searchQuota', lang) };
      let out;
      try {
        out = await gatewayFetch(cfg, 'exa', '/contents', {
          body: { urls: [String(args.url || '')], text: { maxCharacters: 4000 } },
          timeoutMs: 30000,
        });
      } catch (err) {
        return { ok: false, code: 'search_down', error: msg('searchDown', lang), detail: err.message.slice(0, 160) };
      }
      const page = (out.results || [])[0] || {};
      return {
        ok: true,
        url: args.url,
        title: page.title || null,
        text: (page.text || '').replace(/\n{3,}/g, '\n\n').slice(0, 4000),
      };
    }
    default:
      return { ok: false, error: `unknown tool: ${name}` };
  }
}
