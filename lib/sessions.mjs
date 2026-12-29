// Cocoa — guest sessions and the owner's private session.
//
// Guests get a random, server-issued session id in an HttpOnly cookie. No PIN,
// no login. Every guest has their own memory, reminders, inbox and sweater.
// The owner's existing data (imported from v1) lives in a separate session that
// can only be entered with the owner key from data/config.json.
import crypto from 'node:crypto';
import { getDb, ensureOwnerRow, getMeta, setMeta } from './db.mjs';
import { normalizeLang } from './i18n.mjs';

export const COOKIE = 'cocoa_sid';

export function parseCookies(req) {
  const out = {};
  const raw = req.headers && req.headers.cookie;
  if (!raw) return out;
  for (const part of String(raw).split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function isSecureReq(req) {
  if (process.env.COCOA_SECURE_COOKIES === '0') return false;
  if (req.socket && req.socket.encrypted) return true;
  const xfp = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (xfp === 'https') return true;
  const host = String(req.headers.host || '').toLowerCase();
  return host.endsWith('.sprites.app');
}

export function sessionCookie(req, sid, maxAgeSec) {
  const parts = [`${COOKIE}=${encodeURIComponent(sid)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (isSecureReq(req)) parts.push('Secure');
  return parts.join('; ');
}

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(18).toString('hex')}`;
}

function mapRow(r) {
  if (!r) return null;
  return { id: r.id, kind: r.kind, lang: r.lang, createdAt: r.created_at, lastSeenAt: r.last_seen_at, expiresAt: r.expires_at };
}

export function getSession(sid) {
  if (!sid) return null;
  return mapRow(getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(String(sid)));
}

function deleteSessions(ids) {
  if (!ids.length) return;
  const db = getDb();
  const marks = ids.map(() => '?').join(',');
  for (const table of ['memory', 'reminders', 'inbox', 'stitches', 'briefings', 'documents', 'box_files', 'sessions']) {
    db.prepare(`DELETE FROM ${table} WHERE ${table === 'sessions' ? 'id' : 'sid'} IN (${marks})`).run(...ids);
  }
}

/** Remove expired guest sessions and enforce the maximum number of guests. */
export function pruneSessions(limits, now = new Date()) {
  const db = getDb();
  const nowStr = now.toISOString();
  let expired = 0;
  let evicted = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const dead = db.prepare("SELECT id FROM sessions WHERE kind = 'guest' AND expires_at <= ?").all(nowStr).map((r) => r.id);
    if (dead.length) {
      deleteSessions(dead);
      expired = dead.length;
    }
    const max = limits.sessions.maxGuests;
    const count = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE kind = 'guest'").get().n;
    if (count > max) {
      const extra = db.prepare("SELECT id FROM sessions WHERE kind = 'guest' ORDER BY last_seen_at ASC LIMIT ?").all(count - max).map((r) => r.id);
      if (extra.length) {
        deleteSessions(extra);
        evicted = extra.length;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  }
  return { expired, evicted };
}

/** Look up a cookie's session; returns null when missing, unknown or expired. */
export function resumeSession(sid, limits, now = new Date()) {
  const s = getSession(sid);
  if (!s) return null;
  if (s.expiresAt <= now.toISOString()) {
    if (s.kind === 'guest') deleteSessions([s.id]);
    return null;
  }
  const ttlDays = s.kind === 'owner' ? limits.sessions.ownerTtlDays : 0;
  const expiresAt =
    s.kind === 'owner'
      ? new Date(now.getTime() + ttlDays * 24 * 3600 * 1000).toISOString()
      : new Date(now.getTime() + limits.sessions.guestTtlHours * 3600 * 1000).toISOString();
  getDb().prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(now.toISOString(), expiresAt, s.id);
  return { ...s, lastSeenAt: now.toISOString(), expiresAt };
}

/** Create a fresh guest session (English by default). */
export function createGuest(limits, now = new Date(), lang = 'en') {
  const db = getDb();
  const sid = uid('g');
  const expiresAt = new Date(now.getTime() + limits.sessions.guestTtlHours * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (id, kind, lang, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    sid,
    'guest',
    normalizeLang(lang),
    now.toISOString(),
    now.toISOString(),
    expiresAt
  );
  return { id: sid, kind: 'guest', lang: normalizeLang(lang), createdAt: now.toISOString(), lastSeenAt: now.toISOString(), expiresAt };
}

export function setLang(sid, lang) {
  const l = normalizeLang(lang, null);
  if (!l) return null;
  getDb().prepare('UPDATE sessions SET lang = ? WHERE id = ?').run(l, sid);
  return l;
}

/** The owner's private session row (created on first use; never expires). */
export function ownerSession() {
  getDb();
  const id = ensureOwnerRow(getDb());
  return getSession(id);
}

/** Constant-time check of the owner key stored in data/config.json. */
export function isOwnerKey(cfg, candidate) {
  const expected = typeof cfg.ownerKey === 'string' ? cfg.ownerKey : '';
  const got = String(candidate || '');
  if (expected.length < 16 || !got) return false;
  const a = crypto.createHash('sha256').update(expected).digest();
  const b = crypto.createHash('sha256').update(got).digest();
  return crypto.timingSafeEqual(a, b);
}

export function meta(db, key) {
  return getMeta(db, key);
}

export function setSessionMeta(db, key, value) {
  setMeta(db, key, value);
}
