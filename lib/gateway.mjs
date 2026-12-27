// Cocoa — Sprites connector gateway client.
//
// On Sprites 2 the gateway lives at http://sprite.internal/v1/gateway and
// authenticates the calling Sprite by identity. No API key ever enters the
// Sprite: the gateway attaches the credential that Fly keeps encrypted.
import { GATEWAY } from './config.mjs';

export function connector(cfg, key) {
  const c = cfg.connectors && cfg.connectors[key];
  if (!c || !c.id) {
    const err = new Error(`Connector "${key}" belum diatur di data/config.json`);
    err.status = 503;
    throw err;
  }
  return c;
}

export function gatewayUrl(cfg, key, relPath) {
  const c = connector(cfg, key);
  const provider = c.provider || 'custom_api';
  // `base_url` is the connector's gateway_base_url as reported by the Sprite
  // (sprite-env connectors find <provider>); fall back to the Sprites 2 form.
  const base = (c.base_url || `${GATEWAY}/${provider}/${c.id}`).replace(/\/+$/, '');
  return `${base}/${String(relPath).replace(/^\/+/, '')}`;
}

export async function gatewayFetch(cfg, key, relPath, { method = 'POST', body, headers, timeoutMs = 45000, binary = false } = {}) {
  const url = gatewayUrl(cfg, key, relPath);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // Binary bodies (audio) and multipart forms (Whisper upload) go out
    // untouched; JSON is the default for everything else.
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    const raw = body instanceof Uint8Array || form;
    const res = await fetch(url, {
      method,
      headers: raw ? { ...headers } : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (binary) {
      if (!res.ok) {
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        const rawErr = json && (json.error?.message || json.message || json.error || json.detail);
        const detail = typeof rawErr === 'string' ? rawErr : rawErr ? JSON.stringify(rawErr) : text.slice(0, 300);
        const err = new Error(`gateway ${key} → HTTP ${res.status}: ${detail}`);
        err.status = res.status;
        err.body = json ?? text;
        throw err;
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      return { bytes, contentType: res.headers.get('content-type') || 'application/octet-stream', status: res.status };
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok) {
      const rawErr = json && (json.error?.message || json.message || json.error || json.detail);
      const detail = typeof rawErr === 'string' ? rawErr : rawErr ? JSON.stringify(rawErr) : text.slice(0, 300);
      const err = new Error(`gateway ${key} → HTTP ${res.status}: ${detail}`);
      err.status = res.status;
      err.body = json ?? text;
      throw err;
    }
    return json ?? text;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error(`gateway ${key} timeout setelah ${Math.round(timeoutMs / 1000)} dtk`);
      e.status = 504;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** List connectors this Sprite can use, see but not use, and available providers. */
export async function gatewayList(timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${GATEWAY}/list`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`gateway list HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Is our connector id present in the named section of the gateway list? */
export function listedIn(gw, section, id) {
  const arr = gw && Array.isArray(gw[section]) ? gw[section] : [];
  return arr.some((entry) => JSON.stringify(entry).includes(id));
}
