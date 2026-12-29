// Cocoa — session-scoped store on the Sprite's disk (SQLite via node:sqlite).
// Every read and write is scoped by session id (`sid`), which only the server
// derives from the signed-in cookie — never from model arguments.
import crypto from 'node:crypto';
import { getDb } from './db.mjs';
import { msg } from './i18n.mjs';

export const MAX_MEMORY = 60;
export const MAX_REMINDERS = 40;
export const MAX_INBOX = 30;
export const MAX_DOCUMENTS = 24;
export const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function err(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw e;
  }
}

/* ------------------------------- memory -------------------------------- */

export function listMemory(sid) {
  return getDb()
    .prepare('SELECT id, text, category, at, demo FROM memory WHERE sid = ? ORDER BY at ASC, rowid ASC')
    .all(sid)
    .map((m) => ({ ...m, demo: Boolean(m.demo) }));
}

export function addMemory(sid, fact, category = 'other', { demo = false } = {}) {
  const clean = String(fact || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  if (!clean) throw err('fact_required', 'a memory needs a fact');
  const db = getDb();
  return tx(db, () => {
    if (demo) {
      const m = listMemory(sid).find((row) => row.demo);
      if (m) return { ...m, duplicate: true };
    }
    const dup = db.prepare('SELECT id, text, category, at, demo FROM memory WHERE sid = ? AND lower(text) = lower(?)').get(sid, clean);
    if (dup) return { ...dup, demo: Boolean(dup.demo), duplicate: true };
    const item = {
      id: uid('m'),
      text: clean,
      category: String(category || 'other').replace(/[^a-z_]/gi, '').slice(0, 20) || 'other',
      at: nowIso(),
    };
    db.prepare('INSERT INTO memory (id, sid, text, category, at, demo) VALUES (?, ?, ?, ?, ?, ?)').run(item.id, sid, item.text, item.category, item.at, demo ? 1 : 0);
    db.prepare('INSERT INTO stitches (sid, kind, ref, meta, at, demo) VALUES (?, ?, ?, ?, ?, ?)').run(
      sid,
      'memory',
      item.id,
      JSON.stringify({ text: item.text, category: item.category }),
      item.at,
      demo ? 1 : 0
    );
    // Keep the newest MAX_MEMORY items per session.
    const extra = db.prepare('SELECT id FROM memory WHERE sid = ? ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?').all(sid, MAX_MEMORY);
    for (const row of extra) {
      db.prepare('DELETE FROM memory WHERE id = ? AND sid = ?').run(row.id, sid);
      db.prepare('DELETE FROM stitches WHERE sid = ? AND kind = ? AND ref = ?').run(sid, 'memory', row.id);
    }
    return { ...item, demo };
  });
}

export function removeMemory(sid, id, { at = nowIso() } = {}) {
  const db = getDb();
  return tx(db, () => {
    const row = db.prepare('SELECT id, text, demo FROM memory WHERE id = ? AND sid = ?').get(String(id), sid);
    const r = db.prepare('DELETE FROM memory WHERE id = ? AND sid = ?').run(String(id), sid);
    db.prepare('DELETE FROM stitches WHERE sid = ? AND kind = ? AND ref = ?').run(sid, 'memory', String(id));
    const removed = Number(r.changes) || 0;
    // A pulled demo fact leaves a small loose thread behind: the one-click
    // demo must never silently knit the same memory back. `reset` clears it.
    if (removed && row && row.demo) {
      db.prepare('INSERT INTO stitches (sid, kind, ref, meta, at, demo) VALUES (?, ?, ?, ?, ?, 1)').run(
        sid,
        'pulled',
        null,
        JSON.stringify({ memoryId: row.id, text: row.text, demo: true }),
        at
      );
    }
    return removed;
  });
}

/* ------------------------------ reminders ------------------------------ */

function mapReminder(r) {
  return { ...r, demo: Boolean(r.demo) };
}

/** Unfired reminders for a session, soonest first (includes due-awaiting-heartbeat). */
export function listReminders(sid) {
  return getDb()
    .prepare('SELECT id, text, when_iso AS "when", at, fired_at AS firedAt, demo FROM reminders WHERE sid = ? AND fired_at IS NULL ORDER BY when_iso ASC')
    .all(sid)
    .map(mapReminder);
}

/** Reminders fired within the last `hours`, newest first. */
export function listRecentlyFired(sid, now = new Date(), hours = 24) {
  const edge = new Date(now.getTime() - hours * 3600 * 1000).toISOString();
  return getDb()
    .prepare(
      'SELECT id, text, when_iso AS "when", at, fired_at AS firedAt, demo FROM reminders WHERE sid = ? AND fired_at IS NOT NULL AND fired_at >= ? ORDER BY fired_at DESC'
    )
    .all(sid, edge)
    .map(mapReminder);
}

export function addReminder(sid, text, whenIso, { demo = false, now = Date.now() } = {}) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!clean) throw err('text_required', 'a reminder needs text');
  const d = new Date(whenIso);
  if (!whenIso || Number.isNaN(d.getTime())) throw err('when_invalid', 'invalid reminder time');
  if (d.getTime() <= now - 1000) throw err('when_past', 'reminder time is in the past');
  const db = getDb();
  return tx(db, () => {
    if (demo) {
      const previous = findDemoReminder(sid);
      if (previous) return { ...previous, duplicate: true };
    }
    const item = { id: uid('r'), text: clean, when: d.toISOString(), at: new Date().toISOString(), demo: Boolean(demo) };
    db.prepare('INSERT INTO reminders (id, sid, text, when_iso, at, demo) VALUES (?, ?, ?, ?, ?, ?)').run(item.id, sid, item.text, item.when, item.at, demo ? 1 : 0);
    db.prepare('INSERT INTO stitches (sid, kind, ref, meta, at, demo) VALUES (?, ?, ?, ?, ?, ?)').run(
      sid,
      'reminder',
      item.id,
      JSON.stringify({ text: item.text, when: item.when }),
      item.at,
      demo ? 1 : 0
    );
    // Keep at most MAX_REMINDERS unfired reminders per session: drop the furthest future ones.
    const extra = db
      .prepare('SELECT id FROM reminders WHERE sid = ? AND fired_at IS NULL ORDER BY when_iso DESC LIMIT -1 OFFSET ?')
      .all(sid, MAX_REMINDERS);
    for (const row of extra) {
      db.prepare('DELETE FROM reminders WHERE id = ? AND sid = ? AND fired_at IS NULL').run(row.id, sid);
      db.prepare('DELETE FROM stitches WHERE sid = ? AND ref = ?').run(sid, row.id);
    }
    return item;
  });
}

export function removeReminder(sid, id) {
  const db = getDb();
  return tx(db, () => {
    const r = db.prepare('DELETE FROM reminders WHERE id = ? AND sid = ?').run(String(id), sid);
    db.prepare('DELETE FROM stitches WHERE sid = ? AND ref = ?').run(sid, String(id));
    return Number(r.changes) || 0;
  });
}

export function findDemoReminder(sid) {
  const r = getDb().prepare('SELECT id, text, when_iso AS "when", at, fired_at AS firedAt, demo FROM reminders WHERE sid = ? AND demo = 1 ORDER BY at DESC LIMIT 1').get(sid);
  return r ? mapReminder(r) : null;
}

/**
 * Fire every reminder whose time has come into its session's inbox — exactly
 * once, even when the server loop and the cron automation run at the same
 * moment. Both the inbox entry and the status change happen in one
 * `BEGIN IMMEDIATE` transaction; a partial unique index on
 * (sid, reminder_id) makes a second inbox entry impossible.
 */
export function fireDue(now = new Date()) {
  const db = getDb();
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowStr = nowDate.toISOString();
  const oldest = new Date(nowDate.getTime() - 24 * 3600 * 1000).toISOString();
  const fired = [];
  tx(db, () => {
    const rows = db
      .prepare(
        `SELECT r.id, r.sid, r.text, r.when_iso AS "when", r.demo, COALESCE(s.lang, 'en') AS lang
         FROM reminders r LEFT JOIN sessions s ON s.id = r.sid
         WHERE r.fired_at IS NULL AND r.when_iso <= ? AND r.when_iso >= ?
         ORDER BY r.when_iso ASC`
      )
      .all(nowStr, oldest);
    const insInbox = db.prepare('INSERT OR IGNORE INTO inbox (id, sid, kind, reminder_id, text, at, seen, demo) VALUES (?, ?, ?, ?, ?, ?, 0, ?)');
    const mark = db.prepare('UPDATE reminders SET fired_at = ?, fired_inbox_id = ? WHERE id = ? AND sid = ? AND fired_at IS NULL');
    const insStitch = db.prepare('INSERT INTO stitches (sid, kind, ref, meta, at, demo) VALUES (?, ?, ?, ?, ?, ?)');
    for (const r of rows) {
      const inboxId = uid('n');
      const text = msg('reminderInbox', r.lang, r.text);
      const ins = insInbox.run(inboxId, r.sid, 'reminder', r.id, text, nowStr, r.demo ? 1 : 0);
      const res = mark.run(nowStr, inboxId, r.id, r.sid);
      if (Number(res.changes) !== 1) continue; // someone else fired it first
      if (Number(ins.changes) === 1) {
        insStitch.run(r.sid, 'fired', r.id, JSON.stringify({ text: r.text, when: r.when, inboxId, demo: Boolean(r.demo) }), nowStr, r.demo ? 1 : 0);
        fired.push({
          reminderId: r.id,
          sid: r.sid,
          text: r.text,
          when: r.when,
          at: nowStr,
          demo: Boolean(r.demo),
          entry: { id: inboxId, reminderId: r.id, text, at: nowStr, demo: Boolean(r.demo), seen: false },
        });
      }
    }
  });
  return fired;
}

/* -------------------------------- inbox -------------------------------- */

export function listInbox(sid, limit = MAX_INBOX) {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, kind, reminder_id AS reminderId, text, at, seen, demo FROM inbox WHERE sid = ? ORDER BY at DESC, rowid DESC LIMIT ?')
    .all(sid, limit);
  return rows.reverse().map((n) => ({ ...n, reminderId: n.reminderId || null, demo: Boolean(n.demo), seen: Boolean(n.seen) }));
}

export function ackInbox(sid, ids) {
  const list = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean).slice(0, 100);
  if (!list.length) return 0;
  const db = getDb();
  const marks = list.map(() => '?').join(',');
  const r = db.prepare(`UPDATE inbox SET seen = 1 WHERE sid = ? AND id IN (${marks})`).run(sid, ...list);
  return Number(r.changes) || 0;
}

/* ------------------------------- stitches ------------------------------ */

export function addStitch(sid, kind, ref, meta = {}, { demo = false, at = nowIso() } = {}) {
  const db = getDb();
  const r = db
    .prepare('INSERT INTO stitches (sid, kind, ref, meta, at, demo) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sid, String(kind), ref == null ? null : String(ref), JSON.stringify(meta || {}), at, demo ? 1 : 0);
  return { id: Number(r.lastInsertRowid), kind, ref, meta, at, demo: Boolean(demo) };
}

export function listStitches(sid) {
  return getDb()
    .prepare('SELECT id, kind, ref, meta, at, demo FROM stitches WHERE sid = ? ORDER BY id ASC')
    .all(sid)
    .map((s) => {
      let meta = {};
      try {
        meta = JSON.parse(s.meta || '{}');
      } catch {
        meta = {};
      }
      return { id: s.id, kind: s.kind, ref: s.ref, meta, at: s.at, demo: Boolean(s.demo) };
    });
}

/** Remember a successful Exa search as one star patch (deduped per query). */
export function recordSearchStitch(sid, { query, url, title, domain }) {
  const db = getDb();
  const q = String(query || '').slice(0, 300);
  const existing = db.prepare("SELECT id, meta FROM stitches WHERE sid = ? AND kind = 'search'").all(sid);
  for (const row of existing) {
    try {
      if (JSON.parse(row.meta || '{}').query === q) return { ...row, duplicate: true };
    } catch {
      /* ignore */
    }
  }
  return addStitch(sid, 'search', url || null, { query: q, url: url || null, title: title || null, domain: domain || null });
}

/** Mark memories/reminders created by the one-click judge demo. */
export function markDemo(sid, ids) {
  const db = getDb();
  tx(db, () => {
    for (const id of ids) {
      db.prepare('UPDATE memory SET demo = 1 WHERE sid = ? AND id = ?').run(sid, id);
      db.prepare('UPDATE reminders SET demo = 1 WHERE sid = ? AND id = ?').run(sid, id);
      db.prepare('UPDATE stitches SET demo = 1 WHERE sid = ? AND ref = ?').run(sid, id);
    }
  });
}

export function hasDemoKnit(sid) {
  const db = getDb();
  const mem = db.prepare('SELECT 1 AS x FROM memory WHERE sid = ? AND demo = 1 LIMIT 1').get(sid);
  const rem = db.prepare('SELECT 1 AS x FROM reminders WHERE sid = ? AND demo = 1 LIMIT 1').get(sid);
  return { memory: Boolean(mem), reminder: Boolean(rem), complete: Boolean(mem && rem) };
}

/**
 * Everything the one-click demo needs to decide its next safe step, all read
 * from SQLite: whether the cinnamon memory exists, whether the bell exists
 * (set or already fired), and whether a demo memory was deliberately pulled.
 */
export function demoKnitState(sid) {
  const db = getDb();
  const mem = Boolean(db.prepare('SELECT 1 AS x FROM memory WHERE sid = ? AND demo = 1 LIMIT 1').get(sid));
  const rem = Boolean(db.prepare('SELECT 1 AS x FROM reminders WHERE sid = ? AND demo = 1 LIMIT 1').get(sid));
  const pulled = Boolean(db.prepare("SELECT 1 AS x FROM stitches WHERE sid = ? AND kind = 'pulled' LIMIT 1").get(sid));
  return { memory: mem, reminder: rem, pulled, complete: mem && rem };
}

/** Bumped on every reset so other tabs drop transcripts that mention wiped facts. */
export function resetEpoch(sid) {
  const row = getDb().prepare('SELECT v FROM meta WHERE k = ?').get('reset:' + sid);
  return row ? String(row.v) : '0';
}

/* ------------------------------ documents ------------------------------ */

const UPLOAD_KINDS = ['docx', 'xlsx', 'pptx', 'pdf', 'txt', 'md', 'csv', 'json'];

function mapDocument(r, { withBytes = false } = {}) {
  if (!r) return null;
  const doc = {
    id: r.id,
    kind: r.kind,
    title: r.title,
    name: r.name,
    mime: r.mime,
    size: Number(r.size) || 0,
    source: r.source || 'made',
    at: r.at,
  };
  if (r.chars !== undefined) doc.chars = Number(r.chars) || 0;
  if (withBytes) {
    doc.bytes = Buffer.isBuffer(r.bytes) ? r.bytes : Buffer.from(r.bytes || []);
    doc.text = typeof r.text === 'string' ? r.text : null;
  }
  return doc;
}

/** Document metadata for one session, newest first (never the bytes or text). */
export function listDocuments(sid) {
  return getDb()
    .prepare("SELECT id, kind, title, name, mime, size, at, COALESCE(source, 'made') AS source, length(COALESCE(text, '')) AS chars FROM documents WHERE sid = ? ORDER BY at DESC, rowid DESC")
    .all(sid)
    .map((r) => mapDocument(r));
}

/** One document with its bytes and extracted text — only when it belongs to this session. */
export function getDocument(sid, id) {
  const r = getDb()
    .prepare('SELECT id, kind, title, name, mime, size, bytes, text, at, COALESCE(source, \'made\') AS source FROM documents WHERE sid = ? AND id = ?')
    .get(sid, String(id));
  return mapDocument(r, { withBytes: true });
}

/** Store a document (made by Cocoa or uploaded by the user), keeping the newest MAX_DOCUMENTS and a per-session byte cap. */
export function addDocument(sid, { kind, title, name, mime, bytes, source = 'made', text = null }) {
  const allowed = source === 'uploaded' ? UPLOAD_KINDS : ['docx', 'xlsx', 'pdf', 'pptx'];
  if (!allowed.includes(kind)) throw err('bad_format', 'unknown document format');
  const textValue = typeof text === 'string' && text.length ? text.slice(0, 200_000) : null;
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (!buf.length) throw err('document_invalid', 'empty document');
  if (buf.length > MAX_DOCUMENT_BYTES) throw err('document_too_large', 'document exceeds the storage cap');
  const cleanName = String(name || '').replace(/[\\/]/g, '_').slice(0, 120) || `cocoa-document.${kind}`;
  const cleanTitle = String(title || cleanName).replace(/\s+/g, ' ').trim().slice(0, 160) || cleanName;
  const db = getDb();
  return tx(db, () => {
    const item = {
      id: uid('d'),
      kind,
      title: cleanTitle,
      name: cleanName,
      mime: String(mime || 'application/octet-stream'),
      size: buf.length,
      source,
      at: nowIso(),
    };
    db.prepare('INSERT INTO documents (id, sid, kind, title, name, mime, size, bytes, source, text, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      item.id,
      sid,
      item.kind,
      item.title,
      item.name,
      item.mime,
      item.size,
      buf,
      source,
      textValue,
      item.at
    );
    const extra = db
      .prepare('SELECT id FROM documents WHERE sid = ? ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?')
      .all(sid, MAX_DOCUMENTS);
    for (const row of extra) db.prepare('DELETE FROM documents WHERE id = ? AND sid = ?').run(row.id, sid);
    let total = db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM documents WHERE sid = ?').get(sid).n;
    while (total > MAX_DOCUMENT_BYTES) {
      const oldest = db.prepare('SELECT id, size FROM documents WHERE sid = ? ORDER BY at ASC, rowid ASC LIMIT 1').get(sid);
      if (!oldest || oldest.id === item.id) break;
      db.prepare('DELETE FROM documents WHERE id = ? AND sid = ?').run(oldest.id, sid);
      total -= Number(oldest.size) || 0;
    }
    return item;
  });
}

export function removeDocument(sid, id) {
  const r = getDb().prepare('DELETE FROM documents WHERE id = ? AND sid = ?').run(String(id), sid);
  return Number(r.changes) || 0;
}

/* ------------------------------- box files ------------------------------ */
// Every file Cocoa saves through save_to_box is recorded for that session.
// Guests may only list, search and read ids recorded for their own sid; the
// Box file itself stays in the owner's Box account and is never deleted here.

function mapBoxFile(r) {
  return r ? { fileId: r.box_file_id, name: r.name, savedAt: r.saved_at } : null;
}

export function recordBoxFile(sid, { id, name, at = nowIso() } = {}) {
  const fileId = String(id || '').trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(fileId)) throw err('box_bad_id', 'invalid Box file id');
  const cleanName = String(name || 'file').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) || 'file';
  const savedAt = typeof at === 'string' && at ? at : nowIso();
  getDb()
    .prepare(
      'INSERT INTO box_files (sid, box_file_id, name, saved_at) VALUES (?, ?, ?, ?) ON CONFLICT(sid, box_file_id) DO UPDATE SET name = excluded.name, saved_at = excluded.saved_at'
    )
    .run(String(sid), fileId, cleanName, savedAt);
  return { sid: String(sid), fileId, name: cleanName, savedAt };
}

/** Box files saved by this session, newest first, optionally filtered by name. */
export function listBoxFiles(sid, { query = '', limit = 25 } = {}) {
  const rows = getDb()
    .prepare('SELECT box_file_id, name, saved_at FROM box_files WHERE sid = ? ORDER BY saved_at DESC, rowid DESC')
    .all(String(sid))
    .map(mapBoxFile);
  const q = String(query || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).toLowerCase();
  const matched = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  const max = Math.min(50, Math.max(1, Number(limit) || 25));
  return { entries: matched.slice(0, max), total: matched.length };
}

/** One recorded Box file for this session, or null when the id is not its own. */
export function getBoxFile(sid, fileId) {
  return mapBoxFile(
    getDb().prepare('SELECT box_file_id, name, saved_at FROM box_files WHERE sid = ? AND box_file_id = ?').get(String(sid), String(fileId))
  );
}

/* ------------------------------ briefings ------------------------------ */

export function getBriefing(sid) {
  const b = getDb().prepare('SELECT date, date_label AS dateLabel, text, generated_at AS generatedAt, provider, lang FROM briefings WHERE sid = ? ORDER BY date DESC LIMIT 1').get(sid);
  return b || null;
}

export function setBriefing(sid, b) {
  const db = getDb();
  const row = {
    date: String(b.date),
    dateLabel: String(b.dateLabel || ''),
    text: String(b.text || ''),
    generatedAt: String(b.generatedAt || nowIso()),
    provider: b.provider ? String(b.provider) : null,
    lang: b.lang || 'en',
  };
  tx(db, () => {
    db.prepare('DELETE FROM briefings WHERE sid = ? AND date <> ?').run(sid, row.date);
    db.prepare(
      `INSERT INTO briefings (sid, date, date_label, text, generated_at, provider, lang) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(sid, date) DO UPDATE SET date_label = excluded.date_label, text = excluded.text,
       generated_at = excluded.generated_at, provider = excluded.provider, lang = excluded.lang`
    ).run(sid, row.date, row.dateLabel, row.text, row.generatedAt, row.provider, row.lang);
  });
  return row;
}

/* -------------------------------- reset -------------------------------- */

/** Wipe one session's own data. Other sessions are untouched. */
export function resetSession(sid) {
  const db = getDb();
  return tx(db, () => {
    const counts = {};
    for (const table of ['memory', 'reminders', 'inbox', 'stitches', 'briefings', 'documents', 'box_files']) {
      const r = db.prepare(`DELETE FROM ${table} WHERE sid = ?`).run(sid);
      counts[table] = Number(r.changes) || 0;
    }
    db.prepare("INSERT INTO meta (k, v) VALUES (?, '1') ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1").run('reset:' + sid);
    return counts;
  });
}
