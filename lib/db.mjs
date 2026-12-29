// Cocoa — storage on the Sprite's persistent disk, using Node's built-in
// `node:sqlite` (no npm dependencies). One database file, WAL journal, short
// write transactions. The server process and the reminder-heartbeat cron both
// open the same file, so reminder firing is atomic across processes.
//
// Old JSON files (memory.json, reminders.json, inbox.json, briefing.json) from
// the first version are imported once into the owner's private session. They
// are left untouched on disk and never shown to guests.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './config.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memory (
  id TEXT PRIMARY KEY,
  sid TEXT NOT NULL,
  text TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  at TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS memory_sid ON memory(sid);
CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  sid TEXT NOT NULL,
  text TEXT NOT NULL,
  when_iso TEXT NOT NULL,
  at TEXT NOT NULL,
  fired_at TEXT,
  fired_inbox_id TEXT,
  demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS reminders_sid ON reminders(sid);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(fired_at, when_iso);
CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY,
  sid TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'reminder',
  reminder_id TEXT,
  text TEXT NOT NULL,
  at TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS inbox_sid ON inbox(sid, at);
CREATE UNIQUE INDEX IF NOT EXISTS inbox_one_per_reminder ON inbox(sid, reminder_id) WHERE reminder_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS stitches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sid TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT,
  meta TEXT,
  at TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS stitches_sid ON stitches(sid, id);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  sid TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  bytes BLOB NOT NULL,
  source TEXT NOT NULL DEFAULT 'made',
  text TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_sid ON documents(sid, at);
CREATE TABLE IF NOT EXISTS box_files (
  sid TEXT NOT NULL,
  box_file_id TEXT NOT NULL,
  name TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (sid, box_file_id)
);
CREATE INDEX IF NOT EXISTS box_files_sid ON box_files(sid, saved_at);
CREATE TABLE IF NOT EXISTS briefings (
  sid TEXT NOT NULL,
  date TEXT NOT NULL,
  date_label TEXT,
  text TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  provider TEXT,
  lang TEXT,
  PRIMARY KEY (sid, date)
);
`;

const cache = new Map();

/** Path of the SQLite file inside a data directory. */
export function dbPath(dataDir = DATA_DIR) {
  return path.join(dataDir, process.env.COCOA_DB_NAME || 'cocoa.db');
}

/** Open (once per process) the database for `dataDir`. */
export function getDb(dataDir = DATA_DIR) {
  const file = dbPath(dataDir);
  if (cache.has(file)) return cache.get(file);
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 8000');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
  } catch {
    /* WAL may be unavailable on exotic filesystems; busy_timeout still applies */
  }
  db.exec(SCHEMA);
  ensureDocumentColumns(db);
  migrateLegacy(db, dataDir);
  cache.set(file, db);
  return db;
}

/** Older databases predate uploads: add the two columns without touching rows. */
function ensureDocumentColumns(db) {
  const cols = db.prepare('PRAGMA table_info(documents)').all().map((r) => r.name);
  if (!cols.includes('source')) db.exec("ALTER TABLE documents ADD COLUMN source TEXT NOT NULL DEFAULT 'made'");
  if (!cols.includes('text')) db.exec('ALTER TABLE documents ADD COLUMN text TEXT');
}

/** Close a cached database (used by tests and by short-lived scripts). */
export function closeDb(dataDir = DATA_DIR) {
  const file = dbPath(dataDir);
  const db = cache.get(file);
  if (!db) return;
  try {
    db.close();
  } catch {
    /* already closed */
  }
  cache.delete(file);
}

export function getMeta(db, key) {
  const row = db.prepare('SELECT v FROM meta WHERE k = ?').get(key);
  return row ? row.v : null;
}

export function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(key, String(value));
}

/** The owner's private session id (random, never guessable from a cookie name). */
export function ensureOwnerRow(db, lang = 'id') {
  const row = db.prepare("SELECT id FROM sessions WHERE kind = 'owner' ORDER BY created_at LIMIT 1").get();
  if (row) return row.id;
  const id = `o_${cryptoRandom()}`;
  const now = new Date().toISOString();
  const far = new Date(Date.now() + 3650 * 24 * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (id, kind, lang, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    'owner',
    lang,
    now,
    now,
    far
  );
  return id;
}

function cryptoRandom() {
  // 18 random bytes as hex (144 bits)
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readJson(file) {
  if (!fs.existsSync(file)) return { exists: false, value: null };
  const raw = fs.readFileSync(file, 'utf8');
  try {
    return { exists: true, value: JSON.parse(raw) };
  } catch (err) {
    return { exists: true, error: err.message };
  }
}

/**
 * One-time, non-destructive import of the v1 JSON files into the owner session.
 * - If a file is corrupt we do NOT overwrite anything and we do NOT mark the
 *   migration as done, so it can be retried after inspection.
 * - Original files stay on disk untouched.
 */
export function migrateLegacy(db, dataDir = DATA_DIR) {
  if (getMeta(db, 'legacy_migrated')) return { migrated: false, already: true };
  const names = ['memory.json', 'reminders.json', 'inbox.json', 'briefing.json'];
  const found = {};
  for (const name of names) found[name] = readJson(path.join(dataDir, name));
  const anyExists = Object.values(found).some((f) => f.exists);
  if (!anyExists) {
    setMeta(db, 'legacy_migrated', new Date().toISOString());
    return { migrated: false, empty: true };
  }
  for (const [name, f] of Object.entries(found)) {
    if (f.exists && f.error) {
      console.error(`[db] legacy ${name} is not valid JSON (${f.error}); leaving it untouched and skipping migration`);
      return { migrated: false, error: `${name}: ${f.error}` };
    }
  }
  const counts = { memory: 0, reminders: 0, inbox: 0, briefing: 0 };
  db.exec('BEGIN IMMEDIATE');
  try {
    const owner = ensureOwnerRow(db);
    const insMem = db.prepare('INSERT OR IGNORE INTO memory (id, sid, text, category, at, demo) VALUES (?, ?, ?, ?, ?, 0)');
    const insStitch = db.prepare('INSERT INTO stitches (sid, kind, ref, meta, at, demo) VALUES (?, ?, ?, ?, ?, 0)');
    if (Array.isArray(found['memory.json'].value)) {
      for (const m of found['memory.json'].value) {
        if (!m || typeof m.text !== 'string') continue;
        const at = typeof m.at === 'string' ? m.at : new Date().toISOString();
        const r = insMem.run(String(m.id || `m_${counts.memory}`), owner, m.text, String(m.category || 'other'), at);
        if (r.changes) {
          counts.memory++;
          insStitch.run(owner, 'memory', String(m.id), JSON.stringify({ category: m.category || 'other', text: m.text, legacy: true }), at);
        }
      }
    }
    if (Array.isArray(found['reminders.json'].value)) {
      const insRem = db.prepare(
        'INSERT OR IGNORE INTO reminders (id, sid, text, when_iso, at, fired_at, fired_inbox_id, demo) VALUES (?, ?, ?, ?, ?, ?, NULL, 0)'
      );
      for (const r of found['reminders.json'].value) {
        if (!r || typeof r.text !== 'string' || !r.when) continue;
        const whenIso = new Date(r.when).toISOString();
        const at = typeof r.at === 'string' ? r.at : whenIso;
        const res = insRem.run(String(r.id), owner, r.text, whenIso, at, typeof r.firedAt === 'string' ? r.firedAt : null);
        if (res.changes) {
          counts.reminders++;
          insStitch.run(owner, 'reminder', String(r.id), JSON.stringify({ text: r.text, when: whenIso, legacy: true }), at);
          if (typeof r.firedAt === 'string') {
            insStitch.run(owner, 'fired', String(r.id), JSON.stringify({ text: r.text, when: whenIso, legacy: true }), r.firedAt);
          }
        }
      }
    }
    if (Array.isArray(found['inbox.json'].value)) {
      const insInbox = db.prepare(
        'INSERT OR IGNORE INTO inbox (id, sid, kind, reminder_id, text, at, seen, demo) VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
      );
      for (const n of found['inbox.json'].value) {
        if (!n || typeof n.text !== 'string') continue;
        const reminderId = n.reminderId ? `${n.reminderId}` : null;
        // Legacy inbox entries are marked seen: they must not pop up as new.
        const res = insInbox.run(String(n.id || `n_legacy_${counts.inbox}`), owner, String(n.kind || 'reminder'), reminderId, n.text, String(n.at || new Date().toISOString()));
        if (res.changes) counts.inbox++;
      }
    }
    const b = found['briefing.json'].value;
    if (b && typeof b === 'object' && b.date && b.text) {
      const res = db
        .prepare('INSERT OR IGNORE INTO briefings (sid, date, date_label, text, generated_at, provider, lang) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(owner, String(b.date), String(b.dateLabel || ''), String(b.text), String(b.generatedAt || new Date().toISOString()), b.provider ? String(b.provider) : null, 'id');
      if (res.changes) counts.briefing++;
    }
    setMeta(db, 'legacy_migrated', new Date().toISOString());
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    console.error('[db] legacy migration failed:', err.message);
    return { migrated: false, error: err.message };
  }
  console.log(`[db] imported v1 data into the owner session: ${JSON.stringify(counts)}`);
  return { migrated: true, counts };
}
