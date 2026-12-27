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
// Optional: the local scripted gateway's admin URL (http://127.0.0.1:9999).
// When set, the Inside-Out section can prove what was — and was not — sent to
// the model and search connectors. Never set this against a real Sprite.
const MOCK_ADMIN = (process.env.MOCK_ADMIN_URL || '').replace(/\/+$/, '');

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
function makeClient(initialCookie = '') {
  let cookie = initialCookie;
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
  for (const key of ['llm', 'exa']) {
    check(key + ' is present', health.json?.connectors?.some((c) => c.key === key && c.state === 'connected'));
  }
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

  const bFact = await B.api('/api/memory', { method: 'POST', body: { fact: 'guest B ' + marker } });
  check('guest B has its own marker', Boolean(bFact.json?.item?.id));
  await A.api('/api/memory/' + encodeURIComponent(directMemId), { method: 'DELETE' });
  check('remove test seed before agent step', !(await A.api('/api/state')).json?.memory?.length);
  console.log('6. one chat turn calls tools through the configured gateway');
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
  // Warm the client's connection pool with two parallel GETs first. Without
  // this, the very first parallel pair can be serialized onto one connection
  // (the second request only leaves the client after the first completes); if
  // the provider then answers in under the 1.5 s cooldown the server never sees
  // two turns at once. With two connections open the two chats really overlap.
  await Promise.all([B.api('/api/state'), B.api('/api/state')]);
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
  check('inbox and fired timestamps are not early', Date.parse(entry?.at) >= Date.parse(savedRem?.when) && Date.parse(firedRec?.firedAt) >= Date.parse(savedRem?.when));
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
  check('guest B was not reset by guest A', Boolean(bFact.json?.item?.id && stB2.json?.memory?.some(m => m.id === bFact.json.item.id && m.text === 'guest B ' + marker)));
  await B.api('/api/reset', { method: 'POST', body: {} });

  /* --------------------------------------------------------------------- *
   * 12. Inside Out — the exact one-click demo, pull, close/reopen, bell.  *
   * --------------------------------------------------------------------- */
  console.log('12. Inside Out: exact demo prompt, pull a thread, close/reopen, bell still rings');
  const mockGet = async (since) => {
    const r = await fetch(`${MOCK_ADMIN}/__mock/requests?since=${since}`);
    return (await r.json()).requests || [];
  };
  let mockSeq = 0;
  if (MOCK_ADMIN) mockSeq = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;

  const D = makeClient();
  await sleep(1700); // fresh session: no cooldown, but keep turn spacing honest
  const d0 = await D.api('/api/state');
  check('fresh guest sees the exact Knit prompt', d0.json?.demo?.knit === 'Remember I like cinnamon in my cocoa. In 20 seconds, remind me to stir it.', d0.json?.demo?.knit || '');
  check('fresh guest demo state is empty', d0.json?.demoKnit?.memory === false && d0.json?.demoKnit?.reminder === false && d0.json?.demoKnit?.complete === false, JSON.stringify(d0.json?.demoKnit));
  const tKnit = Date.now();
  const knit = await D.api('/api/chat', { method: 'POST', body: { text: d0.json.demo.knit, history: [], contextVersion: d0.json.contextVersion } });
  check('Knit → POST /api/chat → 200', knit.status === 200, knit.text.slice(0, 200));
  const kEvents = knit.json?.toolEvents || [];
  const kRemember = kEvents.find((e) => e.name === 'remember' && e.result?.ok);
  const kRemind = kEvents.find((e) => e.name === 'set_reminder' && e.result?.ok);
  check('Knit called remember through the agent loop', Boolean(kRemember && /cinnamon/i.test(kRemember.result?.saved?.text || '')), JSON.stringify(kRemember?.result || {}).slice(0, 160));
  check('Knit called set_reminder through the agent loop', Boolean(kRemind && kRemind.result?.reminder?.id), JSON.stringify(kRemind?.result || {}).slice(0, 160));
  check('the reminder says “Stir your cocoa”, never the food fact', kRemind?.result?.reminder?.text === 'Stir your cocoa', String(kRemind?.result?.reminder?.text));
  const d1 = await D.api('/api/state');
  const demoMem = (d1.json?.memory || [])[0];
  const demoBell = (d1.json?.reminders || [])[0];
  check('after Knit: exactly one memory, tagged demo', (d1.json?.memory || []).length === 1 && demoMem?.demo === true && demoMem?.id === kRemember?.result?.saved?.id);
  check('after Knit: exactly one bell, tagged demo', (d1.json?.reminders || []).length === 1 && demoBell?.demo === true && demoBell?.id === kRemind?.result?.reminder?.id);
  check('the 20-second bell starts at tool time', Boolean(demoBell) && Date.parse(demoBell.when) >= tKnit + 19000 && Date.parse(demoBell.when) <= Date.now() + 20500, `when=${demoBell?.when}`);
  check('memory and reminder stitches both exist with their own refs', (d1.json?.stitches || []).some((s) => s.kind === 'memory' && s.ref === demoMem?.id) && (d1.json?.stitches || []).some((s) => s.kind === 'reminder' && s.ref === demoBell?.id));
  check('demo state is complete', d1.json?.demoKnit?.complete === true && d1.json?.demoKnit?.memory === true && d1.json?.demoKnit?.reminder === true, JSON.stringify(d1.json?.demoKnit));

  if (MOCK_ADMIN) {
    const knitReqs = await mockGet(mockSeq);
    const llm = knitReqs.filter((r) => r.connector === 'llm');
    const sawFact = llm.some((r) => r.messages.some((m) => /cinnamon/i.test(m.content)));
    check('gateway saw the cinnamon fact during the Knit turn (control)', sawFact);
    check('the Knit prompt reached the model word-for-word', llm.some((r) => r.messages.some((m) => m.role === 'user' && m.content === d0.json.demo.knit)));
  } else {
    skipped('gateway payload inspection during Knit (set MOCK_ADMIN_URL to a script-mode gateway)');
    skipped('Knit prompt in the model payload (needs MOCK_ADMIN_URL)');
  }

  await sleep(1700);
  const again = await D.api('/api/chat', { method: 'POST', body: { text: d0.json.demo.knit, history: [], contextVersion: d1.json.contextVersion } });
  check('second Knit press is cached (no second model turn)', again.status === 200 && again.json?.cached === true && again.json?.model === 'demo-completion', JSON.stringify({ status: again.status, cached: again.json?.cached, model: again.json?.model }));
  const d1b = await D.api('/api/state');
  check('second press: same one memory and same one bell (same id, same time)', (d1b.json?.memory || []).length === 1 && (d1b.json?.reminders || []).length === 1 && d1b.json?.reminders?.[0]?.id === demoBell?.id && d1b.json?.reminders?.[0]?.when === demoBell?.when);

  // A second visitor with their own facts, to prove the pull is scoped.
  const F = makeClient();
  const fMem = await F.api('/api/memory', { method: 'POST', body: { fact: 'guest F keeps a spare key' } });
  const fRem = await F.api('/api/reminders', { method: 'POST', body: { text: 'water the fern', when: new Date(Date.now() + 3 * 3600 * 1000).toISOString() } });
  check('guest F has its own memory and reminder', Boolean(fMem.json?.item?.id && fRem.json?.item?.id));

  // Pull the cinnamon memory (the "Pull to forget" button calls this DELETE).
  const pull = await D.api(`/api/memory/${encodeURIComponent(demoMem.id)}`, { method: 'DELETE' });
  check('pull removes exactly one memory', pull.status === 200 && pull.json?.removed === 1, JSON.stringify(pull.json));
  const d2 = await D.api('/api/state');
  check('after pull: zero memories and no memory stitch left', (d2.json?.memory || []).length === 0 && !(d2.json?.stitches || []).some((s) => s.kind === 'memory' || s.ref === demoMem.id));
  check('after pull: the bell is untouched (same id, same due time)', (d2.json?.reminders || []).length === 1 && d2.json?.reminders?.[0]?.id === demoBell.id && d2.json?.reminders?.[0]?.when === demoBell.when);
  check('server marks the loose thread as pulled', d2.json?.demoKnit?.pulled === true && d2.json?.demoKnit?.memory === false && d2.json?.demoKnit?.reminder === true, JSON.stringify(d2.json?.demoKnit));

  if (MOCK_ADMIN) {
    const recipeStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
    await sleep(1700);
    const recipe = await D.api('/api/chat', { method: 'POST', body: { text: d0.json.demo.recipe, history: [], contextVersion: d2.json.contextVersion } });
    check('recipe search after the pull → 200', recipe.status === 200, recipe.text.slice(0, 200));
    const rEv = (recipe.json?.toolEvents || []).find((e) => e.name === 'web_search');
    check('recipe search returned real-shaped Exa sources', rEv?.result?.ok === true && (rEv.result.results || []).length > 0, JSON.stringify(rEv?.result || {}).slice(0, 200));
    const afterPull = await mockGet(recipeStart);
    const exaReq = afterPull.filter((r) => r.connector === 'exa' && r.path === 'search');
    check('Exa received a search query', exaReq.length >= 1);
    check('the Exa query does NOT carry the pulled cinnamon preference', exaReq.length >= 1 && exaReq.every((r) => !/cinnamon|kayu manis/i.test(String(r.body?.query || ''))), exaReq.map((r) => r.body?.query).join(' | '));
    const llmAfter = afterPull.filter((r) => r.connector === 'llm');
    const leakAfter = llmAfter.filter((r) => r.messages.some((m) => /cinnamon|kayu manis/i.test(m.content)));
    check('no model payload after the pull mentions cinnamon (system prompt, history, tool results)', llmAfter.length >= 1 && leakAfter.length === 0, leakAfter.map((r) => r.messages.find((m) => /cinnamon/i.test(m.content))?.content?.slice(0, 80)).join(' || '));
    const d2b = await D.api('/api/state');
    const star = (d2b.json?.stitches || []).find((s) => s.kind === 'search');
    check('a star stitch appears only for the returned Exa source', Boolean(star && star.meta?.url === rEv?.result?.results?.[0]?.url), JSON.stringify(star?.meta || {}));
  } else {
    skipped('recipe search after pull (needs MOCK_ADMIN_URL)');
    skipped('Exa query content (needs MOCK_ADMIN_URL)');
    skipped('model payload after pull (needs MOCK_ADMIN_URL)');
  }

  // Two tabs: a stale transcript that still mentions the pulled fact.
  if (MOCK_ADMIN) {
    const staleStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
    await sleep(1700);
    const staleHistory = [
      { role: 'user', content: 'Remember that I like cinnamon in my hot cocoa.' },
      { role: 'assistant', content: 'Got it — I will remember the cinnamon.' },
    ];
    const stale = await D.api('/api/chat', { method: 'POST', body: { text: 'Hello again, Cocoa.', history: staleHistory, contextVersion: d1.json.contextVersion } });
    check('a tab with a stale contextVersion gets a fresh transcript (historyAccepted=false)', stale.status === 200 && stale.json?.historyAccepted === false, JSON.stringify({ status: stale.status, accepted: stale.json?.historyAccepted }));
    const staleReqs = (await mockGet(staleStart)).filter((r) => r.connector === 'llm');
    check('the stale transcript was NOT sent to the model', staleReqs.length >= 1 && staleReqs.every((r) => r.messages.every((m) => m.role === 'system' || m.role === 'tool' || !/cinnamon/i.test(m.content))), staleReqs.map((r) => r.messages.filter((m) => /cinnamon/i.test(m.content)).map((m) => m.role + ':' + m.content.slice(0, 50)).join(',')).join(' || '));
    // Positive control: with the current version, the same transcript IS accepted and sent.
    const freshStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
    await sleep(1700);
    const controlHistory = [
      { role: 'user', content: 'Remember that my locker code is zq-control-42.' },
      { role: 'assistant', content: 'Noted, zq-control-42.' },
    ];
    const control = await D.api('/api/chat', { method: 'POST', body: { text: 'Just checking in.', history: controlHistory, contextVersion: stale.json?.contextVersion } });
    check('the same tab, now on the current version, keeps its new transcript (historyAccepted=true)', control.status === 200 && control.json?.historyAccepted === true, JSON.stringify({ status: control.status, accepted: control.json?.historyAccepted }));
    const controlReqs = (await mockGet(freshStart)).filter((r) => r.connector === 'llm');
    check('control: accepted history really reaches the model', controlReqs.some((r) => r.messages.some((m) => m.role === 'user' && /zq-control-42/.test(m.content))));
    check('control: the pulled cinnamon fact is still absent from the payload', controlReqs.every((r) => r.messages.every((m) => !/cinnamon/i.test(m.content))));
  } else {
    skipped('stale-tab history isolation payload (needs MOCK_ADMIN_URL)');
    skipped('history positive control payload (needs MOCK_ADMIN_URL)');
  }

  // A stale tab replaying the exact Knit prompt must not re-knit the pulled fact.
  await sleep(1700);
  const replay = await D.api('/api/chat', { method: 'POST', body: { text: d0.json.demo.knit, history: [], contextVersion: (await D.api('/api/state')).json?.contextVersion } });
  check('replaying Knit after the pull does not re-create the memory', replay.status === 200 && replay.json?.cached === true && replay.json?.completed === null && (await D.api('/api/state')).json?.memory?.length === 0, JSON.stringify({ status: replay.status, completed: replay.json?.completed, cached: replay.json?.cached }));
  check('the replay reply says the pulled thread stays out', /did not knit|stays out|pulled/i.test(replay.json?.reply || ''), (replay.json?.reply || '').slice(0, 120));

  // Close the tab: wait for the 15-second heartbeat to deliver the bell, then reopen with the same cookie.
  console.log('13. close the tab before it is due, reopen in the same browser after the heartbeat');
  let dmEntry = null;
  let dmDup = 0;
  {
    const deadline = Date.parse(demoBell.when) + 60_000;
    for (;;) {
      const s = await D.api('/api/state');
      const matching = (s.json?.inbox || []).filter((n) => n.reminderId === demoBell.id);
      dmDup = Math.max(dmDup, matching.length);
      if (matching.length) {
        dmEntry = matching[0];
        break;
      }
      if (Date.now() > deadline) break;
      await sleep(1500);
    }
  }
  check('the pulled fact’s bell arrived in the inbox', Boolean(dmEntry), 'waited 80s');
  check('exactly one inbox entry for that reminder id', dmEntry ? dmDup === 1 : false, `count=${dmDup}`);
  check('the inbox entry is not early (arrived at/after the due time)', Boolean(dmEntry && Date.parse(dmEntry.at) >= Date.parse(demoBell.when)), `at=${dmEntry?.at} due=${demoBell.when}`);
  check('the inbox entry says “Stir your cocoa”', dmEntry?.text === '⏰ Reminder: Stir your cocoa', dmEntry?.text || '');
  if (dmEntry) {
    // Reopen: a brand-new page (fresh client) carrying the same browser cookie.
    const E = makeClient(D.cookie);
    const e0 = await E.api('/api/state');
    check('reopened tab resumes the same session', e0.json?.session?.kind === 'guest' && e0.json?.session?.id === d1.json?.session?.id, JSON.stringify({ was: d1.json?.session?.id, now: e0.json?.session?.id }));
    check('reopened tab: still zero memories (the cinnamon is really gone)', (e0.json?.memory || []).length === 0);
    const eEntry = (e0.json?.inbox || []).find((n) => n.reminderId === demoBell.id);
    check('reopened tab: the inbox holds the same entry, matched by reminderId', Boolean(eEntry && eEntry.id === dmEntry.id && eEntry.reminderId === demoBell.id));
    check('reopened tab: entry.at and reminder.when are both shown by the server', Boolean(eEntry?.at && demoBell.when) && Date.parse(eEntry.at) >= Date.parse(demoBell.when));
    const eFired = (e0.json?.fired || []).find((r) => r.id === demoBell.id);
    check('reopened tab: the reminder is recorded as fired (not re-scheduled)', Boolean(eFired && eFired.firedAt && Date.parse(eFired.firedAt) >= Date.parse(demoBell.when)) && !(e0.json?.reminders || []).some((r) => r.id === demoBell.id));
    check('reopened tab: the fired stitch stays on the sweater', (e0.json?.stitches || []).some((s) => s.kind === 'fired' && s.ref === demoBell.id));
    check('reopened tab: demo state still says pulled + delivered bell', e0.json?.demoKnit?.pulled === true && e0.json?.demoKnit?.memory === false && e0.json?.demoKnit?.reminder === true, JSON.stringify(e0.json?.demoKnit));
    if (MOCK_ADMIN) {
      const reopenStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
      await sleep(1700);
      const hello = await E.api('/api/chat', { method: 'POST', body: { text: 'Hello from the reopened tab.', history: [], contextVersion: e0.json?.contextVersion } });
      const helloReqs = (await mockGet(reopenStart)).filter((r) => r.connector === 'llm');
      check('reopened tab: a new turn still never mentions the pulled fact', hello.status === 200 && helloReqs.length >= 1 && helloReqs.every((r) => r.messages.every((m) => !/cinnamon/i.test(m.content))), hello.text.slice(0, 120));
    }
    const ack2 = await E.api('/api/inbox/ack', { method: 'POST', body: { ids: [dmEntry.id] } });
    check('reopened tab can mark the delivered entry as seen', ack2.status === 200 && ack2.json?.acked === 1);
  }
  const fAfter = await F.api('/api/state');
  check('guest F’s own memory and reminder survive D’s pull', (fAfter.json?.memory || []).some((m) => m.id === fMem.json?.item?.id) && (fAfter.json?.reminders || []).some((r) => r.id === fRem.json?.item?.id));
  const dReset = await D.api('/api/reset', { method: 'POST', body: {} });
  const dAfterReset = await D.api('/api/state');
  check('D’s reset clears memory, bells, inbox and the pulled-thread marker', dReset.status === 200 && (dAfterReset.json?.memory || []).length === 0 && (dAfterReset.json?.reminders || []).length === 0 && (dAfterReset.json?.inbox || []).length === 0 && (dAfterReset.json?.stitches || []).length === 0 && dAfterReset.json?.demoKnit?.pulled === false && dAfterReset.json?.demoKnit?.reminder === false);
  const fStill = await F.api('/api/state');
  check('D’s reset does not touch guest F', (fStill.json?.memory || []).some((m) => m.id === fMem.json?.item?.id) && (fStill.json?.reminders || []).some((r) => r.id === fRem.json?.item?.id));
  await F.api('/api/reset', { method: 'POST', body: {} });

  console.log('14. documents: Word, Excel and PDF files are built on the Sprite and only their owner can download them');
  const G = makeClient();
  const H = makeClient();
  const g0 = await G.api('/api/state');
  const h0 = await H.api('/api/state');
  check('a fresh guest starts with no documents', Array.isArray(g0.json?.documents) && g0.json.documents.length === 0, JSON.stringify(g0.json?.documents));
  check('state carries a documents list for every guest', Array.isArray(h0.json?.documents) && h0.json.documents.length === 0);
  const rawGet = async (client, url, method = 'GET') => {
    const res = await fetch(`${BASE}${url}`, { method, headers: client && client.cookie ? { cookie: client.cookie } : {}, redirect: 'manual' });
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, buf };
  };
  const DOC_TURNS = [
    {
      prompt: 'Please create a Word document (docx) with a short cover letter for a barista job. Use make_document.',
      kind: 'docx',
      ext: '.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      marker: 'word/document.xml',
      label: 'Word',
    },
    {
      prompt: 'Make an Excel spreadsheet table for weekly groceries with quantities and prices. Use make_document.',
      kind: 'xlsx',
      ext: '.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      marker: 'xl/worksheets/sheet1.xml',
      label: 'Excel',
    },
    {
      prompt: 'Create a PDF file with a short hot cocoa recipe. Use make_document.',
      kind: 'pdf',
      ext: '.pdf',
      mime: 'application/pdf',
      marker: '%PDF-1.4',
      label: 'PDF',
    },
  ];
  const made = [];
  for (const spec of DOC_TURNS) {
    await sleep(1700); // respect the per-session cooldown between turns
    const turn = await G.api('/api/chat', { method: 'POST', body: { text: spec.prompt, history: [] } });
    const events = turn.json?.toolEvents || [];
    const ev = events.find((e) => e.name === 'make_document' && e.result?.ok);
    const doc = ev?.result?.document;
    const ok = turn.status === 200 && Boolean(doc) && doc.kind === spec.kind;
    const detail = JSON.stringify({ status: turn.status, events: events.map((e) => [e.name, e.result?.ok, e.result?.code]), reply: (turn.json?.reply || '').slice(0, 100) });
    check(`chat creates a real ${spec.label} file with make_document`, ok, detail);
    if (!ok) {
      skipped(`${spec.label} download checks (no document was created)`);
      continue;
    }
    made.push(doc);
    check(`${spec.label}: card metadata has id, title, size and the right extension`, /^d_[0-9a-f]{12}$/.test(doc.id || '') && (doc.title || '').length > 0 && new RegExp(`\\${spec.ext}$`, 'i').test(doc.name || '') && doc.size > 500 && doc.mime === spec.mime, JSON.stringify(doc));
    check(`${spec.label}: the tool event carries the download URL`, doc.downloadUrl === `/api/documents/${doc.id}`, doc.downloadUrl || '');
    const dl = await rawGet(G, `/api/documents/${doc.id}`);
    check(`${spec.label}: owner download → 200 with the right content type`, dl.status === 200 && (dl.headers.get('content-type') || '') === spec.mime, `status=${dl.status} type=${dl.headers.get('content-type')}`);
    const cd = dl.headers.get('content-disposition') || '';
    check(`${spec.label}: served as an attachment with a safe filename`, /^attachment; filename="[A-Za-z0-9._-]+\.(docx|xlsx|pdf)"$/.test(cd) && cd.includes(doc.name), cd);
    check(`${spec.label}: downloaded bytes match the card size and contain the real file structure`, dl.buf.length === doc.size && dl.buf.includes(Buffer.from(spec.marker)), `bytes=${dl.buf.length} size=${doc.size}`);
    check(`${spec.label}: no-store and nosniff headers are set`, /no-store/.test(dl.headers.get('cache-control') || '') && dl.headers.get('x-content-type-options') === 'nosniff');
    const head = await rawGet(G, `/api/documents/${doc.id}`, 'HEAD');
    check(`${spec.label}: HEAD returns headers and an empty body`, head.status === 200 && Number(head.headers.get('content-length')) === doc.size && head.buf.length === 0, `status=${head.status} len=${head.headers.get('content-length')}`);
    const other = await rawGet(H, `/api/documents/${doc.id}`);
    check(`${spec.label}: another guest gets 404 for the same document`, other.status === 404, `got ${other.status}`);
  }
  if (made.length) {
    const first = made[0];
    const anon = await rawGet(null, `/api/documents/${first.id}`);
    check('anonymous download without a session cookie → 404', anon.status === 404, `got ${anon.status}`);
    const unknown = await rawGet(G, '/api/documents/d_000000000000');
    check('unknown document id → 404', unknown.status === 404, `got ${unknown.status}`);
    const traversal = await rawGet(G, '/api/documents/..%2F..%2Fetc%2Fpasswd');
    check('path traversal in a document id → 404', traversal.status === 404, `got ${traversal.status}`);
    const malformed = await rawGet(G, '/api/documents/%E0%A4%A');
    // Locally Node returns Cocoa's JSON 404 (decodeURIComponent throws → id '').
    // On the live Sprite the edge proxy rejects the invalid UTF-8 URL itself
    // with a plain-text 502 Bad Gateway before it reaches Cocoa — never a 500,
    // never a 200 and never any document bytes.
    const malformedBody = malformed.buf.toString('utf8');
    const malformedHandler = malformed.status === 404 || (malformed.status === 502 && /^Bad Gateway\s*$/i.test(malformedBody));
    check('malformed percent-encoding in a document id → 404 from Cocoa (502 edge rejection on the Sprite), never 500 or a file', malformedHandler && !/PK\x03\x04|%PDF|word\/document/.test(malformedBody), `got ${malformed.status} ${malformedBody.slice(0, 60)}`);
    const gState = await G.api('/api/state');
    const listed = gState.json?.documents || [];
    check('state lists exactly the documents created, newest first', listed.length === made.length && listed.map((d) => d.id).join(',') === made.map((d) => d.id).reverse().join(','), listed.map((d) => d.kind).join(','));
    check('state documents are metadata only (no bytes, no path)', listed.every((d) => !('bytes' in d) && !('path' in d) && d.downloadUrl === `/api/documents/${d.id}` && d.size > 500));
    check('the other guest’s state still lists zero documents', ((await H.api('/api/state')).json?.documents || []).length === 0);
    if (MOCK_ADMIN) {
      const llmReqs = (await mockGet(0)).filter((r) => r.connector === 'llm');
      const offered = llmReqs.filter((r) => (r.toolNames || []).includes('make_document') && r.hasTools === true);
      check('payload: the make_document tool schema is offered on every document turn', offered.length >= made.length, `offered=${offered.length} made=${made.length}`);
      const results = llmReqs.flatMap((r) => (r.messages || []).filter((m) => m.role === 'tool' && /"downloadUrl"/.test(m.content || '')));
      check('payload: the tool result carries the download URL back to the model', results.length >= made.length && results.some((m) => /"document"/.test(m.content)), `tool results=${results.length}`);
    } else {
      skipped('payload: the make_document tool schema is offered (needs MOCK_ADMIN_URL)');
      skipped('payload: the tool result carries the download URL (needs MOCK_ADMIN_URL)');
    }
    const gReset = await G.api('/api/reset', { method: 'POST', body: {} });
    const gAfter = await G.api('/api/state');
    check('reset clears the guest’s documents', gReset.status === 200 && (gAfter.json?.documents || []).length === 0, `count=${(gAfter.json?.documents || []).length}`);
    const gone = await rawGet(G, `/api/documents/${first.id}`);
    check('after reset the old download link is gone → 404', gone.status === 404, `got ${gone.status}`);
    check('reset does not touch the other guest', ((await H.api('/api/state')).json?.documents || []).length === 0);
  } else {
    skipped('document isolation and reset checks (no documents were created on this run)');
    if (!MOCK_ADMIN) {
      skipped('payload: the make_document tool schema is offered (needs MOCK_ADMIN_URL)');
      skipped('payload: the tool result carries the download URL (needs MOCK_ADMIN_URL)');
    }
  }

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
