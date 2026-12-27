// Cocoa — the Sprite-side server. Zero npm dependencies: Node's http module,
// node:sqlite on the Sprite's disk, static files from public/, JSON APIs, and a
// 15-second heartbeat that fires due reminders into each session's inbox.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig } from './lib/config.mjs';
import { gatewayList, gatewayFetch } from './lib/gateway.mjs';
import { listenPath, speakPath, speakModelFor, parseListen, audioContentType, cleanSpeakText, SPEAK_MODEL as SPEAK_MODEL_FALLBACK, GROQ_STT_MODEL, GROQ_TTS_MODEL, GROQ_LISTEN_PATH, GROQ_SPEAK_PATH, groqVoice, groqAudioFilename, groqSpeakChunks, parseGroqTranscribe, concatWav } from './lib/voice.mjs';
import { pineconeReady, upsertMemory, deleteMemories } from './lib/pinecone.mjs';
import { runAgent } from './lib/agent.mjs';
import { tick } from './lib/tick.mjs';
import { createLimiter } from './lib/limits.mjs';
import { providerSummary } from './lib/status.mjs';
import { demoKindForText, DEMO, sampleBriefing, msg, formatWhen, isBriefingForToday } from './lib/i18n.mjs';
import * as store from './lib/store.mjs';
import { advanceDemoKnit } from './lib/demo.mjs';
import { chatContextVersion } from './lib/context.mjs';
import { findRender, publicRender, renderPaths, renderReady } from './lib/blender/render.mjs';
import { classifyUpload, extractDocument, MAX_UPLOAD_BYTES } from './lib/extract.mjs';
import {
  parseCookies,
  sessionCookie,
  resumeSession,
  createGuest,
  pruneSessions,
  setLang,
  ownerSession,
  isOwnerKey,
  COOKIE,
} from './lib/sessions.mjs';

const PORT = Number(process.env.PORT || 8080);
const PUBLIC_DIR = path.join(ROOT, 'public');
const MEDIA_DIR = path.join(ROOT, 'demo');
const STARTED = new Date().toISOString();

const bootConfig = loadConfig();
const limiter = createLimiter(bootConfig.limits);
try {
  pruneSessions(bootConfig.limits);
} catch (err) {
  console.error('session prune failed:', err.message);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
};

const HTML_CSP =
  "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function json(res, status, payload, extra = {}) {
  if (res.headersSent) return res.end();
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...extra,
  });
  res.end(JSON.stringify(payload));
}

function readBody(req, limit = 64_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('request body too large'), { status: 413, code: 'too_large' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('request body is not valid JSON'), { status: 400, code: 'bad_json' }));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, limit = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let done = false;
    const chunks = [];
    const stop = (err) => {
      if (done) return;
      done = true;
      reject(err);
    };
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) {
        stop(Object.assign(new Error('request body too large'), { status: 413, code: 'too_large' }));
        req.resume(); // drain the rest so the 413 response can be delivered
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => stop(err));
  });
}

function serveFile(res, file, { headers = {} } = {}) {
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      ...headers,
    });
    res.end(buf);
  });
}

function serveStatic(res, relPath, method) {
  const safe = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const target = path.join(PUBLIC_DIR, safe === '/' || safe === '\\' ? 'index.html' : safe);
  if (!target.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'forbidden' });
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) return json(res, 404, { error: 'not found' });
  if (method === 'HEAD') {
    res.writeHead(200, { 'content-type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
    return res.end();
  }
  const headers = path.extname(target) === '.html' ? { 'content-security-policy': HTML_CSP, 'referrer-policy': 'no-referrer' } : {};
  serveFile(res, target, { headers });
}

/** Serve one file with Range support (renders: MP4 and poster — private to their session). */
function serveRangeFile(req, res, file, type, cache) {
  const stat = fs.statSync(file);
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'accept-ranges': 'bytes', 'cache-control': cache });
    return res.end();
  }
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, {
          'content-type': type,
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes',
          'content-length': end - start + 1,
          'cache-control': cache,
        });
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'accept-ranges': 'bytes', 'cache-control': cache });
  fs.createReadStream(file).pipe(res);
}

/** Serve the recorded demo video / stills (also the fallback when a provider is down). */
function serveMedia(req, res, name) {
  const clean = path.basename(decodeURIComponent(name || ''));
  if (!['cocoa-demo.mp4', 'cocoa-voice-take.mp4', 'cocoa-blender-reel.mp4', 'screenshot.jpg', 'reminder-fired.jpg', 'mobile.jpg'].includes(clean)) return json(res, 404, { error: 'not found' });
  const file = path.join(MEDIA_DIR, clean);
  if (!fs.existsSync(file)) return json(res, 404, { error: 'not found' });
  const stat = fs.statSync(file);
  const type = MIME[path.extname(clean).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, {
          'content-type': type,
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes',
          'content-length': end - start + 1,
          'cache-control': 'public, max-age=300',
        });
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=300' });
  fs.createReadStream(file).pipe(res);
}

/* ------------------------------ sessions ------------------------------ */

function pickSession(req, res, cfg, { fresh = false } = {}) {
  const cookies = parseCookies(req);
  let s = fresh ? null : resumeSession(cookies[COOKIE], cfg.limits);
  if (!s) {
    try {
      pruneSessions(cfg.limits);
    } catch {
      /* prune is best effort */
    }
    s = createGuest(cfg.limits);
  }
  const maxAge = s.kind === 'owner' ? cfg.limits.sessions.ownerTtlDays * 86400 : cfg.limits.sessions.guestTtlHours * 3600;
  res.setHeader('set-cookie', sessionCookie(req, s.id, maxAge));
  return s;
}

// Bind a browser transcript to the facts and reset generation on disk (see
// lib/context.mjs). Old tabs may still hold a transcript that mentions a
// thread pulled, wiped or reset elsewhere; mismatched history is dropped.
const contextVersion = chatContextVersion;

function buildState(s) {
  const now = new Date();
  const lang = s.lang;
  const memory = store.listMemory(s.id);
  const reminders = store.listReminders(s.id).map((r) => ({ ...r, whenLocal: formatWhen(r.when, lang) }));
  const fired = store.listRecentlyFired(s.id, now).map((r) => ({
    ...r,
    whenLocal: formatWhen(r.when, lang, { seconds: true }),
    firedAtLocal: formatWhen(r.firedAt, lang),
  }));
  const inbox = store.listInbox(s.id);
  const stitches = store.listStitches(s.id);
  const documents = store.listDocuments(s.id).map((d) => ({ ...d, downloadUrl: `/api/documents/${d.id}` }));
  const real = s.kind === 'owner' ? store.getBriefing(s.id) : null;
  const briefing = real && isBriefingForToday(real, now) ? { ...real, real: true } : null;
  const sample = s.kind === 'owner' ? null : sampleBriefing(lang);
  return {
    now: now.toISOString(),
    session: { kind: s.kind, lang, expiresAt: s.expiresAt },
    contextVersion: contextVersion(s, memory),
    demo: { knit: DEMO.knit[lang], recipe: DEMO.recipe[lang] },
    demoKnit: store.demoKnitState(s.id),
    memory: memory.map((m) => ({ id: m.id, text: m.text, category: m.category, at: m.at, demo: m.demo })),
    reminders,
    fired,
    inbox,
    stitches,
    documents,
    briefing,
    sample,
  };
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

/** Trim tool payloads before sending them to the browser (no raw payloads). */
function publicToolEvents(events) {
  return (events || []).map((e) => {
    const r = e.result || {};
    const ok = r.ok !== false;
    const safe = { name: e.name, ok, args: e.args || {} };
    if (e.name === 'remember') safe.result = { ok: r.ok, saved: r.saved ? pick(r.saved, ['id', 'text', 'category', 'at']) : null, duplicate: Boolean(r.duplicate), semantic: Boolean(r.semantic), error: r.error };
    else if (e.name === 'set_reminder') safe.result = { ok: r.ok, reminder: r.reminder ? pick(r.reminder, ['id', 'text', 'when', 'at', 'demo']) : null, when_local: r.when_local, error: r.error };
    else if (e.name === 'web_search') safe.result = { ok: r.ok, query: r.query, results: (r.results || []).slice(0, 3).map((x) => pick(x, ['title', 'url', 'snippet'])), error: r.error, code: r.code };
    else if (e.name === 'read_page') safe.result = { ok: r.ok, url: r.url, title: r.title, error: r.error, code: r.code };
    else if (e.name === 'make_document')
      safe.result = {
        ok: r.ok,
        document: r.document ? pick(r.document, ['id', 'kind', 'title', 'name', 'mime', 'size', 'at', 'downloadUrl']) : null,
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'read_document')
      safe.result = {
        ok: r.ok,
        document: r.document ? pick(r.document, ['id', 'name', 'kind', 'source', 'chars']) : null,
        offset: r.offset,
        next_offset: r.next_offset,
        total_chars: r.total_chars,
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'save_to_box')
      safe.result = {
        ok: r.ok,
        file: r.file ? pick(r.file, ['id', 'name', 'size', 'url']) : null,
        folder: r.folder ? pick(r.folder, ['id', 'name']) : null,
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'box_files')
      safe.result = {
        ok: r.ok,
        scope: r.scope,
        folder: r.folder ? pick(r.folder, ['id', 'name']) : null,
        query: r.query || null,
        count: r.count || 0,
        files: (r.files || []).slice(0, 10).map((x) => pick(x, ['id', 'type', 'name', 'size', 'url'])),
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'box_read')
      safe.result = {
        ok: r.ok,
        file: r.file ? pick(r.file, ['id', 'name', 'kind', 'size', 'chars']) : null,
        offset: r.offset,
        next_offset: r.next_offset,
        total_chars: r.total_chars,
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'recall_memory')
      safe.result = {
        ok: r.ok,
        query: r.query,
        count: r.count || 0,
        matches: (r.matches || []).slice(0, 5).map((m) => pick(m, ['id', 'text', 'category', 'score'])),
        engine: r.engine,
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'render_blender')
      safe.result = {
        ok: r.ok,
        render: r.render ? pick(r.render, ['id', 'title', 'camera', 'width', 'height', 'fps', 'frames', 'seconds', 'samples', 'engine', 'state', 'videoUrl', 'posterUrl']) : null,
        error: r.error,
        code: r.code,
      };
    else if (e.name === 'list_reminders') safe.result = { ok: r.ok, count: (r.reminders || []).length };
    else if (e.name === 'forget') safe.result = { ok: r.ok, removed: r.removed };
    else safe.result = { ok: r.ok, error: r.error };
    return safe;
  });
}

function sanitizeHistory(input, limits) {
  const arr = Array.isArray(input) ? input : [];
  const out = [];
  let total = 0;
  for (const m of arr.slice(-limits.chat.maxHistoryItems)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
    const content = m.content.trim().slice(0, limits.chat.maxMessageChars);
    if (!content) continue;
    if (out.length >= limits.chat.maxHistoryItems || total + content.length > limits.chat.maxHistoryChars) continue;
    total += content.length;
    out.push({ role: m.role, content });
  }
  return out;
}

async function connectorStatus() {
  const cfg = loadConfig();
  const configured = Object.entries(cfg.connectors || {}).map(([key, c]) => ({
    key,
    id: c.id || null,
    label: c.label || key,
    provider: c.provider || 'custom_api',
  }));
  let gw = null;
  let error = null;
  try {
    gw = await gatewayList(8000);
  } catch (err) {
    error = err.message;
  }
  const result = configured.map((c) => {
    let state = 'unknown';
    if (gw) {
      const inConn = (gw.connections || []).some((x) => JSON.stringify(x).includes(c.id));
      const inRestricted = (gw.restricted || []).some((x) => JSON.stringify(x).includes(c.id));
      state = inConn ? 'connected' : inRestricted ? 'restricted' : 'not-found';
    } else {
      state = c.id ? 'unverified' : 'unconfigured';
    }
    return { ...c, state };
  });
  return {
    gateway: gw ? 'ok' : 'unreachable',
    gatewayError: error,
    connectors: result,
    llm: (cfg.llm || []).map((p) => ({ name: p.name || p.model, model: p.model, connector: p.connector })),
  };
}

/* -------------------------------- routes ------------------------------- */

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method || 'GET';
  const cfg = loadConfig();

  if (method === 'GET' && p === '/api/health') {
    let status;
    try {
      status = await connectorStatus();
    } catch (err) {
      status = { gateway: 'error', gatewayError: err.message, connectors: [], llm: [] };
    }
    return json(res, 200, {
      ok: true,
      process: 'up',
      startedAt: STARTED,
      now: new Date().toISOString(),
      ...status,
      provider: providerSummary(),
      render: { ready: renderReady(cfg), engine: 'Blender Cycles' },
    });
  }

  // Owner entry: /?owner=<ownerKey> sets the owner cookie once and redirects.
  if (method === 'GET' && (p === '/' || p === '/index.html') && url.searchParams.has('owner')) {
    if (isOwnerKey(cfg, url.searchParams.get('owner'))) {
      const owner = ownerSession();
      res.setHeader('set-cookie', sessionCookie(req, owner.id, cfg.limits.sessions.ownerTtlDays * 86400));
      res.writeHead(302, { location: '/', 'cache-control': 'no-store' });
      return res.end();
    }
    return json(res, 403, { error: 'invalid owner key' });
  }

  if (method === 'GET' && p.startsWith('/media/')) return serveMedia(req, res, p.slice('/media/'.length));

  if (p.startsWith('/api/')) {
    /* ------------------------------ state ------------------------------ */
    if (method === 'GET' && p === '/api/state') {
      const s = pickSession(req, res, cfg);
      return json(res, 200, buildState(s));
    }

    if (method === 'POST' && p === '/api/lang') {
      const s = pickSession(req, res, cfg);
      const body = await readBody(req, 4000);
      const lang = setLang(s.id, body.lang);
      if (!lang) return json(res, 400, { error: msg('langInvalid', s.lang), code: 'lang_invalid' });
      return json(res, 200, { ok: true, lang });
    }

    if (method === 'POST' && p === '/api/owner') {
      const body = await readBody(req, 4000);
      if (!isOwnerKey(cfg, body.key)) return json(res, 403, { error: 'invalid owner key' });
      const owner = ownerSession();
      res.setHeader('set-cookie', sessionCookie(req, owner.id, cfg.limits.sessions.ownerTtlDays * 86400));
      return json(res, 200, { ok: true });
    }

    /* ------------------------------- chat ------------------------------ */
    if (method === 'POST' && p === '/api/chat') {
      const s = pickSession(req, res, cfg);
      let body;
      try {
        body = await readBody(req, 64_000);
      } catch (err) {
        return json(res, err.status || 400, { error: msg(err.code === 'too_large' ? 'bodyTooLarge' : 'badJson', s.lang), code: err.code });
      }
      const text = String(body.text || '').trim();
      // Documents the user attached to this turn (ids from /api/uploads). Only
      // uploads owned by this session are accepted; never trust a path or text.
      const uploadIds = Array.isArray(body.uploadIds)
        ? body.uploadIds.filter((x) => typeof x === 'string' && /^[a-z0-9_]+$/i.test(x)).slice(0, 3)
        : [];
      const attachments = [];
      for (const id of uploadIds) {
        const d = store.getDocument(s.id, id);
        if (d && d.source === 'uploaded' && d.text) attachments.push(d);
      }
      if (!text && !attachments.length) return json(res, 400, { error: msg('emptyMessage', s.lang), code: 'empty' });
      if (text.length > cfg.limits.chat.maxMessageChars) {
        return json(res, 413, { error: msg('messageTooLong', s.lang), code: 'too_long' });
      }
      const userText = text || msg('uploadPrompt', s.lang);
      const historyMatches = body.contextVersion === contextVersion(s);
      const history = historyMatches ? sanitizeHistory(body.history, cfg.limits) : [];
      const demo = demoKindForText(text);

      const lease = limiter.tryChat(s.id);
      if (!lease.ok) {
        const friendly = lease.reason === 'busy' ? msg('busy', s.lang) : msg('rateLimited', s.lang, lease.retryAfterSec || 60);
        const headers = lease.retryAfterSec ? { 'retry-after': String(lease.retryAfterSec) } : {};
        return json(res, 429, { error: friendly, code: lease.reason, retryAfterSec: lease.retryAfterSec || null }, headers);
      }
      try {
        // One-click demo: never pay for a second turn once both records exist,
        // and never re-knit a memory the visitor pulled. A half-finished demo
        // only has its missing piece completed (see lib/demo.mjs).
        if (demo === 'knit') {
          const step = advanceDemoKnit(s.id, s.lang);
          if (step.complete) {
            const events = [];
            if (step.reminder) {
              events.push({
                name: 'set_reminder',
                args: { text: step.reminder.text },
                result: { ok: true, reminder: step.reminder, when_local: formatWhen(step.reminder.when, s.lang, { seconds: true }) },
              });
            }
            if (step.memory) {
              events.push({ name: 'remember', args: { fact: step.memory.text }, result: { ok: true, saved: pick(step.memory, ['id', 'text', 'category', 'at']) } });
            }
            const reply = step.cached
              ? msg('alreadyKnitted', s.lang)
              : step.keptPulled
                ? msg('demoKeptPulled', s.lang)
                : step.completed === 'reminder'
                  ? msg('demoFinishedReminder', s.lang)
                  : msg('demoFinishedMemory', s.lang);
            return json(res, 200, {
              contextVersion: contextVersion(s),
              reply,
              toolEvents: publicToolEvents(events),
              provider: 'cocoa',
              model: 'demo-completion',
              demo,
              cached: Boolean(step.cached || step.keptPulled),
              completed: step.completed || null,
              historyAccepted: historyMatches,
              lang: s.lang,
            });
          }
        }
        const out = await runAgent({ sid: s.id, lang: s.lang, history, userText, limiter, demo, attachments });
        // The demo flag is written with the records in runTool. Recipe
        // searches must never retag an existing personal fact as a demo item.
        return json(res, 200, {
          contextVersion: contextVersion(s),
          historyAccepted: historyMatches,
          reply: out.text,
          toolEvents: publicToolEvents(out.toolEvents),
          provider: out.provider,
          model: out.model,
          demo,
          attachments: attachments.map((a) => ({ id: a.id, name: a.name, kind: a.kind, title: a.title, size: a.size, chars: (a.text || '').length })),
          lang: s.lang,
        });
      } catch (err) {
        const providerProblem = err.code === 'provider_down' || err.code === 'not_configured' || err.status === 502 || err.status === 504;
        console.error('[chat] failed:', err.message);
        if (providerProblem) {
          return json(res, 502, { error: msg('providerDown', s.lang), code: 'provider_down', detail: err.message.slice(0, 200) });
        }
        return json(res, 500, { error: msg('internal', s.lang), code: 'internal' });
      } finally {
        lease.release();
      }
    }

    /* ------------------------------ uploads ---------------------------- */
    if (method === 'POST' && p === '/api/uploads') {
      const s = pickSession(req, res, cfg);
      const maxBytes = (cfg.limits.uploads && cfg.limits.uploads.maxBytes) || MAX_UPLOAD_BYTES;
      let raw;
      try {
        raw = await readRawBody(req, maxBytes);
      } catch (err) {
        const tooBig = err.code === 'too_large';
        return json(res, tooBig ? 413 : 400, { error: msg(tooBig ? 'uploadTooLarge' : 'uploadFailed', s.lang), code: tooBig ? 'upload_too_large' : 'upload_failed' });
      }
      let filename = '';
      try {
        filename = decodeURIComponent(String(req.headers['x-filename'] || ''));
      } catch {
        filename = '';
      }
      if (!filename) return json(res, 400, { error: msg('uploadName', s.lang), code: 'upload_name' });
      if (!raw.length) return json(res, 400, { error: msg('uploadEmpty', s.lang), code: 'upload_empty' });
      if (raw.length > maxBytes) return json(res, 413, { error: msg('uploadTooLarge', s.lang), code: 'upload_too_large' });
      try {
        const meta = classifyUpload(filename, raw);
        const quota = limiter.tryTool(s.id, 'upload');
        if (!quota.ok) return json(res, 429, { error: msg('uploadQuota', s.lang), code: 'upload_quota' });
        const extracted = extractDocument(meta.kind, raw);
        const title = meta.name.replace(/\.[^.]+$/, '') || meta.name;
        const saved = store.addDocument(s.id, {
          kind: meta.kind,
          title,
          name: meta.name,
          mime: meta.mime,
          bytes: raw,
          source: 'uploaded',
          text: extracted.text,
        });
        return json(res, 201, {
          ok: true,
          upload: { ...saved, chars: extracted.chars, truncated: extracted.truncated, downloadUrl: `/api/documents/${saved.id}` },
        });
      } catch (err) {
        const map = {
          upload_too_large: 'uploadTooLarge',
          document_too_large: 'uploadTooLarge',
          upload_bad_type: 'uploadBadType',
          upload_no_text: 'uploadNoText',
          upload_invalid: 'uploadInvalid',
          upload_empty: 'uploadEmpty',
          upload_name: 'uploadName',
        };
        const code = map[err.code] ? err.code : 'upload_failed';
        const status = code === 'upload_too_large' ? 413 : code === 'upload_failed' ? 500 : 400;
        if (status === 500) console.error('[upload] failed:', err.message);
        return json(res, status, { error: msg(map[code] || 'uploadFailed', s.lang), code });
      }
    }

    /* ------------------------------- voice ----------------------------- */
    // Speech-to-text. English: Groq Whisper (whisper-large-v3-turbo) through the
    // Groq connector — the same model Nova listens with in coarena-chat.
    // Indonesian, and any Groq hiccup, fall back to Deepgram Nova-3.
    if (method === 'POST' && p === '/api/voice/transcribe') {
      const s = pickSession(req, res, cfg);
      const vlim = (cfg.limits && cfg.limits.voice) || {};
      const maxBytes = vlim.maxAudioBytes || 2 * 1024 * 1024;
      let raw;
      try {
        raw = await readRawBody(req, maxBytes);
      } catch (err) {
        const tooBig = err.code === 'too_large';
        return json(res, tooBig ? 413 : 400, { error: msg(tooBig ? 'voiceTooLarge' : 'voiceEmpty', s.lang), code: tooBig ? 'voice_too_large' : 'voice_empty' });
      }
      const ctype = audioContentType(req.headers['content-type']);
      if (!ctype) return json(res, 400, { error: msg('voiceBadType', s.lang), code: 'voice_bad_type' });
      if (!raw.length) return json(res, 400, { error: msg('voiceEmpty', s.lang), code: 'voice_empty' });
      if (raw.length > maxBytes) return json(res, 413, { error: msg('voiceTooLarge', s.lang), code: 'voice_too_large' });
      const quota = limiter.tryTool(s.id, 'voice');
      if (!quota.ok) return json(res, 429, { error: msg('voiceQuota', s.lang), code: 'voice_quota' });
      let heard = null;
      let groqFailed = false;
      if (s.lang !== 'id') {
        try {
          const form = new FormData();
          form.append('file', new Blob([raw], { type: ctype }), groqAudioFilename(ctype));
          form.append('model', GROQ_STT_MODEL);
          form.append('language', 'en');
          form.append('response_format', 'verbose_json');
          form.append('temperature', '0');
          const out = await gatewayFetch(cfg, 'llm', GROQ_LISTEN_PATH, { method: 'POST', body: form, timeoutMs: 45000 });
          heard = parseGroqTranscribe(out);
        } catch (err) {
          groqFailed = true;
          console.error('[voice] Groq listen failed, trying Deepgram:', err.message);
        }
      }
      if (!heard) {
        try {
          const out = await gatewayFetch(cfg, 'deepgram', listenPath(s.lang), { method: 'POST', headers: { 'content-type': ctype }, body: raw, timeoutMs: 45000 });
          heard = parseListen(out);
        } catch (err) {
          console.error('[voice] listen failed:', err.message);
          return json(res, (groqFailed || err.status !== 503) ? 502 : 503, { error: msg('voiceDown', s.lang), code: 'voice_down' });
        }
      }
      if (!heard.text) return json(res, 422, { error: msg('voiceNoSpeech', s.lang), code: 'voice_no_speech' });
      return json(res, 200, { ok: true, text: heard.text, seconds: Math.round((heard.seconds || 0) * 10) / 10, confidence: heard.confidence ?? null, lang: s.lang });
    }

    // Text-to-speech. English replies: Groq Orpheus (canopylabs/orpheus-v1-english)
    // — sentence-sized chunks joined into one WAV. Indonesian and any Groq
    // hiccup fall back to Deepgram (Flux Dewi for Indonesian, Aura-2 for English).
    if (method === 'POST' && p === '/api/voice/speak') {
      const s = pickSession(req, res, cfg);
      let body;
      try {
        body = await readBody(req, 64_000);
      } catch (err) {
        return json(res, err.status || 400, { error: msg('badJson', s.lang) });
      }
      const vlim = (cfg.limits && cfg.limits.voice) || {};
      const text = cleanSpeakText(body.text, vlim.maxSpeakChars || 600);
      if (!text) return json(res, 400, { error: msg('speakEmpty', s.lang), code: 'speak_empty' });
      const quota = limiter.tryTool(s.id, 'speak');
      if (!quota.ok) return json(res, 429, { error: msg('voiceQuota', s.lang), code: 'voice_quota' });
      let out = null;
      if (s.lang !== 'id') {
        const voice = groqVoice(cfg.voice && cfg.voice.groqVoice);
        const chunks = groqSpeakChunks(text);
        try {
          const parts = [];
          for (const chunk of chunks) {
            const part = await gatewayFetch(cfg, 'llm', GROQ_SPEAK_PATH, {
              method: 'POST',
              body: { model: GROQ_TTS_MODEL, voice, input: chunk, response_format: 'wav' },
              binary: true,
              timeoutMs: 30000,
            });
            parts.push(part.bytes);
          }
          const wav = concatWav(parts);
          if (!wav || !wav.length) throw new Error('Groq returned no playable audio');
          out = { bytes: Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength), contentType: 'audio/wav' };
        } catch (err) {
          console.error('[voice] Groq speak failed, trying Deepgram:', err.message);
          out = null;
        }
      }
      if (!out) {
        const model = speakModelFor(cfg.voice && cfg.voice.speakModel, s.lang);
        try {
          out = await gatewayFetch(cfg, 'deepgram', speakPath(model), { method: 'POST', body: { text }, binary: true, timeoutMs: 30000 });
        } catch (err) {
          // The language voice (e.g. Flux Indonesian) can be unavailable for an
          // account: fall back to the always-on Aura-2 voice rather than silence.
          if (model === SPEAK_MODEL_FALLBACK) {
            console.error('[voice] speak failed:', err.message);
            return json(res, err.status === 503 ? 503 : 502, { error: msg('voiceDown', s.lang), code: 'voice_down' });
          }
          try {
            out = await gatewayFetch(cfg, 'deepgram', speakPath(SPEAK_MODEL_FALLBACK), { method: 'POST', body: { text }, binary: true, timeoutMs: 30000 });
          } catch (err2) {
            console.error('[voice] speak failed (language voice and fallback):', err.message, '|', err2.message);
            return json(res, err2.status === 503 ? 503 : 502, { error: msg('voiceDown', s.lang), code: 'voice_down' });
          }
        }
      }
      const type = out.contentType && out.contentType.startsWith('audio/') ? out.contentType : 'audio/mpeg';
      res.writeHead(200, { 'content-type': type, 'content-length': out.bytes.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(out.bytes);
    }

    /* ----------------------------- renders ----------------------------- */
    // A render belongs to the session that asked for it: the card polls the
    // JSON status, then plays the MP4 and shows its first frame as poster.
    if (method === 'GET' || method === 'HEAD') {
      const rm = /^\/api\/render\/(r_[a-f0-9]{8})(?:\.mp4|\/poster\.png)?$/.exec(p);
      if (rm) {
        const sidCookie = parseCookies(req)[COOKIE];
        const s = sidCookie ? resumeSession(sidCookie, cfg.limits) : null;
        const job = s ? findRender(rm[1]) : null;
        if (!job || job.sid !== s.id) return json(res, 404, { error: 'not found' });
        if (p.endsWith('.mp4')) {
          const { mp4 } = renderPaths(job.id);
          if (job.state !== 'done' || !fs.existsSync(mp4)) return json(res, 409, { error: 'render not ready', code: 'render_not_ready' });
          return serveRangeFile(req, res, mp4, 'video/mp4', 'private, max-age=3600');
        }
        if (p.endsWith('/poster.png')) {
          const { poster } = renderPaths(job.id);
          if (job.state !== 'done' || !fs.existsSync(poster)) return json(res, 404, { error: 'not found' });
          return serveRangeFile(req, res, poster, 'image/png', 'private, max-age=3600');
        }
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, publicRender(job));
      }
    }

    /* --------------------------- documents ----------------------------- */
    if ((method === 'GET' || method === 'HEAD') && p.startsWith('/api/documents/')) {
      // Only the session that owns a document may download it. No new session
      // is created for a stray download link.
      const sid = parseCookies(req)[COOKIE];
      const s = sid ? resumeSession(sid, cfg.limits) : null;
      let id = '';
      try {
        id = decodeURIComponent(p.slice('/api/documents/'.length));
      } catch {
        id = '';
      }
      const doc = s && /^[a-z0-9_]+$/i.test(id) ? store.getDocument(s.id, id) : null;
      if (!doc) return json(res, 404, { error: 'not found' });
      const safeName = String(doc.name).replace(/["\r\n\\/]/g, '_');
      res.writeHead(200, {
        'content-type': doc.mime,
        'content-length': doc.bytes.length,
        'content-disposition': `attachment; filename="${safeName}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      });
      return res.end(method === 'HEAD' ? undefined : doc.bytes);
    }
    if (method === 'DELETE' && p.startsWith('/api/documents/')) {
      // Discard an uploaded file that was never sent (the ✕ on a pending chip).
      // Only the owning session's uploads can be removed; files Cocoa made stay.
      const s = pickSession(req, res, cfg);
      let id = '';
      try {
        id = decodeURIComponent(p.slice('/api/documents/'.length));
      } catch {
        id = '';
      }
      const doc = /^[a-z0-9_]+$/i.test(id) ? store.getDocument(s.id, id) : null;
      if (!doc || doc.source !== 'uploaded') return json(res, 404, { error: 'not found' });
      const removed = store.removeDocument(s.id, id);
      return json(res, 200, { ok: true, removed });
    }

    /* ----------------------------- memory ------------------------------ */
    if (method === 'POST' && p === '/api/memory') {
      const s = pickSession(req, res, cfg);
      let body;
      try {
        body = await readBody(req, 8000);
      } catch (err) {
        return json(res, err.status || 400, { error: msg('badJson', s.lang) });
      }
      try {
        const item = store.addMemory(s.id, body.fact, body.category);
        if (!item.duplicate && pineconeReady(cfg)) {
          try {
            await upsertMemory(cfg, s.id, item);
          } catch (err) {
            console.error('[pinecone] upsert failed:', err.message);
          }
        }
        return json(res, 200, { ok: true, item });
      } catch (err) {
        return json(res, 400, { error: msg('factRequired', s.lang), code: err.code });
      }
    }
    if (method === 'DELETE' && p.startsWith('/api/memory/')) {
      const s = pickSession(req, res, cfg);
      const id = decodeURIComponent(p.slice('/api/memory/'.length));
      const removed = store.removeMemory(s.id, id);
      if (removed > 0 && pineconeReady(cfg)) {
        try {
          await deleteMemories(cfg, s.id, [id]);
        } catch (err) {
          console.error('[pinecone] delete failed:', err.message);
        }
      }
      return json(res, 200, { ok: true, removed });
    }

    /* ---------------------------- reminders ---------------------------- */
    if (method === 'POST' && p === '/api/reminders') {
      const s = pickSession(req, res, cfg);
      let body;
      try {
        body = await readBody(req, 8000);
      } catch (err) {
        return json(res, err.status || 400, { error: msg('badJson', s.lang) });
      }
      try {
        const item = store.addReminder(s.id, body.text, body.when);
        return json(res, 200, { ok: true, item: { ...item, whenLocal: formatWhen(item.when, s.lang, { seconds: true }) } });
      } catch (err) {
        const map = { text_required: 'reminderTextRequired', when_invalid: 'reminderWhenInvalid', when_past: 'reminderWhenPast' };
        return json(res, 400, { error: msg(map[err.code] || 'internal', s.lang), code: err.code });
      }
    }
    if (method === 'DELETE' && p.startsWith('/api/reminders/')) {
      const s = pickSession(req, res, cfg);
      const id = decodeURIComponent(p.slice('/api/reminders/'.length));
      return json(res, 200, { ok: true, removed: store.removeReminder(s.id, id) });
    }

    /* ------------------------- inbox + reset --------------------------- */
    if (method === 'POST' && p === '/api/inbox/ack') {
      const s = pickSession(req, res, cfg);
      const body = await readBody(req, 8000);
      return json(res, 200, { ok: true, acked: store.ackInbox(s.id, body.ids) });
    }

    if (method === 'POST' && p === '/api/reset') {
      const s = pickSession(req, res, cfg);
      const counts = store.resetSession(s.id);
      if (pineconeReady(cfg)) {
        try {
          await deleteMemories(cfg, s.id, null);
        } catch (err) {
          console.error('[pinecone] namespace reset failed:', err.message);
        }
      }
      return json(res, 200, { ok: true, counts });
    }

    return json(res, 404, { error: 'not found' });
  }

  if (method === 'GET' || method === 'HEAD') return serveStatic(res, p, method);
  return json(res, 405, { error: 'method not allowed' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    console.error('[http] error:', err && err.stack ? err.stack : err);
    if (!res.headersSent) json(res, err.status || 500, { error: 'internal error' });
    else res.end();
  });
});

server.listen(PORT, process.env.COCOA_HOST || '0.0.0.0', () => {
  console.log(`Cocoa is awake on :${PORT} (started ${STARTED})`);
  const beat = () => {
    try {
      const fired = tick();
      if (fired.length) console.log(`fired ${fired.length} reminder(s)`);
    } catch (err) {
      console.error('tick failed:', err.message);
    }
  };
  beat();
  setInterval(beat, 15_000);
});
