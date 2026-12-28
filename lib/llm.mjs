// Cocoa — LLM calls. By default providers go through a Sprites connector
// (custom API), so the model provider's key stays in Fly. A provider entry may
// instead opt into calling Nebius Token Factory directly ("provider": "nebius");
// its key is read from the environment (NEBIUS_API_KEY by default) and never
// stored in config. Providers are tried in order; the first one that answers
// wins. Every attempt is recorded so /api/health can tell "process healthy"
// apart from "gateway reachable" and "provider call succeeded".
import { loadConfig, NEBIUS_API_BASE } from './config.mjs';
import { gatewayFetch } from './gateway.mjs';
import { recordProvider } from './status.mjs';

const isNebius = (p) => String(p.provider || '').toLowerCase() === 'nebius';

function httpError(label, status, json, text) {
  const rawErr = json && (json.error?.message || json.message || json.error || json.detail);
  const detail = typeof rawErr === 'string' ? rawErr : rawErr ? JSON.stringify(rawErr) : text.slice(0, 300);
  const err = new Error(`${label} → HTTP ${status}: ${detail}`);
  err.status = status;
  return err;
}

async function nebiusFetch(p, body, timeoutMs) {
  const envName = p.apiKeyEnv || 'NEBIUS_API_KEY';
  const apiKey = process.env[envName];
  if (!apiKey) {
    const err = new Error(`${envName} belum diatur — set API key Token Factory sebagai env var di Sprite`);
    err.status = 503;
    throw err;
  }
  const base = String(p.baseUrl || p.base_url || process.env.NEBIUS_API_BASE || NEBIUS_API_BASE).replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok) throw httpError('Token Factory', res.status, json, text);
    if (!json || typeof json !== 'object') throw new Error('Token Factory returned a non-JSON response');
    return json;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error(`Token Factory timeout setelah ${Math.round(timeoutMs / 1000)} dtk`);
      e.status = 504;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function chatCompletion({ messages, tools, maxTokens = 2048, temperature = 0.7, timeoutMs = 90000 }) {
  const cfg = loadConfig();
  const providers = (cfg.llm || []).filter((p) => p && p.model && (isNebius(p) || p.connector));
  if (!providers.length) {
    const err = new Error('No LLM provider is configured in data/config.json');
    err.status = 503;
    err.code = 'not_configured';
    throw err;
  }

  const errors = [];
  for (const p of providers) {
    const name = p.name || p.model;
    try {
      const body = {
        model: p.model,
        messages,
        max_tokens: p.maxTokens ?? maxTokens,
      };
      const temp = p.temperature ?? temperature;
      if (typeof temp === 'number') body.temperature = temp;
      if (tools && tools.length) {
        body.tools = tools;
        body.tool_choice = 'auto';
      }
      if (p.reasoning) body.reasoning_effort = p.reasoning;
      if (p.extra && typeof p.extra === 'object') Object.assign(body, p.extra);

      const out = isNebius(p)
        ? await nebiusFetch(p, body, timeoutMs)
        : await gatewayFetch(cfg, p.connector, '/chat/completions', { body, timeoutMs });
      const choice = out && out.choices && out.choices[0];
      if (!choice || !choice.message) throw new Error('provider response had no choices[0].message');
      recordProvider(name, true);
      return {
        message: choice.message,
        finishReason: choice.finish_reason || null,
        usage: out.usage || null,
        provider: name,
        model: p.model,
      };
    } catch (err) {
      recordProvider(name, false, err.message);
      errors.push(`${name}: ${err.message}`);
    }
  }
  const err = new Error(`All LLM providers failed → ${errors.join(' | ')}`);
  err.status = 502;
  err.code = 'provider_down';
  throw err;
}
