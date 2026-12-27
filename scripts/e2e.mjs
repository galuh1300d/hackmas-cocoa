// End-to-end smoke test for a deployed Cocoa. Run against the local mock or
// the real Sprite URL:
//
//   node scripts/e2e.mjs http://127.0.0.1:8089
//   node scripts/e2e.mjs https://cocoa-cambj.sprites.app
//
// Every run creates its own fresh guest session(s) with random markers, so it
// never reads or touches another visitor's data (or the owner's).
// Optional: set COCOA_OWNER_KEY to also verify the owner-only morning briefing
// is stored under today's date (WIB).
//
// Checks: health/connectors → UI → fresh guest defaults (English) → session
// isolation → validation → one real chat turn (remember + Exa web_search +
// set_reminder) → rate limit → persisted memory/stitches → the reminder fires
// into the inbox exactly once (matched by reminder id, never by old text) →
// inbox ack → briefing privacy → reset.
const BASE = (process.argv[2] || process.env.COCOA_URL || 'http://127.0.0.1:8089').replace(/\/+$/, '');
const OWNER_KEY = process.env.COCOA_OWNER_KEY || '';

let pass = 0;
let fail = 0;
let skip = 0;
function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}
function skipped(name) {
  skip++;
  console.log(`  – ${name} (skipped)`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wibDate = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

const CLIENTS = [];

/** A tiny cookie-jar client: one instance == one browser session. */
function makeClient() {
  let cookie = '';
  const lastSetCookies = [];
  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (cookie) headers.cookie = cookie;
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        method: opts.method || 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        redirect: 'manual',
      });
    } catch (err) {
      return { status: 0, json: null, text: String(err.message || err), headers: new Headers() };
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      lastSetCookies.push(sc);
      const m = /(?:^|,\s*)cocoa_sid=([^;]+)/.exec(sc);
      if (m) cookie = `cocoa_sid=${m[1]}`;
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  const client = { api, lastSetCookies, get cookie() { return cookie; } };
  CLIENTS.push(client);
  return client;
}

/** Best-effort cleanup: wipe only the guest sessions this run created (never the owner). */
async function cleanupSessions() {
  let cleaned = 0;
  for (const c of CLIENTS) {
    if (!/^cocoa_sid=g_/.test(c.cookie)) continue;
    try {
      const r = await c.api('/api/reset', { method: 'POST', body: {} });
      if (r.status === 200) cleaned++;
    } catch {
      /* the Sprite may be unreachable; guest sessions expire on their own */
    }
  }
  if (cleaned) console.log(`Cleanup: reset ${cleaned} guest session(s) created by this run.`);
}

async function main() {
  console.log(`\nCocoa e2e → ${BASE}\n`);
  const marker = `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const A = makeClient();
  const B = makeClient();

  console.log('1. health & connectors');
  const health = await A.api('/api/health');
  check('GET /api/health → 200', health.status === 200, `got ${health.status}`);
  check('server process is up', health.json?.ok === true && health.json?.process === 'up');
  check('gateway reachable', health.json?.gateway === 'ok', JSON.stringify(health.json?.gatewayError || ''));
  for (const c of health.json?.connectors || []) {
    check(`connector ${c.label || c.key} connected`, c.state === 'connected', `state=${c.state}`);
  }
  check('llm provider configured', (health.json?.llm || []).length > 0);
  check('health reports provider call state', Boolean(health.json?.provider && health.json.provider.state));

  console.log('2. UI is served');
  const home = await fetch(`${BASE}/`);
  const html = await home.text();
  check('GET / → 200 html', home.status === 200 && html.includes('Cocoa'));
  check('UI has the one-click demo button', html.includes('id="btn-knit"') && html.includes('Knit my first reminder'));
  check('UI ships a strict CSP', /default-src 'self'/.test(home.headers.get('content-security-policy') || ''));
  const js = await fetch(`${BASE}/app.js`);
  check('GET /app.js → 200', js.status === 200 && (await js.text()).length > 5000);
  const css = await fetch(`${BASE}/style.css`);
  check('GET /style.css → 200', css.status === 200);

  console.log('3. a fresh guest gets a private, English-first session');
  const stA0 = await A.api('/api/state');
  check('GET /api/state → 200', stA0.status === 200, `got ${stA0.status}`);
  check('guest cookie is HttpOnly + SameSite=Lax', A.lastSetCookies.some((c) => /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c)));
  check('guest session is new and anonymous', stA0.json?.session?.kind === 'guest' && /^g_[0-9a-f]{36}$/.test(A.cookie.replace('cocoa_sid=', '')));
  check('guest defaults to English', stA0.json?.session?.lang === 'en');
  check('guest starts with an empty sweater', (stA0.json?.memory || []).length === 0 && (stA0.json?.stitches || []).length === 0);
  check('guest sees only the synthetic sample, no private briefing', stA0.json?.briefing === null && stA0.json?.sample?.synthetic === true);

  const stB0 = await B.api('/api/state');
  check('second visitor gets a different guest session', stB0.status === 200 && stB0.json?.session?.kind === 'guest' && /^cocoa_sid=g_[0-9a-f]{36}$/.test(B.cookie) && B.cookie !== A.cookie);

  console.log('4. validation of direct writes');
  const badMem = await A.api('/api/memory', { method: 'POST', body: { fact: '   ' } });
  check('empty memory fact → 400 fact_required', badMem.status === 400 && badMem.json?.code === 'fact_required', `got ${badMem.status}`);
  const pastRem = await A.api('/api/reminders', { method: 'POST', body: { text: 'too late', when: '2020-01-01T00:00:00Z' } });
  check('reminder in the past → 400 when_past', pastRem.status === 400 && pastRem.json?.code === 'when_past', `got ${pastRem.status}`);
  const badLang = await A.api('/api/lang', { method: 'POST', body: { lang: 'fr' } });
  check('unknown language → 400 lang_invalid', badLang.status === 400 && badLang.json?.code === 'lang_invalid', `got ${badLang.status}`);
  const badOwner = await A.api('/?owner=definitely-not-the-key');
  check('wrong owner key → 403', badOwner.status === 403, `got ${badOwner.status}`);

  console.log('5. session isolation');
  const memFact = `my e2e marker is ${marker}`;
  const addA = await A.api('/api/memory', { method: 'POST', body: { fact: memFact, category: 'other' } });
  check('guest A can add a memory', addA.status === 200 && addA.json?.item?.id, addA.text.slice(0, 200));
  const directMemId = addA.json?.item?.id;
  const dupA = await A.api('/api/memory', { method: 'POST', body: { fact: memFact } });
  check('duplicate memory is deduped', dupA.status === 200 && dupA.json?.item?.id === directMemId && dupA.json?.item?.duplicate === true);
  const stA1 = await A.api('/api/state');
  const stB1 = await B.api('/api/state');
  check('guest A sees their own memory', (stA1.json?.memory || []).some((m) => m.id === directMemId));
  check('guest B does NOT see guest A’s memory', !(stB1.json?.memory || []).some((m) => m.text.includes(marker)) && (stB1.json?.stitches || []).length === 0);
  const steal = await B.api(`/api/memory/${encodeURIComponent(directMemId)}`, { method: 'DELETE' });
  check('guest B cannot delete guest A’s memory', steal.status === 200 && steal.json?.removed === 0, JSON.stringify(steal.json));
  const stA2 = await A.api('/api/state');
  check('guest A’s memory is still there', (stA2.json?.memory || []).some((m) => m.id === directMemId));

  console.log('6. one real chat turn calls tools through the gateway');
  for (let i = 0; i < 3; i++) {
    const st = await A.api('/api/state');
    const next = (st.json?.reminders || [])[0];
    if (!next || Date.parse(next.when) - Date.now() > 5000) break;
    await sleep(3000);
  }
  await sleep(1600); // let the per-session cooldown from any earlier call expire
  const chat = await A.api('/api/chat', {
    method: 'POST',
    body: {
      text: `Remember that ${memFact}. In 20 seconds, remind me to check the ${marker} kettle. Also search the web for Fly.io Sprites.`,
      history: [],
    },
  });
  check('POST /api/chat → 200', chat.status === 200, chat.text.slice(0, 300));
  const events = chat.json?.toolEvents || [];
  const names = events.map((t) => t.name);
  check('called remember', names.includes('remember'), JSON.stringify(names));
  check('called web_search (Exa connector)', names.includes('web_search'), JSON.stringify(names));
  check('called set_reminder', names.includes('set_reminder'), JSON.stringify(names));
  const searchEv = events.find((t) => t.name === 'web_search' && t.result?.ok);
  check('web_search returned results', (searchEv?.result?.results || []).length > 0, JSON.stringify(searchEv?.result || {}).slice(0, 200));
  check('reply is non-empty text', (chat.json?.reply || '').length > 20, chat.json?.reply || '');
  console.log(`     reply: ${(chat.json?.reply || '').replace(/\s+/g, ' ').slice(0, 200)}…`);
  const remEvent = events.find((t) => t.name === 'set_reminder' && t.result?.ok);
  const remId = remEvent?.result?.reminder?.id || null;
  check('set_reminder returned a unique reminder id', Boolean(remId && /^r_[0-9a-f]{12}$/.test(remId)), JSON.stringify(remEvent?.result || {}));

  console.log('7. rate limit: one turn at a time per session');
  const [r1, r2] = await Promise.all([
    B.api('/api/chat', { method: 'POST', body: { text: 'Hi Cocoa!', history: [] } }),
    B.api('/api/chat', { method: 'POST', body: { text: 'Hello again!', history: [] } }),
  ]);
  const codes = [r1.status, r2.status].sort();
  const rejected = r1.status === 429 ? r1 : r2.status === 429 ? r2 : null;
  check('two simultaneous turns → exactly one 429', codes[0] === 200 && codes[1] === 429, JSON.stringify(codes));
  check('429 explains itself in the visitor’s language', Boolean(rejected?.json?.error) && ['busy', 'cooldown'].includes(rejected?.json?.code), JSON.stringify(rejected?.json || {}));

  console.log('8. memory and sweater stitches are persisted on the Sprite');
  const stA3 = await A.api('/api/state');
  const savedMem = (stA3.json?.memory || []).find((m) => m.text.toLowerCase().includes(marker));
  check('marker fact in memory', Boolean(savedMem), JSON.stringify(stA3.json?.memory || []).slice(0, 300));
  const savedRem = (stA3.json?.reminders || []).find((r) => r.id === remId);
  check('reminder scheduled (matched by id)', Boolean(savedRem), JSON.stringify(stA3.json?.reminders || []).slice(0, 300));
  const stitchKinds = new Set((stA3.json?.stitches || []).map((s) => s.kind));
  check('sweater stitches recorded for memory + reminder + search', stitchKinds.has('memory') && stitchKinds.has('reminder') && stitchKinds.has('search'), JSON.stringify([...stitchKinds]));

  console.log('9. the reminder fires into the inbox exactly once');
  let entry = null;
  let duplicates = 0;
  if (remId && savedRem) {
    const deadline = Date.parse(savedRem.when) + 95_000; // 20s wait + up to 15s tick + margin
    for (;;) {
      const s2 = await A.api('/api/state');
      const matching = (s2.json?.inbox || []).filter((n) => n.reminderId === remId);
      duplicates = Math.max(duplicates, matching.length);
      if (matching.length) {
        entry = matching[0];
        break;
      }
      if (Date.now() > deadline) break;
      await sleep(2000);
    }
  }
  check('reminder appeared in inbox (by reminder id)', Boolean(entry), 'waited 95s');
  check('exactly one inbox entry for that reminder', entry ? duplicates === 1 : false, `count=${duplicates}`);
  const stA4 = await A.api('/api/state');
  check('reminder no longer listed as upcoming', !(stA4.json?.reminders || []).some((r) => r.id === remId));
  const firedRec = (stA4.json?.fired || []).find((r) => r.id === remId);
  check('reminder marked fired with a timestamp', Boolean(firedRec && firedRec.firedAt), JSON.stringify(firedRec || null));
  check('fired stitch added to the sweater', (stA4.json?.stitches || []).some((s) => s.kind === 'fired' && s.ref === remId));
  check('guest B’s inbox is untouched', ((await B.api('/api/state')).json?.inbox || []).length === 0);
  if (entry) {
    const ack = await A.api('/api/inbox/ack', { method: 'POST', body: { ids: [entry.id] } });
    check('inbox ack marks the entry seen', ack.status === 200 && ack.json?.acked === 1, JSON.stringify(ack.json));
    const stA5 = await A.api('/api/state');
    check('acked entry is now seen', (stA5.json?.inbox || []).find((n) => n.id === entry.id)?.seen === true);
  }

  console.log('10. morning briefing is owner-only and dated today (WIB)');
  check('guest still sees no private briefing', ((await A.api('/api/state')).json?.briefing) === null);
  if (OWNER_KEY) {
    const O = makeClient();
    const login = await O.api('/api/owner', { method: 'POST', body: { key: OWNER_KEY } });
    check('POST /api/owner with the right key → 200', login.status === 200 && login.json?.ok === true, login.text.slice(0, 120));
    const stO = await O.api('/api/state');
    check('owner session is separate from guests', stO.json?.session?.kind === 'owner' && !(stO.json?.memory || []).some((m) => m.text.includes(marker)));
    const b = stO.json?.briefing;
    check('owner briefing exists for today (WIB date match)', Boolean(b && b.real && b.date === wibDate() && b.text), `briefing.date=${b?.date} today=${wibDate()}`);
  } else {
    skipped('owner briefing check (set COCOA_OWNER_KEY to enable)');
  }

  console.log('11. reset wipes only this session');
  const resetA = await A.api('/api/reset', { method: 'POST', body: {} });
  check('POST /api/reset → 200', resetA.status === 200 && resetA.json?.ok === true, resetA.text.slice(0, 120));
  const stA6 = await A.api('/api/state');
  check('guest A is empty again', (stA6.json?.memory || []).length === 0 && (stA6.json?.reminders || []).length === 0 && (stA6.json?.stitches || []).length === 0 && (stA6.json?.inbox || []).length === 0);
  const stB2 = await B.api('/api/state');
  check('guest B was not reset by guest A', (stB2.json?.stitches || []).length >= 0 && stB2.json?.session?.id === stB0.json?.session?.id);
  await B.api('/api/reset', { method: 'POST', body: {} });

  console.log(`\nResult: ${pass} passed, ${fail} failed, ${skip} skipped\n`);
}

main()
  .catch((err) => {
    console.error('e2e crashed:', err);
    fail++;
  })
  .finally(async () => {
    await cleanupSessions();
    process.exitCode = fail ? 1 : 0;
  });
