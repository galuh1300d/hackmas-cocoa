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
import { buildDocument } from '../lib/docs.mjs';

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
  const jsText = await js.text();
  check('GET /app.js → 200', js.status === 200 && jsText.length > 5000);
  const css = await fetch(`${BASE}/style.css`);
  const cssText = await css.text();
  check('GET /style.css → 200', css.status === 200);
  // Tacky sweater: ornaments that scale with the number of saved memories.
  const mins = [...html.matchAll(/data-min="(\d+)"/g)].map((m) => Number(m[1]));
  check('sweater ships a tacky layer hidden inside #outer-stitches', html.includes('id="tacky-decor"') && html.indexOf('id="tacky-decor"') > html.indexOf('id="outer-stitches"') && html.includes('id="tacky-fringe"') && html.includes('id="tacky-lights"') && html.includes('id="tacky-pompoms"'));
  check('ornaments appear from 0 memories upward, one more per memory (bulbs + pompoms)', mins.includes(0) && mins.filter((n) => n === 0).length >= 4 && mins.filter((n) => n >= 1).length >= 10 && jsText.includes("querySelectorAll('#tacky-decor [data-min]')") && jsText.includes('Number(el.dataset.min) <= memCount'));
  check('blinking lights and fringe sway are switched off under prefers-reduced-motion', /\.bulb\s*\{[^}]*animation:\s*bulb-blink/s.test(cssText) && /\.fringe-strand\s*\{[^}]*animation:\s*fringe-sway/s.test(cssText) && /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.bulb,\s*\n?\s*\.fringe-strand,\s*\n?\s*\.sweater\.jiggle \.pompom \{\s*animation: none !important;/.test(cssText));
  // Demo media: HEAD answers with the same headers as GET and an empty body.
  const mHead = await fetch(`${BASE}/media/cocoa-demo.mp4`, { method: 'HEAD' });
  const mHeadLen = Number(mHead.headers.get('content-length'));
  const mGet = await fetch(`${BASE}/media/cocoa-demo.mp4`, { headers: { range: 'bytes=0-1' } });
  const mGetBuf = Buffer.from(await mGet.arrayBuffer());
  check('HEAD /media/cocoa-demo.mp4 → 200 with the same headers as GET and an empty body', mHead.status === 200 && mHead.headers.get('content-type') === 'video/mp4' && mHead.headers.get('accept-ranges') === 'bytes' && mHead.headers.get('cache-control') === 'public, max-age=300' && mHeadLen > 1_000_000 && (await mHead.arrayBuffer()).byteLength === 0, `status=${mHead.status} len=${mHeadLen} type=${mHead.headers.get('content-type')}`);
  check('GET /media with Range → 206 with 2 bytes', mGet.status === 206 && mGet.headers.get('content-range') === `bytes 0-1/${mHeadLen}` && mGetBuf.length === 2, `status=${mGet.status} range=${mGet.headers.get('content-range')} bytes=${mGetBuf.length}`);
  const mHeadRange = await fetch(`${BASE}/media/cocoa-demo.mp4`, { method: 'HEAD', headers: { range: 'bytes=0-1' } });
  check('HEAD /media with Range → 206, same content-range, empty body', mHeadRange.status === 206 && mHeadRange.headers.get('content-range') === mGet.headers.get('content-range') && mHeadRange.headers.get('content-length') === '2' && (await mHeadRange.arrayBuffer()).byteLength === 0, `status=${mHeadRange.status} range=${mHeadRange.headers.get('content-range')}`);
  // Primary demo film: recorded on the live Sprite, 30–40 s, silent, English captions, under 10 MB.
  const filmHead = await fetch(`${BASE}/media/cocoa-inside-out.mp4`, { method: 'HEAD' });
  const filmLen = Number(filmHead.headers.get('content-length'));
  const filmGet = await fetch(`${BASE}/media/cocoa-inside-out.mp4`, { headers: { range: 'bytes=0-15' } });
  const filmBuf = Buffer.from(await filmGet.arrayBuffer());
  check('HEAD /media/cocoa-inside-out.mp4 → 200, video/mp4, range-capable, under 10 MB, empty body', filmHead.status === 200 && filmHead.headers.get('content-type') === 'video/mp4' && filmHead.headers.get('accept-ranges') === 'bytes' && filmLen > 1_000_000 && filmLen < 10_000_000 && (await filmHead.arrayBuffer()).byteLength === 0, `status=${filmHead.status} len=${filmLen}`);
  check('GET /media/cocoa-inside-out.mp4 with Range → 206 with the first 16 bytes of an ISO-BMFF file', filmGet.status === 206 && filmGet.headers.get('content-range') === `bytes 0-15/${filmLen}` && filmBuf.length === 16 && filmBuf.subarray(4, 8).toString('latin1') === 'ftyp', `status=${filmGet.status} bytes=${filmBuf.length} head=${filmBuf.subarray(4, 8).toString('latin1')}`);
  check('GET / → footer plays the live film as the main demo and keeps the voice take; the Blender film stays as a bonus', html.includes('id="video-link"') && /id="video-link"[^>]*href="\/media\/cocoa-inside-out\.mp4"|href="\/media\/cocoa-inside-out\.mp4"[^>]*id="video-link"/.test(html) && html.includes('id="voice-take-link"') && !/href="\/media\/cocoa-demo\.mp4"[^>]*id="video-link"/.test(html), 'footer video-link');
  const mMissing = await fetch(`${BASE}/media/not-a-real-file.mp4`, { method: 'HEAD' });
  const mTrav = await fetch(`${BASE}/media/..%2Fserver.mjs`, { method: 'HEAD' });
  check('HEAD /media unknown or traversal → 404', mMissing.status === 404 && mTrav.status === 404, `missing=${mMissing.status} traversal=${mTrav.status}`);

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

  console.log('14. documents: Word, Excel, PDF and PowerPoint files are built on the Sprite and only their owner can download them');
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
    {
      prompt: 'Please create a PowerPoint presentation (pptx) with a short pitch deck for a coffee shop. Use make_document.',
      kind: 'pptx',
      ext: '.pptx',
      mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      marker: 'ppt/presentation.xml',
      label: 'PowerPoint',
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
    check(`${spec.label}: served as an attachment with a safe filename`, /^attachment; filename="[A-Za-z0-9._-]+\.(docx|xlsx|pptx|pdf)"$/.test(cd) && cd.includes(doc.name), cd);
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

  console.log('15. uploads: a guest attaches their own Word, Excel, PowerPoint, PDF or text file, Cocoa reads it and can build a new file from it');
  const U = makeClient();
  const V = makeClient();
  await U.api('/api/state');
  await V.api('/api/state');
  const rawUpload = async (client, filename, buf) => {
    const headers = { 'content-type': 'application/octet-stream' };
    if (filename !== null && filename !== undefined) headers['x-filename'] = encodeURIComponent(filename);
    if (client && client.cookie) headers.cookie = client.cookie;
    let res;
    try {
      res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers, body: buf, redirect: 'manual' });
    } catch (err) {
      return { status: 0, json: null, text: String(err.message || err), headers: new Headers() };
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  };
  check('a fresh guest starts with no uploads', ((await U.api('/api/state')).json?.documents || []).length === 0);

  // Refusals: every one is a clear 4xx code, never a stored file.
  const noName = await rawUpload(U, null, Buffer.from('halo'));
  check('an upload without a file name → 400 upload_name', noName.status === 400 && noName.json?.code === 'upload_name', `got ${noName.status} ${noName.json?.code}`);
  const emptyBody = await rawUpload(U, 'kosong.txt', Buffer.alloc(0));
  check('an empty upload → 400 upload_empty', emptyBody.status === 400 && emptyBody.json?.code === 'upload_empty', `got ${emptyBody.status} ${emptyBody.json?.code}`);
  const legacyDoc = await rawUpload(U, 'lama.doc', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('legacy office')]));
  check('a legacy .doc file → 400 upload_bad_type', legacyDoc.status === 400 && legacyDoc.json?.code === 'upload_bad_type', `got ${legacyDoc.status} ${legacyDoc.json?.code}`);
  const exe = await rawUpload(U, 'virus.exe', Buffer.from('MZ....'));
  check('an .exe → 400 upload_bad_type', exe.status === 400 && exe.json?.code === 'upload_bad_type', `got ${exe.status} ${exe.json?.code}`);
  const fakePdf = await rawUpload(U, 'palsu.pdf', Buffer.from('bukan pdf sama sekali'));
  check('a .pdf that is not a PDF → 400 upload_bad_type', fakePdf.status === 400 && fakePdf.json?.code === 'upload_bad_type', `got ${fakePdf.status} ${fakePdf.json?.code}`);
  const zipAsTxt = await rawUpload(U, 'arsip.txt', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('data')]));
  check('a zip disguised as .txt → 400 upload_bad_type', zipAsTxt.status === 400 && zipAsTxt.json?.code === 'upload_bad_type', `got ${zipAsTxt.status} ${zipAsTxt.json?.code}`);
  const scanned = await rawUpload(U, 'pindaian.pdf', Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n'));
  check('a PDF with no extractable text → 400 upload_no_text', scanned.status === 400 && scanned.json?.code === 'upload_no_text', `got ${scanned.status} ${scanned.json?.code}`);
  const big = await rawUpload(U, 'besar.txt', Buffer.alloc(4 * 1024 * 1024 + 1, 0x61));
  check('a file over 4 MB → 413 upload_too_large', big.status === 413 && big.json?.code === 'upload_too_large', `got ${big.status} ${big.json?.code}`);
  check('refused uploads leave the documents list empty', ((await U.api('/api/state')).json?.documents || []).length === 0);

  // Real files the user might bring: Word, Excel, PowerPoint, PDF and plain text.
  const UPLOADS = [
    {
      name: 'Notulen Rapat.docx',
      kind: 'docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buf: buildDocument('docx', { title: 'Notulen Rapat', content: '## Pembahasan\nRapat membahas anggaran kopi bulan Desember.\n- Kopi arabika 2 kg\n- Susu oat 4 liter' }).bytes,
      label: 'Word',
    },
    {
      name: 'Anggaran Mingguan.xlsx',
      kind: 'xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buf: buildDocument('xlsx', { title: 'Anggaran Mingguan', sheet_name: 'Anggaran', columns: ['Pos', 'Jumlah'], rows: [['Kopi', 30000], ['Susu', 20000], ['Total', 50000]] }).bytes,
      label: 'Excel',
    },
    {
      name: 'Presentasi Kopi Nusantara.pptx',
      kind: 'pptx',
      mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      buf: buildDocument('pptx', {
        title: 'Presentasi Kopi Nusantara',
        slides: [
          { title: 'Kopi Nusantara', subtitle: 'Rencana 2027', bullets: [] },
          { title: 'Masalah', bullets: ['Biji tidak segar', 'Petani menjual murah'] },
          { title: 'Solusi', bullets: ['Langganan mingguan', 'Sumber langsung dari petani'] },
        ],
      }).bytes,
      label: 'PowerPoint',
    },
    {
      name: 'Resep Cokelat Hangat.pdf',
      kind: 'pdf',
      mime: 'application/pdf',
      buf: buildDocument('pdf', { title: 'Resep Cokelat Hangat', content: '## Bahan\n- 200 ml susu\n- 2 sdm bubuk kakao\n- 1 batang kayu manis' }).bytes,
      label: 'PDF',
    },
    {
      name: 'Catatan-Rapat.md',
      kind: 'md',
      mime: 'text/markdown; charset=utf-8',
      buf: Buffer.from('# Catatan Rapat\n\nSepakati anggaran kopi dan jadwal buka.\n', 'utf8'),
      label: 'Markdown',
    },
    {
      name: 'Daftar-Belanja.csv',
      kind: 'csv',
      mime: 'text/csv; charset=utf-8',
      buf: Buffer.from('Barang,Jumlah\nKopi,2\nSusu,4\n', 'utf8'),
      label: 'CSV',
    },
  ];
  const uploaded = [];
  for (const spec of UPLOADS) {
    const up = await rawUpload(U, spec.name, spec.buf);
    const u = up.json?.upload;
    const ok = up.status === 201 && Boolean(u) && u.kind === spec.kind && u.source === 'uploaded';
    check(`upload a ${spec.label} file → 201 with kind, name and source "uploaded"`, ok, `status=${up.status} code=${up.json?.code} body=${up.text.slice(0, 120)}`);
    if (!ok) {
      skipped(`${spec.label} upload download and extraction checks`);
      continue;
    }
    uploaded.push(u);
    check(`${spec.label}: name kept, title derived, size matches the bytes sent`, u.name === spec.name && u.title === spec.name.replace(/\.[^.]+$/, '') && u.size === spec.buf.length, JSON.stringify({ name: u.name, title: u.title, size: u.size }));
    check(`${spec.label}: text was extracted (chars > 0, not truncated)`, u.chars > 0 && u.truncated === false && u.mime === spec.mime, JSON.stringify({ chars: u.chars, truncated: u.truncated, mime: u.mime }));
    const dl = await rawGet(U, u.downloadUrl);
    check(`${spec.label} upload: owner download → 200, same content type, byte-identical to the uploaded file`, dl.status === 200 && (dl.headers.get('content-type') || '') === spec.mime && dl.buf.equals(spec.buf), `status=${dl.status} type=${dl.headers.get('content-type')} bytes=${dl.buf.length}/${spec.buf.length}`);
    const cd = dl.headers.get('content-disposition') || '';
    check(`${spec.label} upload: served as an attachment with the original file name`, cd === `attachment; filename="${spec.name}"`, cd);
    check(`${spec.label} upload: no-store and nosniff headers are set`, /no-store/.test(dl.headers.get('cache-control') || '') && dl.headers.get('x-content-type-options') === 'nosniff');
    const head = await rawGet(U, u.downloadUrl, 'HEAD');
    check(`${spec.label} upload: HEAD returns the size and an empty body`, head.status === 200 && Number(head.headers.get('content-length')) === spec.buf.length && head.buf.length === 0, `status=${head.status} len=${head.headers.get('content-length')}`);
    const other = await rawGet(V, u.downloadUrl);
    check(`${spec.label} upload: another guest cannot download it → 404`, other.status === 404, `got ${other.status}`);
  }
  const uState = await U.api('/api/state');
  const upDocs = (uState.json?.documents || []).filter((d) => d.source === 'uploaded');
  check('state lists exactly the uploads made, newest first, with source uploaded and chars', upDocs.length === uploaded.length && upDocs.map((d) => d.id).join(',') === uploaded.map((d) => d.id).reverse().join(',') && upDocs.every((d) => d.source === 'uploaded' && d.chars > 0 && d.downloadUrl === `/api/documents/${d.id}`), upDocs.map((d) => `${d.kind}:${d.chars}`).join(' '));
  check('state upload metadata carries no text, bytes or path', upDocs.every((d) => !('text' in d) && !('bytes' in d) && !('path' in d)));
  check('the other guest’s state still lists zero uploads', ((await V.api('/api/state')).json?.documents || []).length === 0);

  // A dot-dot file name is flattened to a safe name, never a path.
  const trav = await rawUpload(U, '../../etc/passwd.txt', Buffer.from('bukan milik siapa pun'));
  const travName = trav.json?.upload?.name || '';
  check('an upload named ../../etc/passwd.txt is stored under a flat safe name', trav.status === 201 && travName.length > 0 && !/[\\/]/.test(travName) && !travName.includes('..'), `status=${trav.status} name=${travName}`);
  if (trav.status === 201) {
    const dl = await rawGet(U, trav.json.upload.downloadUrl);
    check('the traversal-named upload downloads as an attachment, in this session only', dl.status === 200 && (dl.headers.get('content-disposition') || '').startsWith('attachment; filename="') && dl.buf.toString() === 'bukan milik siapa pun', `status=${dl.status}`);
    const other = await rawGet(V, trav.json.upload.downloadUrl);
    check('another guest still gets 404 for the traversal-named upload', other.status === 404, `got ${other.status}`);
  }

  // Attach an upload to a chat turn. The scripted gateway reads it with the tool and makes a new PDF.
  const notulen = uploaded.find((x) => x.kind === 'docx') || uploaded[0];
  if (notulen) {
    const mockStart = MOCK_ADMIN ? ((await mockGet(0)).at(-1) || { seq: 0 }).seq : 0;
    await sleep(1700);
    const chat = await U.api('/api/chat', { method: 'POST', body: { text: 'Please read the attached document and make a short PDF summary. Use make_document.', uploadIds: [notulen.id], history: [] } });
    check('chat with an attached upload → 200', chat.status === 200, `status=${chat.status} ${chat.text.slice(0, 140)}`);
    const att = (chat.json?.attachments || [])[0];
    check('the response echoes the attachment (id, name, kind, chars)', chat.json?.attachments?.length === 1 && att?.id === notulen.id && att?.name === notulen.name && att?.kind === notulen.kind && att?.chars > 0, JSON.stringify(chat.json?.attachments || null));
    const evs = chat.json?.toolEvents || [];
    const readEv = evs.find((e) => e.name === 'read_document' && e.result?.ok);
    // The public tool event carries the document's metadata, never its full
    // text; the answer the model wrote from that text proves it read it. The
    // scripted gateway quotes the document verbatim; a real model paraphrases
    // (and may answer in another language), so live only requires that the
    // reply names something that is only in the attached document.
    const readAnswer = String(chat.json?.reply || '');
    const answerProvesRead = MOCK_ADMIN ? /anggaran kopi/i.test(readAnswer) : /kopi|coffee|arabica|oat|notulen|meeting|rapat/i.test(readAnswer);
    check('the model called read_document on the upload and got its text', Boolean(readEv) && readEv.result.document?.id === notulen.id && readEv.result.total_chars > 0 && answerProvesRead, `${JSON.stringify(readEv?.result || {}).slice(0, 160)} reply=${readAnswer.slice(0, 120)}`);
    check('read_document reports the whole document and that it reached the end', readEv?.result?.total_chars > 0 && readEv?.result?.next_offset === null, JSON.stringify({ total: readEv?.result?.total_chars, next: readEv?.result?.next_offset }));
    check('the public read_document event carries no document text', Boolean(readEv) && !('text' in (readEv.result || {})), Object.keys(readEv?.result || {}).join(','));
    const madeEv = evs.find((e) => e.name === 'make_document' && e.result?.ok);
    const summary = madeEv?.result?.document;
    check('the model made a brand-new PDF summary from the attached document', Boolean(summary) && summary.kind === 'pdf' && summary.id !== notulen.id && /\.pdf$/i.test(summary.name || ''), JSON.stringify(summary || null));
    if (summary) {
      const sdl = await rawGet(U, summary.downloadUrl);
      check('the new summary PDF downloads with %PDF bytes', sdl.status === 200 && sdl.headers.get('content-type') === 'application/pdf' && sdl.buf.subarray(0, 5).toString('latin1') === '%PDF-', `status=${sdl.status} bytes=${sdl.buf.length}`);
    }
    const afterChat = await U.api('/api/state');
    const listed = afterChat.json?.documents || [];
    check('state now lists the uploads plus the new summary (uploads untouched)', listed.filter((d) => d.source === 'uploaded').length === uploaded.length + (trav.status === 201 ? 1 : 0) && (!summary || listed.some((d) => d.id === summary.id && d.source === 'made')), listed.map((d) => `${d.source}:${d.kind}`).join(' '));
    if (MOCK_ADMIN) {
      const reqs = (await mockGet(mockStart)).filter((r) => r.connector === 'llm');
      const userMsg = reqs.flatMap((r) => r.messages || []).find((m) => m.role === 'user' && new RegExp(`Attached document \\[${notulen.id}\\]`).test(m.content || ''));
      check('payload: the attached document text is inlined into the user message for the model', Boolean(userMsg) && /anggaran kopi/i.test(userMsg.content) && /end of attached document/i.test(userMsg.content));
      const toolMsg = reqs.flatMap((r) => r.messages || []).find((m) => m.role === 'tool' && /"next_offset"/.test(m.content || ''));
      check('payload: the read_document tool result carries the extracted text back to the model', Boolean(toolMsg) && /anggaran kopi/i.test(toolMsg.content));
      check('payload: read_document is offered as a tool on the attached turn', reqs.some((r) => (r.toolNames || []).includes('read_document')));
    } else {
      skipped('payload: attached document text inlined for the model (needs MOCK_ADMIN_URL)');
      skipped('payload: read_document tool result carries text (needs MOCK_ADMIN_URL)');
      skipped('payload: read_document offered as a tool (needs MOCK_ADMIN_URL)');
    }
    // Somebody else's upload id cannot be attached by another guest.
    const stolen = await V.api('/api/chat', { method: 'POST', body: { text: '', uploadIds: [notulen.id], history: [] } });
    check('another guest attaching somebody else’s upload id (no text) → 400 empty, not a read', stolen.status === 400 && stolen.json?.code === 'empty', `status=${stolen.status} ${stolen.json?.code}`);
    const vBadId = await rawGet(V, `/api/documents/${notulen.id}`);
    check('the other guest still cannot download the attachable upload → 404', vBadId.status === 404, `got ${vBadId.status}`);
  } else {
    skipped('chat-with-attachment checks (no upload succeeded on this run)');
  }

  // The ✕ on a pending attachment discards an unsent upload from the session.
  const draft = await rawUpload(U, 'coretan.txt', Buffer.from('belum dikirim ke Cocoa'));
  const draftId = draft.json?.upload?.id;
  const draftUrl = draft.json?.upload?.downloadUrl;
  check('a pending upload can be discarded by its owner → 200 removed', draft.status === 201 && Boolean(draftId) && (await U.api(`/api/documents/${draftId}`, { method: 'DELETE' })).status === 200 && (await rawGet(U, draftUrl)).status === 404, `status=${draft.status}`);
  check('the discarded upload is gone from the session’s documents list', !((await U.api('/api/state')).json?.documents || []).some((d) => d.id === draftId));
  const keepDraft = await rawUpload(U, 'coretan2.txt', Buffer.from('tetap ada'));
  const keepId = keepDraft.json?.upload?.id;
  const otherDel = await V.api(`/api/documents/${keepId}`, { method: 'DELETE' });
  check('another guest cannot discard this guest’s upload → 404, still downloadable', otherDel.status === 404 && (await rawGet(U, keepDraft.json?.upload?.downloadUrl || '/api/documents/x')).status === 200, `status=${otherDel.status}`);
  check('deleting an unknown document id → 404', (await U.api('/api/documents/d_000000000000', { method: 'DELETE' })).status === 404);

  // Reset wipes uploaded files and their download links.
  const uReset = await U.api('/api/reset', { method: 'POST', body: {} });
  const uAfter = await U.api('/api/state');
  check('reset clears the guest’s uploads and documents', uReset.status === 200 && (uAfter.json?.documents || []).length === 0, `count=${(uAfter.json?.documents || []).length}`);
  const upAfter = uploaded[0] ? await rawGet(U, uploaded[0].downloadUrl) : null;
  check('after reset an old upload link is gone → 404', !upAfter || upAfter.status === 404, `got ${upAfter?.status}`);
  check('reset does not touch the other guest', ((await V.api('/api/state')).json?.documents || []).length === 0);

  console.log('16. voice (Groq Whisper listen + Orpheus speak; Deepgram for Indonesian) and semantic memory (Pinecone) through the connectors');
  const W = makeClient();
  const rawPost = async (client, url, body, headers = {}) => {
    const res = await fetch(`${BASE}${url}`, { method: 'POST', headers: { cookie: client.cookie, ...headers }, body, redirect: 'manual' });
    const buf = Buffer.from(await res.arrayBuffer());
    let json = null;
    try {
      json = JSON.parse(buf.toString('utf8'));
    } catch {
      /* binary (audio) */
    }
    return { status: res.status, headers: res.headers, buf, json };
  };
  // Validation never reaches a provider: safe on the mock and on the live Sprite.
  const vBadType = await rawPost(W, '/api/voice/transcribe', Buffer.from('not audio'), { 'content-type': 'text/plain' });
  check('transcribe with a non-audio content type → 400 voice_bad_type', vBadType.status === 400 && vBadType.json?.code === 'voice_bad_type', `status=${vBadType.status} ${vBadType.json?.code}`);
  const vEmpty = await rawPost(W, '/api/voice/transcribe', Buffer.alloc(0), { 'content-type': 'audio/webm' });
  check('transcribe with an empty clip → 400 voice_empty', vEmpty.status === 400 && vEmpty.json?.code === 'voice_empty', `status=${vEmpty.status} ${vEmpty.json?.code}`);
  const vHuge = await rawPost(W, '/api/voice/transcribe', Buffer.alloc(2 * 1024 * 1024 + 16, 1), { 'content-type': 'audio/webm' });
  check('transcribe with a clip over 2 MB → 413 voice_too_large', vHuge.status === 413 && vHuge.json?.code === 'voice_too_large', `status=${vHuge.status} ${vHuge.json?.code}`);
  const sEmpty = await W.api('/api/voice/speak', { method: 'POST', body: { text: '   ' } });
  check('speak with only whitespace → 400 speak_empty', sEmpty.status === 400 && sEmpty.json?.code === 'speak_empty', `status=${sEmpty.status} ${sEmpty.json?.code}`);
  const sBadJson = await rawPost(W, '/api/voice/speak', Buffer.from('{not json'), { 'content-type': 'application/json' });
  check('speak with malformed JSON → 400', sBadJson.status === 400, `status=${sBadJson.status}`);
  // One real speak call (Groq Orpheus on the live Sprite, the mock locally): audio bytes back.
  const mockStart16 = MOCK_ADMIN ? ((await mockGet(0)).at(-1) || { seq: 0 }).seq : 0;
  const sOk = await rawPost(W, '/api/voice/speak', Buffer.from(JSON.stringify({ text: '**Hello**! I am Cocoa. [Source](https://example.com/x) https://example.com/y' })), { 'content-type': 'application/json' });
  check('speak → 200 audio/wav bytes (Groq Orpheus for English)', sOk.status === 200 && /^audio\/wav/.test(sOk.headers.get('content-type') || '') && sOk.buf.length > 500 && sOk.buf.subarray(0, 4).toString() === 'RIFF', `status=${sOk.status} type=${sOk.headers.get('content-type')} bytes=${sOk.buf.length}`);
  check('speak response is private and not sniffed', sOk.headers.get('cache-control') === 'no-store' && sOk.headers.get('x-content-type-options') === 'nosniff', `cache=${sOk.headers.get('cache-control')} nosniff=${sOk.headers.get('x-content-type-options')}`);
  check('app.js ships the microphone and read-aloud controls', (await (await fetch(`${BASE}/app.js`)).text()).includes('/api/voice/transcribe'));
  check('index.html has the mic button', (await (await fetch(`${BASE}/`)).text()).includes('id="mic"'));

  if (MOCK_ADMIN) {
    // Scripted gateway: the audio content is opaque, so the mock returns a fixed
    // transcript per language and keeps vectors in memory.
    const wsid = W.cookie.replace(/^cocoa_sid=/, '');
    const heardEn = await rawPost(W, '/api/voice/transcribe', Buffer.from('fake-webm-audio-0123456789'), { 'content-type': 'audio/webm;codecs=opus' });
    check('transcribe (English) → 200 transcript', heardEn.status === 200 && /cinnamon/i.test(heardEn.json?.text || ''), `status=${heardEn.status} ${heardEn.json?.text || heardEn.buf.toString().slice(0, 120)}`);
    check('transcribe returns duration, confidence and the session language', typeof heardEn.json?.seconds === 'number' && (heardEn.json?.confidence === null || typeof heardEn.json?.confidence === 'number') && heardEn.json?.lang === 'en', JSON.stringify(heardEn.json));
    const heardSilence = await rawPost(W, '/api/voice/transcribe', Buffer.from('silence-please'), { 'content-type': 'audio/webm' });
    check('transcribe with no speech → 422 voice_no_speech', heardSilence.status === 422 && heardSilence.json?.code === 'voice_no_speech', `status=${heardSilence.status} ${heardSilence.json?.code}`);
    // A long English reply is split into Orpheus-sized requests and joined into one WAV.
    const longSpeak = 'This is the first sentence of a rather long reply that keeps going so that Orpheus has to split it across several requests. And here is a second sentence that adds even more words to push the total well past the two hundred character mark for sure.';
    const sLong = await rawPost(W, '/api/voice/speak', Buffer.from(JSON.stringify({ text: longSpeak })), { 'content-type': 'application/json' });
    const longChunks = (await mockGet(mockStart16)).filter((r) => r.connector === 'llm' && r.path === 'speak');
    check('a long reply is split into ≤200-char Orpheus chunks and joined into one WAV', sLong.status === 200 && /^audio\/wav/.test(sLong.headers.get('content-type') || '') && longChunks.length >= 2 && longChunks.every((r) => r.text.length <= 200) && sLong.buf.length > 4140 && sLong.buf.subarray(0, 4).toString() === 'RIFF', `status=${sLong.status} chunks=${longChunks.length} bytes=${sLong.buf.length}`);
    // The transcript becomes a chat message: Cocoa remembers it in SQLite AND Pinecone.
    const said = await W.api('/api/chat', { method: 'POST', body: { text: heardEn.json.text, history: [] } });
    const wEvents = said.json?.toolEvents || [];
    const wRemember = wEvents.find((e) => e.name === 'remember' && e.result?.ok);
    check('voice transcript → chat turn calls remember', said.status === 200 && Boolean(wRemember) && /cinnamon/i.test(wRemember.result.saved?.text || ''), `status=${said.status} events=${wEvents.map((e) => e.name).join(',')}`);
    check('the remembered fact is stored in Pinecone too (semantic: true)', wRemember?.result?.semantic === true, JSON.stringify(wRemember?.result || {}).slice(0, 200));
    const wState = await W.api('/api/state');
    check('state shows the memory from the voice turn', (wState.json?.memory || []).some((m) => /cinnamon/i.test(m.text)), JSON.stringify(wState.json?.memory));
    // Semantic recall asks Pinecone with the query embedding.
    await sleep(1700); // cooldown between chat turns
    const recalled = await W.api('/api/chat', { method: 'POST', body: { text: 'What do you remember about cinnamon?', history: [] } });
    const rEvent = (recalled.json?.toolEvents || []).find((e) => e.name === 'recall_memory');
    check('semantic recall calls recall_memory', recalled.status === 200 && Boolean(rEvent?.result?.ok), `status=${recalled.status} events=${(recalled.json?.toolEvents || []).map((e) => e.name).join(',')}`);
    check('recall_memory finds the saved fact via Pinecone', rEvent?.result?.engine === 'pinecone' && rEvent?.result?.count >= 1 && /cinnamon/i.test(rEvent?.result?.matches?.[0]?.text || ''), JSON.stringify(rEvent?.result || {}).slice(0, 240));
    check('the recall reply mentions the remembered fact', /cinnamon/i.test(recalled.json?.reply || ''), (recalled.json?.reply || '').slice(0, 140));
    const pReqs = (await mockGet(mockStart16)).filter((r) => r.connector === 'pinecone');
    check('vectors were embedded and upserted through the Pinecone connector', pReqs.some((r) => r.path === 'embed' && r.inputType === 'passage') && pReqs.some((r) => r.path === 'upsert' && r.namespace === wsid), JSON.stringify(pReqs.map((r) => `${r.path}:${r.namespace || ''}`).slice(0, 8)));
    check('recall queried the session namespace with the query embedding', pReqs.some((r) => r.path === 'embed' && r.inputType === 'query') && pReqs.some((r) => r.path === 'query' && r.namespace === wsid && r.ids.length >= 1), JSON.stringify(pReqs.map((r) => `${r.path}:${r.namespace || ''}`).slice(0, 10)));
    const dReqs = (await mockGet(mockStart16)).filter((r) => r.connector === 'deepgram');
    const gReqs = (await mockGet(mockStart16)).filter((r) => r.connector === 'llm');
    const gSpeak = gReqs.filter((r) => r.path === 'speak');
    check('English speak sent the markdown-cleaned text to Groq Orpheus as WAV', gSpeak.some((r) => r.model === 'canopylabs/orpheus-v1-english' && r.voice === 'autumn' && r.format === 'wav' && r.text.includes('Hello! I am Cocoa.') && !/[*]|https?:\/\/|\]\(/.test(r.text)), JSON.stringify(gSpeak[0] || {}).slice(0, 220));
    const gListen = gReqs.filter((r) => r.path === 'transcribe');
    check('English listen sent the clip to Groq Whisper with language en', gListen.some((r) => r.model === 'whisper-large-v3-turbo' && r.language === 'en' && r.format === 'verbose_json' && /^voice\.webm$/.test(r.filename || '') && r.bytes === 26), JSON.stringify(gListen[0] || {}).slice(0, 220));
    check('Deepgram was not called for the English clip or reply', !dReqs.some((r) => r.path === 'speak' || r.path === 'listen'), JSON.stringify(dReqs.map((r) => `${r.path}:${r.model}`)));

    // Another guest has their own Pinecone namespace: nothing leaks across.
    const X = makeClient();
    const x0 = await X.api('/api/state');
    const recalledX = await X.api('/api/chat', { method: 'POST', body: { text: 'What do you remember about cinnamon?', history: [] } });
    const xEvent = (recalledX.json?.toolEvents || []).find((e) => e.name === 'recall_memory');
    check('another guest’s semantic recall finds nothing (private namespace)', recalledX.status === 200 && xEvent?.result?.ok === true && xEvent?.result?.count === 0, JSON.stringify(xEvent?.result || {}).slice(0, 200));
    check('the other guest’s query used their own namespace', (await mockGet(mockStart16)).filter((r) => r.connector === 'pinecone' && r.path === 'query').some((r) => r.namespace === X.cookie.replace(/^cocoa_sid=/, '') && r.namespace !== wsid));
    void x0;

    // Pulling the thread removes the vector; forgetting reaches Pinecone.
    const memId = (wState.json?.memory || [])[0]?.id;
    const delStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
    const pulled = await W.api(`/api/memory/${memId}`, { method: 'DELETE' });
    const delReqs = (await mockGet(delStart)).filter((r) => r.connector === 'pinecone');
    check('pulling the thread deletes its vector from Pinecone', pulled.status === 200 && delReqs.some((r) => r.path === 'delete' && r.namespace === wsid && r.ids.includes(memId)), `status=${pulled.status} reqs=${JSON.stringify(delReqs.map((r) => r.path + ':' + r.ids))}`);
    await sleep(1700);
    const afterPull = await W.api('/api/chat', { method: 'POST', body: { text: 'What do you remember about cinnamon?', history: [] } });
    const afterEvent = (afterPull.json?.toolEvents || []).find((e) => e.name === 'recall_memory');
    check('after pulling, semantic recall no longer returns it', afterEvent?.result?.ok === true && afterEvent?.result?.count === 0, JSON.stringify(afterEvent?.result || {}).slice(0, 200));

    // Indonesian guest: listen asks Deepgram for Bahasa Indonesia and the transcript is Indonesian.
    await W.api('/api/lang', { method: 'POST', body: { lang: 'id' } });
    const heardId = await rawPost(W, '/api/voice/transcribe', Buffer.from('fake-webm-audio-indonesia'), { 'content-type': 'audio/mp4' });
    check('transcribe (Indonesian) → 200 Indonesian transcript', heardId.status === 200 && /kayu manis/i.test(heardId.json?.text || '') && heardId.json?.lang === 'id', `status=${heardId.status} ${heardId.json?.text || ''}`);
    const dgId = (await mockGet(mockStart16)).filter((r) => r.connector === 'deepgram' && r.path === 'listen').at(-1);
    check('listen asked for language=id', dgId?.language === 'id', JSON.stringify(dgId || {}));
    const spokeId = await rawPost(W, '/api/voice/speak', Buffer.from(JSON.stringify({ text: 'Halo, aku Cocoa.' })), { 'content-type': 'application/json' });
    const dgSpokeId = (await mockGet(mockStart16)).filter((r) => r.connector === 'deepgram' && r.path === 'speak').at(-1);
    check('Indonesian speak uses the Flux voice on /v2/speak', spokeId.status === 200 && dgSpokeId?.api === 'v2' && dgSpokeId?.model === 'flux-dewi-id' && dgSpokeId?.text === 'Halo, aku Cocoa.', `status=${spokeId.status} ${JSON.stringify(dgSpokeId || {})}`);
    await W.api('/api/lang', { method: 'POST', body: { lang: 'en' } });

    // Reset deletes the whole session namespace in Pinecone.
    const resetStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
    const wReset = await W.api('/api/reset', { method: 'POST', body: {} });
    const resetReqs = (await mockGet(resetStart)).filter((r) => r.connector === 'pinecone');
    check('reset clears this session’s Pinecone namespace (deleteAll)', wReset.status === 200 && resetReqs.some((r) => r.path === 'delete' && r.namespace === wsid && r.ids.includes('*')), `status=${wReset.status} reqs=${JSON.stringify(resetReqs.map((r) => r.path + ':' + r.ids))}`);
  } else if (MOCK_ADMIN === '') {
    skipped('Deepgram listen transcript + Pinecone semantic-recall checks (need MOCK_ADMIN_URL pointing at the scripted gateway)');
  }

  console.log('17. Box: Cocoa saves documents to the owner’s Box archive and reads them back');
  const appJs17 = await (await fetch(`${BASE}/app.js`)).text();
  check('app.js ships the Open in Box chip in both languages', appJs17.includes('Open in Box') && appJs17.includes('Buka di Box') && appJs17.includes('chipBoxSave'));
  if (MOCK_ADMIN) {
    const Y = makeClient();
    const yStart = ((await mockGet(0)).at(-1) || { seq: 0 }).seq;
    const boxState = async () => (await fetch(`${MOCK_ADMIN}/__mock/box`)).json();
    // Nothing to archive yet: save_to_box answers politely instead of crashing.
    const yEmpty = await Y.api('/api/chat', { method: 'POST', body: { text: 'Save this to my Box', history: [] } });
    const yEmptyEv = (yEmpty.json?.toolEvents || []).find((e) => e.name === 'save_to_box');
    check('save_to_box with no document → no_document, not a crash', yEmpty.status === 200 && yEmptyEv?.result?.ok === false && yEmptyEv?.result?.code === 'no_document', `status=${yEmpty.status} ${JSON.stringify(yEmptyEv?.result || {}).slice(0, 160)}`);

    await sleep(1700);
    const madeDoc = await Y.api('/api/chat', { method: 'POST', body: { text: 'Make me a Word document about kayu manis', history: [] } });
    const madeEv = (madeDoc.json?.toolEvents || []).find((e) => e.name === 'make_document' && e.result?.ok);
    const doc17 = madeEv?.result?.document;
    check('Cocoa builds a Word document first', madeDoc.status === 200 && Boolean(doc17?.id) && /\.docx$/i.test(doc17?.name || ''), `status=${madeDoc.status} ${JSON.stringify(doc17 || {})}`);

    await sleep(1700);
    const saved = await Y.api('/api/chat', { method: 'POST', body: { text: 'Save this document to my Box', history: [] } });
    const saveEv = (saved.json?.toolEvents || []).find((e) => e.name === 'save_to_box');
    check('save_to_box uploads the newest document', saved.status === 200 && saveEv?.result?.ok === true && saveEv?.result?.file?.name === doc17?.name, `status=${saved.status} ${JSON.stringify(saveEv?.result || {}).slice(0, 220)}`);
    check('the saved file lives in the “Cocoa” folder with an app.box.com link', saveEv?.result?.folder?.name === 'Cocoa' && /^https:\/\/app\.box\.com\/file\/\d+$/.test(saveEv?.result?.file?.url || ''), JSON.stringify({ folder: saveEv?.result?.folder, url: saveEv?.result?.file?.url }));
    check('the reply tells the user it was saved to Box', /box/i.test(saved.json?.reply || '') && (saved.json?.reply || '').includes(doc17?.name || '\u0000'), (saved.json?.reply || '').slice(0, 160));
    const boxReqs = (await mockGet(yStart)).filter((r) => r.connector === 'box');
    const upReq = boxReqs.find((r) => r.path === 'upload');
    check('Box received a real multipart upload (bytes > 0)', Boolean(upReq && upReq.bytes > 1000 && upReq.name === doc17?.name), JSON.stringify(upReq || {}));
    check('Cocoa looked in the owner’s root for the archive folder', boxReqs.some((r) => r.path === 'folder_items' && r.folder === '0'), JSON.stringify(boxReqs.map((r) => r.path).slice(0, 8)));
    const mock1 = await boxState();
    const stored = mock1.files.find((f) => f.name === doc17?.name);
    check('the file is stored inside the Cocoa folder in Box', Boolean(stored) && mock1.folders.some((f) => f.id === stored.parent && f.name === 'Cocoa'), JSON.stringify(mock1).slice(0, 240));

    await sleep(1700);
    // Guest list: only this session's own records, answered locally — Box is not called.
    const boxCountBeforeList = (await mockGet(yStart)).filter((r) => r.connector === 'box').length;
    const listed = await Y.api('/api/chat', { method: 'POST', body: { text: 'What is in my Box?', history: [] } });
    const listEv = (listed.json?.toolEvents || []).find((e) => e.name === 'box_files');
    check('box_files lists the files this session saved', listed.status === 200 && listEv?.result?.ok === true && listEv?.result?.scope === 'session' && (listEv?.result?.files || []).some((f) => f.name === doc17?.name), `status=${listed.status} ${JSON.stringify(listEv?.result || {}).slice(0, 240)}`);
    check('guest box_files never calls the Box gateway', (await mockGet(yStart)).filter((r) => r.connector === 'box').length === boxCountBeforeList, JSON.stringify((await mockGet(yStart)).filter((r) => r.connector === 'box').map((r) => r.path).slice(-5)));

    await sleep(1700);
    const searched = await Y.api('/api/chat', { method: 'POST', body: { text: 'Search my Box for cocoa', history: [] } });
    const searchEv17 = (searched.json?.toolEvents || []).find((e) => e.name === 'box_files');
    check('box_files filters this session’s own files by name', searched.status === 200 && searchEv17?.result?.ok === true && searchEv17?.result?.scope === 'session' && searchEv17?.result?.query === 'cocoa' && (searchEv17?.result?.files || []).some((f) => f.name === doc17?.name), `status=${searched.status} ${JSON.stringify(searchEv17?.result || {}).slice(0, 220)}`);
    check('guest search is local (still no new Box request)', (await mockGet(yStart)).filter((r) => r.connector === 'box').length === boxCountBeforeList);
    check('Box /2.0/search is never called', (await mockGet(yStart)).every((r) => r.connector !== 'box' || !/search/i.test(r.path)), JSON.stringify((await mockGet(yStart)).filter((r) => r.connector === 'box').map((r) => r.path)));

    // Another guest cannot read Y's file: not found, and Box is never contacted for it.
    const Z = makeClient();
    await Z.api('/api/state');
    await sleep(1700);
    const boxCountBeforeSnoop = (await mockGet(yStart)).filter((r) => r.connector === 'box').length;
    const snoop = await Z.api('/api/chat', { method: 'POST', body: { text: `Read ${doc17?.name} from Box`, history: [] } });
    const snoopEv = (snoop.json?.toolEvents || []).find((e) => e.name === 'box_read');
    check('another guest’s box_read → not_found', snoop.status === 200 && Boolean(snoopEv) && snoopEv?.result?.ok === false && snoopEv?.result?.code === 'not_found', `status=${snoop.status} ${JSON.stringify(snoopEv?.result || {}).slice(0, 200)}`);
    check('the rejected read never reached the Box gateway', (await mockGet(yStart)).filter((r) => r.connector === 'box').length === boxCountBeforeSnoop, JSON.stringify((await mockGet(yStart)).filter((r) => r.connector === 'box').map((r) => r.path).slice(-4)));

    await sleep(1700);
    const readBack = await Y.api('/api/chat', { method: 'POST', body: { text: `Read ${doc17?.name} from Box`, history: [] } });
    const readEv = (readBack.json?.toolEvents || []).find((e) => e.name === 'box_read');
    check('box_read downloads and extracts the Box file', readBack.status === 200 && readEv?.result?.ok === true && readEv?.result?.file?.kind === 'docx' && readEv?.result?.total_chars > 20 && readEv?.result?.offset === 0, `status=${readBack.status} ${JSON.stringify(readEv?.result || {}).slice(0, 260)}`);
    const boxDownReqs = (await mockGet(yStart)).filter((r) => r.connector === 'box' && r.path === 'download');
    const readReq = boxDownReqs.at(-1);
    check('box_read fetched metadata then the content from Box', Boolean(readReq && readReq.name === doc17?.name && readEv?.result?.file?.id === stored?.id), JSON.stringify(readReq || {}));
    check('the read reply quotes the Box file', /cocoa powder|ingredients/i.test(readBack.json?.reply || ''), (readBack.json?.reply || '').slice(0, 160));
    check('the bytes came back through the Box connector download', (await mockGet(yStart)).some((r) => r.connector === 'box' && r.path === 'download' && r.name === doc17?.name), JSON.stringify((await mockGet(yStart)).filter((r) => r.connector === 'box').map((r) => r.path)));

    // A guest reset wipes the chat session (including its Box file records), never the owner’s Box archive.
    const yReset = await Y.api('/api/reset', { method: 'POST', body: {} });
    const mock2 = await boxState();
    check('resetting the guest does not delete Box files', yReset.status === 200 && mock2.files.some((f) => f.name === doc17?.name), JSON.stringify(mock2.files.map((f) => f.name)));
    const boxCountBeforeAfterReset = (await mockGet(yStart)).filter((r) => r.connector === 'box').length;
    await sleep(1700);
    const afterReset = await Y.api('/api/chat', { method: 'POST', body: { text: `Read ${doc17?.name} from Box`, history: [] } });
    const afterEv = (afterReset.json?.toolEvents || []).find((e) => e.name === 'box_read');
    check('after a reset the same guest can no longer read the file it saved → not_found', afterReset.status === 200 && afterEv?.result?.ok === false && afterEv?.result?.code === 'not_found', `status=${afterReset.status} ${JSON.stringify(afterEv?.result || {}).slice(0, 200)}`);
    check('the post-reset read made no Box request', (await mockGet(yStart)).filter((r) => r.connector === 'box').length === boxCountBeforeAfterReset);
  } else if (MOCK_ADMIN === '') {
    skipped('Box save/list/filter/read checks (need MOCK_ADMIN_URL pointing at the scripted gateway)');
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
