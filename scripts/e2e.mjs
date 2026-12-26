// End-to-end smoke test for a deployed Cocoa. Run against the local mock or
// the real Sprite URL:
//
//   node scripts/e2e.mjs https://cocoa--cocoa--default--<org>.sprites.app
//
// Exercises: health/connectors → remember → web_search (Exa connector) →
// reminder → its firing into the inbox → morning briefing → cleanup.
const BASE = (process.argv[2] || process.env.COCOA_URL || 'http://127.0.0.1:8089').replace(/\/+$/, '');

let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log(`\nCocoa e2e → ${BASE}\n`);

  console.log('1. health & connectors');
  const health = await api('/api/health');
  check('GET /api/health → 200', health.status === 200, `got ${health.status}`);
  check('gateway reachable', health.json?.gateway === 'ok', JSON.stringify(health.json?.gatewayError || ''));
  for (const c of health.json?.connectors || []) {
    check(`connector ${c.label || c.key} connected`, c.state === 'connected', `state=${c.state}`);
  }
  check('llm provider configured', (health.json?.llm || []).length > 0);

  console.log('2. UI is served');
  const home = await fetch(`${BASE}/`);
  const html = await home.text();
  check('GET / → 200 html', home.status === 200 && html.includes('Cocoa'));
  const js = await fetch(`${BASE}/app.js`);
  check('GET /app.js → 200', js.status === 200);

  console.log('3. chat turn calls tools through the gateway');
  const marker = `e2e-${Date.now()}`;
  const chat = await api('/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      text: `Halo Cocoa, ini tes otomatis. Tolong ingat: aku sedang menguji dengan penanda ${marker}. Lalu cari di web berita terbaru tentang Fly.io Sprites. Terakhir, pasang pengingat "cek hasil tes" untuk 1 menit dari sekarang.`,
      history: [],
    }),
  });
  check('POST /api/chat → 200', chat.status === 200, chat.text.slice(0, 300));
  const names = (chat.json?.toolEvents || []).map((t) => t.name);
  check('called remember', names.includes('remember'), JSON.stringify(names));
  check('called web_search (Exa connector)', names.includes('web_search'), JSON.stringify(names));
  check('called set_reminder', names.includes('set_reminder'), JSON.stringify(names));
  const search = (chat.json?.toolEvents || []).find((t) => t.name === 'web_search');
  check('web_search returned results', (search?.result?.results || []).length > 0, JSON.stringify(search?.result || {}).slice(0, 200));
  check('reply is non-empty Indonesian text', (chat.json?.reply || '').length > 20, chat.json?.reply || '');
  console.log(`     reply: ${(chat.json?.reply || '').replace(/\s+/g, ' ').slice(0, 200)}…`);

  console.log('4. memory persisted to disk');
  const st = await api('/api/state');
  const mem = (st.json?.memory || []).find((m) => m.text.includes(marker));
  check('marker fact in memory', Boolean(mem), JSON.stringify(st.json?.memory || []).slice(0, 300));
  const rem = (st.json?.reminders || []).find((r) => /cek hasil tes/i.test(r.text));
  check('reminder scheduled', Boolean(rem));

  console.log('5. reminder fires into inbox');
  if (rem) {
    // wait up to 80s for the heartbeat to pick it up
    let inboxEntry = null;
    for (let i = 0; i < 16 && !inboxEntry; i++) {
      await sleep(5000);
      const s2 = await api('/api/state');
      inboxEntry = (s2.json?.inbox || []).find((n) => n.reminderId === rem.id || /cek hasil tes/i.test(n.text));
    }
    check('reminder appeared in inbox', Boolean(inboxEntry), 'waited 80s');
  }

  console.log('6. morning briefing');
  const briefing = await api('/api/state');
  const b = briefing.json?.briefing;
  check('briefing exists for today', Boolean(b && b.text && b.date), JSON.stringify(b || null).slice(0, 200));

  console.log('7. cleanup test data');
  if (mem) await api(`/api/memory/${encodeURIComponent(mem.id)}`, { method: 'DELETE' });
  if (rem) await api(`/api/reminders/${encodeURIComponent(rem.id)}`, { method: 'DELETE' });
  const after = await api('/api/state');
  check('marker removed', !(after.json?.memory || []).some((m) => m.text.includes(marker)));

  console.log(`\nResult: ${pass} passed, ${fail} failed\n`);
  process.exit(fail ? 1 : 0);
}

main().catch((err) => {
  console.error('e2e crashed:', err);
  process.exit(1);
});
