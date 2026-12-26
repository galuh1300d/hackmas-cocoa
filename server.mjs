// Cocoa — the Sprite-side server. Zero dependencies: Node's http module,
// static files from public/, JSON APIs, and a 15-second heartbeat that fires
// reminders into the inbox.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig } from './lib/config.mjs';
import { gatewayList } from './lib/gateway.mjs';
import { runAgent } from './lib/agent.mjs';
import { tick } from './lib/tick.mjs';
import {
  listMemory,
  addMemory,
  removeMemory,
  upcomingReminders,
  addReminder,
  removeReminder,
  getBriefing,
  listInbox,
  formatWhen,
} from './lib/store.mjs';

const PORT = Number(process.env.PORT || 8080);
const PUBLIC_DIR = path.join(ROOT, 'public');
const STARTED = new Date().toISOString();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  });
  res.end(body);
}

function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('body terlalu besar'), { status: 413 }));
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
        reject(Object.assign(new Error('JSON tidak valid'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, relPath) {
  const safe = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const target = path.join(PUBLIC_DIR, safe === '/' || safe === '\\' ? 'index.html' : safe);
  if (!target.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'forbidden' });
  let file = target;
  try {
    if (fs.statSync(target).isDirectory()) file = path.join(target, 'index.html');
  } catch {
    return json(res, 404, { error: 'not found' });
  }
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(buf);
  });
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

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method || 'GET';

  if (method === 'GET' && p === '/api/health') {
    let status;
    try {
      status = await connectorStatus();
    } catch (err) {
      status = { gateway: 'error', gatewayError: err.message, connectors: [], llm: [] };
    }
    return json(res, 200, { ok: true, startedAt: STARTED, now: new Date().toISOString(), ...status });
  }

  if (method === 'GET' && p === '/api/state') {
    const memory = listMemory();
    const reminders = upcomingReminders().map((r) => ({ ...r, when_local: formatWhen(r.when) }));
    return json(res, 200, {
      now: new Date().toISOString(),
      memory,
      reminders,
      briefing: getBriefing(),
      inbox: listInbox(),
    });
  }

  if (method === 'POST' && p === '/api/chat') {
    const body = await readBody(req);
    const text = String(body.text || '').trim().slice(0, 6000);
    if (!text) return json(res, 400, { error: 'Pesan kosong.' });
    const history = Array.isArray(body.history)
      ? body.history
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 6000) }))
      : [];
    const events = [];
    try {
      const out = await runAgent({
        history,
        userText: text,
        onEvent: (ev) => events.push(ev),
      });
      return json(res, 200, { reply: out.text, toolEvents: out.toolEvents, provider: out.provider, model: out.model, usage: out.usage });
    } catch (err) {
      return json(res, err.status || 500, { error: err.message, events });
    }
  }

  if (method === 'POST' && p === '/api/memory') {
    const body = await readBody(req);
    if (body.fact) {
      const item = addMemory(body.fact, body.category);
      return json(res, 200, { ok: true, item });
    }
    return json(res, 400, { error: 'fact wajib.' });
  }

  if (method === 'DELETE' && p.startsWith('/api/memory/')) {
    const id = decodeURIComponent(p.slice('/api/memory/'.length));
    return json(res, 200, { ok: true, removed: removeMemory(id) });
  }

  if (method === 'POST' && p === '/api/reminders') {
    const body = await readBody(req);
    try {
      const item = addReminder(body.text, body.when);
      return json(res, 200, { ok: true, item: { ...item, when_local: formatWhen(item.when) } });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (method === 'DELETE' && p.startsWith('/api/reminders/')) {
    const id = decodeURIComponent(p.slice('/api/reminders/'.length));
    return json(res, 200, { ok: true, removed: removeReminder(id) });
  }

  if (p.startsWith('/api/')) return json(res, 404, { error: 'not found' });
  if (method === 'GET' || method === 'HEAD') return serveStatic(res, p);
  return json(res, 405, { error: 'method not allowed' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    if (!res.headersSent) json(res, err.status || 500, { error: err.message || 'internal error' });
    else res.end();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Cocoa is awake on :${PORT} (started ${STARTED})`);
  // Heartbeat: fire due reminders even when nobody is chatting.
  try {
    tick();
  } catch (err) {
    console.error('tick failed:', err.message);
  }
  setInterval(() => {
    try {
      const fired = tick();
      if (fired.length) console.log(`fired ${fired.length} reminder(s)`);
    } catch (err) {
      console.error('tick failed:', err.message);
    }
  }, 15_000);
});
