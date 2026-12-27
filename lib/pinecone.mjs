// Cocoa — semantic memory through the Pinecone connector. Each guest session
// gets its own Pinecone namespace (the session id), so one browser's facts can
// never surface in another's recall. Vectors are made by Pinecone's embedding
// model through the same gateway; no key ever reaches the Sprite.
import { gatewayFetch } from './gateway.mjs';

export const DEFAULT_INDEX = 'cocoa-memory';
export const EMBED_MODEL = 'multilingual-e5-large';
export const EMBED_DIMENSION = 1024;
const API_VERSION = '2025-10';

export function pineconeConfig(cfg) {
  const c = cfg && cfg.connectors && cfg.connectors.pinecone;
  if (!c || !c.id) return null;
  const p = (cfg && cfg.pinecone) || {};
  return {
    index: String(p.index || DEFAULT_INDEX).replace(/[^a-z0-9_-]/gi, ''),
    model: String(p.model || EMBED_MODEL),
    topK: Math.min(10, Math.max(1, Number(p.topK) || 4)),
  };
}

/** True when the Pinecone connector is configured; callers then best-effort sync. */
export function pineconeReady(cfg) {
  return Boolean(pineconeConfig(cfg));
}

export async function embed(cfg, text, inputType = 'passage', timeoutMs = 20000) {
  const p = pineconeConfig(cfg);
  if (!p) throw new Error('pinecone connector is not configured');
  const out = await gatewayFetch(cfg, 'pinecone', '/embed', {
    method: 'POST',
    headers: { 'x-pinecone-api-version': API_VERSION },
    body: {
      model: p.model,
      inputs: [{ text: String(text || '').slice(0, 2000) }],
      parameters: { input_type: inputType, truncate: 'END' },
    },
    timeoutMs,
  });
  const values = out && out.data && out.data[0] && out.data[0].values;
  if (!Array.isArray(values) || !values.length) throw new Error('pinecone embed returned no vector');
  return values;
}

function indexPath(p, tail) {
  return `/indexes/${encodeURIComponent(p.index)}${tail}`;
}

/** Store one saved fact's vector in this session's namespace. */
export async function upsertMemory(cfg, sid, memory, { timeoutMs = 20000 } = {}) {
  const p = pineconeConfig(cfg);
  if (!p) return false;
  const values = await embed(cfg, memory.text, 'passage', timeoutMs);
  await gatewayFetch(cfg, 'pinecone', indexPath(p, '/vectors/upsert'), {
    method: 'POST',
    headers: { 'x-pinecone-api-version': API_VERSION },
    body: {
      vectors: [
        {
          id: String(memory.id),
          values,
          metadata: {
            sid: String(sid),
            text: String(memory.text).slice(0, 500),
            category: String(memory.category || 'other'),
            at: String(memory.at || ''),
          },
        },
      ],
      namespace: String(sid),
    },
    timeoutMs,
  });
  return true;
}

/** Remove vectors for specific memory ids (or the whole session namespace on reset). */
export async function deleteMemories(cfg, sid, ids = null, { timeoutMs = 15000 } = {}) {
  const p = pineconeConfig(cfg);
  if (!p) return false;
  const body = Array.isArray(ids) ? { ids: ids.map(String), namespace: String(sid) } : { deleteAll: true, namespace: String(sid) };
  if (Array.isArray(ids) && !ids.length) return true;
  await gatewayFetch(cfg, 'pinecone', indexPath(p, '/vectors/delete'), {
    method: 'POST',
    headers: { 'x-pinecone-api-version': API_VERSION },
    body,
    timeoutMs,
  });
  return true;
}

/** Nearest saved facts for a natural-language query, scoped to one session. */
export async function recall(cfg, sid, query, { topK, timeoutMs = 20000 } = {}) {
  const p = pineconeConfig(cfg);
  if (!p) throw new Error('pinecone connector is not configured');
  const values = await embed(cfg, query, 'query', timeoutMs);
  const k = Math.min(10, Math.max(1, Number(topK) || p.topK));
  const out = await gatewayFetch(cfg, 'pinecone', indexPath(p, '/query'), {
    method: 'POST',
    headers: { 'x-pinecone-api-version': API_VERSION },
    body: { vector: values, topK: k, includeMetadata: true, namespace: String(sid) },
    timeoutMs,
  });
  const matches = Array.isArray(out && out.matches) ? out.matches : [];
  return matches.map((m) => {
    const meta = m.metadata || {};
    return { id: String(m.id), score: Number(m.score) || 0, text: String(meta.text || ''), category: String(meta.category || 'other') };
  });
}
