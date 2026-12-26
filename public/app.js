// Cocoa — front-end. Tiny vanilla JS app: chat, memory wall, reminders, and
// the morning briefing, talking to the server that lives on the Sprite.

const $ = (id) => document.getElementById(id);
const TZ = 'Asia/Jakarta';
const STORE_KEY = 'cocoa.v1.messages';
const SEEN_KEY = 'cocoa.v1.seenInbox';

const els = {
  messages: $('messages'),
  composer: $('composer'),
  input: $('input'),
  send: $('send'),
  briefing: $('briefing'),
  chips: $('chips'),
  memoryList: $('memory-list'),
  memoryForm: $('memory-form'),
  memoryInput: $('memory-input'),
  reminderList: $('reminder-list'),
  reminderForm: $('reminder-form'),
  reminderInput: $('reminder-input'),
  reminderWhen: $('reminder-when'),
};

let messages = load(STORE_KEY, []);
let seenInbox = new Set(load(SEEN_KEY, []));
let busy = false;

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

function todayWib() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date()
  );
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ------------------------------ rendering ------------------------------ */

function toolLine(t) {
  const wrap = el('div', 'tool');
  const icon = el('span', '', '🔧');
  const body = el('span', 'grow');
  const a = t.args || {};
  const r = t.result || {};
  let label = '';
  if (t.name === 'remember') {
    icon.textContent = '🧠';
    label = `Mengingat: ${a.fact || ''}`;
  } else if (t.name === 'forget') {
    icon.textContent = '🧽';
    label = `Melupakan: ${a.memory_id || ''}`;
  } else if (t.name === 'set_reminder') {
    icon.textContent = '⏰';
    label = `Memasang pengingat: ${a.text || ''}${r.when_local ? ` — ${r.when_local}` : ''}`;
  } else if (t.name === 'list_reminders') {
    icon.textContent = '⏰';
    label = 'Melihat daftar pengingat';
  } else if (t.name === 'web_search') {
    icon.textContent = '🔎';
    label = `Mencari di web: “${a.query || ''}”`;
  } else if (t.name === 'read_page') {
    icon.textContent = '📖';
    label = `Membaca halaman: ${a.url || ''}`;
  } else {
    label = t.name;
  }
  const strong = el('b', '', icon.textContent + ' ');
  body.append(strong, document.createTextNode(label));

  if (r && r.ok === false) {
    body.append(el('span', '', ` — gagal: ${r.error || 'tidak diketahui'}`));
    wrap.append(body);
    return wrap;
  }
  if (t.name === 'web_search' && Array.isArray(r.results) && r.results.length) {
    const list = el('div', '');
    r.results.slice(0, 3).forEach((res) => {
      const line = el('div', '');
      const link = el('a', '', res.title || res.url);
      link.href = res.url;
      link.target = '_blank';
      link.rel = 'noreferrer noopener';
      line.append(link);
      list.append(line);
    });
    list.style.marginTop = '4px';
    body.append(list);
  }
  wrap.append(body);
  return wrap;
}

// Tiny markdown-ish renderer: **bold**, *italic*, `code`, and "- " bullets.
// Built from DOM nodes (never innerHTML) so model output can't inject markup.
function appendRich(container, text) {
  const lines = String(text).split('\n');
  lines.forEach((line, i) => {
    if (i) container.append(document.createTextNode('\n'));
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const body = bullet ? `• ${bullet[1]}` : line.replace(/^#{1,4}\s+/, '');
    const parts = body.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g);
    for (const part of parts) {
      if (!part) continue;
      if (/^\*\*[^*]+\*\*$/.test(part)) container.append(el('strong', '', part.slice(2, -2)));
      else if (/^\*[^*]+\*$/.test(part)) container.append(el('em', '', part.slice(1, -1)));
      else if (/^`[^`]+`$/.test(part)) container.append(el('code', 'code', part.slice(1, -1)));
      else container.append(document.createTextNode(part));
    }
  });
}

function renderMessage(m, { scroll = false } = {}) {
  const row = el('div', `msg ${m.role}${m.reminder ? ' reminder' : ''}${m.error ? ' error' : ''}`);
  const bubble = el('div', 'bubble');
  if (Array.isArray(m.tools) && m.tools.length) {
    const tools = el('div', 'tools');
    m.tools.forEach((t) => tools.append(toolLine(t)));
    bubble.append(tools);
  }
  const text = el('div', '');
  appendRich(text, m.content || '');
  bubble.append(text);
  if (m.meta) bubble.append(el('span', 'meta', m.meta));
  row.append(bubble);
  els.messages.append(row);
  if (scroll) els.messages.scrollTop = els.messages.scrollHeight;
  return row;
}

function renderAll() {
  els.messages.innerHTML = '';
  if (!messages.length) {
    const empty = el('div', 'empty');
    empty.append(el('span', 'big', '☕🧣'));
    empty.append(
      document.createTextNode(
        'Halo! Aku Cocoa, teman AI pribadimu yang tinggal di Sprite. Cerita apa saja — aku akan mengingat hal-hal penting tentangmu dan menemanimu tiap hari.'
      )
    );
    els.messages.append(empty);
  } else {
    messages.forEach((m) => renderMessage(m));
  }
  els.messages.scrollTop = els.messages.scrollHeight;
}

function renderMemory(items) {
  els.memoryList.innerHTML = '';
  if (!items.length) {
    const li = el('li', 'empty-li', 'Belum ada yang diingat. Ceritakan sesuatu 🌟');
    els.memoryList.append(li);
    return;
  }
  items.forEach((m) => {
    const li = el('li');
    const grow = el('div', 'grow');
    const cat = el('span', 'cat', m.category || 'lainnya');
    grow.append(cat, document.createTextNode(m.text));
    grow.append(el('span', 'sub', 'dicatat ' + new Date(m.at).toLocaleString('id-ID', { timeZone: TZ })));
    const x = el('button', 'x', '×');
    x.type = 'button';
    x.title = 'Hapus';
    x.dataset.kind = 'memory';
    x.dataset.id = m.id;
    li.append(grow, x);
    els.memoryList.append(li);
  });
}

function renderReminders(items) {
  els.reminderList.innerHTML = '';
  if (!items.length) {
    els.reminderList.append(el('li', 'empty-li', 'Belum ada pengingat. 🎄'));
    return;
  }
  items.forEach((r) => {
    const li = el('li');
    const grow = el('div', 'grow');
    grow.append(document.createTextNode(r.text));
    grow.append(el('span', 'sub', '⏰ ' + (r.when_local || new Date(r.when).toLocaleString('id-ID', { timeZone: TZ }))));
    const x = el('button', 'x', '×');
    x.type = 'button';
    x.title = 'Hapus';
    x.dataset.kind = 'reminder';
    x.dataset.id = r.id;
    li.append(grow, x);
    els.reminderList.append(li);
  });
}

function renderBriefing(b) {
  if (b && b.date === todayWib() && b.text) {
    els.briefing.classList.remove('hidden');
    els.briefing.innerHTML = '';
    els.briefing.append(el('span', 'who', '🌅 Pesan Pagi dari Cocoa'));
    els.briefing.append(document.createTextNode(b.text));
  } else {
    els.briefing.classList.add('hidden');
  }
}

function renderChips(health) {
  els.chips.innerHTML = '';
  const add = (text, cls, title) => {
    const c = el('span', `chip ${cls || ''}`);
    c.append(el('i', 'dot'), document.createTextNode(text));
    if (title) c.title = title;
    els.chips.append(c);
  };
  const llm = (health.llm || [])[0];
  if (llm) add(`🧠 ${llm.name}`, 'ok', `LLM lewat connector Sprites (${llm.connector})`);
  const states = { connected: ['ok', 'tersambung'], restricted: ['warn', 'diblokir policy'], 'not-found': ['bad', 'tidak cocok'], unverified: ['warn', 'belum terverifikasi'], unconfigured: ['bad', 'belum diatur'], unknown: ['warn', 'tidak diketahui'] };
  (health.connectors || []).forEach((c) => {
    if (llm && c.key === llm.connector) return; // already shown as the LLM chip
    const [cls, word] = states[c.state] || states.unknown;
    add(`🔌 ${c.label} · ${word}`, cls, `Connector Sprites: ${c.id || '-'}`);
  });
  if (health.gateway && health.gateway !== 'ok') {
    add('🌐 gateway tak terjangkau', 'bad', health.gatewayError || '');
  }
}

/* -------------------------------- state -------------------------------- */

async function refreshState({ initial = false } = {}) {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) return;
    const st = await res.json();
    renderMemory(st.memory || []);
    renderReminders(st.reminders || []);
    renderBriefing(st.briefing);

    // Fire reminders that arrived while the page was open.
    let scrolled = false;
    (st.inbox || []).forEach((item) => {
      if (seenInbox.has(item.id)) return;
      seenInbox.add(item.id);
      save(SEEN_KEY, [...seenInbox].slice(-200));
      messages.push({ role: 'assistant', content: item.text, reminder: true, meta: 'pesan terjadwal dari Cocoa' });
      save(STORE_KEY, messages.slice(-60));
      renderAll();
      scrolled = true;
    });
    if (initial && !messages.length) renderAll();
    if (scrolled) els.messages.scrollTop = els.messages.scrollHeight;
  } catch {
    /* offline: keep showing what we have */
  }
}

async function refreshHealth() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return;
    renderChips(await res.json());
  } catch {
    /* ignore */
  }
}

/* --------------------------------- chat -------------------------------- */

function historyForApi() {
  return messages
    .filter((m) => !m.error && (m.role === 'user' || m.role === 'assistant'))
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content }));
}

function addTyping() {
  const row = el('div', 'msg assistant typing');
  const bubble = el('div', 'bubble');
  bubble.append(document.createTextNode('Cocoa sedang menyeduh'));
  const dots = el('span', 'dots');
  dots.innerHTML = '<i></i><i></i><i></i>';
  bubble.append(dots);
  row.append(bubble);
  els.messages.append(row);
  els.messages.scrollTop = els.messages.scrollHeight;
  return row;
}

async function send(text) {
  const clean = text.trim();
  if (!clean || busy) return;
  busy = true;
  els.send.disabled = true;
  els.input.value = '';
  const empty = els.messages.querySelector('.empty');
  if (empty) empty.remove();

  const history = historyForApi();
  messages.push({ role: 'user', content: clean });
  save(STORE_KEY, messages.slice(-60));
  renderMessage({ role: 'user', content: clean }, { scroll: true });

  const typing = addTyping();
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: clean, history }),
    });
    const data = await res.json().catch(() => ({}));
    typing.remove();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const meta = data.provider ? `lewat connector · ${data.model || data.provider}` : '';
    const msg = { role: 'assistant', content: data.reply || '…', tools: data.toolEvents || [], meta };
    messages.push(msg);
    save(STORE_KEY, messages.slice(-60));
    renderMessage(msg, { scroll: true });
    refreshState();
  } catch (err) {
    typing.remove();
    const msg = { role: 'assistant', content: `Duh, maaf — ada yang macet: ${err.message}`, error: true };
    messages.push(msg);
    save(STORE_KEY, messages.slice(-60));
    renderMessage(msg, { scroll: true });
    refreshHealth();
  } finally {
    busy = false;
    els.send.disabled = false;
    els.input.focus();
  }
}

/* ------------------------------- wire up ------------------------------- */

els.composer.addEventListener('submit', (e) => {
  e.preventDefault();
  send(els.input.value);
});

document.querySelectorAll('#suggestions button').forEach((btn) => {
  btn.addEventListener('click', () => {
    els.input.value = btn.dataset.say || '';
    send(els.input.value);
  });
});

els.messages.addEventListener('click', async (e) => {
  const btn = e.target.closest('button.x');
  if (!btn) return;
  const { kind, id } = btn.dataset;
  const path = kind === 'memory' ? `/api/memory/${encodeURIComponent(id)}` : `/api/reminders/${encodeURIComponent(id)}`;
  try {
    await fetch(path, { method: 'DELETE' });
    refreshState();
  } catch {
    /* ignore */
  }
});

els.memoryForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fact = els.memoryInput.value.trim();
  if (!fact) return;
  els.memoryInput.value = '';
  try {
    await fetch('/api/memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fact }),
    });
    refreshState();
  } catch {
    /* ignore */
  }
});

els.reminderForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = els.reminderInput.value.trim();
  const when = els.reminderWhen.value;
  if (!text || !when) return;
  els.reminderInput.value = '';
  try {
    await fetch('/api/reminders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, when: new Date(when).toISOString() }),
    });
    refreshState();
  } catch {
    /* ignore */
  }
});

renderAll();
load(SEEN_KEY, []).forEach((id) => seenInbox.add(id));
refreshState({ initial: true });
refreshHealth();
setInterval(() => {
  if (!document.hidden) refreshState();
}, 10_000);
setInterval(() => {
  if (!document.hidden) refreshHealth();
}, 60_000);
