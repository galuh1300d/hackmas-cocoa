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
  for (const t of ['memory', 'reminders', 'inbox', 'stitches', 'briefings', 'documents', 'box_files']) db.exec(`DELETE FROM ${t}`);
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

/* ------------------------------ documents ------------------------------ */

const docs = await import('../lib/docs.mjs');
const zlib = await import('node:zlib');

/** Tiny ZIP reader for tests: central directory → entry name → inflated bytes, with CRC checks. */
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, 'ZIP end-of-central-directory record present');
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(ptr), 0x02014b50, 'central directory header magic');
    const method = buf.readUInt16LE(ptr + 10);
    const crc = buf.readUInt32LE(ptr + 16);
    const csize = buf.readUInt32LE(ptr + 20);
    const usize = buf.readUInt32LE(ptr + 24);
    const nlen = buf.readUInt16LE(ptr + 28);
    const elen = buf.readUInt16LE(ptr + 30);
    const clen = buf.readUInt16LE(ptr + 32);
    const off = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nlen).toString('utf8');
    assert.equal(buf.readUInt32LE(off), 0x04034b50, `${name}: local header magic`);
    const lnlen = buf.readUInt16LE(off + 26);
    const lelen = buf.readUInt16LE(off + 28);
    const start = off + 30 + lnlen + lelen;
    const data = buf.subarray(start, start + csize);
    const raw = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    assert.equal(raw.length, usize, `${name}: uncompressed size`);
    assert.equal(zlib.crc32(raw) >>> 0, crc >>> 0, `${name}: CRC-32`);
    out[name] = raw;
    ptr += 46 + nlen + elen + clen;
  }
  return out;
}

/** Every bare ampersand in an XML string must start a valid entity. */
function assertXmlEscaped(xml, label) {
  assert.ok(!/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(xml), `${label}: bare ampersand escaped`);
}

test('docs: docx is a valid OOXML zip with title, headings, bullets and escaped text', () => {
  const built = docs.createDocx({
    title: 'Resep Cokelat Panas',
    filename: 'resep-cokelat-panas',
    content: '## Bahan\n- 2 sdm kakao\n- 250 ml susu\n\nPanaskan susu & aduk <pelan>.\n\n## Cara membuat\nSajikan hangat — enak!',
    now: new Date('2026-12-27T08:00:00Z'),
  });
  assert.equal(built.format, 'docx');
  assert.equal(built.title, 'Resep Cokelat Panas');
  assert.equal(built.filename, 'resep-cokelat-panas.docx');
  assert.equal(built.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(built.bytes.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  const files = unzip(built.bytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml', 'docProps/core.xml', 'docProps/app.xml']) {
    assert.ok(files[name], `docx contains ${name}`);
  }
  const xml = files['word/document.xml'].toString('utf8');
  assert.match(xml, /<w:pStyle w:val="Title"\/>.*Resep Cokelat Panas/);
  assert.match(xml, /<w:pStyle w:val="Heading2"\/>.*Bahan/);
  assert.match(xml, /<w:numPr>.*2 sdm kakao/);
  assert.match(xml, /Panaskan susu &amp; aduk &lt;pelan&gt;\./);
  assert.match(xml, /Sajikan hangat — enak!/);
  assertXmlEscaped(xml, 'document.xml');
  assertXmlEscaped(files['docProps/core.xml'].toString('utf8'), 'core.xml');
  assert.match(files['docProps/core.xml'].toString('utf8'), /<dc:title>Resep Cokelat Panas<\/dc:title>/);
  assert.equal(built.blocks, 6);
});

test('docs: pptx is a valid PowerPoint package with a slide per idea and escaped text', () => {
  const built = docs.createPptx({
    title: 'Rencana Bisnis Kopi Nusantara',
    filename: 'rencana-bisnis-kopi-nusantara',
    slides: [
      { title: 'Kopi Nusantara', subtitle: 'Rencana bisnis 2027', bullets: [] },
      { title: 'Masalah', bullets: ['Kedai sulit dapat biji segar', 'Petani <b>jual murah</b> & cepat', 'Pelanggan tidak tahu asal biji'] },
      { title: 'Solusi', bullets: ['Langganan mingguan', 'Sumber dari 12 petani Gayo'] },
    ],
    now: new Date('2026-12-27T08:00:00Z'),
  });
  assert.equal(built.format, 'pptx');
  assert.equal(built.title, 'Rencana Bisnis Kopi Nusantara');
  assert.equal(built.filename, 'rencana-bisnis-kopi-nusantara.pptx');
  assert.equal(built.mime, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(built.slides, 3);
  assert.equal(built.bullets, 5);
  assert.equal(built.bytes.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  const files = unzip(built.bytes);
  for (const name of [
    '[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels',
    'ppt/slideMasters/slideMaster1.xml', 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    'ppt/slideLayouts/slideLayout1.xml', 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    'ppt/theme/theme1.xml', 'ppt/presProps.xml', 'ppt/viewProps.xml',
    'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide3.xml',
    'ppt/slides/_rels/slide1.xml.rels', 'docProps/core.xml', 'docProps/app.xml',
  ]) {
    assert.ok(files[name], `pptx contains ${name}`);
  }
  assert.ok(!files['ppt/slides/slide4.xml'], 'no extra slide part');
  // Every part is well-formed XML.
  for (const [name, buf] of Object.entries(files)) if (name.endsWith('.xml') || name.endsWith('.rels')) assertXmlEscaped(buf.toString('utf8'), name);
  const pres = files['ppt/presentation.xml'].toString('utf8');
  assert.match(pres, /<p:sldSz cx="12192000" cy="6858000"\/>/);
  assert.equal((pres.match(/<p:sldId /g) || []).length, 3);
  const rels = files['ppt/_rels/presentation.xml.rels'].toString('utf8');
  assert.match(rels, /Id="rId2" Type="[^"]+\/slide" Target="slides\/slide1.xml"/);
  assert.match(rels, /Id="rId4" Type="[^"]+\/slide" Target="slides\/slide3.xml"/);
  assert.match(files['[Content_Types].xml'].toString('utf8'), /presentationml\.presentation\.main\+xml/);
  const s1 = files['ppt/slides/slide1.xml'].toString('utf8');
  assert.match(s1, /Kopi Nusantara/);
  assert.match(s1, /Rencana bisnis 2027/);
  assert.ok(!/<a:buChar /.test(s1), 'cover slide has no bullets');
  const s2 = files['ppt/slides/slide2.xml'].toString('utf8');
  assert.match(s2, /<a:buChar char="•"\/>/);
  assert.match(s2, /Petani &lt;b&gt;jual murah&lt;\/b&gt; &amp; cepat/);
  assert.ok(!/Petani <b>/.test(s2));
  assert.match(files['ppt/slides/slide3.xml'].toString('utf8'), /3 \/ 3/);
  assert.match(files['docProps/core.xml'].toString('utf8'), /<dc:title>Rencana Bisnis Kopi Nusantara<\/dc:title>/);
});

test('docs: pptx accepts Markdown-ish content and rejects empty or oversized decks', async () => {
  const code = (fn, expected) => assert.throws(fn, (e) => e.code === expected);
  const fromContent = docs.buildDocument('pptx', {
    title: 'Deck',
    content: '# Pembuka\n- Satu\n- Dua\n\n## Penutup\n- Selesai',
  });
  assert.equal(fromContent.slides, 2);
  assert.equal(fromContent.bullets, 3);
  const ex = await import('../lib/extract.mjs');
  const text = ex.extractDocument('pptx', fromContent.bytes).text;
  assert.match(text, /## Pembuka\n- Satu\n- Dua/);
  assert.match(text, /## Penutup\n- Selesai/);
  code(() => docs.buildDocument('pptx', { title: 'Kosong' }), 'slides_required');
  code(() => docs.buildDocument('pptx', { title: 'Kosong', slides: [] }), 'slides_required');
  code(() => docs.buildDocument('pptx', { title: 'Aneh', slides: ['bukan objek', 5] }), 'slide_invalid');
  code(() => docs.buildDocument('pptx', { title: 'Kosong', slides: [{ title: '   ', bullets: [] }] }), 'slide_invalid');
  code(() => docs.buildDocument('pptx', { title: 'Banyak', slides: Array.from({ length: docs.LIMITS.maxSlides + 1 }, (_, i) => ({ title: `Slide ${i + 1}`, bullets: ['x'] })) }), 'slides_too_many');
  code(() => docs.buildDocument('pptx', { title: 'Bullet', slides: [{ title: 'S', bullets: Array.from({ length: docs.LIMITS.maxBulletsPerSlide + 1 }, (_, i) => `poin ${i}`) }] }), 'bullets_too_many');
  code(() => docs.buildDocument('pptx', { title: 'Panjang', slides: Array.from({ length: 10 }, (_, i) => ({ title: `S${i + 1}`, bullets: Array.from({ length: 8 }, () => 'x'.repeat(250)) })) }), 'content_too_long');
  assert.equal(docs.sanitizeFilename('../../etc/passwd.pptx', 'pptx', 'Judul'), 'passwd.pptx');
  assert.equal(docs.sanitizeFilename('Deck 2027', 'pptx', 'Judul'), 'Deck-2027.pptx');
  assert.equal(docs.sanitizeFilename(null, 'pptx', '', new Date('2026-12-27T00:00:00Z')), 'cocoa-document-20261227.pptx');
});

test('docs: xlsx writes inline strings and numbers — text starting with = is never a formula', () => {
  const built = docs.createXlsx({
    title: 'Belanja Mingguan',
    sheet_name: 'Belanja [Mei]',
    columns: ['Barang', 'Jumlah', 'Harga'],
    rows: [
      ['Susu', 2, 18000],
      ['=HYPERLINK("http://evil.example","klik")', 1, 25000],
      ['Aman & <bersih>', true, null],
    ],
    filename: 'belanja-mingguan',
  });
  assert.equal(built.format, 'xlsx');
  assert.equal(built.filename, 'belanja-mingguan.xlsx');
  assert.equal(built.rows, 4); // header + 3 data rows
  assert.equal(built.columns, 3);
  assert.equal(built.sheetName, 'Belanja Mei');
  const files = unzip(built.bytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml', 'docProps/core.xml', 'docProps/app.xml']) {
    assert.ok(files[name], `xlsx contains ${name}`);
  }
  const sheet = files['xl/worksheets/sheet1.xml'].toString('utf8');
  assert.match(sheet, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Barang<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="B2"><v>2<\/v><\/c>/);
  assert.match(sheet, /<c r="A3" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;http:\/\/evil\.example&quot;,&quot;klik&quot;\)<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="A4" t="inlineStr"><is><t xml:space="preserve">Aman &amp; &lt;bersih&gt;<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="B4" t="b"><v>1<\/v><\/c>/);
  assert.ok(!/<f>|<f /.test(sheet), 'no spreadsheet formula elements are written');
  assertXmlEscaped(sheet, 'sheet1.xml');
  assert.match(files['xl/workbook.xml'].toString('utf8'), /<sheet name="Belanja Mei" sheetId="1" r:id="rId1"\/>/);
});

test('docs: pdf is a valid multi-page file whose xref table, pages and text check out', () => {
  const paragraphs = [];
  for (let i = 0; i < 70; i++) paragraphs.push(`Paragraf ${i + 1}: cokelat panas hangat untuk teman (${i + 1}) & keluarga.`);
  const built = docs.createPdf({
    title: 'Resep Cokelat Panas',
    filename: 'resep-cokelat-panas',
    content: paragraphs.join('\n\n'),
    now: new Date('2026-12-27T08:00:00Z'),
  });
  assert.equal(built.format, 'pdf');
  assert.equal(built.filename, 'resep-cokelat-panas.pdf');
  assert.equal(built.mime, 'application/pdf');
  assert.ok(built.pages >= 2, `expected multiple pages, got ${built.pages}`);
  const buf = built.bytes;
  const text = buf.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'), 'PDF header');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'PDF EOF marker');
  // startxref points at the xref table, whose offsets point at each object.
  const sx = /startxref\n(\d+)\n%%EOF\s*$/.exec(text);
  assert.ok(sx, 'startxref present');
  const xrefStart = Number(sx[1]);
  assert.equal(text.slice(xrefStart, xrefStart + 5), 'xref\n');
  const xm = /^xref\n0 (\d+)\n([\s\S]*?)trailer\n/.exec(text.slice(xrefStart));
  assert.ok(xm, 'xref table + trailer parse');
  const total = Number(xm[1]);
  const entries = xm[2].split('\n').slice(0, -1);
  assert.equal(entries.length, total, 'xref entry count');
  assert.equal(entries[0], '0000000000 65535 f ');
  for (let i = 1; i < total; i++) {
    const off = Number(entries[i].slice(0, 10));
    assert.equal(text.slice(off, off + `${i} 0 obj`.length), `${i} 0 obj`, `object ${i} offset`);
  }
  assert.match(text.slice(xrefStart), /trailer\n<< \/Size \d+ \/Root 1 0 R \/Info 5 0 R >>/);
  assert.equal((text.match(/\/Type \/Page(?!s)/g) || []).length, built.pages, 'page objects == pages reported');
  assert.match(text, new RegExp(`/Count ${built.pages} >>`));
  // Inflate every content stream: the title and body text must really be there,
  // and PDF string metacharacters must be escaped.
  const streamTexts = [];
  let idx = 0;
  for (;;) {
    const marker = buf.indexOf('stream\n', idx, 'latin1');
    if (marker === -1) break;
    const end = buf.indexOf('\nendstream', marker, 'latin1');
    assert.ok(end > marker, 'stream has endstream');
    const head = buf.subarray(Math.max(0, marker - 80), marker).toString('latin1');
    if (/FlateDecode/.test(head)) streamTexts.push(zlib.inflateSync(buf.subarray(marker + 7, end)).toString('latin1'));
    idx = end + 10;
  }
  assert.equal(streamTexts.length, built.pages, 'one Flate content stream per page');
  const all = streamTexts.join('\n');
  assert.match(all, /Resep Cokelat Panas/);
  assert.match(all, /Paragraf 1: cokelat panas hangat untuk teman \\\(1\\\) & keluarga\./);
  assert.match(all, /1 \/ /);
  assert.match(all, new RegExp(`${built.pages} / ${built.pages}`));
});

test('docs: filenames are safe ASCII basenames and always get the true extension', () => {
  assert.equal(docs.sanitizeFilename('../../etc/passwd.docx', 'pdf', 'Judul'), 'passwd.pdf');
  assert.equal(docs.sanitizeFilename('Laporan Keuangan 2026', 'xlsx', 'Judul'), 'Laporan-Keuangan-2026.xlsx');
  assert.equal(docs.sanitizeFilename('surat-lamaran.pdf', 'docx', 'Surat'), 'surat-lamaran.docx');
  assert.equal(docs.sanitizeFilename('ñ café — résumé', 'pdf', 'Judul'), 'n-cafe-resume.pdf');
  assert.equal(docs.sanitizeFilename('', 'pdf', 'Resep Cokelat Hangat'), 'Resep-Cokelat-Hangat.pdf');
  assert.equal(docs.sanitizeFilename(null, 'docx', '', new Date('2026-12-27T00:00:00Z')), 'cocoa-document-20261227.docx');
  for (const name of [
    docs.sanitizeFilename('.../../x y z', 'pdf', ''),
    docs.sanitizeFilename('a'.repeat(200), 'xlsx', ''),
  ]) {
    assert.match(name, /^[A-Za-z0-9][A-Za-z0-9.-]*\.(docx|xlsx|pdf)$/);
    assert.ok(name.length <= 75, 'filename bounded');
    assert.ok(!name.includes('/') && !name.includes('\\') && !name.includes('..'));
  }
  assert.throws(() => docs.sanitizeFilename('x', 'exe', ''), (e) => e.code === 'bad_format');
});

test('docs: bad input is rejected with clear codes instead of corrupt files', () => {
  const code = (fn, expected) => assert.throws(fn, (e) => e.code === expected);
  code(() => docs.buildDocument('docx', { title: 'Kosong', content: '   ' }), 'content_required');
  code(() => docs.buildDocument('pdf', { title: 'Kosong', content: '' }), 'content_required');
  code(() => docs.buildDocument('exe', { title: 'x' }), 'bad_format');
  code(() => docs.buildDocument('docx', { title: 'Panjang', content: 'a'.repeat(docs.LIMITS.maxTextChars + 1) }), 'content_too_long');
  code(() => docs.buildDocument('xlsx', { title: 'Kosong', rows: [] }), 'rows_required');
  code(() => docs.buildDocument('xlsx', { title: 'Baris', rows: ['bukan array'] }), 'row_invalid');
  code(() => docs.buildDocument('xlsx', { title: 'Banyak', rows: Array.from({ length: docs.LIMITS.maxXlsxRows + 1 }, () => ['x']) }), 'rows_too_many');
  code(() => docs.buildDocument('xlsx', { title: 'Lebar', rows: [Array.from({ length: docs.LIMITS.maxXlsxCols + 1 }, () => 'x')] }), 'cols_too_many');
  code(() => docs.buildDocument('pdf', { title: 'Panjang', content: 'a\n\n'.repeat(2600) }), 'doc_too_long');
  // Long cell text is clipped, not fatal; booleans/numbers stay typed.
  const x = docs.buildDocument('xlsx', { title: 'Campur', rows: [['a'.repeat(1000), 3.5, false, null]] });
  assert.equal(x.rows, 1);
  assert.equal(x.columns, 4);
});

test('store: documents are per-session, metadata-only in listings, newest first, capped and wiped on reset', () => {
  clearAll();
  const a = sessions.createGuest(L).id;
  const b = sessions.createGuest(L).id;
  const first = store.addDocument(a, { kind: 'docx', title: 'Surat Lamaran', name: 'surat-lamaran.docx', mime: docs.DOC_FORMATS.docx.mime, bytes: Buffer.from('PK\x03\x04first') });
  const second = store.addDocument(a, { kind: 'pdf', title: 'Catatan', name: 'catatan.pdf', mime: docs.DOC_FORMATS.pdf.mime, bytes: Buffer.from('%PDF-1.4 second') });
  const listed = store.listDocuments(a);
  assert.deepEqual(listed.map((d) => d.id), [second.id, first.id], 'newest first');
  assert.equal(Object.hasOwn(listed[0], 'bytes'), false, 'listing never carries bytes');
  assert.equal(listed[0].size, Buffer.from('%PDF-1.4 second').length);
  assert.equal(store.listDocuments(b).length, 0, 'other session sees nothing');
  const full = store.getDocument(a, second.id);
  assert.equal(full.bytes.toString('utf8'), '%PDF-1.4 second');
  assert.equal(store.getDocument(b, second.id), null, 'bytes are owner-only');
  assert.equal(store.removeDocument(b, second.id), 0);
  assert.throws(() => store.addDocument(a, { kind: 'exe', title: 'x', name: 'x.exe', mime: 'x', bytes: Buffer.from('x') }), (e) => e.code === 'bad_format');
  assert.throws(() => store.addDocument(a, { kind: 'pdf', title: 'x', name: 'x.pdf', mime: 'application/pdf', bytes: Buffer.alloc(0) }), (e) => e.code === 'document_invalid');
  assert.throws(() => store.addDocument(a, { kind: 'pdf', title: 'x', name: 'x.pdf', mime: 'application/pdf', bytes: Buffer.alloc(store.MAX_DOCUMENT_BYTES + 1) }), (e) => e.code === 'document_too_large');
  // Newest MAX_DOCUMENTS kept; the oldest falls off.
  for (let i = 0; i < store.MAX_DOCUMENTS + 2; i++) {
    store.addDocument(a, { kind: 'pdf', title: `Doc ${i}`, name: `doc-${i}.pdf`, mime: 'application/pdf', bytes: Buffer.from(`%PDF ${i}`) });
  }
  const capped = store.listDocuments(a);
  assert.equal(capped.length, store.MAX_DOCUMENTS);
  assert.equal(capped.some((d) => d.id === first.id || d.id === second.id), false, 'oldest documents were trimmed');
  assert.equal(store.removeDocument(a, capped[0].id), 1);
  assert.equal(store.getDocument(a, capped[0].id), null);
  store.resetSession(a);
  assert.equal(store.listDocuments(a).length, 0, 'reset removes documents');
  assert.equal(store.getDocument(a, capped[1].id), null);
  assert.equal(store.listDocuments(b).length, 0);
});

test('tools: make_document builds a real file, stores it for that session only, and reports the download URL', async () => {
  clearAll();
  const { resetProviderStatus } = await import('../lib/status.mjs');
  resetProviderStatus();
  const sid = sessions.createGuest(L).id;
  const other = sessions.createGuest(L).id;
  const ctx = { sid, lang: 'en', limiter: createLimiter(L) };
  const word = await tools.runTool(ctx, 'make_document', {
    kind: 'Word',
    title: 'Surat Lamaran Kerja',
    filename: 'surat-lamaran.pdf',
    content: '## Halo\nSaya ingin melamar sebagai barista.\n\n- Ramah\n- Tepat waktu',
  });
  assert.equal(word.ok, true, JSON.stringify(word));
  assert.equal(word.document.kind, 'docx');
  assert.equal(word.document.name, 'surat-lamaran.docx', 'extension always matches the real format');
  assert.equal(word.document.mime, docs.DOC_FORMATS.docx.mime);
  assert.equal(word.document.downloadUrl, `/api/documents/${word.document.id}`);
  assert.match(word.summary, /Word/);
  assert.equal(word.document.bytes, undefined, 'tool result carries metadata, not file bytes');
  const saved = store.getDocument(sid, word.document.id);
  assert.ok(saved && saved.bytes.length === word.document.size);
  assert.equal(saved.bytes.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  assert.equal(store.getDocument(other, word.document.id), null, 'not visible to another session');
  assert.equal(store.listDocuments(sid).length, 1);

  // Excel with rows given as objects keyed by the column labels.
  const sheet = await tools.runTool(ctx, 'make_document', {
    kind: 'excel',
    title: 'Nota Penjualan',
    columns: ['Barang', 'Qty', 'Harga'],
    rows: [
      { Barang: 'Kopi arabika', Qty: 3, Harga: 555000 },
      { Barang: 'Cookies', Qty: 2, Harga: 120000 },
    ],
  });
  assert.equal(sheet.ok, true, JSON.stringify(sheet));
  assert.equal(sheet.document.kind, 'xlsx');
  assert.match(sheet.document.name, /^Nota-Penjualan\.xlsx$/);
  assert.match(sheet.summary, /3 rows × 3 columns/);
  const sheetXml = unzip(store.getDocument(sid, sheet.document.id).bytes)['xl/worksheets/sheet1.xml'].toString('utf8');
  assert.match(sheetXml, /Kopi arabika/);
  assert.match(sheetXml, /<c r="C2"><v>555000<\/v><\/c>/);

  // PDF with long content spans pages.
  const pdf = await tools.runTool(ctx, 'make_document', {
    kind: 'pdf',
    title: 'Laporan Singkat',
    content: Array.from({ length: 60 }, (_, i) => `Baris laporan nomor ${i + 1} tentang cokelat hangat.`).join('\n\n'),
  });
  assert.equal(pdf.ok, true, JSON.stringify(pdf));
  assert.equal(pdf.document.kind, 'pdf');
  assert.ok(pdf.document.size > 1000);
  const pdfBytes = store.getDocument(sid, pdf.document.id).bytes;
  assert.ok(pdfBytes.subarray(0, 5).toString('latin1') === '%PDF-');
  assert.match(pdf.summary, /page/);

  // PowerPoint deck, requested under the alias "powerpoint".
  const deck = await tools.runTool(ctx, 'make_document', {
    kind: 'powerpoint',
    title: 'Pitch Deck Kopi Nusantara',
    filename: 'pitch-deck-kopi',
    slides: [
      { title: 'Kopi Nusantara', subtitle: 'Pitch deck 2027', bullets: [] },
      { title: 'Masalah', bullets: ['Biji tidak segar', 'Petani dibayar murah'] },
      { title: 'Solusi', bullets: ['Langganan mingguan', 'Sumber langsung dari petani'] },
    ],
  });
  assert.equal(deck.ok, true, JSON.stringify(deck));
  assert.equal(deck.document.kind, 'pptx');
  assert.equal(deck.document.name, 'pitch-deck-kopi.pptx');
  assert.equal(deck.document.mime, docs.DOC_FORMATS.pptx.mime);
  assert.match(deck.summary, /PowerPoint/);
  assert.match(deck.summary, /3 slides, 4 bullets/);
  const deckBytes = store.getDocument(sid, deck.document.id).bytes;
  assert.equal(deckBytes.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  const deckFiles = unzip(deckBytes);
  assert.match(deckFiles['ppt/slides/slide2.xml'].toString('utf8'), /Biji tidak segar/);
  assert.equal((deckFiles['ppt/presentation.xml'].toString('utf8').match(/<p:sldId /g) || []).length, 3);

  // Failures are reported as tool errors, not exceptions, and store nothing.
  const before = store.listDocuments(sid).length;
  const empty = await tools.runTool(ctx, 'make_document', { kind: 'docx', title: 'Kosong', content: '' });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, 'content_required');
  const badKind = await tools.runTool(ctx, 'make_document', { kind: 'exe', title: 'x' });
  assert.equal(badKind.ok, false);
  assert.equal(badKind.code, 'bad_format');
  const noRows = await tools.runTool(ctx, 'make_document', { kind: 'xlsx', title: 'Kosong' });
  assert.equal(noRows.ok, false);
  assert.equal(noRows.code, 'rows_required');
  const noSlides = await tools.runTool(ctx, 'make_document', { kind: 'pptx', title: 'Kosong' });
  assert.equal(noSlides.ok, false);
  assert.equal(noSlides.code, 'slides_required');
  assert.match(noSlides.error, /slides/);
  const tooManyBullets = await tools.runTool(ctx, 'make_document', { kind: 'pptx', title: 'Ramai', slides: [{ title: 'S', bullets: Array.from({ length: 11 }, (_, i) => `poin ${i}`) }] });
  assert.equal(tooManyBullets.ok, false);
  assert.equal(tooManyBullets.code, 'bullets_too_many');
  // No documents were created by the failed attempts.
  assert.equal(store.listDocuments(sid).length, before);
});

test('tools: make_document respects the per-session daily document quota', async () => {
  clearAll();
  const sid = sessions.createGuest(L).id;
  const limiter = createLimiter(mergeLimits(DEFAULT_LIMITS, { tools: { docSessionDayMax: 1 } }));
  const ctx = { sid, lang: 'id', limiter };
  const first = await tools.runTool(ctx, 'make_document', { kind: 'pdf', title: 'Satu', content: 'Isi pertama.' });
  assert.equal(first.ok, true, JSON.stringify(first));
  const second = await tools.runTool(ctx, 'make_document', { kind: 'pdf', title: 'Dua', content: 'Isi kedua.' });
  assert.equal(second.ok, false);
  assert.equal(second.code, 'quota');
  assert.match(second.error, /dokumen/i);
  assert.equal(store.listDocuments(sid).length, 1);
  // Search/read quotas are unaffected by doc quota and vice versa.
  const read = await tools.runTool(ctx, 'read_page', { url: 'not a url' });
  assert.notEqual(read.code, 'quota');
});

test('llm: providers are tried in config order — a Coarena error fails over to Groq; all down → provider_down', async () => {
  const http = await import('node:http');
  const { chatCompletion } = await import('../lib/llm.mjs');
  const status = await import('../lib/status.mjs');
  const seen = [];
  let mode = 'coarena-down';
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    seen.push({ url: req.url, model: body.model, hasTools: Array.isArray(body.tools) && body.tools.length > 0, toolChoice: body.tool_choice });
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/coarena/') || mode === 'all-down') {
      res.statusCode = 429;
      return res.end(JSON.stringify({ error: { message: 'Rate limit reached for requests per minute' } }));
    }
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'from groq' }, finish_reason: 'stop' }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const configFile = path.join(TMP, 'config.json');
  const original = fs.readFileSync(configFile, 'utf8');
  try {
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        connectors: {
          coarena: { id: 'conn_coarena', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/coarena` },
          llm: { id: 'conn_groq', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/groq` },
        },
        llm: [
          { name: 'Coarena deepseek', connector: 'coarena', model: 'deepseek-v4-1-flash-1017' },
          { name: 'Groq gpt', connector: 'llm', model: 'openai/gpt-oss-120b', reasoning: 'low' },
        ],
      })
    );
    status.resetProviderStatus();
    const out = await chatCompletion({ messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'x', parameters: {} } }] });
    assert.equal(out.provider, 'Groq gpt');
    assert.equal(out.message.content, 'from groq');
    assert.deepEqual(seen.map((s) => s.url), ['/coarena/chat/completions', '/groq/chat/completions']);
    assert.deepEqual(seen.map((s) => s.model), ['deepseek-v4-1-flash-1017', 'openai/gpt-oss-120b']);
    assert.equal(seen[0].hasTools, true);
    assert.equal(seen[0].toolChoice, 'auto');
    const prov = Object.fromEntries(status.providerStatus().map((p) => [p.name, p]));
    assert.equal(prov['Coarena deepseek'].attempts, 1);
    assert.equal(prov['Coarena deepseek'].failures, 1);
    assert.match(prov['Coarena deepseek'].lastError, /HTTP 429/);
    assert.equal(prov['Groq gpt'].attempts, 1);
    assert.equal(prov['Groq gpt'].successes, 1);
    assert.equal(status.providerSummary().state, 'last_call_ok');

    // Everything down: the error names both providers and is a 502 provider_down.
    mode = 'all-down';
    seen.length = 0;
    await assert.rejects(
      () => chatCompletion({ messages: [{ role: 'user', content: 'hi again' }] }),
      (err) => err.code === 'provider_down' && err.status === 502 && /Coarena deepseek/.test(err.message) && /Groq gpt/.test(err.message) && /HTTP 429/.test(err.message)
    );
    assert.deepEqual(seen.map((s) => s.url), ['/coarena/chat/completions', '/groq/chat/completions']);
    const after = Object.fromEntries(status.providerStatus().map((p) => [p.name, p]));
    assert.equal(after['Coarena deepseek'].attempts, 2);
    assert.equal(after['Groq gpt'].failures, 1);
    assert.equal(status.providerSummary().state, 'last_call_failed');
  } finally {
    fs.writeFileSync(configFile, original);
    status.resetProviderStatus();
    await new Promise((r) => server.close(r));
  }
});

test('llm: Nebius direct provider calls Token Factory with the env key (tools kept) and fails over on error', async () => {
  const http = await import('node:http');
  const { chatCompletion } = await import('../lib/llm.mjs');
  const { NEBIUS_API_BASE } = await import('../lib/config.mjs');
  const status = await import('../lib/status.mjs');
  assert.equal(NEBIUS_API_BASE, 'https://api.tokenfactory.nebius.com/v1');
  const seen = [];
  let nebiusMode = 'ok';
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    seen.push({
      url: req.url,
      auth: req.headers.authorization || null,
      model: body.model,
      hasTools: Array.isArray(body.tools) && body.tools.length > 0,
      toolChoice: body.tool_choice,
      maxTokens: body.max_tokens,
    });
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/nebius/')) {
      if (nebiusMode === 'down') {
        res.statusCode = 429;
        return res.end(JSON.stringify({ error: { message: 'quota exceeded' } }));
      }
      return res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'from nebius',
                tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'remember', arguments: '{"fact":"x"}' } }],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
        })
      );
    }
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'from fallback' }, finish_reason: 'stop' }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const configFile = path.join(TMP, 'config.json');
  const original = fs.readFileSync(configFile, 'utf8');
  const prevKey = process.env.NEBIUS_API_KEY;
  process.env.NEBIUS_API_KEY = 'test-nebius-key';
  try {
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        connectors: { llm: { id: 'conn_groq', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/groq` } },
        llm: [
          { name: 'Nebius Token Factory', provider: 'nebius', model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017', baseUrl: `http://127.0.0.1:${port}/nebius/v1` },
          { name: 'Groq gpt', connector: 'llm', model: 'openai/gpt-oss-120b' },
        ],
      })
    );
    status.resetProviderStatus();
    const tools = [{ type: 'function', function: { name: 'remember', parameters: {} } }];
    const out = await chatCompletion({ messages: [{ role: 'user', content: 'hi' }], tools });
    assert.equal(out.provider, 'Nebius Token Factory');
    assert.equal(out.message.content, 'from nebius');
    assert.equal(out.message.tool_calls[0].function.name, 'remember');
    assert.equal(out.usage.total_tokens, 7);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/nebius/v1/chat/completions');
    assert.equal(seen[0].auth, 'Bearer test-nebius-key');
    assert.equal(seen[0].model, 'deepseek-ai/DeepSeek-V4.1-Flash-1017');
    assert.equal(seen[0].hasTools, true);
    assert.equal(seen[0].toolChoice, 'auto');
    assert.equal(seen[0].maxTokens, 2048);

    // A Token Factory error fails over to the next provider in the same list.
    nebiusMode = 'down';
    seen.length = 0;
    const out2 = await chatCompletion({ messages: [{ role: 'user', content: 'hi again' }] });
    assert.equal(out2.provider, 'Groq gpt');
    assert.equal(out2.message.content, 'from fallback');
    assert.deepEqual(seen.map((s) => s.url), ['/nebius/v1/chat/completions', '/groq/chat/completions']);
    const prov = Object.fromEntries(status.providerStatus().map((p) => [p.name, p]));
    assert.equal(prov['Nebius Token Factory'].attempts, 2);
    assert.equal(prov['Nebius Token Factory'].failures, 1);
    assert.match(prov['Nebius Token Factory'].lastError, /HTTP 429/);
    assert.equal(prov['Groq gpt'].successes, 1);
  } finally {
    if (prevKey === undefined) delete process.env.NEBIUS_API_KEY;
    else process.env.NEBIUS_API_KEY = prevKey;
    fs.writeFileSync(configFile, original);
    status.resetProviderStatus();
    await new Promise((r) => server.close(r));
  }
});

test('llm: a Nebius provider without its env key is skipped (no network) and fails over', async () => {
  const http = await import('node:http');
  const { chatCompletion } = await import('../lib/llm.mjs');
  const status = await import('../lib/status.mjs');
  const seen = [];
  const server = http.createServer(async (req, res) => {
    for await (const _ of req) void _;
    seen.push(req.url);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'fallback answered' }, finish_reason: 'stop' }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const configFile = path.join(TMP, 'config.json');
  const original = fs.readFileSync(configFile, 'utf8');
  const prevKey = process.env.NEBIUS_API_KEY;
  delete process.env.NEBIUS_API_KEY;
  try {
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        connectors: { llm: { id: 'conn_fallback', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/fallback` } },
        llm: [
          { name: 'Nebius Token Factory', provider: 'nebius', model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017', baseUrl: `http://127.0.0.1:${port}/nebius/v1` },
          { name: 'Fallback', connector: 'llm', model: 'fallback-model' },
        ],
      })
    );
    status.resetProviderStatus();
    const out = await chatCompletion({ messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(out.provider, 'Fallback');
    assert.deepEqual(seen, ['/fallback/chat/completions'], 'the Nebius endpoint was never called without a key');
    const nebius = status.providerStatus().find((p) => p.name === 'Nebius Token Factory');
    assert.equal(nebius.failures, 1);
    assert.match(nebius.lastError, /NEBIUS_API_KEY belum diatur/);
  } finally {
    if (prevKey !== undefined) process.env.NEBIUS_API_KEY = prevKey;
    fs.writeFileSync(configFile, original);
    status.resetProviderStatus();
    await new Promise((r) => server.close(r));
  }
});

/* ------------------------------ uploads: extract ------------------------------ */

test('extract: classifyUpload sniffs extensions, magic bytes and names; rejects unknown and disguised types', async () => {
  const ex = await import('../lib/extract.mjs');
  const ok = (name, buf) => ex.classifyUpload(name, buf);
  assert.equal(ok('catatan.docx', Buffer.from('PK\x03\x04xxxx')).kind, 'docx');
  assert.equal(ok('anggaran.XLSX', Buffer.from('PK\x03\x04xxxx')).kind, 'xlsx');
  assert.equal(ok('presentasi.pptx', Buffer.from('PK\x03\x04xxxx')).kind, 'pptx');
  assert.equal(ok('presentasi.pptx', Buffer.from('PK\x03\x04xxxx')).mime, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(ok('laporan.pdf', Buffer.from('%PDF-1.4 x')).kind, 'pdf');
  assert.equal(ok('laporan.pdf', Buffer.from('%PDF-1.4 x')).mime, 'application/pdf');
  assert.equal(ok('resep.txt', Buffer.from('cokelat hangat')).kind, 'txt');
  assert.equal(ok('README.md', Buffer.from('# Catatan')).kind, 'md');
  assert.equal(ok('belanja.csv', Buffer.from('a,b\n1,2')).kind, 'csv');
  assert.equal(ok('data.json', Buffer.from('{"a":1}')).kind, 'json');
  // No extension: sniff the content instead of refusing.
  assert.equal(ok('tanpa-nama', Buffer.from('%PDF-1.4')).kind, 'pdf');
  assert.equal(ok('tanpa-nama', Buffer.from('halo dunia')).kind, 'txt');
  // External names are reduced to a safe basename.
  const dirty = ok('..\\..\\etc/passwd.txt', Buffer.from('hi'));
  assert.equal(/[\\/]/.test(dirty.name), false);
  assert.ok(dirty.name.endsWith('passwd.txt'));

  const bad = (name, buf, code) => assert.throws(() => ex.classifyUpload(name, buf), (e) => e.code === code, `${name} should be ${code}`);
  bad('lama.doc', Buffer.from('PK\x03\x04'), 'upload_bad_type'); // legacy Office is refused with a clear message
  bad('lama.ppt', Buffer.from('PK\x03\x04'), 'upload_bad_type');
  bad('palsu.pptx', Buffer.from('%PDF-1.4'), 'upload_bad_type');
  bad('virus.exe', Buffer.from('MZ....'), 'upload_bad_type');
  bad('palsu.pdf', Buffer.from('bukan pdf sama sekali'), 'upload_bad_type'); // extension lies about content
  bad('palsu.docx', Buffer.from('%PDF-1.4'), 'upload_bad_type');
  bad('pdf-dalam-txt.txt', Buffer.from('%PDF-1.4'), 'upload_bad_type');
  bad('arsip.txt', Buffer.from('PK\x03\x04data'), 'upload_bad_type');
  bad('biner.txt', Buffer.from([0x41, 0x00, 0x42]), 'upload_bad_type');
  bad('kosong.txt', Buffer.alloc(0), 'upload_empty');
  bad('', Buffer.from('x'), 'upload_name');
  bad('   ', Buffer.from('x'), 'upload_name');
  bad('besar.txt', Buffer.alloc(ex.MAX_UPLOAD_BYTES + 1, 0x61), 'upload_too_large');
});

test('extract: docx turns runs, headings, bullets, line breaks and tables into readable text', async () => {
  const ex = await import('../lib/extract.mjs');
  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Ringkasan Rapat</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t xml:space="preserve">Harga kopi &amp; susu naik </w:t></w:r><w:r><w:t>10%. Ada &#8220;kutipan&#8221;.</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Kopi arabika</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Baris satu</w:t><w:br/><w:t>Baris dua</w:t><w:tab/><w:t>kolom</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Barang</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Qty</w:t></w:r></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:r><w:t>Kopi</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '<w:p/><w:p><w:r><w:t></w:t></w:r></w:p>' +
    '</w:body></w:document>';
  const zip = docs.zip([{ name: 'word/document.xml', data: docXml }]);
  const out = ex.extractDocument('docx', zip);
  assert.equal(out.truncated, false);
  assert.equal(out.chars, out.text.length);
  assert.match(out.text, /^# Ringkasan Rapat$/m, 'Heading1 style becomes a markdown heading');
  assert.match(out.text, /Harga kopi & susu naik 10%\. Ada \u201ckutipan\u201d\./, 'runs join on one line and entities decode');
  assert.match(out.text, /^- Kopi arabika$/m, 'numbered/bulleted paragraph gets a dash');
  assert.match(out.text, /Baris satu\nBaris dua\tkolom/, 'w:br and w:tab are kept');
  assert.match(out.text, /^Barang \| Qty$/m, 'table rows are joined with pipes');
  assert.match(out.text, /^Kopi \| 3$/m);

  // Round-trip: what Cocoa makes, Cocoa can read back.
  const made = docs.createDocx({ title: 'Surat Lamaran', content: '## Halo\nSaya ingin melamar sebagai barista.\n\n- Ramah\n- Tepat waktu' });
  const back = ex.extractDocument('docx', made.bytes);
  assert.match(back.text, /Surat Lamaran/);
  assert.match(back.text, /## Halo/);
  assert.match(back.text, /- Ramah/);
  assert.match(back.text, /Saya ingin melamar sebagai barista\./);

  assert.throws(() => ex.extractDocument('docx', docs.zip([{ name: 'hello.txt', data: 'hi' }])), (e) => e.code === 'upload_bad_type', 'a zip that is not a Word file');
  assert.throws(() => ex.extractDocument('docx', Buffer.from('PK\x03\x04 rusak')), (e) => e.code === 'upload_invalid', 'truncated zip');
  assert.throws(() => ex.extractDocument('docx', docs.zip([{ name: 'word/document.xml', data: '<w:document><w:body><w:p/></w:body></w:document>' }])), (e) => e.code === 'upload_no_text', 'no text');
});

test('extract: pptx reads every slide in order — titles, bullets, plain text — and skips decorative footers', async () => {
  const ex = await import('../lib/extract.mjs');
  const made = docs.createPptx({
    title: 'Deck Uji',
    slides: [
      { title: 'Pembuka', subtitle: 'Subjudul hangat', bullets: [] },
      { title: 'Isi', bullets: ['Poin pertama', 'Poin kedua & <aman>'] },
      { title: 'Penutup', bullets: ['Terima kasih'] },
    ],
  });
  const out = ex.extractDocument('pptx', made.bytes);
  assert.equal(out.truncated, false);
  assert.match(out.text, /## Pembuka\nSubjudul hangat/);
  assert.match(out.text, /## Isi\n- Poin pertama\n- Poin kedua & <aman>/);
  assert.match(out.text, /## Penutup\n- Terima kasih/);
  assert.ok(out.text.indexOf('Pembuka') < out.text.indexOf('Isi') && out.text.indexOf('Isi') < out.text.indexOf('Penutup'), 'slides stay in order');
  assert.ok(!/Cocoa · Deck Uji/.test(out.text), 'footer boxes are not part of the text');
  // A zip that is not a PowerPoint file is refused, not treated as empty.
  const notPptx = docs.createDocx({ title: 'Word', content: 'Halo' });
  assert.throws(() => ex.extractDocument('pptx', notPptx.bytes), (e) => e.code === 'upload_bad_type');
});

test('extract: xlsx reads shared strings, inline strings, numbers, booleans and formulas — never evaluates formulas', async () => {
  const ex = await import('../lib/extract.mjs');
  const shared = '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Kopi arabika</t></si><si><r><t>Cokelat </t></r><r><t>hangat</t></r></si></sst>';
  const sheet1 =
    '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>42</v></c><c r="D1" t="b"><v>1</v></c></row>' +
    '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>Catatan</t></is></c><c r="C2"><f>C1*2</f><v>84</v></c><c r="D2" t="e"><v>#DIV/0!</v></c></row>' +
    '</sheetData></worksheet>';
  const sheet2 = '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>Rp 18.000</t></is></c></row></sheetData></worksheet>';
  const wb = '<?xml version="1.0"?><workbook><sheets><sheet name="Belanja" sheetId="1" r:id="rId1"/><sheet name="Harga" sheetId="2" r:id="rId2"/></sheets></workbook>';
  const rels = '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>';
  const book = docs.zip([
    { name: 'xl/workbook.xml', data: wb },
    { name: 'xl/_rels/workbook.xml.rels', data: rels },
    { name: 'xl/sharedStrings.xml', data: shared },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1 },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2 },
  ]);
  const out = ex.extractDocument('xlsx', book);
  assert.match(out.text, /^## Sheet: Belanja$/m);
  assert.match(out.text, /^Kopi arabika \|  \| 42 \| TRUE$/m, 'shared string, gap cell, number, boolean');
  assert.match(out.text, /^Cokelat hangat \| Catatan \| 84 \| #ERR$/m, 'rich text shared string, inline string, cached formula value, error');
  assert.match(out.text, /^## Sheet: Harga$/m);
  assert.match(out.text, /^ \| Rp 18\.000$/m, 'second sheet keeps its column offset');
  assert.equal(/54|C1\*2/.test(out.text.replace('C1*2', '')), false, 'formula text is never shown as a value');

  // What Cocoa makes, Cocoa can read back.
  const made = docs.createXlsx({ title: 'Nota', columns: ['Barang', 'Qty', 'Harga'], rows: [['Kopi', 3, 555000], ['Cookies', 2, 120000]] });
  const back = ex.extractDocument('xlsx', made.bytes);
  assert.match(back.text, /Barang \| Qty \| Harga/);
  assert.match(back.text, /Kopi \| 3 \| 555000/);
  assert.match(back.text, /Cookies \| 2 \| 120000/);

  // A huge sheet is capped with a visible note and flagged as truncated.
  const rowsXml = Array.from({ length: 605 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>baris ${i + 1}</t></is></c></row>`).join('');
  const big = docs.zip([{ name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: rels }, { name: 'xl/worksheets/sheet1.xml', data: `<worksheet><sheetData>${rowsXml}</sheetData></worksheet>` }]);
  const capped = ex.extractDocument('xlsx', big);
  assert.equal(capped.truncated, true);
  assert.match(capped.text, /more rows in "Belanja"/);
  assert.match(capped.text, /baris 600/);
  assert.equal(/baris 601\b/.test(capped.text), false);

  assert.throws(() => ex.extractDocument('xlsx', docs.zip([{ name: 'hello.txt', data: 'hi' }])), (e) => e.code === 'upload_bad_type');
  assert.throws(() => ex.extractDocument('xlsx', docs.zip([{ name: 'xl/workbook.xml', data: '<workbook/>' }])), (e) => e.code === 'upload_no_text');
});

test('extract: pdf reads plain and Flate-compressed text streams, escapes, hex strings and TJ spacing', async () => {
  const ex = await import('../lib/extract.mjs');
  // Text-showing operators straight from a content stream.
  assert.equal(ex.extractPdfContent('BT (Halo \\(dunia\\) \\101) Tj ET'), 'Halo (dunia) A');
  assert.equal(ex.extractPdfContent('BT <48656C6C6F> Tj ET'), 'Hello');
  assert.equal(ex.extractPdfContent('BT [(Cocoa) -300 (cinnamon)] TJ ET'), 'Cocoa cinnamon');
  assert.equal(ex.extractPdfContent('BT (satu) Tj (dua) \' ET'), 'satu\ndua');
  assert.equal(ex.extractPdfContent('BT 1 0 0 1 72 720 Tm (tanpa operator) Tj 0 -14 Td (baris dua) Tj ET'), 'tanpa operator\nbaris dua');

  // Round-trip: the PDF Cocoa made (uncompressed text streams).
  const made = docs.createPdf({ title: 'Laporan Singkat', content: '## Pendahuluan\nIsi laporan tentang cokelat hangat.' });
  const back = ex.extractDocument('pdf', made.bytes);
  assert.match(back.text, /Laporan Singkat/);
  assert.match(back.text, /cokelat hangat/);

  // Real-world PDFs compress content with /FlateDecode.
  const content = 'BT /F1 12 Tf 72 720 Td (Laporan keuangan minggu ini) Tj 0 -14 Td [(Total) -20 (belanja) -250 (kopi)] TJ ET';
  const deflated = zlib.deflateSync(Buffer.from(content, 'latin1'));
  const flatePdf = Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${deflated.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
    deflated,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
  const out = ex.extractDocument('pdf', flatePdf);
  assert.match(out.text, /Laporan keuangan minggu ini/);
  assert.match(out.text, /Totalbelanja kopi/);

  assert.throws(() => ex.extractDocument('pdf', Buffer.from('%PDF-1.4\n1 0 obj << /Encrypt 9 0 R >> endobj\n%%EOF\n')), (e) => e.code === 'upload_no_text', 'encrypted PDF');
  assert.throws(() => ex.extractDocument('pdf', Buffer.from('%PDF-1.4\nnothing to read here\n%%EOF\n')), (e) => e.code === 'upload_no_text', 'no content streams');
  // An image-only (scanned) page has no text layer.
  const img = zlib.deflateSync(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
  const scanned = Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Subtype /Image /Filter /FlateDecode /Length ${img.length} >>\nstream\n`, 'latin1'),
    img,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
  assert.throws(() => ex.extractDocument('pdf', scanned), (e) => e.code === 'upload_no_text', 'scanned PDF');
});

test('extract: plain text formats decode, pretty-print JSON, refuse binary and truncate long text', async () => {
  const ex = await import('../lib/extract.mjs');
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Halo\r\nDunia\r\n\r\n\r\nSelesai  ')]);
  assert.equal(ex.extractDocument('txt', bom).text, 'Halo\nDunia\n\nSelesai');
  assert.equal(ex.extractDocument('md', Buffer.from('# Judul\n\n- satu')).text, '# Judul\n\n- satu');
  assert.equal(ex.extractDocument('csv', Buffer.from('nama,jumlah\nkopi,2\nsusu,4')).text, 'nama,jumlah\nkopi,2\nsusu,4');
  assert.equal(ex.extractDocument('json', Buffer.from('{"nama":"Cocoa","suka":["kopi","kayu manis"]}')).text, '{\n  "nama": "Cocoa",\n  "suka": [\n    "kopi",\n    "kayu manis"\n  ]\n}');
  assert.equal(ex.extractDocument('json', Buffer.from('{bukan json}')).text, '{bukan json}', 'invalid JSON stays as text');
  assert.throws(() => ex.extractDocument('txt', Buffer.from([0x41, 0x00, 0x42])), (e) => e.code === 'upload_bad_type');
  assert.throws(() => ex.extractDocument('txt', Buffer.from('   \n\t  ')), (e) => e.code === 'upload_no_text');

  const long = 'kata '.repeat(20000); // 100,000 characters
  const cut = ex.extractDocument('txt', Buffer.from(long));
  assert.equal(cut.truncated, true);
  assert.ok(cut.chars <= ex.MAX_EXTRACT_CHARS + 60);
  assert.match(cut.text, /\[… text truncated at 60000 characters\]$/);
});

test('store: uploaded documents keep text and source, list chars without content, and are wiped on reset', () => {
  clearAll();
  const sid = sessions.createGuest(L).id;
  const other = sessions.createGuest(L).id;
  const word = docs.createDocx({ title: 'Surat', content: '# Halo\nIsi surat.' });
  const up = store.addDocument(sid, {
    kind: 'docx',
    title: 'Surat',
    name: 'surat.docx',
    mime: docs.DOC_FORMATS.docx.mime,
    bytes: word.bytes,
    source: 'uploaded',
    text: 'Halo\nIsi surat.',
  });
  assert.equal(up.source, 'uploaded');
  const list = store.listDocuments(sid);
  assert.equal(list.length, 1);
  assert.equal(list[0].source, 'uploaded');
  assert.equal(list[0].chars, 'Halo\nIsi surat.'.length);
  assert.equal(Object.hasOwn(list[0], 'text'), false, 'listings never carry the extracted text');
  assert.equal(Object.hasOwn(list[0], 'bytes'), false);
  const full = store.getDocument(sid, up.id);
  assert.equal(full.text, 'Halo\nIsi surat.');
  assert.equal(full.source, 'uploaded');
  assert.equal(Buffer.compare(full.bytes, word.bytes), 0, 'original bytes are kept untouched');
  assert.equal(store.getDocument(other, up.id), null, 'uploads are owner-only');

  // Upload-only formats cannot be stored as made documents, and vice versa.
  assert.throws(() => store.addDocument(sid, { kind: 'txt', name: 'a.txt', mime: 'text/plain', bytes: Buffer.from('x') }), (e) => e.code === 'bad_format');
  assert.throws(() => store.addDocument(sid, { kind: 'exe', name: 'a.exe', mime: 'application/octet-stream', bytes: Buffer.from('x'), source: 'uploaded' }), (e) => e.code === 'bad_format');
  // Stored text is capped, the row stays readable.
  const capped = store.addDocument(sid, { kind: 'txt', title: 'Long', name: 'long.txt', mime: 'text/plain', bytes: Buffer.from('hi'), source: 'uploaded', text: 'x'.repeat(250000) });
  assert.equal(store.getDocument(sid, capped.id).text.length, 200000);
  // A made document has no stored text (it is extracted on demand instead).
  const made = store.addDocument(sid, { kind: 'pdf', title: 'Catatan', name: 'catatan.pdf', mime: 'application/pdf', bytes: docs.createPdf({ title: 'C', content: 'Isi.' }).bytes });
  assert.equal(store.getDocument(sid, made.id).text, null);
  assert.equal(store.listDocuments(sid).find((d) => d.id === made.id).source, 'made');

  store.resetSession(sid);
  assert.equal(store.listDocuments(sid).length, 0, 'reset removes uploads too');
  assert.equal(store.getDocument(sid, up.id), null);
  assert.equal(store.getDocument(sid, capped.id), null);
});

test('tools: read_document pages through text, defaults to the newest upload, and stays inside the session', async () => {
  clearAll();
  const sid = sessions.createGuest(L).id;
  const other = sessions.createGuest(L).id;
  const text = Array.from({ length: 800 }, (_, i) => `baris ${i + 1}`).join('\n'); // ~8,400 chars
  const up = store.addDocument(sid, { kind: 'txt', title: 'Catatan', name: 'catatan.txt', mime: 'text/plain', bytes: Buffer.from(text), source: 'uploaded', text });
  const ctx = { sid, lang: 'en', limiter: createLimiter(L) };
  const first = await tools.runTool(ctx, 'read_document', {});
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.document.id, up.id, 'no id → newest upload');
  assert.equal(first.document.source, 'uploaded');
  assert.equal(first.offset, 0);
  assert.equal(first.text, text.slice(0, 6000));
  assert.equal(first.next_offset, 6000);
  assert.equal(first.total_chars, text.length);
  assert.match(first.note, /More text remains/);
  const tail = await tools.runTool(ctx, 'read_document', { document_id: up.id, offset: 6000, limit: 8000 });
  assert.equal(tail.ok, true);
  assert.equal(tail.next_offset, null);
  assert.match(tail.note, /End of document/);
  assert.equal(first.text + tail.text, text, 'the two pages cover the whole document');
  // limit is clamped to 8000: with a short text the whole file comes back in one call.
  const clamped = await tools.runTool(ctx, 'read_document', { document_id: up.id, offset: 0, limit: 99999 });
  assert.equal(clamped.text, text, 'the whole 7,891 character file fits under the 8,000 cap');
  assert.equal(clamped.next_offset, null);
  const long = store.addDocument(sid, { kind: 'txt', title: 'Panjang', name: 'panjang.txt', mime: 'text/plain', bytes: Buffer.from('x'), source: 'uploaded', text: 'y'.repeat(20000) });
  const big = await tools.runTool(ctx, 'read_document', { document_id: long.id, offset: 0, limit: 99999 });
  assert.equal(big.text.length, 8000, 'limit is clamped to 8,000 characters per call');
  assert.equal(big.next_offset, 8000);
  assert.equal(big.total_chars, 20000);
  const beyond = await tools.runTool(ctx, 'read_document', { document_id: up.id, offset: 999999 });
  assert.equal(beyond.ok, true);
  assert.equal(beyond.text, '');
  assert.equal(beyond.next_offset, null);

  // A document Cocoa made has no stored text — read_document extracts it from the bytes.
  const made = await tools.runTool(ctx, 'make_document', { kind: 'docx', title: 'Resep', content: '## Cokelat\nPanaskan susu dengan kayu manis.' });
  const rd = await tools.runTool(ctx, 'read_document', { document_id: made.document.id, limit: 400 });
  assert.equal(rd.ok, true, JSON.stringify(rd));
  assert.match(rd.text, /Panaskan susu dengan kayu manis/);

  // Someone else's upload is invisible, and unknown ids are a clean tool error.
  const snoop = await tools.runTool({ ...ctx, sid: other }, 'read_document', { document_id: up.id });
  assert.equal(snoop.ok, false);
  assert.equal(snoop.code, 'not_found');
  const unknown = await tools.runTool(ctx, 'read_document', { document_id: 'd_000000000000' });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, 'not_found');
  const emptyCtx = { sid: sessions.createGuest(L).id, lang: 'id', limiter: createLimiter(L) };
  const none = await tools.runTool(emptyCtx, 'read_document', {});
  assert.equal(none.ok, false);
  assert.equal(none.code, 'not_found');
  assert.match(none.error, /id/);
});

test('agent: attached documents are inlined in the user message with truncation notes and listed in the system prompt', async () => {
  const { attachmentContext, buildSystemPrompt } = await import('../lib/agent.mjs');
  const a = { id: 'd_aaaaaaaaaaaa', name: 'a.txt', kind: 'txt', size: 9000, text: 'a'.repeat(9000) };
  const b = { id: 'd_bbbbbbbbbbbb', name: 'b.txt', kind: 'txt', size: 9000, text: 'b'.repeat(9000) };
  const ctx = attachmentContext([a, b]);
  assert.match(ctx, /--- Attached document \[d_aaaaaaaaaaaa\] "a\.txt" \(TXT file, 9000 bytes, 9000 characters of text extracted\) ---/);
  assert.match(ctx, new RegExp(`showing characters 0-8000 of 9000\\. Call read_document with document_id="d_aaaaaaaaaaaa" and offset=8000`));
  assert.match(ctx, new RegExp(`showing characters 0-6000 of 9000\\. Call read_document with document_id="d_bbbbbbbbbbbb" and offset=6000`), 'the turn budget caps the second document');
  assert.equal(ctx.includes('a'.repeat(8001)), false, 'no document is inlined past 8,000 characters');
  assert.equal(ctx.includes('b'.repeat(6001)), false);
  const small = attachmentContext([{ id: 'd_cccccccccccc', name: 'c.md', kind: 'md', size: 11, text: 'halo dunia' }]);
  assert.match(small, /halo dunia/);
  assert.equal(/Call read_document/.test(small), false, 'short documents are fully inlined with no note');

  clearAll();
  const sid = sessions.createGuest(L).id;
  store.addDocument(sid, { kind: 'txt', title: 'Catatan Rapat', name: 'catatan-rapat.txt', mime: 'text/plain', bytes: Buffer.from('Rahasia'), source: 'uploaded', text: 'Rahasia' });
  const prompt = buildSystemPrompt({ sid, lang: 'en', now: new Date('2026-12-27T03:00:00Z') });
  assert.match(prompt, /Documents the user uploaded to this conversation/);
  assert.match(prompt, /"catatan-rapat\.txt" — TXT file, 7 characters extracted/);
  assert.match(prompt, /read_document\(document_id, offset, limit\)/);
});

test('agent: an attachment is sent inline to the model and the returned tool events survive the turn', async () => {
  const http = await import('node:http');
  const { runAgent } = await import('../lib/agent.mjs');
  const { resetProviderStatus } = await import('../lib/status.mjs');
  clearAll();
  resetProviderStatus();
  const sid = sessions.createGuest(L).id;
  const cfgFile = path.join(TMP, 'config.json');
  const goodConfig = fs.readFileSync(cfgFile, 'utf8');
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    seen.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Ringkasan: anggaran kopi Rp 30.000 per hari.' }, finish_reason: 'stop' }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  fs.writeFileSync(cfgFile, JSON.stringify({
    connectors: { llm: { id: 'conn_test', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/v1/gateway/custom_api/conn_test` } },
    llm: [{ name: 'Upload Provider', connector: 'llm', model: 'test-model' }],
  }));
  try {
    const up = store.addDocument(sid, { kind: 'txt', title: 'Anggaran', name: 'anggaran.txt', mime: 'text/plain', bytes: Buffer.from('Anggaran kopi Rp 30.000 per hari.'), source: 'uploaded', text: 'Anggaran kopi Rp 30.000 per hari.' });
    const out = await runAgent({ sid, lang: 'en', userText: 'Summarize this.', attachments: [store.getDocument(sid, up.id)] });
    assert.equal(out.text, 'Ringkasan: anggaran kopi Rp 30.000 per hari.');
    assert.equal(seen.length, 1);
    const msgs = seen[0].messages;
    const sys = msgs.find((m) => m.role === 'system');
    assert.match(sys.content, /Documents the user uploaded to this conversation/);
    assert.match(sys.content, /"anggaran\.txt"/);
    assert.ok((seen[0].tools || []).some((t) => t.function.name === 'read_document'), 'read_document is offered');
    const lastUser = msgs.at(-1);
    assert.equal(lastUser.role, 'user');
    assert.match(lastUser.content, /^Summarize this\./);
    assert.match(lastUser.content, /The user attached a document to this message:/);
    assert.match(lastUser.content, new RegExp(`Attached document \\[${up.id}\\] "anggaran\\.txt"`));
    assert.match(lastUser.content, /Anggaran kopi Rp 30\.000 per hari\./);
    assert.match(lastUser.content, new RegExp(`end of attached document \\[${up.id}\\]`));
    // Without attachments the message is untouched.
    await runAgent({ sid, lang: 'en', userText: 'Biasa saja.' });
    assert.equal(seen[1].messages.at(-1).content, 'Biasa saja.');
  } finally {
    fs.writeFileSync(cfgFile, goodConfig);
    resetProviderStatus();
    await new Promise((r) => server.close(r));
  }
});

test('limits: the upload quota is counted separately from making documents and reading pages', () => {
  const limiter = createLimiter(mergeLimits(DEFAULT_LIMITS, { uploads: { sessionDayMax: 1, globalDayMax: 10 }, tools: { docSessionDayMax: 1, docGlobalDayMax: 10 } }));
  assert.equal(limiter.tryTool('s1', 'upload').ok, true);
  const second = limiter.tryTool('s1', 'upload');
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'upload_session', 'reason is surfaced to the route');
  assert.equal(limiter.tryTool('s1', 'doc').ok, true, 'upload quota does not consume the document quota');
  assert.equal(limiter.tryTool('s1', 'doc').ok, false);
  assert.equal(limiter.tryTool('s1', 'read').ok, true, 'nor the page-reading quota');
  assert.equal(limiter.tryTool('s2', 'upload').ok, true, 'another session has its own allowance');
  limiter.reset();
  assert.equal(limiter.tryTool('s1', 'upload').ok, true);
});

/* ------------------------------- voice (Deepgram) ------------------------------- */

const voice = await import('../lib/voice.mjs');

test('voice: audio content types are normalised and non-audio is refused', () => {
  assert.equal(voice.audioContentType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(voice.audioContentType('audio/mp4'), 'audio/mp4');
  assert.equal(voice.audioContentType('audio/x-m4a; charset=binary'), 'audio/mp4');
  assert.equal(voice.audioContentType('AUDIO/MPEG'), 'audio/mpeg');
  assert.equal(voice.audioContentType('text/plain'), null);
  assert.equal(voice.audioContentType('application/json'), null);
  assert.equal(voice.audioContentType(undefined), null);
});

test('voice: Deepgram listen path follows the session language', () => {
  const id = voice.listenPath('id');
  const en = voice.listenPath('en');
  assert.match(id, /^\/v1\/listen\?model=nova-3&language=id&smart_format=true&punctuate=true$/);
  assert.match(en, /language=en/);
  assert.match(voice.listenPath(undefined), /language=en/);
  assert.match(voice.listenPath('fr'), /language=en/, 'unknown languages fall back to English');
});

test('voice: speak path pins an Aura-2 voice and MP3 output', () => {
  assert.equal(voice.speakPath(), '/v1/speak?model=aura-2-thalia-en&encoding=mp3');
  assert.equal(voice.speakPath('aura-2-cora-en'), '/v1/speak?model=aura-2-cora-en&encoding=mp3');
});

test('voice: the Indonesian voice is Deepgram Flux on /v2/speak; English stays Aura-2 on /v1', () => {
  assert.equal(voice.speakPath('flux-dewi-id'), '/v2/speak?model=flux-dewi-id&encoding=mp3');
  assert.equal(voice.speakModelFor(undefined, 'id'), 'flux-dewi-id');
  assert.equal(voice.speakModelFor(undefined, 'en'), 'aura-2-thalia-en');
  assert.equal(voice.speakModelFor('flux-dewi-id', 'en'), 'flux-dewi-id', 'an explicit string setting applies to every language');
  assert.equal(voice.speakModelFor({ id: 'flux-dewi-id', en: 'aura-2-cora-en' }, 'id'), 'flux-dewi-id');
  assert.equal(voice.speakModelFor({ id: 'flux-dewi-id', en: 'aura-2-cora-en' }, 'en'), 'aura-2-cora-en');
  assert.equal(voice.speakModelFor({}, 'id'), 'flux-dewi-id', 'empty map falls back to the built-in voice');
  assert.equal(voice.speakModelFor({ id: '   ' }, 'id'), 'flux-dewi-id');
});

test('voice: parseListen pulls transcript, duration and confidence', () => {
  const out = voice.parseListen({
    results: { channels: [{ alternatives: [{ transcript: '  Halo,   aku Koko. ', confidence: 0.97 }] }] },
    metadata: { duration: 2.34 },
  });
  assert.equal(out.text, 'Halo, aku Koko.');
  assert.equal(out.seconds, 2.34);
  assert.equal(out.confidence, 0.97);
  const empty = voice.parseListen({});
  assert.equal(empty.text, '');
  assert.equal(empty.seconds, 0);
  assert.equal(empty.confidence, null);
});

test('voice: cleanSpeakText strips markdown, links and code, and caps length at a sentence', () => {
  assert.equal(voice.cleanSpeakText('**Halo** [tautan](https://example.com) https://x.test `kode`\n- satu'), 'Halo tautan kode satu');
  assert.equal(voice.cleanSpeakText('```js\nconst a = 1;\n```\nHalo juga'), 'Halo juga');
  const long = 'Kalimat pertama yang cukup panjang untuk diucapkan. '.repeat(30);
  const cut = voice.cleanSpeakText(long, 200);
  assert.ok(cut.length <= 201, `cut length ${cut.length}`);
  assert.ok(cut.endsWith('.') || cut.endsWith('…'));
  assert.equal(voice.cleanSpeakText('   '), '');
});

test('voice: Groq audio filenames follow the recorded type (Whisper reads the extension)', () => {
  assert.equal(voice.groqAudioFilename('audio/webm'), 'voice.webm');
  assert.equal(voice.groqAudioFilename('audio/mp4'), 'voice.mp4');
  assert.equal(voice.groqAudioFilename('audio/ogg'), 'voice.ogg');
  assert.equal(voice.groqAudioFilename('audio/mpeg'), 'voice.mp3');
  assert.equal(voice.groqAudioFilename('audio/wav'), 'voice.wav');
  assert.equal(voice.groqAudioFilename('audio/x-unknown'), 'voice.webm');
});

test('voice: Groq voice setting falls back to the Orpheus default', () => {
  assert.equal(voice.GROQ_TTS_MODEL, 'canopylabs/orpheus-v1-english');
  assert.equal(voice.GROQ_STT_MODEL, 'whisper-large-v3-turbo');
  assert.equal(voice.groqVoice(undefined), 'autumn');
  assert.equal(voice.groqVoice('diana'), 'diana');
  assert.equal(voice.groqVoice('  troy '), 'troy');
  assert.equal(voice.groqVoice('nova'), 'autumn');
  assert.equal(voice.groqVoice({ id: 'troy' }), 'autumn');
});

test('voice: parseGroqTranscribe reads text and duration from Whisper', () => {
  const out = voice.parseGroqTranscribe({ text: '  Hello,   I am Cocoa. ', duration: 2.5 });
  assert.equal(out.text, 'Hello, I am Cocoa.');
  assert.equal(out.seconds, 2.5);
  assert.equal(out.confidence, null);
  const empty = voice.parseGroqTranscribe(null);
  assert.equal(empty.text, '');
  assert.equal(empty.seconds, 0);
});

test('voice: groqSpeakChunks strips markdown and packs sentences under the Orpheus limit', () => {
  const chunks = voice.groqSpeakChunks(
    '**Hello**! Read [the docs](https://example.com) now. This is a second sentence that is long enough to be its own chunk because it keeps adding words past the limit of two hundred characters for sure and ever, really and truly, forever.'
  );
  assert.ok(chunks.length >= 2, `chunks=${chunks.length}`);
  for (const c of chunks) {
    assert.ok(c.length <= voice.GROQ_TTS_MAX_CHARS, `chunk too long: ${c.length}`);
    assert.ok(!/[*]|https?:\/\/|\]\(/.test(c), c);
  }
  assert.equal(chunks[0], 'Hello! Read the docs now.');
  assert.deepEqual(voice.groqSpeakChunks('   '), []);
});

test('voice: concatWav joins Orpheus chunks and patches both RIFF sizes', () => {
  const wav = (n, fill) => {
    const pcm = Buffer.alloc(n, fill);
    const h = Buffer.alloc(44);
    h.write('RIFF', 0);
    h.writeUInt32LE(36 + pcm.length, 4);
    h.write('WAVE', 8);
    h.write('fmt ', 12);
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(1, 22);
    h.writeUInt32LE(16000, 24);
    h.writeUInt32LE(32000, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write('data', 36);
    h.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([h, pcm]);
  };
  const a = wav(100, 0x11);
  const b = wav(200, 0x22);
  const out = voice.concatWav([a, b]);
  assert.ok(out instanceof Uint8Array);
  assert.equal(out.byteLength, 44 + 300);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  assert.equal(Buffer.from(out.subarray(0, 4)).toString(), 'RIFF');
  assert.equal(view.getUint32(4, true), out.byteLength - 8);
  assert.equal(view.getUint32(40, true), 300);
  assert.equal(out[44], 0x11);
  assert.equal(out[144], 0x22);
  assert.equal(out[343], 0x22);
  assert.equal(voice.concatWav([a]).byteLength, 144, 'a single chunk is returned as-is');
  assert.equal(voice.concatWav([Buffer.from('not a wav')]), null);
  assert.equal(voice.concatWav([a, Buffer.from('nope')]), null);
  assert.equal(voice.concatWav([]), null);
});

/* ------------------------------ semantic memory (Pinecone) ------------------------------ */

const pinecone = await import('../lib/pinecone.mjs');
const http = await import('node:http');

test('pinecone: config is only active when the connector is present', () => {
  assert.equal(pinecone.pineconeReady({ connectors: {} }), false);
  assert.equal(pinecone.pineconeConfig({ connectors: { pinecone: { id: 'p1' } } }).index, 'cocoa-memory');
  const cfg = pinecone.pineconeConfig({ connectors: { pinecone: { id: 'p1' } }, pinecone: { index: 'co co/../x', topK: 99 } });
  assert.equal(cfg.index, 'cocox', 'index name is sanitised');
  assert.equal(cfg.topK, 10, 'topK is clamped');
  assert.equal(pinecone.pineconeConfig({ connectors: { pinecone: { id: 'p1' } }, pinecone: { topK: 0 } }).topK, 4);
});

test('pinecone: upsert, recall and delete go through the connector with the session namespace', async () => {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = body ? JSON.parse(body) : null;
      calls.push({ url: req.url, headers: req.headers, body: json });
      res.setHeader('content-type', 'application/json');
      if (req.url.startsWith('/v1/gateway/pinecone/p1/embed')) {
        res.end(JSON.stringify({ data: [{ values: [0.1, 0.2, 0.3] }] }));
      } else if (req.url.includes('/vectors/upsert')) {
        res.end(JSON.stringify({ upsertedCount: 1 }));
      } else if (req.url.includes('/query')) {
        res.end(JSON.stringify({ matches: [{ id: 'm1', score: 0.9123, metadata: { text: 'Suka kayu manis', category: 'preference' } }] }));
      } else if (req.url.includes('/vectors/delete')) {
        res.end(JSON.stringify({}));
      } else {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'nope' }));
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const cfg = {
    connectors: { pinecone: { id: 'p1', provider: 'pinecone', base_url: `http://127.0.0.1:${port}/v1/gateway/pinecone/p1` } },
    pinecone: { index: 'cocoa-memory', model: 'multilingual-e5-large', topK: 4 },
  };
  try {
    const stored = await pinecone.upsertMemory(cfg, 'sid-1', { id: 'm1', text: 'Suka kayu manis', category: 'preference', at: '2026-12-27T10:00:00.000Z' });
    assert.equal(stored, true);
    assert.equal(calls[0].url, '/v1/gateway/pinecone/p1/embed');
    assert.equal(calls[0].body.parameters.input_type, 'passage');
    assert.equal(calls[0].body.inputs[0].text, 'Suka kayu manis');
    assert.equal(calls[0].headers['x-pinecone-api-version'], '2025-10');
    assert.equal(calls[1].url, '/v1/gateway/pinecone/p1/indexes/cocoa-memory/vectors/upsert');
    assert.equal(calls[1].body.namespace, 'sid-1');
    assert.equal(calls[1].body.vectors[0].id, 'm1');
    assert.deepEqual(calls[1].body.vectors[0].values, [0.1, 0.2, 0.3]);
    assert.equal(calls[1].body.vectors[0].metadata.text, 'Suka kayu manis');

    const found = await pinecone.recall(cfg, 'sid-1', 'apa yang disukai?', { topK: 2 });
    assert.equal(calls[2].body.parameters.input_type, 'query');
    assert.equal(calls[3].url, '/v1/gateway/pinecone/p1/indexes/cocoa-memory/query');
    assert.equal(calls[3].body.namespace, 'sid-1');
    assert.equal(calls[3].body.topK, 2);
    assert.deepEqual(calls[3].body.vector, [0.1, 0.2, 0.3]);
    assert.deepEqual(found, [{ id: 'm1', score: 0.9123, text: 'Suka kayu manis', category: 'preference' }]);

    await pinecone.deleteMemories(cfg, 'sid-1', ['m1']);
    assert.equal(calls[4].url, '/v1/gateway/pinecone/p1/indexes/cocoa-memory/vectors/delete');
    assert.deepEqual(calls[4].body, { ids: ['m1'], namespace: 'sid-1' });
    // an empty id list is a no-op; reset deletes the whole namespace
    const before = calls.length;
    await pinecone.deleteMemories(cfg, 'sid-1', []);
    assert.equal(calls.length, before);
    await pinecone.deleteMemories(cfg, 'sid-1', null);
    assert.deepEqual(calls.at(-1).body, { deleteAll: true, namespace: 'sid-1' });
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('pinecone: a gateway failure surfaces as an error the tool can report', async () => {
  const server = http.createServer((req, res) => {
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: { message: 'provider down' } }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const cfg = { connectors: { pinecone: { id: 'p1', provider: 'pinecone', base_url: `http://127.0.0.1:${port}/v1/gateway/pinecone/p1` } } };
  try {
    await assert.rejects(() => pinecone.embed(cfg, 'halo'), /HTTP 503: provider down/);
    await assert.rejects(() => pinecone.recall(cfg, 'sid', 'halo'), /HTTP 503/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('voice: binary gatewayFetch returns audio bytes and content type without JSON parsing', async () => {
  const { gatewayFetch } = await import('../lib/gateway.mjs');
  const sentBodies = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      sentBodies.push(Buffer.byteLength(body));
      res.setHeader('content-type', 'audio/mpeg');
      res.end(Buffer.from([0x49, 0x44, 0x33, 0x01, 0x02]));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const cfg = { connectors: { deepgram: { id: 'd1', provider: 'deepgram', base_url: `http://127.0.0.1:${port}/v1/gateway/deepgram/d1` } } };
  try {
    const out = await gatewayFetch(cfg, 'deepgram', '/v1/speak?model=aura-2-thalia-en', { body: { text: 'Halo' }, binary: true });
    assert.equal(out.contentType, 'audio/mpeg');
    assert.deepEqual([...out.bytes], [0x49, 0x44, 0x33, 0x01, 0x02]);
    // raw audio upload for listening: the body is sent untouched (not JSON-wrapped)
    const listen = await gatewayFetch(cfg, 'deepgram', '/v1/listen', { headers: { 'content-type': 'audio/webm' }, body: new Uint8Array([1, 2, 3]) });
    assert.ok(listen !== undefined, 'listening request resolves');
    assert.equal(sentBodies.at(-1), 3, 'the audio bytes reached the gateway as-is');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('voice: gatewayFetch sends a FormData upload as multipart (Whisper file + fields)', async () => {
  const { gatewayFetch } = await import('../lib/gateway.mjs');
  let got = null;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      got = { type: req.headers['content-type'], body: Buffer.concat(chunks).toString('utf8') };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ text: 'Hello there.' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const cfg = { connectors: { llm: { id: 'g1', provider: 'custom_api', base_url: `http://127.0.0.1:${port}/v1/gateway/custom_api/g1` } } };
  try {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }), 'voice.webm');
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'en');
    const out = await gatewayFetch(cfg, 'llm', 'audio/transcriptions', { method: 'POST', body: form });
    assert.equal(out.text, 'Hello there.');
    assert.match(got.type, /^multipart\/form-data; boundary=/);
    assert.match(got.body, /name="model"\r\n\r\nwhisper-large-v3-turbo/);
    assert.match(got.body, /filename="voice.webm"/);
    assert.match(got.body, /name="language"\r\n\r\nen/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('limits: voice and semantic-memory quotas are separate from chat turns', () => {
  const limiter = createLimiter(mergeLimits(DEFAULT_LIMITS, { voice: { sessionDayMax: 1, globalDayMax: 10, speakSessionDayMax: 1, speakGlobalDayMax: 10 }, tools: { memorySessionDayMax: 1, memoryGlobalDayMax: 10 } }));
  assert.equal(limiter.tryTool('s1', 'voice').ok, true);
  assert.equal(limiter.tryTool('s1', 'voice').ok, false);
  assert.equal(limiter.tryTool('s1', 'speak').ok, true, 'listening does not eat the speaking quota');
  assert.equal(limiter.tryTool('s1', 'speak').ok, false);
  assert.equal(limiter.tryTool('s1', 'memory').ok, true, 'nor the semantic recall quota');
  assert.equal(limiter.tryTool('s1', 'memory').ok, false);
  limiter.reset();
  assert.equal(limiter.tryTool('s1', 'voice').ok, true);
});

/* ------------------------------- Box archive ------------------------------- */

const box = await import('../lib/box.mjs');

/** Split a multipart/form-data body into { name, filename, body } parts. */
function parseMultipart(buf, boundary) {
  const delim = Buffer.from(`--${boundary}`);
  const parts = [];
  let idx = buf.indexOf(delim);
  while (idx !== -1) {
    const start = idx + delim.length;
    if (buf.subarray(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(delim, start);
    if (next === -1) break;
    const part = buf.subarray(start + 2, next - 2); // strip leading and trailing CRLF
    const headEnd = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, headEnd).toString('utf8');
    parts.push({
      name: (/name="([^"]+)"/.exec(head) || [])[1] || '',
      filename: (/filename="([^"]*)"/.exec(head) || [])[1] || null,
      body: part.subarray(headEnd + 4),
    });
    idx = next;
  }
  return parts;
}

/** A local stand-in for the Sprites Box connector gateway (same paths Box gets). */
function fakeBoxGateway() {
  const state = { folders: [], files: [], calls: [] };
  let nextId = 9000;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const u = new URL(req.url, 'http://x');
      const sub = u.pathname.replace(/^\/v1\/gateway\/box\/conn_mock_box/, '');
      const type = req.headers['content-type'] || '';
      state.calls.push({ method: req.method, sub: sub + u.search, type, raw });
      const json = (status, obj) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.method === 'GET' && sub === '/2.0/folders/0/items') {
        const roots = state.folders.filter((f) => f.parent === '0');
        return json(200, { total_count: roots.length, entries: roots.map((f) => ({ id: f.id, type: 'folder', name: f.name })) });
      }
      if (req.method === 'POST' && sub === '/2.0/folders') {
        const body = JSON.parse(raw.toString('utf8'));
        const f = { id: String(++nextId), name: body.name, parent: String(body.parent && body.parent.id) };
        state.folders.push(f);
        return json(201, { id: f.id, type: 'folder', name: f.name, parent: { id: f.parent } });
      }
      let m = /^\/2\.0\/folders\/([^/]+)\/items$/.exec(sub);
      if (req.method === 'GET' && m) {
        const list = state.files.filter((f) => f.parent === m[1]);
        return json(200, {
          total_count: list.length,
          entries: list.map((f) => ({ id: f.id, type: 'file', name: f.name, size: f.bytes.length, modified_at: f.modified_at })),
        });
      }
      if (req.method === 'POST' && sub === '/upload/files/content') {
        const boundary = /boundary=(.+)$/.exec(type)[1];
        const parts = parseMultipart(raw, boundary);
        const attrs = JSON.parse(parts.find((p) => p.name === 'attributes').body.toString('utf8'));
        const filePart = parts.find((p) => p.name === 'file');
        const parent = String(attrs.parent.id);
        if (state.files.some((f) => f.parent === parent && f.name === attrs.name)) {
          return json(409, { type: 'error', status: 409, code: 'item_name_in_use', message: 'Item with the same name already exists' });
        }
        const entry = { id: String(++nextId), name: attrs.name, parent, bytes: filePart.body, modified_at: '2026-12-27T13:30:00.000Z' };
        state.files.push(entry);
        return json(201, { total_count: 1, entries: [{ id: entry.id, type: 'file', name: entry.name, size: entry.bytes.length }] });
      }
      m = /^\/2\.0\/files\/([^/]+)$/.exec(sub);
      if (req.method === 'GET' && m) {
        const f = state.files.find((x) => x.id === m[1]);
        if (!f) return json(404, { type: 'error', status: 404, code: 'not_found' });
        return json(200, { type: 'file', id: f.id, name: f.name, size: f.size ?? f.bytes.length, modified_at: f.modified_at });
      }
      m = /^\/2\.0\/files\/([^/]+)\/content$/.exec(sub);
      if (req.method === 'GET' && m) {
        const f = state.files.find((x) => x.id === m[1]);
        if (!f) return json(404, { type: 'error', status: 404, code: 'not_found' });
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        return res.end(f.bytes);
      }
      return json(403, { error: 'endpoint is not supported by the Box connector' });
    });
  });
  return { server, state };
}

test('box: readiness, folder name and the multipart upload body', () => {
  assert.equal(box.boxReady({ connectors: {} }), false);
  assert.equal(box.boxReady({ connectors: { box: { id: 'b1', provider: 'box' } } }), true);
  assert.equal(box.boxFolderName({}), 'Cocoa');
  assert.equal(box.boxFolderName({ box: { folder: '  Arsip//Cocoa  ' } }), 'Arsip Cocoa');
  assert.equal(box.boxFolderName({ box: { folder: '   ' } }), 'Cocoa');
  assert.equal(box.boxFileUrl('123'), 'https://app.box.com/file/123');
  const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x0a, 0x0d]);
  const body = box.buildBoxUpload({ boundary: 'bnd', name: 'surat "rahasia".docx', parentId: '451664283732', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes });
  const parts = parseMultipart(body, 'bnd');
  assert.deepEqual(parts.map((p) => p.name), ['attributes', 'file'], 'attributes precede the file');
  assert.deepEqual(JSON.parse(parts[0].body.toString('utf8')), { name: 'surat "rahasia".docx', parent: { id: '451664283732' } });
  assert.equal(parts[1].filename, 'surat _rahasia_.docx', 'quotes never break the part header');
  assert.deepEqual([...parts[1].body], [...bytes], 'binary bytes are sent untouched');
  assert.ok(body.toString('latin1').endsWith('\r\n--bnd--\r\n'));
});

test('box: the archive folder is found in the root, created once on first use, and remembered', async () => {
  const { server, state } = fakeBoxGateway();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cfg = { connectors: { box: { id: 'conn_mock_box', provider: 'box', base_url: `http://127.0.0.1:${server.address().port}/v1/gateway/box/conn_mock_box` } }, box: { folder: 'Cocoa' } };
  box.clearBoxCache();
  try {
    const made = await box.ensureBoxFolder(cfg);
    assert.equal(made.created, true);
    assert.equal(made.name, 'Cocoa');
    assert.equal(state.folders.length, 1);
    assert.equal(state.folders[0].parent, '0');
    const again = await box.ensureBoxFolder(cfg);
    assert.equal(again.created, false);
    assert.equal(again.id, made.id);
    assert.equal(state.folders.length, 1, 'a second save does not create another folder');
    // A restarted process finds the folder by listing the root.
    box.clearBoxCache();
    const found = await box.ensureBoxFolder(cfg);
    assert.equal(found.created, false);
    assert.equal(found.id, made.id);
    assert.equal(state.folders.length, 1);
    assert.equal(state.calls.filter((c) => c.method === 'POST').length, 1, 'only one POST /2.0/folders ever went out');
    // An explicitly pinned folder id is used as-is (no listing at all).
    const pinned = await box.ensureBoxFolder({ ...cfg, box: { folder: 'Cocoa', folderId: '451664283732' } });
    assert.equal(pinned.id, '451664283732');
    assert.equal(state.calls.filter((c) => c.sub.startsWith('/2.0/folders/0/items')).length, 2);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('box: uploads go to /upload/files/content as multipart; list, folder-only filter and download read back what was sent', async () => {
  const { server, state } = fakeBoxGateway();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cfg = { connectors: { box: { id: 'conn_mock_box', provider: 'box', base_url: `http://127.0.0.1:${server.address().port}/v1/gateway/box/conn_mock_box` } }, box: { folder: 'Cocoa' } };
  box.clearBoxCache();
  try {
    const bytes = Buffer.from('Catatan cokelat panas: susu, kakao, kayu manis.\n');
    const saved = await box.uploadToBox(cfg, { name: 'catatan-cokelat.txt', mime: 'text/plain', bytes });
    assert.equal(saved.file.name, 'catatan-cokelat.txt');
    assert.equal(saved.file.size, bytes.length);
    assert.equal(saved.file.url, `https://app.box.com/file/${saved.file.id}`);
    assert.equal(saved.folder.name, 'Cocoa');
    const up = state.calls.find((c) => c.sub === '/upload/files/content');
    assert.equal(up.method, 'POST');
    assert.match(up.type, /^multipart\/form-data; boundary=----cocoa-[0-9a-f]{24}$/);
    const parts = parseMultipart(up.raw, /boundary=(.+)$/.exec(up.type)[1]);
    assert.deepEqual(JSON.parse(parts[0].body.toString('utf8')), { name: 'catatan-cokelat.txt', parent: { id: saved.folder.id } });
    assert.equal(parts[1].body.toString('utf8'), bytes.toString('utf8'));

    // Box refuses a second file with the same name in one folder (409 item_name_in_use):
    // Cocoa retries as "name (2).ext" and keeps both files.
    const again = await box.uploadToBox(cfg, { name: 'catatan-cokelat.txt', mime: 'text/plain', bytes });
    assert.equal(again.file.name, 'catatan-cokelat (2).txt');
    assert.equal(again.file.id !== saved.file.id, true);
    assert.equal(state.files.length, 2);
    assert.equal(state.files[0].name, 'catatan-cokelat.txt', 'the first file is untouched');
    assert.equal(box.nextBoxName('laporan.docx', 3), 'laporan (3).docx');
    assert.equal(box.nextBoxName('tanpa-ekstensi', 2), 'tanpa-ekstensi (2)');
    state.files.pop(); // back to one file for the listing checks below

    const listed = await box.listBox(cfg);
    assert.equal(listed.scope, 'folder');
    assert.equal(listed.folder.name, 'Cocoa');
    assert.equal(listed.entries.length, 1);
    assert.deepEqual(listed.entries[0], { id: saved.file.id, type: 'file', name: 'catatan-cokelat.txt', size: bytes.length, updated: '2026-12-27T13:30:00.000Z', url: saved.file.url });

    // Filtering happens inside the "Cocoa" folder; the whole-account search endpoint is never called.
    state.files.push({ id: '999001', name: 'cokelat-rahasia.txt', parent: '0', bytes: Buffer.from('private root file'), modified_at: null });
    const searched = await box.listBox(cfg, { query: 'cokelat' });
    assert.equal(searched.scope, 'folder');
    assert.equal(searched.query, 'cokelat');
    assert.equal(searched.folder.name, 'Cocoa');
    assert.deepEqual(searched.entries.map((e) => e.name), ['catatan-cokelat.txt'], 'a root-level file outside Cocoa is never listed');
    assert.equal((await box.listBox(cfg, { query: 'tidak-ada' })).entries.length, 0);
    assert.equal(state.calls.some((c) => c.sub.includes('/2.0/search')), false, 'no request went to /2.0/search');
    const membership = await box.boxFileInArchive(cfg, saved.file.id);
    assert.equal(membership.entry.id, saved.file.id);
    assert.equal(await box.boxFileInArchive(cfg, '999001'), null, 'a file outside Cocoa is not a member');

    const dl = await box.downloadBoxFile(cfg, saved.file.id);
    assert.equal(dl.file.name, 'catatan-cokelat.txt');
    assert.equal(dl.bytes.toString('utf8'), bytes.toString('utf8'));
    await assert.rejects(() => box.downloadBoxFile(cfg, '123456'), (e) => e.code === 'box_not_found' || e.status === 404);
    await assert.rejects(() => box.downloadBoxFile(cfg, '../etc'), (e) => e.code === 'box_bad_id');
    // A file Box reports as too large is refused before any download happens.
    state.files.push({ id: '777777', name: 'besar.pdf', parent: saved.folder.id, bytes: Buffer.alloc(0), modified_at: null });
    state.files.at(-1).size = 9 * 1024 * 1024;
    const before = state.calls.length;
    await assert.rejects(() => box.downloadBoxFile(cfg, '777777'), (e) => e.code === 'box_too_large');
    assert.equal(state.calls.length, before + 1, 'only the metadata call went out — the content was never downloaded');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('tools: save_to_box uploads the newest document, box_files finds it, box_read reads it back, failures stay friendly', async () => {
  clearAll();
  const { server, state } = fakeBoxGateway();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cfgPath = path.join(TMP, 'config.json');
  const prevCfg = fs.readFileSync(cfgPath, 'utf8');
  const base = `http://127.0.0.1:${server.address().port}/v1/gateway/box/conn_mock_box`;
  fs.writeFileSync(cfgPath, JSON.stringify({
    connectors: { llm: { id: 'conn_test', provider: 'custom_api' }, box: { id: 'conn_mock_box', provider: 'box', base_url: base } },
    llm: [{ name: 'Test Provider', connector: 'llm', model: 'test-model' }],
    box: { folder: 'Cocoa' },
  }));
  box.clearBoxCache();
  try {
    const sid = sessions.createGuest(L).id;
    const other = sessions.createGuest(L).id;
    const ctx = { sid, sessionKind: 'guest', lang: 'en', limiter: createLimiter(L) };
    const otherCtx = { ...ctx, sid: other };
    const names = tools.TOOLS.map((t) => t.function.name);
    assert.ok(names.includes('save_to_box') && names.includes('box_files') && names.includes('box_read'), 'the three Box tools are offered to the model');
    const prompt = (await import('../lib/agent.mjs')).buildSystemPrompt({ sid, lang: 'en' });
    assert.match(prompt, /save_to_box\(document_id\)/);
    assert.match(prompt, /box_files\(query\)/);
    assert.match(prompt, /box_read\(file_id, offset, limit\)/);

    // Nothing to save yet.
    const none = await tools.runTool(ctx, 'save_to_box', {});
    assert.equal(none.ok, false);
    assert.equal(none.code, 'no_document');
    assert.match(none.error, /no document/i);
    assert.equal(state.calls.length, 0, 'no Box call was made without a document');

    // Make a Word file, then save it to Box with no arguments (the newest document).
    const made = await tools.runTool(ctx, 'make_document', { kind: 'docx', title: 'Resep Cokelat Panas', content: '## Bahan\n- 250 ml susu\n- kayu manis secukupnya\n\n## Cara membuat\nPanaskan susu di atas api kecil, lalu masukkan bubuk kakao dan aduk sampai larut. Tambahkan kayu manis, gula secukupnya, dan sejumput garam. Aduk rata, tuang ke cangkir kesayangan, dan nikmati selagi hangat bersama orang tersayang di malam yang dingin.' });
    assert.equal(made.ok, true);
    const saved = await tools.runTool(ctx, 'save_to_box', {});
    assert.equal(saved.ok, true, JSON.stringify(saved));
    assert.equal(saved.file.name, made.document.name);
    assert.equal(saved.folder.name, 'Cocoa');
    assert.match(saved.file.url, /^https:\/\/app\.box\.com\/file\/\d+$/);
    assert.equal(saved.document.id, made.document.id);
    assert.equal(state.files.length, 1);
    const store2 = await import('../lib/store.mjs');
    const recorded = store2.getBoxFile(sid, saved.file.id);
    assert.ok(recorded && recorded.name === made.document.name && recorded.savedAt, 'save_to_box records sid, box file id, name and time in SQLite');
    assert.equal(store2.getBoxFile(other, saved.file.id), null, 'another guest has no record of it');
    const stored = store2.getDocument(sid, made.document.id);
    assert.deepEqual([...state.files[0].bytes], [...stored.bytes], 'the uploaded bytes are the document bytes');
    assert.equal(state.files[0].bytes.length, made.document.size);

    // Another session's document id is not ours to upload.
    const stranger = await tools.runTool({ ...ctx, sid: other }, 'save_to_box', { document_id: made.document.id });
    assert.equal(stranger.ok, false);
    assert.equal(stranger.code, 'not_found');
    assert.equal(state.files.length, 1);

    // A text note saved by id (an uploaded file) also goes up, and reads back through box_read.
    const note = store2.addDocument(sid, { kind: 'txt', title: 'Catatan', name: 'catatan-cokelat.txt', mime: 'text/plain', bytes: Buffer.from('Susu, kakao, dan kayu manis untuk Koko.\n'), source: 'uploaded', text: 'Susu, kakao, dan kayu manis untuk Koko.' });
    const savedNote = await tools.runTool(ctx, 'save_to_box', { document_id: note.id });
    assert.equal(savedNote.ok, true, JSON.stringify(savedNote));
    assert.equal(savedNote.file.name, 'catatan-cokelat.txt');
    assert.equal(state.files.length, 2);

    // List this guest's own files — from SQLite, without calling Box.
    const callsBeforeList = state.calls.length;
    const listed = await tools.runTool(ctx, 'box_files', {});
    assert.equal(listed.ok, true);
    assert.equal(listed.scope, 'session');
    assert.equal(listed.folder, null);
    assert.equal(listed.count, 2);
    assert.deepEqual(listed.files.map((f) => f.name).sort(), [made.document.name, 'catatan-cokelat.txt'].sort());
    assert.ok(listed.files.every((f) => f.url && f.id && f.type === 'file'));

    // Filter by name locally: no Box search, no gateway request at all.
    const found = await tools.runTool(ctx, 'box_files', { query: 'catatan' });
    assert.equal(found.ok, true);
    assert.equal(found.scope, 'session');
    assert.equal(found.query, 'catatan');
    assert.deepEqual(found.files.map((f) => f.name), ['catatan-cokelat.txt']);
    assert.equal(state.calls.length, callsBeforeList, 'guest box_files never calls the Box gateway');

    // Guest B cannot see or read guest A's files: no listing, no gateway call.
    const otherList = await tools.runTool(otherCtx, 'box_files', {});
    assert.equal(otherList.ok, true);
    assert.equal(otherList.count, 0);
    assert.deepEqual(otherList.files, []);
    const otherSearch = await tools.runTool(otherCtx, 'box_files', { query: 'catatan' });
    assert.equal(otherSearch.ok, true);
    assert.equal(otherSearch.count, 0);
    const callsBeforeSnoop = state.calls.length;
    const otherRead = await tools.runTool(otherCtx, 'box_read', { file_id: saved.file.id });
    assert.equal(otherRead.ok, false);
    assert.equal(otherRead.code, 'not_found');
    assert.match(otherRead.error, /isn't in the Box archive/);
    assert.equal(state.calls.length, callsBeforeSnoop, 'guest B’s rejected read made no gateway request');

    // A session without an explicit kind is denied by default before Box is contacted.
    const noKind = await tools.runTool({ sid, lang: 'en', limiter: createLimiter(L) }, 'box_files', {});
    assert.equal(noKind.ok, false);
    assert.equal(noKind.code, 'box_forbidden');
    assert.equal((await tools.runTool({ sid, lang: 'en', limiter: createLimiter(L) }, 'box_read', { file_id: saved.file.id })).code, 'box_forbidden');
    assert.equal((await tools.runTool({ sid, lang: 'en', limiter: createLimiter(L) }, 'save_to_box', {})).code, 'box_forbidden');
    assert.equal(state.calls.length, callsBeforeSnoop, 'denied calls never reached the gateway');

    // Read the Word file back from Box — the text inside is extracted again.
    const read = await tools.runTool(ctx, 'box_read', { file_id: saved.file.id });
    assert.equal(read.ok, true, JSON.stringify(read));
    assert.equal(read.file.name, made.document.name);
    assert.equal(read.file.kind, 'docx');
    assert.match(read.text, /kayu manis/);
    assert.equal(read.next_offset, null);
    assert.equal(read.total_chars, read.text.length);

    // Paging: a small limit leaves a next_offset.
    assert.ok(read.total_chars > 200, 'the Word file has more than one page of text');
    const first = await tools.runTool(ctx, 'box_read', { file_id: saved.file.id, limit: 200 });
    assert.equal(first.ok, true);
    assert.equal(first.text.length, 200);
    assert.equal(first.next_offset, 200);
    const rest = await tools.runTool(ctx, 'box_read', { file_id: saved.file.id, offset: 200, limit: 8000 });
    assert.equal(rest.text.length, read.text.length - 200);
    assert.equal(rest.next_offset, null);

    // The plain text note reads as-is.
    const noteRead = await tools.runTool(ctx, 'box_read', { file_id: savedNote.file.id });
    assert.equal(noteRead.ok, true);
    assert.equal(noteRead.file.kind, 'txt');
    assert.match(noteRead.text, /kayu manis untuk Koko/);

    // Errors: an arbitrary id is not found with zero gateway calls; bad ids too.
    const callsBeforeMissing = state.calls.length;
    const missing = await tools.runTool(ctx, 'box_read', { file_id: '123456' });
    assert.equal(missing.ok, false);
    assert.equal(missing.code, 'not_found');
    assert.match(missing.error, /isn't in the Box archive/);
    assert.equal(state.calls.length, callsBeforeMissing, 'an id that is not this session’s own never reaches Box');
    const badId = await tools.runTool(ctx, 'box_read', { file_id: '../sekali' });
    assert.equal(badId.ok, false);
    assert.equal(badId.code, 'bad_id');
    assert.equal(state.calls.length, callsBeforeMissing);
    // Unsupported type / oversized file: recorded for this session so the read reaches Box and returns friendly errors.
    store2.recordBoxFile(sid, { id: '888001', name: 'foto.png' });
    store2.recordBoxFile(sid, { id: '888002', name: 'besar.pdf' });
    state.files.push({ id: '888001', name: 'foto.png', parent: saved.folder.id, bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]), modified_at: null });
    const png = await tools.runTool({ ...ctx, lang: 'id' }, 'box_read', { file_id: '888001' });
    assert.equal(png.ok, false);
    assert.equal(png.code, 'upload_bad_type');
    assert.match(png.error, /hanya bisa membaca file Word/);
    state.files.push({ id: '888002', name: 'besar.pdf', parent: saved.folder.id, bytes: Buffer.alloc(10), modified_at: null, size: 9 * 1024 * 1024 });
    const tooBig = await tools.runTool(ctx, 'box_read', { file_id: '888002' });
    assert.equal(tooBig.ok, false);
    assert.equal(tooBig.code, 'box_too_large');
    assert.match(tooBig.error, /too large/);
  } finally {
    fs.writeFileSync(cfgPath, prevCfg);
    await new Promise((r) => server.close(r));
  }
});

test('tools: a guest cannot claim the owner kind, and the owner only lists or reads inside the Cocoa folder', async () => {
  clearAll();
  const { server, state } = fakeBoxGateway();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cfgPath = path.join(TMP, 'config.json');
  const prevCfg = fs.readFileSync(cfgPath, 'utf8');
  fs.writeFileSync(cfgPath, JSON.stringify({
    connectors: { llm: { id: 'conn_test', provider: 'custom_api' }, box: { id: 'conn_mock_box', provider: 'box', base_url: `http://127.0.0.1:${server.address().port}/v1/gateway/box/conn_mock_box` } },
    llm: [{ name: 'Test Provider', connector: 'llm', model: 'test-model' }],
    box: { folder: 'Cocoa' },
  }));
  box.clearBoxCache();
  try {
    const owner = sessions.ownerSession();
    const ownerCtx = { sid: owner.id, sessionKind: 'owner', lang: 'en', limiter: createLimiter(L) };
    // A guest presenting the owner kind is refused before Box is contacted.
    const guest = sessions.createGuest(L).id;
    const spoof = await tools.runTool({ ...ownerCtx, sid: guest }, 'box_files', {});
    assert.equal(spoof.ok, false);
    assert.equal(spoof.code, 'box_forbidden');
    assert.equal(state.calls.length, 0, 'the spoofed call never reached Box');

    // Owner saves a note into the Cocoa folder.
    const note = store.addDocument(owner.id, { kind: 'txt', title: 'Catatan', name: 'catatan-pemilik.txt', mime: 'text/plain', bytes: Buffer.from('Susu dan kayu manis untuk pemilik.\n'), source: 'uploaded', text: 'Susu dan kayu manis untuk pemilik.' });
    const saved = await tools.runTool(ownerCtx, 'save_to_box', { document_id: note.id });
    assert.equal(saved.ok, true, JSON.stringify(saved));
    const folderId = saved.folder.id;
    // A private file in the Box account root, outside the Cocoa folder, plus another one inside the folder.
    state.files.push({ id: '777001', name: 'pajak-2026.pdf', parent: '0', bytes: Buffer.from('private'), modified_at: null });
    state.files.push({ id: '777002', name: 'resep-lain.txt', parent: folderId, bytes: Buffer.from('Cokelat panas.'), modified_at: null });

    const listed = await tools.runTool(ownerCtx, 'box_files', {});
    assert.equal(listed.ok, true, JSON.stringify(listed));
    assert.equal(listed.scope, 'folder');
    assert.equal(listed.folder.name, 'Cocoa');
    assert.deepEqual(listed.files.map((f) => f.name).sort(), ['catatan-pemilik.txt', 'resep-lain.txt'].sort(), 'the owner only sees the Cocoa folder');
    const filtered = await tools.runTool(ownerCtx, 'box_files', { query: 'resep' });
    assert.equal(filtered.ok, true);
    assert.equal(filtered.scope, 'folder');
    assert.deepEqual(filtered.files.map((f) => f.name), ['resep-lain.txt']);
    assert.equal(state.calls.some((c) => c.sub.includes('/2.0/search')), false, 'no whole-account search call');

    // Reading an id outside the Cocoa folder is refused without downloading that file.
    const callsBefore = state.calls.length;
    const outside = await tools.runTool(ownerCtx, 'box_read', { file_id: '777001' });
    assert.equal(outside.ok, false);
    assert.equal(outside.code, 'not_found');
    assert.equal(state.calls.length - callsBefore, 1, 'only the folder listing is requested to check membership');
    assert.equal(state.calls.some((c) => c.sub.includes('777001')), false, 'the file outside the archive is never fetched');

    // Files inside the folder can still be read.
    const inside = await tools.runTool(ownerCtx, 'box_read', { file_id: '777002' });
    assert.equal(inside.ok, true, JSON.stringify(inside));
    assert.match(inside.text, /Cokelat panas/);
    const own = await tools.runTool(ownerCtx, 'box_read', { file_id: saved.file.id });
    assert.equal(own.ok, true, JSON.stringify(own));
    assert.match(own.text, /kayu manis untuk pemilik/);
  } finally {
    fs.writeFileSync(cfgPath, prevCfg);
    await new Promise((r) => server.close(r));
  }
});

test('store: reset and expiry delete a session’s box_files records; saving the same id again refreshes it', () => {
  clearAll();
  const t0 = new Date('2026-12-27T00:00:00Z');
  const a = sessions.createGuest(L, t0);
  store.recordBoxFile(a.id, { id: '5150', name: 'catatan-a.txt' });
  assert.equal(store.listBoxFiles(a.id).total, 1);
  const counts = store.resetSession(a.id);
  assert.equal(counts.box_files, 1);
  assert.equal(store.getBoxFile(a.id, '5150'), null, 'a reset session can no longer access the file');
  assert.equal(store.listBoxFiles(a.id).total, 0);

  // Expired guests are pruned together with their records.
  const b = sessions.createGuest(L, t0);
  store.recordBoxFile(b.id, { id: '5151', name: 'catatan-b.txt' });
  const pruned = sessions.pruneSessions(L, new Date(t0.getTime() + (L.sessions.guestTtlHours + 1) * 3600_000));
  assert.ok(pruned.expired >= 1);
  assert.equal(sessions.getSession(b.id), null);
  assert.equal(store.getBoxFile(b.id, '5151'), null);
  assert.equal(store.listBoxFiles(b.id).total, 0);

  // Resuming an expired session deletes it and its records too.
  const c = sessions.createGuest(L, t0);
  store.recordBoxFile(c.id, { id: '5152', name: 'catatan-c.txt' });
  assert.equal(sessions.resumeSession(c.id, L, new Date(t0.getTime() + (L.sessions.guestTtlHours + 2) * 3600_000)), null);
  assert.equal(store.getBoxFile(c.id, '5152'), null);
  assert.equal(store.listBoxFiles(c.id).total, 0);

  // Saving the same Box file id again refreshes the record instead of duplicating it.
  const d = sessions.createGuest(L, t0);
  store.recordBoxFile(d.id, { id: '5153', name: 'lama.txt' });
  store.recordBoxFile(d.id, { id: '5153', name: 'baru.txt' });
  assert.deepEqual(store.listBoxFiles(d.id).entries.map((e) => e.name), ['baru.txt']);
  store.resetSession(d.id);
});

test('db: an older database without box_files opens safely, creates the table and keeps its rows', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  clearAll();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cocoa-olddb-'));
  try {
    const old = new DatabaseSync(path.join(dir, 'cocoa.db'));
    old.exec(`
      CREATE TABLE sessions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, lang TEXT NOT NULL DEFAULT 'en', created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL);
      CREATE TABLE documents (id TEXT PRIMARY KEY, sid TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL, at TEXT NOT NULL);
      INSERT INTO sessions VALUES ('g_old', 'guest', 'en', '2026-12-26T00:00:00.000Z', '2026-12-26T00:00:00.000Z', '2027-01-02T00:00:00.000Z');
      INSERT INTO documents VALUES ('d_old', 'g_old', 'txt', 'Lama', 'lama.txt', 'text/plain', 5, X'68656C6C6F', '2026-12-26T00:00:00.000Z');
    `);
    old.close();
    const db = dbmod.getDb(dir);
    const cols = db.prepare('PRAGMA table_info(box_files)').all().map((r) => r.name);
    assert.deepEqual(cols, ['sid', 'box_file_id', 'name', 'saved_at']);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, 1, 'existing documents survive the upgrade');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1, 'existing sessions survive the upgrade');
    db.prepare('INSERT INTO box_files (sid, box_file_id, name, saved_at) VALUES (?, ?, ?, ?)').run('g_old', '9001', 'baru.txt', '2026-12-29T00:00:00.000Z');
    assert.equal(db.prepare('SELECT name FROM box_files WHERE sid = ? AND box_file_id = ?').get('g_old', '9001').name, 'baru.txt');
    dbmod.closeDb(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tools: Box tools report a missing connector or a Box outage without throwing', async () => {
  clearAll();
  const sid = sessions.createGuest(L).id;
  const ctx = { sid, sessionKind: 'guest', lang: 'id', limiter: createLimiter(L) };
  // No box connector in config.json (rest of the suite runs without one).
  const noBox = await tools.runTool(ctx, 'save_to_box', {});
  assert.equal(noBox.ok, false);
  assert.equal(noBox.code, 'no_box');
  assert.match(noBox.error, /arsip Box/);
  assert.equal((await tools.runTool(ctx, 'box_files', {})).code, 'no_box');
  assert.equal((await tools.runTool(ctx, 'box_read', { file_id: '1' })).code, 'no_box');

  // Box reachable but failing: a 503 from the gateway becomes a friendly error.
  const server = http.createServer((req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'box is taking a nap' } }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cfgPath = path.join(TMP, 'config.json');
  const prevCfg = fs.readFileSync(cfgPath, 'utf8');
  fs.writeFileSync(cfgPath, JSON.stringify({
    connectors: { llm: { id: 'conn_test', provider: 'custom_api' }, box: { id: 'conn_down', provider: 'box', base_url: `http://127.0.0.1:${server.address().port}/v1/gateway/box/conn_down` } },
    llm: [{ name: 'Test Provider', connector: 'llm', model: 'test-model' }],
  }));
  box.clearBoxCache();
  try {
    const made = await tools.runTool(ctx, 'make_document', { kind: 'pdf', title: 'Kabar', content: 'Halo dari Cocoa.' });
    const down = await tools.runTool(ctx, 'save_to_box', { document_id: made.document.id });
    assert.equal(down.ok, false);
    assert.equal(down.code, 'box_down');
    assert.match(down.error, /arsip Box-nya/);
    // A guest's own list is local; the owner's folder listing is the one that reaches Box.
    const ownerCtx = { sid: sessions.ownerSession().id, sessionKind: 'owner', lang: 'id', limiter: createLimiter(L) };
    const listDown = await tools.runTool(ownerCtx, 'box_files', {});
    assert.equal(listDown.ok, false);
    assert.equal(listDown.code, 'box_down');
  } finally {
    fs.writeFileSync(cfgPath, prevCfg);
    await new Promise((r) => server.close(r));
  }
});

test('limits: Box saves, listings and reads have their own quotas', () => {
  const limiter = createLimiter(mergeLimits(DEFAULT_LIMITS, { tools: { boxSessionDayMax: 1, boxGlobalDayMax: 10, boxListSessionDayMax: 1, boxListGlobalDayMax: 10, boxReadSessionDayMax: 1, boxReadGlobalDayMax: 10 } }));
  assert.equal(limiter.tryTool('s1', 'box').ok, true);
  assert.equal(limiter.tryTool('s1', 'box').ok, false);
  assert.equal(limiter.tryTool('s1', 'boxlist').ok, true, 'listing does not eat the save quota');
  assert.equal(limiter.tryTool('s1', 'boxlist').ok, false);
  assert.equal(limiter.tryTool('s1', 'boxread').ok, true, 'nor the reading quota');
  assert.equal(limiter.tryTool('s1', 'boxread').ok, false);
  assert.equal(limiter.tryTool('s1', 'doc').ok, true, 'Box quotas do not consume documents or searches');
  assert.equal(limiter.tryTool('s1', 'search').ok, true);
  limiter.reset();
  assert.equal(limiter.tryTool('s1', 'box').ok, true);
});
