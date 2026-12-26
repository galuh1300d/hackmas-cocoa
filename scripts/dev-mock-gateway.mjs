// LOCAL DEVELOPMENT ONLY. Emulates the Sprites connector gateway on your laptop
// so Cocoa can be tested before deploying to a Sprite. It reads provider keys
// from the environment (e.g. `set -a; . ../coarena-chat/.env.local; set +a`)
// and obviously never runs inside the Sprite.
//
//   MOCK_LLM_BASE=https://api.groq.com/openai/v1 MOCK_LLM_KEY=$GROQ_API_KEY \
//   MOCK_EXA_KEY=$EXA_API_KEY node scripts/dev-mock-gateway.mjs
//
// Then start Cocoa with SPRITES_GATEWAY=http://127.0.0.1:9999/v1/gateway
import http from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 9999);
const LLM_BASE = (process.env.MOCK_LLM_BASE || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
const LLM_KEY = process.env.MOCK_LLM_KEY || '';
const EXA_BASE = 'https://api.exa.ai';
const EXA_KEY = process.env.MOCK_EXA_KEY || '';

const CONNECTIONS = { connection: [{ id: 'conn_mock_llm', provider: 'custom_api' }, { id: 'conn_mock_exa', provider: 'exa' }] };

async function proxy(res, url, headers, body) {
  const upstream = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  const text = await upstream.text();
  res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' });
  res.end(text);
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (req.method === 'GET' && p === '/v1/gateway/list') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ connections: CONNECTIONS.connection, restricted: [], available: [] }));
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    if (p.includes('/conn_mock_llm/')) {
      return proxy(res, `${LLM_BASE}/chat/completions`, { authorization: `Bearer ${LLM_KEY}` }, raw);
    }
    if (p.includes('/conn_mock_exa/')) {
      const sub = p.split('/conn_mock_exa/')[1] || 'search';
      return proxy(res, `${EXA_BASE}/${sub}`, { 'x-api-key': EXA_KEY }, raw);
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'mock gateway: no such connector' }));
  })
  .listen(PORT, '127.0.0.1', () => console.log(`mock gateway on http://127.0.0.1:${PORT}`));
