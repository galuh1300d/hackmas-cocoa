// Unit + storage tests for Cocoa (no network, no npm dependencies).
//   node --no-warnings --test scripts/test.mjs
// Uses throw-away data directories under the OS temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cocoa-test-'));
process.env.COCOA_DATA_DIR = TMP;
process.env.COCOA_SECURE_COOKIES = '0';
// Nothing listens on port 9: the provider-failure test needs the gateway to fail.
process.env.SPRITES_GATEWAY = 'http://127.0.0.1:9/v1/gateway';
fs.writeFileSync(
  path.join(TMP, 'config.json'),
  JSON.stringify({
    connectors: { llm: { id: 'conn_test', provider: 'custom_api' } },
    llm: [{ name: 'Test Provider', connector: 'llm', model: 'test-model' }],
  })
);

const i18n = await import('../lib/i18n.mjs');
const dbmod = await import('../lib/db.mjs');
const store = await import('../lib/store.mjs');
const sessions = await import('../lib/sessions.mjs');
const { createLimiter } = await import('../lib/limits.mjs');
const { mergeLimits, DEFAULT_LIMITS } = await import('../lib/config.mjs');
const tools = await import('../lib/tools.mjs');

const L = mergeLimits(DEFAULT_LIMITS, null);
const iso = (ms) => new Date(ms).toISOString();

function clearAll() {
  const db = dbmod.getDb();
  for (const t of ['memory', 'reminders', 'inbox', 'stitches', 'briefings']) db.exec(`DELETE FROM ${t}`);
  db.exec("DELETE FROM sessions WHERE kind = 'guest'");
}

test.after(() => {
  try {
    dbmod.closeDb();
  } catch {
    /* ignore */
  }
  fs.rmSync(TMP, { recursive: true, force: true });
});

/* ------------------------------- i18n -------------------------------- */

test('i18n: English is the default and Indonesian is opt-in', () => {
  assert.equal(i18n.normalizeLang('id'), 'id');
  assert.equal(i18n.normalizeLang('en'), 'en');
  assert.equal(i18n.normalizeLang('fr'), 'en');
  assert.equal(i18n.normalizeLang(undefined), 'en');
  assert.equal(i18n.normalizeLang(null, null), null);
});

test('i18n: WIB date and briefing-today check use Asia/Jakarta', () => {
  assert.equal(i18n.wibDate(new Date('2026-12-26T18:30:00Z')), '2026-12-27');
  assert.equal(i18n.wibDate(new Date('2026-12-26T16:59:00Z')), '2026-12-26');
  const now = new Date('2026-12-27T01:00:00Z');
  assert.equal(i18n.isBriefingForToday({ date: '2026-12-27', text: 'hi' }, now), true);
  assert.equal(i18n.isBriefingForToday({ date: '2026-12-26', text: 'hi' }, now), false);
  assert.equal(i18n.isBriefingForToday({ date: '2026-12-27', text: '' }, now), false);
});

test('i18n: demo messages are recognised in both languages only when exact', () => {
  assert.equal(i18n.demoKindForText(i18n.DEMO.knit.en), 'knit');
  assert.equal(i18n.demoKindForText(i18n.DEMO.knit.id), 'knit');
  assert.equal(i18n.demoKindForText(i18n.DEMO.recipe.en), 'recipe');
  assert.equal(i18n.demoKindForText('  ' + i18n.DEMO.knit.en + '  '), 'knit');
  assert.equal(i18n.demoKindForText('Remember I like tea'), null);
  assert.equal(i18n.demoKindForText(null), null);
});

test('i18n: times are formatted in the requested language', () => {
  const when = '2026-12-27T13:31:00Z';
  assert.match(i18n.formatWhen(when, 'en'), /UTC\+7$/);
  assert.match(i18n.formatWhen(when, 'id'), /WIB \(UTC\+7\)$/);
  assert.match(i18n.formatWhen(when, 'en', { seconds: true }), /:31/);
});

/* ------------------------------ sessions ------------------------------- */

test('sessions: guests start in English with a random id', () => {
  clearAll();
  const g = sessions.createGuest(L);
  assert.match(g.id, /^g_[0-9a-f]{36}$/);
  assert.equal(g.kind, 'guest');
  assert.equal(g.lang, 'en');
  assert.equal(sessions.getSession(g.id).lang, 'en');
  assert.equal(sessions.resumeSession('g_nope', L), null);
});

test('sessions: resume slides the expiry; expired guests are deleted', () => {
  clearAll();
  const t0 = new Date('2026-12-27T00:00:00Z');
  const g = sessions.createGuest(L, t0);
  const a = sessions.resumeSession(g.id, L, new Date(t0.getTime() + 3600_000));
  assert.ok(Date.parse(a.expiresAt) > Date.parse(g.expiresAt));
  const later = new Date(t0.getTime() + (L.sessions.guestTtlHours + 2) * 3600_000);
  assert.equal(sessions.resumeSession(g.id, L, later), null);
  assert.equal(sessions.getSession(g.id), null);
});

test('sessions: prune removes expired guests and evicts the oldest beyond maxGuests', () => {
  clearAll();
  const t0 = new Date('2026-12-27T00:00:00Z');
  const small = mergeLimits(DEFAULT_LIMITS, { sessions: { maxGuests: 2 } });
  const a = sessions.createGuest(small, t0);
  const b = sessions.createGuest(small, new Date(t0.getTime() + 1000));
  const c = sessions.createGuest(small, new Date(t0.getTime() + 2000));
  // touch b so a is the least recently seen
  sessions.resumeSession(b.id, small, new Date(t0.getTime() + 3000));
  const out = sessions.pruneSessions(small, new Date(t0.getTime() + 4000));
  assert.equal(out.evicted, 1);
  assert.equal(sessions.getSession(a.id), null);
  assert.ok(sessions.getSession(b.id) && sessions.getSession(c.id));
  const gone = sessions.pruneSessions(small, new Date(t0.getTime() + 48 * 3600_000));
  assert.equal(gone.expired, 2);
});

test('sessions: language switch validates input', () => {
  clearAll();
  const g = sessions.createGuest(L);
  assert.equal(sessions.setLang(g.id, 'id'), 'id');
  assert.equal(sessions.getSession(g.id).lang, 'id');
  assert.equal(sessions.setLang(g.id, 'xx'), null);
  assert.equal(sessions.getSession(g.id).lang, 'id');
});

test('sessions: owner key is compared safely and the owner has a private row', () => {
  clearAll();
  assert.equal(sessions.isOwnerKey({ ownerKey: 'short' }, 'short'), false);
  const key = 'k'.repeat(32);
  assert.equal(sessions.isOwnerKey({ ownerKey: key }, key), true);
  assert.equal(sessions.isOwnerKey({ ownerKey: key }, key + 'x'), false);
  assert.equal(sessions.isOwnerKey({ ownerKey: key }, ''), false);
  const o = sessions.ownerSession();
  assert.equal(o.kind, 'owner');
  assert.equal(sessions.ownerSession().id, o.id);
});

/* -------------------------------- store -------------------------------- */

test('store: memory is saved once per session, deduped, and drives a stitch', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const b = sessions.createGuest(L).id;
  const m = store.addMemory(a, '  Likes   cinnamon in cocoa ', 'preference');
  assert.equal(m.text, 'Likes cinnamon in cocoa');
  assert.equal(m.demo, false);
  const dup = store.addMemory(a, 'likes cinnamon in COCOA');
  assert.equal(dup.duplicate, true);
  assert.equal(dup.id, m.id);
  assert.equal(store.listMemory(a).length, 1);
  assert.equal(store.listMemory(b).length, 0);
  assert.equal(store.listStitches(a).filter((s) => s.kind === 'memory').length, 1);
  assert.equal(store.removeMemory(b, m.id), 0);
  assert.equal(store.removeMemory(a, m.id), 1);
  assert.equal(store.listStitches(a).length, 0);
  assert.throws(() => store.addMemory(a, '   '), /fact/);
});

test('store: memory is capped to the newest MAX_MEMORY items', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  for (let i = 0; i < store.MAX_MEMORY + 5; i++) store.addMemory(a, `fact number ${i}`);
  const items = store.listMemory(a);
  assert.equal(items.length, store.MAX_MEMORY);
  assert.equal(items[0].text, 'fact number 5');
  assert.equal(items[items.length - 1].text, `fact number ${store.MAX_MEMORY + 4}`);
  assert.equal(store.listStitches(a).filter((s) => s.kind === 'memory').length, store.MAX_MEMORY);
});

test('store: reminders validate text and time', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const now = Date.parse('2026-12-27T03:00:00Z');
  assert.throws(() => store.addReminder(a, ' ', iso(now + 60_000), { now }), (e) => e.code === 'text_required');
  assert.throws(() => store.addReminder(a, 'x', 'tomorrow-ish', { now }), (e) => e.code === 'when_invalid');
  assert.throws(() => store.addReminder(a, 'x', iso(now - 60_000), { now }), (e) => e.code === 'when_past');
  const r = store.addReminder(a, 'stir the cocoa', iso(now + 60_000), { now });
  assert.match(r.id, /^r_[0-9a-f]{12}$/);
  assert.equal(r.demo, false);
  assert.equal(store.listReminders(a).length, 1);
  assert.equal(store.listStitches(a).filter((s) => s.kind === 'reminder').length, 1);
});

test('store: fireDue fires a due reminder exactly once and only for its session', () => {
  clearAll();
  const a = sessions.createGuest(L, new Date('2026-12-27T03:00:00Z'), 'id').id;
  const b = sessions.createGuest(L).id;
  const now = Date.parse('2026-12-27T03:00:00Z');
  const r = store.addReminder(a, 'stir the cocoa', iso(now + 1000), { now });
  assert.deepEqual(store.fireDue(new Date(now + 500)), []);
  const fired = store.fireDue(new Date(now + 5000));
  assert.equal(fired.length, 1);
  assert.equal(fired[0].reminderId, r.id);
  assert.equal(fired[0].entry.text, '⏰ Pengingat: stir the cocoa'); // guest chose Indonesian
  assert.deepEqual(store.fireDue(new Date(now + 5000)), []);
  assert.deepEqual(store.fireDue(new Date(now + 60_000)), []);
  const inbox = store.listInbox(a);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].reminderId, r.id);
  assert.equal(inbox[0].seen, false);
  const firedRows = store.listRecentlyFired(a, new Date(now + 60_000));
  assert.equal(firedRows.length, 1);
  assert.ok(firedRows[0].firedAt);
  assert.equal(store.listReminders(a).length, 0);
  assert.ok(store.listStitches(a).some((s) => s.kind === 'fired' && s.ref === r.id));
  assert.equal(store.listInbox(b).length, 0);
  assert.equal(store.ackInbox(b, [inbox[0].id]), 0);
  assert.equal(store.ackInbox(a, [inbox[0].id]), 1);
  assert.equal(store.listInbox(a)[0].seen, true);
});

test('store: a reminder due long ago is not fired late', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const now = Date.parse('2026-12-27T03:00:00Z');
  store.addReminder(a, 'old', iso(now + 1000), { now });
  assert.deepEqual(store.fireDue(new Date(now + 26 * 3600_000)), []);
});

test('store: two processes firing at once still deliver exactly one inbox entry', async () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const now = Date.parse('2026-12-27T03:00:00Z');
  const r = store.addReminder(a, 'race me', iso(now + 1000), { now });
  const script = `import { fireDue } from ${JSON.stringify(path.join(ROOT, 'lib/store.mjs'))};
    import { closeDb } from ${JSON.stringify(path.join(ROOT, 'lib/db.mjs'))};
    const fired = fireDue(new Date(${now + 5000}));
    console.log(JSON.stringify({ n: fired.length }));
    closeDb();`;
  const run = () =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], {
        env: { ...process.env, COCOA_DATA_DIR: TMP },
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('close', (code) => (code === 0 ? resolve(JSON.parse(out.trim())) : reject(new Error(`child ${code}: ${err}`))));
    });
  const results = await Promise.all([run(), run()]);
  const total = results.reduce((n, x) => n + x.n, 0);
  assert.equal(total, 1, JSON.stringify(results));
  assert.equal(store.listInbox(a).filter((n) => n.reminderId === r.id).length, 1);
});

test('store: search stitches dedupe by query; reset wipes only one session', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const b = sessions.createGuest(L).id;
  store.addMemory(a, 'owns a cat');
  store.addMemory(b, 'owns a dog');
  store.recordSearchStitch(a, { query: 'cocoa recipe', url: 'https://example.com/a', title: 'A', domain: 'example.com' });
  store.recordSearchStitch(a, { query: 'cocoa recipe', url: 'https://example.com/b', title: 'B', domain: 'example.com' });
  store.recordSearchStitch(a, { query: 'another thing', url: 'https://example.org/c', title: 'C', domain: 'example.org' });
  assert.equal(store.listStitches(a).filter((s) => s.kind === 'search').length, 2);
  const counts = store.resetSession(a);
  assert.equal(counts.memory, 1);
  assert.equal(store.listMemory(a).length, 0);
  assert.equal(store.listStitches(a).length, 0);
  assert.equal(store.listMemory(b).length, 1);
});

test('store: the one-click demo can be detected and marked', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  assert.equal(store.hasDemoKnit(a).complete, false);
  const m = store.addMemory(a, 'Likes cinnamon in cocoa', 'preference');
  const r = store.addReminder(a, 'Stir your cocoa', iso(Date.now() + 20_000));
  store.markDemo(a, [m.id, r.id]);
  assert.deepEqual(store.hasDemoKnit(a), { memory: true, reminder: true, complete: true });
  assert.equal(store.findDemoReminder(a).id, r.id);
});

/* -------------------------------- limits ------------------------------- */

test('limits: chat turns obey concurrency, cooldown, window and day caps', () => {
  clearAll();
  let t = 1_000_000;
  const lim = createLimiter(
    mergeLimits(DEFAULT_LIMITS, { chat: { minIntervalMs: 1000, windowMs: 10_000, windowMax: 2, dayMax: 3, maxConcurrent: 1 } }),
    { now: () => t }
  );
  const a = lim.tryChat('a');
  assert.equal(a.ok, true);
  assert.equal(lim.tryChat('a').reason, 'busy');
  assert.equal(lim.tryChat('b').reason, 'busy'); // global maxConcurrent = 1
  a.release();
  a.release(); // idempotent
  assert.equal(lim.tryChat('a').reason, 'cooldown');
  t += 1000;
  const a2 = lim.tryChat('a');
  assert.equal(a2.ok, true);
  a2.release();
  t += 1000;
  const a3 = lim.tryChat('a'); // 3rd turn inside the 10s window → blocked
  assert.equal(a3.ok, false);
  assert.equal(a3.reason, 'window');
  assert.ok(a3.retryAfterSec > 0);
  t += a3.retryAfterSec * 1000;
  const a4 = lim.tryChat('a'); // window has slid past the first turn
  assert.equal(a4.ok, true);
  a4.release();
  t += 1000;
  assert.equal(lim.tryChat('a').reason, 'day'); // 3 turns today is the cap
});

test('limits: tool quotas are per session and global', () => {
  clearAll();
  let t = 0;
  const lim = createLimiter(mergeLimits(DEFAULT_LIMITS, { tools: { searchSessionDayMax: 1, searchGlobalDayMax: 2, readSessionDayMax: 1, readGlobalDayMax: 1 } }), { now: () => t });
  assert.equal(lim.tryTool('a', 'search').ok, true);
  assert.equal(lim.tryTool('a', 'search').ok, false);
  assert.equal(lim.tryTool('b', 'search').ok, true);
  assert.equal(lim.tryTool('c', 'search').ok, false); // global cap
  assert.equal(lim.tryTool('a', 'read').ok, true);
  assert.equal(lim.tryTool('b', 'read').ok, false);
});

/* --------------------------------- tools ------------------------------- */

test('tools: validation errors come back in the visitor’s language', async () => {
  clearAll();
  const sid = sessions.createGuest(L).id;
  const ctx = { sid, lang: 'en', limiter: createLimiter(L), demo: null };
  const bad = await tools.runTool(ctx, 'remember', { fact: '  ' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /fact/i);
  const past = await tools.runTool(ctx, 'set_reminder', { text: 'x', when_iso: '2020-01-01T00:00:00Z' });
  assert.equal(past.ok, false);
  assert.match(past.error, /past/i);
  const ok = await tools.runTool(ctx, 'remember', { fact: 'Likes cinnamon', category: 'preference' });
  assert.equal(ok.ok, true);
  const list = await tools.runTool(ctx, 'list_reminders', {});
  assert.equal(list.ok, true);
  assert.deepEqual(list.reminders, []);
  const forget = await tools.runTool(ctx, 'forget', { memory_id: ok.saved.id });
  assert.equal(forget.ok, true);
  assert.equal(forget.removed, 1);
  const unknown = await tools.runTool(ctx, 'nope', {});
  assert.equal(unknown.ok, false);
});

/* ---------------------------------- db --------------------------------- */

test('db: legacy JSON is imported once into the owner session only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cocoa-legacy-'));
  fs.writeFileSync(path.join(dir, 'memory.json'), JSON.stringify([{ id: 'm_old', text: 'Old fact', category: 'preference', at: '2026-12-26T10:00:00Z' }]));
  fs.writeFileSync(path.join(dir, 'reminders.json'), JSON.stringify([{ id: 'r_old', text: 'Old reminder', when: '2026-12-27T00:00:00Z', at: '2026-12-26T10:00:00Z', firedAt: '2026-12-27T00:00:05Z' }]));
  fs.writeFileSync(path.join(dir, 'inbox.json'), JSON.stringify([{ id: 'n_old', reminderId: 'r_old', text: '⏰ Reminder: Old reminder', at: '2026-12-27T00:00:05Z' }]));
  fs.writeFileSync(path.join(dir, 'briefing.json'), JSON.stringify({ date: '2026-12-26', dateLabel: 'Friday', text: 'Selamat pagi!', generatedAt: '2026-12-26T00:00:00Z', provider: 'Groq' }));
  const before = fs.readFileSync(path.join(dir, 'memory.json'), 'utf8');
  const db = dbmod.getDb(dir);
  const owner = db.prepare("SELECT id FROM sessions WHERE kind = 'owner'").get();
  assert.ok(owner && owner.id.startsWith('o_'));
  const mem = db.prepare('SELECT * FROM memory').all();
  assert.equal(mem.length, 1);
  assert.equal(mem[0].sid, owner.id);
  assert.equal(mem[0].text, 'Old fact');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inbox WHERE seen = 1').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reminders WHERE fired_at IS NOT NULL').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stitches').get().n, 3); // memory + reminder + fired
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM briefings').get().n, 1);
  assert.equal(dbmod.getMeta(db, 'legacy_migrated') !== null, true);
  // idempotent: a second call does nothing
  assert.equal(dbmod.migrateLegacy(db, dir).already, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memory').get().n, 1);
  // original files untouched
  assert.equal(fs.readFileSync(path.join(dir, 'memory.json'), 'utf8'), before);
  dbmod.closeDb(dir);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('store: memory, reminders and stitches survive a restart (database reopened)', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const now = Date.parse('2026-12-27T03:00:00Z');
  store.addMemory(a, 'Likes cinnamon in cocoa', 'food');
  const r = store.addReminder(a, 'Stir the cocoa', iso(now + 60000), { now });
  dbmod.closeDb(); // simulate the Sprite process going away
  assert.equal(store.listMemory(a)[0]?.text, 'Likes cinnamon in cocoa');
  assert.equal(store.listReminders(a)[0]?.id, r.id);
  assert.ok(store.listStitches(a).some((s) => s.kind === 'reminder' && s.ref === r.id));
});

test('agent: a failing provider reports provider_down and leaves disk state untouched', async () => {
  const { runAgent } = await import('../lib/agent.mjs');
  const { providerSummary, resetProviderStatus } = await import('../lib/status.mjs');
  clearAll();
  resetProviderStatus();
  const a = sessions.createGuest(L).id;
  const before = { m: store.listMemory(a).length, r: store.listReminders(a).length, s: store.listStitches(a).length, i: store.listInbox(a).length };
  await assert.rejects(
    () => runAgent({ sid: a, lang: 'en', userText: 'Remember I like cinnamon and remind me in 20 seconds', now: new Date('2026-12-27T03:00:00Z') }),
    (err) => err.code === 'provider_down' && err.status === 502 && /Test Provider/.test(err.message)
  );
  const after = { m: store.listMemory(a).length, r: store.listReminders(a).length, s: store.listStitches(a).length, i: store.listInbox(a).length };
  assert.deepEqual(after, before);
  const sum = providerSummary();
  assert.equal(sum.state, 'last_call_failed');
  assert.equal(sum.providers[0].failures, 1);
});

test('agent: a looping model keeps tools on the wrap-up call, repeats are not re-run, and a wrap-up hiccup does not fail the turn', async () => {
  const http = await import('node:http');
  const { runAgent } = await import('../lib/agent.mjs');
  const { resetProviderStatus } = await import('../lib/status.mjs');
  clearAll();
  resetProviderStatus();
  const sid = sessions.createGuest(L).id;
  const cfgFile = path.join(TMP, 'config.json');
  const goodConfig = fs.readFileSync(cfgFile, 'utf8');

  const calls = [];
  let mode = 'wrapup-tool';
  let toolTurns = 0;
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    calls.push({ hasTools: (body.tools || []).length > 0, toolChoice: body.tool_choice ?? null, last: (body.messages || []).at(-1)?.role });
    const reply = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    const toolCall = { id: `call_${calls.length}`, type: 'function', function: { name: 'remember', arguments: JSON.stringify({ fact: 'I like cinnamon in my cocoa', category: 'preference' }) } };
    const last = (body.messages || []).at(-1) || {};
    if (last.role === 'user') {
      return reply(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [toolCall] } }] });
    }
    if (last.role === 'tool') {
      if (!(body.tools || []).length) {
        // Exactly what the live Groq gateway answered when tools were dropped.
        return reply(400, { error: { message: 'Tool choice is none, but model called a tool' } });
      }
      toolTurns++;
      if (mode === 'wrapup-500' && toolTurns > 1) return reply(500, { error: { message: 'provider hiccup' } });
      return reply(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [toolCall] } }] });
    }
    return reply(400, { error: { message: 'unexpected' } });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  fs.writeFileSync(cfgFile, JSON.stringify({
    connectors: { llm: { id: 'conn_test', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/v1/gateway/custom_api/conn_test` } },
    llm: [{ name: 'Looping Provider', connector: 'llm', model: 'test-model' }],
  }));
  try {
    // 1. The model asks for the same remember call on every step, then again on the wrap-up.
    const out = await runAgent({ sid, lang: 'en', userText: 'Remember I like cinnamon in my cocoa.' });
    assert.equal(store.listMemory(sid).length, 1, 'the repeated remember ran exactly once');
    assert.equal(out.toolEvents.length, 1, 'no duplicate tool execution was recorded');
    assert.match(out.text, /Try again in a moment|Saved/);
    assert.ok(calls.length >= 2, 'agent made more than one model call');
    assert.ok(calls.every((c) => c.hasTools && c.toolChoice === 'auto'), 'every call, including the wrap-up, keeps the tools list');
    const n = calls.length;

    // 2. A provider that fails only on the wrap-up call still returns the successful tools.
    const sid2 = sessions.createGuest(L).id;
    mode = 'wrapup-500';
    toolTurns = 0;
    const out2 = await runAgent({ sid: sid2, lang: 'en', userText: 'Remember I like cinnamon in my cocoa.' });
    assert.equal(store.listMemory(sid2).length, 1);
    assert.equal(out2.toolEvents.length, 1);
    assert.match(out2.text, /Try again in a moment/);
    assert.ok(calls.length > n);
  } finally {
    await new Promise((r) => server.close(r));
    fs.writeFileSync(cfgFile, goodConfig);
  }
});

test('db: corrupt legacy JSON is left alone and migration can be retried', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cocoa-legacy-bad-'));
  fs.writeFileSync(path.join(dir, 'memory.json'), '{ not json');
  const db = dbmod.getDb(dir);
  assert.equal(dbmod.getMeta(db, 'legacy_migrated'), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memory').get().n, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'memory.json'), 'utf8'), '{ not json');
  dbmod.closeDb(dir);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('inside out: same demo tool twice, one bell, one memory even before the final model reply', async () => {
  clearAll();
  const sid = sessions.createGuest(L).id;
  const ctx = { sid, demo: 'knit', lang: 'en' };
  const now = Date.now();
  for (const fact of ['I like cinnamon', 'I love cinnamon']) {
    await tools.runTool(ctx, 'remember', { fact });
    await tools.runTool(ctx, 'set_reminder', { text: 'Stir the cinnamon', when_iso: iso(now + 100000) });
  }
  const [bell] = store.listReminders(sid);
  assert.equal(store.listReminders(sid).length, 1);
  assert.equal(store.listMemory(sid).length, 1);
  assert.ok(Date.parse(bell.when) >= now + 20000 && Date.parse(bell.when) <= Date.now() + 20000);
  assert.equal(bell.text, 'Stir your cocoa');
  assert.equal(store.hasDemoKnit(sid).complete, true);
});

test('inside out: unpick one fact, preserve another and deliver the same reminder after reopening', async () => {
  clearAll();
  const { buildSystemPrompt } = await import('../lib/agent.mjs');
  const sid = sessions.createGuest(L).id;
  const a = store.addMemory(sid, 'I like cinnamon', 'preference', { demo: true });
  const b = store.addMemory(sid, 'I have a cat named Jelly');
  const now = Date.now();
  const bell = store.addReminder(sid, 'Stir your cocoa', iso(now + 20000), { demo: true });
  assert.match(buildSystemPrompt({ sid }), /cinnamon/);
  assert.equal(store.removeMemory(sid, a.id), 1);
  dbmod.closeDb();
  assert.doesNotMatch(buildSystemPrompt({ sid }), /cinnamon/);
  assert.match(buildSystemPrompt({ sid }), /Jelly/);
  assert.equal(store.listMemory(sid)[0].id, b.id);
  assert.equal(store.listStitches(sid).some(s => s.ref === a.id), false);
  store.fireDue(new Date(now + 19999));
  assert.equal(store.listInbox(sid).length, 0);
  store.fireDue(new Date(now + 20000));
  store.fireDue(new Date(now + 21000));
  assert.deepEqual(store.listInbox(sid).map(n => n.reminderId), [bell.id]);
});

test('inside out: a provider failure after the first tool leaves only the memory; the retry finishes only the reminder', async () => {
  clearAll();
  const demo = await import('../lib/demo.mjs');
  const sid = sessions.createGuest(L).id;
  const ctx = { sid, demo: 'knit', lang: 'en' };
  // Tool 1 succeeded, then the provider failed before the reminder tool ran.
  await tools.runTool(ctx, 'remember', { fact: 'Likes cinnamon in their hot cocoa.', category: 'preference' });
  assert.deepEqual(store.demoKnitState(sid), { memory: true, reminder: false, pulled: false, complete: false });
  const memId = store.listMemory(sid)[0].id;
  const t0 = Date.now();
  const step = demo.advanceDemoKnit(sid, 'en', { now: t0 });
  assert.equal(step.complete, true);
  assert.equal(step.completed, 'reminder');
  assert.equal(store.listMemory(sid).length, 1);
  assert.equal(store.listMemory(sid)[0].id, memId); // the saved memory is untouched
  const bells = store.listReminders(sid);
  assert.equal(bells.length, 1);
  assert.equal(bells[0].text, 'Stir your cocoa');
  assert.equal(Date.parse(bells[0].when), t0 + 20000);
  // A second press — and even a model retry calling both tools again — changes nothing.
  assert.equal(demo.advanceDemoKnit(sid, 'en', { now: t0 + 5000 }).cached, true);
  await tools.runTool(ctx, 'remember', { fact: 'Likes cinnamon in their hot cocoa.', category: 'preference' });
  await tools.runTool(ctx, 'set_reminder', { text: 'Stir your cocoa', when_iso: iso(t0 + 99000) });
  assert.equal(store.listMemory(sid).length, 1);
  assert.equal(store.listReminders(sid).length, 1);
  assert.equal(store.listReminders(sid)[0].id, bells[0].id);
  assert.equal(store.listReminders(sid)[0].when, bells[0].when);
});

test('inside out: reversed tool order and a single missing tool converge to one memory and one bell', async () => {
  clearAll();
  const demo = await import('../lib/demo.mjs');
  // The model called set_reminder first, remember second.
  const a = sessions.createGuest(L).id;
  const ctxA = { sid: a, demo: 'knit', lang: 'en' };
  const r = await tools.runTool(ctxA, 'set_reminder', { text: 'anything the model made up', when_iso: iso(Date.now() + 5000) });
  await tools.runTool(ctxA, 'remember', { fact: 'Likes cinnamon in their hot cocoa.', category: 'preference' });
  const bellA = store.listReminders(a);
  assert.equal(bellA.length, 1);
  assert.equal(bellA[0].id, r.reminder.id);
  assert.equal(bellA[0].text, 'Stir your cocoa'); // never the model's text or the food fact
  assert.ok(Math.abs(Date.parse(bellA[0].when) - (Date.now() + 20000)) < 1500);
  assert.deepEqual(store.demoKnitState(a), { memory: true, reminder: true, pulled: false, complete: true });
  assert.equal(demo.advanceDemoKnit(a, 'en').cached, true);
  assert.equal(store.listReminders(a).length, 1);
  // Only the reminder succeeded; the missing memory is the only thing finished (in Indonesian).
  const b = sessions.createGuest(L).id;
  const ctxB = { sid: b, demo: 'knit', lang: 'id' };
  await tools.runTool(ctxB, 'set_reminder', { text: 'x', when_iso: iso(Date.now() + 5000) });
  assert.deepEqual(store.demoKnitState(b), { memory: false, reminder: true, pulled: false, complete: false });
  const step = demo.advanceDemoKnit(b, 'id');
  assert.equal(step.completed, 'memory');
  assert.equal(store.listMemory(b).length, 1);
  assert.match(store.listMemory(b)[0].text, /kayu manis/i);
  assert.equal(store.listReminders(b)[0].text, 'Aduk cokelat panasmu');
  assert.deepEqual(store.demoKnitState(b), { memory: true, reminder: true, pulled: false, complete: true });
  // The other session was not touched.
  assert.equal(store.listMemory(a).length, 1);
  assert.equal(store.listReminders(a)[0].id, bellA[0].id);
});

test('inside out: a pulled demo memory is never knitted back automatically; reset clears the loose thread', async () => {
  clearAll();
  const demo = await import('../lib/demo.mjs');
  const sid = sessions.createGuest(L).id;
  const ctx = { sid, demo: 'knit', lang: 'en' };
  await tools.runTool(ctx, 'remember', { fact: 'Likes cinnamon in their hot cocoa.', category: 'preference' });
  await tools.runTool(ctx, 'set_reminder', { text: 'Stir your cocoa', when_iso: iso(Date.now() + 20000) });
  const mem = store.listMemory(sid)[0];
  const bell = store.listReminders(sid)[0];
  assert.equal(store.removeMemory(sid, mem.id), 1);
  assert.deepEqual(store.demoKnitState(sid), { memory: false, reminder: true, pulled: true, complete: false });
  const kept = demo.advanceDemoKnit(sid, 'en', { now: Date.now() + 1000 });
  assert.equal(kept.keptPulled, true);
  assert.equal(store.listMemory(sid).length, 0);
  assert.equal(store.listReminders(sid)[0].id, bell.id);
  assert.equal(store.listReminders(sid)[0].when, bell.when);
  assert.ok(store.listStitches(sid).some((s) => s.kind === 'pulled' && s.meta.memoryId === mem.id));
  // A reset wipes the tombstone so an explicit new demo can start clean.
  store.resetSession(sid);
  assert.deepEqual(store.demoKnitState(sid), { memory: false, reminder: false, pulled: false, complete: false });
  assert.equal(demo.advanceDemoKnit(sid, 'en').complete, false);
});

test('inside out: chat context version follows memory, reset and stays per session', async () => {
  clearAll();
  const { chatContextVersion } = await import('../lib/context.mjs');
  const a = sessions.createGuest(L);
  const b = sessions.createGuest(L);
  const v0 = chatContextVersion(a);
  const m1 = store.addMemory(a.id, 'first fact');
  const v1 = chatContextVersion(a);
  const m2 = store.addMemory(a.id, 'second fact');
  const v2 = chatContextVersion(a);
  assert.notEqual(v1, v0);
  assert.notEqual(v2, v1);
  assert.equal(chatContextVersion(a), v2); // stable while nothing changes
  store.removeMemory(a.id, m1.id);
  const v3 = chatContextVersion(a);
  assert.notEqual(v3, v2);
  assert.equal(store.removeMemory(a.id, m2.id), 1);
  const v4 = chatContextVersion(a);
  assert.notEqual(v4, v3);
  store.addMemory(a.id, 'third fact');
  const v5 = chatContextVersion(a);
  store.resetSession(a.id);
  const v6 = chatContextVersion(a);
  assert.notEqual(v6, v5);
  assert.equal(store.resetEpoch(a.id), '1');
  assert.notEqual(chatContextVersion(b), v6);
});
