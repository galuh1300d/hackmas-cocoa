// LOCAL DEVELOPMENT / TESTS ONLY. Emulates the Sprites connector gateway on
// your laptop so Cocoa can be tested before deploying to a Sprite.
//
// Two modes:
//   MOCK_MODE=proxy  (default) forwards to the real Groq / Exa APIs using keys
//                    from the environment. Never runs inside the Sprite.
//   MOCK_MODE=script fully offline, deterministic model + search replies for
//                    tests and local previews. No keys, no network.
//
//   MOCK_MODE=proxy MOCK_LLM_BASE=https://api.groq.com/openai/v1 MOCK_LLM_KEY=$GROQ_API_KEY \
//   MOCK_EXA_KEY=$EXA_API_KEY node scripts/dev-mock-gateway.mjs
//   MOCK_MODE=script MOCK_PORT=9999 node scripts/dev-mock-gateway.mjs
//
// Fault injection (both modes): MOCK_FAIL_LLM=1 → LLM 503, MOCK_FAIL_EXA=1 → Exa 500.
// Then start Cocoa with SPRITES_GATEWAY=http://127.0.0.1:9999/v1/gateway
import http from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 9999);
const MODE = process.env.MOCK_MODE || 'proxy';
const LLM_BASE = (process.env.MOCK_LLM_BASE || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
const LLM_KEY = process.env.MOCK_LLM_KEY || '';
const EXA_BASE = 'https://api.exa.ai';
const EXA_KEY = process.env.MOCK_EXA_KEY || '';

const CONNECTIONS = {
  connection: [
    { id: 'conn_mock_llm', provider: 'custom_api' },
    { id: 'conn_mock_exa', provider: 'exa' },
    { id: 'conn_mock_dg', provider: 'deepgram' },
    { id: 'conn_mock_pc', provider: 'pinecone' },
    { id: 'conn_mock_box', provider: 'box' },
  ],
};

async function proxy(res, url, headers, body) {
  const upstream = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  const text = await upstream.text();
  res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' });
  res.end(text);
}

function send(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function isoWib(ms) {
  return `${new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 19)}+07:00`;
}

/* ----------------------------- script mode ----------------------------- */

let callSeq = 0;
function toolCall(name, args) {
  callSeq++;
  return { id: `call_${callSeq}`, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

function scriptCompletion(body) {
  const messages = body.messages || [];
  const system = String((messages.find((m) => m.role === 'system') || {}).content || '');
  const id = /bahasa indonesia/i.test(system);
  const last = messages[messages.length - 1] || {};
  const toolNames = new Set((body.tools || []).map((t) => t.function && t.function.name));

  if (last.role === 'tool') {
    // Summarise the tool results from this turn (all tool messages after the last user message).
    let start = messages.length - 1;
    while (start > 0 && messages[start - 1].role === 'tool') start--;
    const results = [];
    for (let i = start; i < messages.length; i++) {
      try {
        results.push(JSON.parse(messages[i].content));
      } catch {
        /* ignore */
      }
    }
    const parts = [];
    for (const r of results) {
      if (!r) continue;
      if (r.saved && r.ok) parts.push(id ? `Sudah kucatat di memoriku: ${r.saved.text}.` : `Got it — I'll remember that: ${r.saved.text}.`);
      if (r.reminder && r.ok) {
        parts.push(
          id
            ? `Pengingat dipasang untuk ${r.when_local}. Kamu boleh menutup tab ini dan kembali nanti — aku menjaganya di Sprite-ku.`
            : `Reminder set for ${r.when_local}. You can close this tab and come back — I'll keep it on my Sprite.`
        );
      }
      if (Array.isArray(r.results)) {
        if (r.results.length) {
          const first = r.results[0];
          parts.push(
            id
              ? `Ini yang kutemukan lewat Exa: ${first.title} (${first.url}).`
              : `I found this via Exa: ${first.title} (${first.url}).`
          );
        } else {
          parts.push(id ? 'Pencariannya tidak menemukan hasil yang berguna.' : "The search didn't turn up anything useful.");
        }
      }
      if (r.document && r.ok && typeof r.text === 'string') {
        const flat = String(r.text).replace(/\s+/g, ' ').trim().slice(0, 140);
        parts.push(
          id
            ? `Aku sudah membaca dokumen ${r.document.name}: ${flat}`
            : `I read ${r.document.name}: ${flat}`
        );
      }
      if (r.ok && r.file && r.folder && r.document && typeof r.document.id === 'string') {
        parts.push(
          id
            ? `Sudah kusimpan ke arsip Box di folder ${r.folder.name}: ${r.file.name}.`
            : `Saved to the Box archive in the ${r.folder.name} folder: ${r.file.name}.`
        );
      }
      if (r.ok && Array.isArray(r.files)) {
        const names = r.files.map((f) => f.name).join(', ');
        const where = r.scope === 'search' ? (id ? `hasil pencarian Box "${r.query}"` : `Box search "${r.query}"`) : id ? `folder Box ${r.folder ? r.folder.name : ''}` : `the Box folder ${r.folder ? r.folder.name : ''}`;
        parts.push(
          id
            ? `Di ${where} ada ${r.count} file${names ? ': ' + names : ''}.`
            : `In ${where} there ${r.count === 1 ? 'is' : 'are'} ${r.count} file${r.count === 1 ? '' : 's'}${names ? ': ' + names : ''}.`
        );
      }
      if (r.ok && r.file && typeof r.text === 'string' && r.document === undefined) {
        const flat = String(r.text).replace(/\s+/g, ' ').trim().slice(0, 140);
        parts.push(
          id
            ? `Dari file Box ${r.file.name}: ${flat}`
            : `From the Box file ${r.file.name}: ${flat}`
        );
      }
      if (r.document && r.ok && typeof r.text !== 'string') {
        parts.push(
          id
            ? `Sudah kubuatkan file ${r.document.name} (${r.document.title}). Klik kartu Dokumen di bawah untuk mengunduhnya.`
            : `Done — I made ${r.document.name} (${r.document.title}). Click the Documents card to download it.`
        );
      }
      if (Array.isArray(r.matches)) {
        if (r.matches.length) {
          const first = r.matches[0];
          parts.push(
            id
              ? `Dari ingatan semantikku: ${first.text}`
              : `From my semantic memory: ${first.text}`
          );
        } else {
          parts.push(id ? 'Aku belum menemukan ingatan yang cocok tentang itu.' : "I couldn't find a matching memory for that yet.");
        }
      }
      if (r.render && r.ok) {
        parts.push(
          id
            ? `Siap! Aku render video 3D-mu di Blender Cycles sekarang — kartunya menghitung frame sendiri, dan videonya langsung main begitu selesai.`
            : `On it! Blender Cycles is rendering your 3D clip now — the card counts frames and plays the video the moment it's done.`
        );
      }
      if (r.ok === false && r.error) parts.push(String(r.error));
    }
    return { role: 'assistant', content: parts.join(' ') || (id ? 'Selesai!' : 'All done!') };
  }

  const text = String(last.content || '');
  const lower = text.toLowerCase();

  // A message with an attached document: read it through the tool (the inline
  // copy may be truncated), and make a new file only when the typed ask says so.
  if (/Attached document \[/.test(text)) {
    const typed = text.split('\n\nThe user attached')[0] || text;
    const tl = typed.toLowerCase();
    const attachedCalls = [];
    const attachedId = /\[(d_[a-z0-9]+)\]\s*"/.exec(text);
    if (toolNames.has('read_document')) {
      attachedCalls.push(toolCall('read_document', attachedId ? { document_id: attachedId[1], offset: 0, limit: 1500 } : { offset: 0, limit: 1500 }));
    }
    const asksWord = toolNames.has('make_document') && /\b(word|docx|doc)\b/.test(tl);
    const asksExcel = toolNames.has('make_document') && /\b(excel|xlsx|spreadsheet)\b/.test(tl);
    const asksPdf = toolNames.has('make_document') && /\bpdf\b/.test(tl);
    const asksPptx = toolNames.has('make_document') && /\b(pptx|ppt|powerpoint|presentation|presentasi|slide|slides|deck)\b/.test(tl);
    if (asksPptx && !asksExcel && !asksPdf && !asksWord) {
      attachedCalls.push(
        toolCall('make_document', {
          kind: 'pptx',
          title: id ? 'Presentasi Dokumen' : 'Document Deck',
          slides: id
            ? [{ title: 'Dokumen Ini', subtitle: 'Ringkasan singkat', bullets: [] }, { title: 'Poin Penting', bullets: ['Kopi hangat', 'Susu', 'Gula'] }]
            : [{ title: 'This Document', subtitle: 'A short summary', bullets: [] }, { title: 'Key Points', bullets: ['Warm coffee', 'Milk', 'Sugar'] }],
        })
      );
    } else if (asksExcel) {
      attachedCalls.push(
        toolCall('make_document', {
          kind: 'xlsx',
          title: id ? 'Anggaran Mingguan' : 'Weekly Budget',
          sheet_name: id ? 'Anggaran' : 'Budget',
          columns: id ? ['Pos', 'Jumlah'] : ['Item', 'Amount'],
          rows: id ? [['Kopi', 30000], ['Susu', 20000], ['Total', 50000]] : [['Coffee', 30], ['Milk', 20], ['Total', 50]],
        })
      );
    } else if (asksPdf) {
      attachedCalls.push(toolCall('make_document', { kind: 'pdf', title: id ? 'Ringkasan Dokumen' : 'Document Summary', content: id ? '## Ringkasan\n- Kopi hangat\n- Susu\n- Gula' : '## Summary\n- Warm coffee\n- Milk\n- Sugar' }));
    } else if (asksWord) {
      attachedCalls.push(toolCall('make_document', { kind: 'docx', title: id ? 'Ringkasan Dokumen' : 'Document Summary', content: id ? '## Ringkasan\n- Kopi hangat\n- Susu\n- Gula' : '## Summary\n- Warm coffee\n- Milk\n- Sugar' }));
    }
    if (attachedCalls.length) return { role: 'assistant', content: '', tool_calls: attachedCalls };
  }
  // The morning briefing prompt.
  if (lower.includes('morning message')) {
    return {
      role: 'assistant',
      content: id
        ? 'Selamat pagi! ☕ Hari ini lembaran baru yang hangat — mulai dengan satu hal kecil yang ingin kamu selesaikan. Aku menyimpan semua pengingatmu dengan aman di Sprite-ku.'
        : 'Good morning! ☕ A warm fresh page is waiting today — start with one small thing you truly want to finish. I am keeping all your reminders safe on my Sprite.',
    };
  }

  const calls = [];
  // Blender renders (scripted): "bikin video 3D di Blender", "render ulang, kameranya pelanin".
  if (toolNames.has('render_blender') && /\b(blender|render|video 3d|video 3-d|3d video|kamera)\b/.test(lower)) {
    const slow = /\b(pelan|pelanin|slower|slow|lambat|lembut)\b/.test(lower);
    const fast = /\b(cepat|cepet|fast|faster|kencang)\b/.test(lower);
    const title = id ? 'Cocoa dan sweater rajutan' : 'Cocoa and her knitted sweater';
    return { role: 'assistant', content: '', tool_calls: [toolCall('render_blender', { title, camera: slow ? 'slow' : fast ? 'fast' : 'normal' })] };
  }
  // Box archive intents (scripted): save the newest document, list, search or read a file.
  const mentionsBox = /\bbox\b/.test(lower);
  const boxAsk = mentionsBox && (toolNames.has('save_to_box') || toolNames.has('box_files') || toolNames.has('box_read'));
  const asksBoxSave = boxAsk && toolNames.has('save_to_box') && /\b(save|simpan|arsip|archive|upload|store|backup|back)\b/.test(lower);
  const asksBoxRead = boxAsk && !asksBoxSave && toolNames.has('box_read') && /\b(read|baca|open|buka)\b/.test(lower);
  const asksBoxSearch = boxAsk && !asksBoxSave && !asksBoxRead && toolNames.has('box_files') && /\b(search|cari|find|temukan|look)\b/.test(lower);
  const asksBoxList = boxAsk && !asksBoxSave && !asksBoxRead && !asksBoxSearch && toolNames.has('box_files') && /\b(list|what|isi|show|tampilkan|lihat|ada|daftar|files?)\b/.test(lower);
  if (asksBoxSave) return { role: 'assistant', content: '', tool_calls: [toolCall('save_to_box', {})] };
  if (asksBoxSearch) {
    const qm = text.match(/\b(?:for|about|tentang|cari|carikan|find|temukan)\s+(.+?)(?:[?.!]|\s+in\s+|\s+di\s+|\s+from\s+|\s+dari\s+)?$/i);
    const q = (qm && qm[1] ? qm[1] : text).replace(/\bbox\b/gi, '').trim().slice(0, 60) || text.slice(0, 60);
    return { role: 'assistant', content: '', tool_calls: [toolCall('box_files', { query: q })] };
  }
  if (asksBoxRead) {
    const skip = new Set(['read', 'baca', 'open', 'buka', 'from', 'dari', 'the', 'my', 'box', 'file', 'berkas', 'please', 'tolong', 'me', 'what', 'is', 'in', 'di', 'yang', 'ada', 'isi', 'and', 'dan', 'itu', 'that']);
    const words = (lower.match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !skip.has(w));
    const hit = boxMockState.files.find((f) => words.some((w) => f.name.toLowerCase().includes(w))) || boxMockState.files.find((f) => /\.(txt|md|docx|xlsx|pptx|pdf|json|csv)$/i.test(f.name) && !/foto\.png/.test(f.name)) || boxMockState.files.at(-1);
    return { role: 'assistant', content: '', tool_calls: [toolCall('box_read', hit ? { file_id: hit.id } : { file_id: '0' })] };
  }
  if (asksBoxList) return { role: 'assistant', content: '', tool_calls: [toolCall('box_files', {})] };
  const isRecipe = /recipe|resep/.test(lower);
  // Document requests (scripted): a real make_document call in the requested format.
  const wantsDoc =
    toolNames.has('make_document') &&
    /\b(document|dokumen|word|docx|excel|xlsx|spreadsheet|pptx|ppt|powerpoint|presentasi|presentation|slide|slides|deck|pdf|file|berkas|surat|laporan|report)\b|tabel|table/.test(lower) &&
    !/what do you remember|apa aja yang kamu ingat|apa yang kamu ingat/.test(lower);
  const wantsSearch = !wantsDoc && (isRecipe || /web_search|search|berita|news|fly\.io|look up|cari tahu|carikan/.test(lower));
  const wantsReminder = /remind|ingatkan|pengingat|reminder/.test(lower);
  const secondsMatch = lower.match(/(\d+)\s*(seconds?|detik)/);
  const minutesMatch = lower.match(/(\d+)\s*(minutes?|menit)/);
  const asksRecall = /what do you remember|apa aja yang kamu ingat|apa yang kamu ingat|recall|semantic memory|ingatan semantik/.test(lower);
  const wantsMemory = /remember|ingat/i.test(lower) && !asksRecall;

  if (asksRecall && toolNames.has('recall_memory') && !wantsDoc && !wantsSearch) {
    return { role: 'assistant', content: '', tool_calls: [toolCall('recall_memory', { query: text.slice(0, 200), top_k: 4 })] };
  }

  if (wantsMemory && toolNames.has('remember')) {
    let fact = text;
    const m = text.match(/remember(?:\s+that|\s+ya)?[:,\s]+(.+?)(?:\.\s|$)/i);
    if (m && m[1]) fact = m[1].trim();
    if (/kayu manis/.test(lower) && /cokelat/.test(lower)) fact = id ? 'Suka kayu manis di cokelat panas.' : 'Likes cinnamon in their hot cocoa.';
    calls.push(toolCall('remember', { fact: fact.slice(0, 200), category: /cinnamon|kayu manis|cocoa|cokelat|suka|like|favorite|favourite/.test(lower) ? 'preference' : 'other' }));
  }
  if (wantsReminder && toolNames.has('set_reminder')) {
    let ms = 60 * 1000;
    if (secondsMatch) ms = Number(secondsMatch[1]) * 1000;
    else if (minutesMatch) ms = Number(minutesMatch[1]) * 60 * 1000;
    if (/20\s*(seconds?|detik)/.test(lower)) ms = 20 * 1000;
    const isStir = /stir|aduk/.test(lower);
    const reminderText = isStir ? (id ? 'Aduk cokelat panasmu' : 'Stir your cocoa') : id ? text.replace(/^.*?(ingatkan|pengingat|reminder)[^a-z]*/i, '').slice(0, 120) || 'Pengingat' : text.slice(0, 120);
    calls.push(toolCall('set_reminder', { text: reminderText, when_iso: isoWib(Date.now() + ms) }));
  }
  if (wantsSearch && toolNames.has('web_search')) {
    const q = isRecipe ? (id ? 'resep cokelat panas' : 'hot cocoa recipe') : text.slice(0, 120);
    calls.push(toolCall('web_search', { query: q, num_results: 3 }));
  }
  if (wantsDoc) {
    const isPptx = /\b(pptx|ppt|powerpoint|presentasi|presentation|slide|slides|deck)\b/.test(lower) && !/\bpdf\b|\bword\b|docx|excel|xlsx/.test(lower);
    const isXlsx = /excel|xlsx|spreadsheet|belanja|grocery|budget|anggaran|tabel|table/.test(lower) && !/\bpdf\b|\bword\b|docx|\bpptx\b|\bppt\b|powerpoint|presentasi|presentation|\bslides?\b|\bdeck\b/.test(lower);
    const isPdf = /\bpdf\b/.test(lower) && !isXlsx && !isPptx;
    if (isPptx) {
      calls.push(
        toolCall('make_document', {
          kind: 'pptx',
          title: id ? 'Presentasi Kopi Nusantara' : 'Kopi Nusantara Deck',
          filename: id ? 'presentasi-kopi-nusantara' : 'kopi-nusantara-deck',
          slides: id
            ? [
                { title: 'Kopi Nusantara', subtitle: 'Presentasi singkat 2027', bullets: [] },
                { title: 'Masalah', bullets: ['Kedai sulit dapat biji segar', 'Petani menjual murah'] },
                { title: 'Solusi', bullets: ['Langganan biji mingguan', 'Sumber langsung dari petani'] },
                { title: 'Terima kasih', subtitle: 'Ada pertanyaan?', bullets: [] },
              ]
            : [
                { title: 'Kopi Nusantara', subtitle: 'A short deck for 2027', bullets: [] },
                { title: 'The Problem', bullets: ['Cafés struggle to get fresh beans', 'Farmers sell too cheaply'] },
                { title: 'Our Solution', bullets: ['A weekly roasted-bean subscription', 'Direct sourcing from farmers'] },
                { title: 'Thank you', subtitle: 'Any questions?', bullets: [] },
              ],
        })
      );
    } else if (isXlsx) {
      calls.push(
        toolCall('make_document', {
          kind: 'xlsx',
          title: id ? 'Belanja Mingguan' : 'Weekly Groceries',
          sheet_name: id ? 'Belanja' : 'Groceries',
          columns: id ? ['Barang', 'Jumlah', 'Harga'] : ['Item', 'Qty', 'Price'],
          rows: id
            ? [['Susu', 2, 18000], ['Kakao', 1, 25000], ['Kayu manis', 1, 12000], ['Total', 4, 55000]]
            : [['Milk', 2, 3], ['Cocoa', 1, 5], ['Cinnamon', 1, 2], ['Total', 4, 10]],
        })
      );
    } else {
      const content = id
        ? '## Bahan\n- 2 sdm bubuk kakao\n- 250 ml susu\n- 1 sdt gula\n\n## Cara membuat\nPanaskan susu, aduk kakao dan gula. Tambahkan kayu manis — hangat & enak!\n\nSelamat menikmati.'
        : '## Ingredients\n- 2 tbsp cocoa powder\n- 250 ml milk\n- 1 tsp sugar\n\n## Method\nWarm the milk, whisk in cocoa and sugar. Add a pinch of cinnamon — warm & cozy!\n\nEnjoy.';
      const args = isPdf
        ? {
            kind: 'pdf',
            title: isRecipe ? (id ? 'Resep Cokelat Panas' : 'Hot Cocoa Recipe') : id ? 'Catatan Cocoa' : 'Cocoa Notes',
            filename: isRecipe ? (id ? 'resep-cokelat-panas' : 'hot-cocoa-recipe') : 'cocoa-notes',
            content,
          }
        : {
            kind: 'docx',
            title: isRecipe ? (id ? 'Resep Cokelat Panas' : 'Hot Cocoa Recipe') : id ? 'Catatan Cocoa' : 'Cocoa Notes',
            content,
          };
      calls.push(toolCall('make_document', args));
    }
  }
  if (calls.length) return { role: 'assistant', content: '', tool_calls: calls };

  if (id) {
    return {
      role: 'assistant',
      content: 'Halo! Aku Cocoa, teman kecilmu di Sprite ini. Ceritakan sesuatu yang ingin kamu ingat, atau minta aku memasang pengingat — nanti aku rajut di sweater-ku. ☕',
    };
  }
  return {
    role: 'assistant',
    content: 'Hi! I am Cocoa, your little companion on this Sprite. Tell me something worth remembering, or ask me for a reminder — I will knit it onto my sweater. ☕',
  };
}

function scriptExa(sub, body) {
  if (sub === 'search') {
    const q = String(body.query || '');
    if (/noresult|fail|kosong/.test(q.toLowerCase())) return { results: [] };
    return {
      results: [
        {
          title: 'Classic Hot Cocoa Recipe',
          url: 'https://cocoa.example.com/recipes/classic-hot-cocoa',
          publishedDate: '2026-12-01',
          text: 'Warm up with a rich hot cocoa: whisk cocoa powder with milk, a pinch of salt and a little sugar, then top with marshmallows.',
        },
        {
          title: 'Sprites by Fly.io — docs',
          url: 'https://fly.io/docs/sprites/',
          publishedDate: null,
          text: 'Sprites are persistent cloud computers that sleep when idle and wake on demand. Connectors attach credentials that never enter the Sprite.',
        },
      ],
    };
  }
  const url = (body.urls && body.urls[0]) || 'https://cocoa.example.com/recipes/classic-hot-cocoa';
  return { results: [{ url, title: 'Classic Hot Cocoa Recipe', text: 'Warm up with a rich hot cocoa: whisk cocoa powder with milk, a pinch of salt and a little sugar, then top with marshmallows.' }] };
}

/* ----------------------------- request log ----------------------------- */
// Script mode only: an in-memory ring of what the server sent to the simulated
// connectors, so tests can prove what did (and did not) leave the Sprite.
// Never enabled in proxy mode, never written to disk.
const REQUESTS = [];
let requestSeq = 0;
function record(entry) {
  if (MODE !== 'script') return;
  REQUESTS.push({ seq: ++requestSeq, at: Date.now(), ...entry });
  if (REQUESTS.length > 200) REQUESTS.splice(0, REQUESTS.length - 200);
}

/* --------------------------- voice & memory mocks --------------------------- */
// Script mode: deterministic Deepgram + Pinecone stand-ins so the voice and
// semantic-memory paths can be tested offline. Nothing here is used on a Sprite.

const DG_BYTES = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(4096, 0x2a)]);
const PC_DIM = 1024;
const PC_STORE = new Map(); // namespace -> Map(id -> { values, metadata })

function scriptTranscript(lang, raw) {
  if (/silence/i.test(raw)) return '';
  if (lang === 'id') return 'Ingat aku suka kayu manis di cokelat panas.';
  return 'Remember I like cinnamon in my hot cocoa.';
}

function mockDeepgram(res, p, query, raw) {
  const sub = p.split('/conn_mock_dg/')[1] || '';
  if (sub.startsWith('v1/listen') || sub.startsWith('listen')) {
    const lang = query.get('language') === 'id' ? 'id' : 'en';
    const transcript = scriptTranscript(lang, raw);
    if (MODE === 'script') record({ connector: 'deepgram', path: 'listen', model: query.get('model'), language: lang, bytes: Buffer.byteLength(raw) });
    return send(res, 200, {
      metadata: { duration: Math.max(0.5, Math.round(Buffer.byteLength(raw) / 4000) / 10) },
      results: { channels: [{ alternatives: [{ transcript, confidence: transcript ? 0.98 : 0 }] }] },
    });
  }
  if (sub.startsWith('v1/speak') || sub.startsWith('v2/speak') || sub.startsWith('speak')) {
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      /* ignore */
    }
    const model = query.get('model') || '';
    // Flux voices live on /v2/speak; asking for one on /v1 is the live error we saw.
    if (sub.startsWith('v1/speak') && /^flux-/i.test(model)) {
      return send(res, 400, { err_code: 'V2_MODEL_ON_V1_SPEAK_ENDPOINT', err_msg: 'Flux models are not supported on the `/v1/speak` endpoint' });
    }
    if (MODE === 'script') record({ connector: 'deepgram', path: 'speak', api: sub.startsWith('v2/speak') ? 'v2' : 'v1', model, text: String(body.text || '') });
    res.writeHead(200, { 'content-type': 'audio/mpeg' });
    return res.end(DG_BYTES);
  }
  return send(res, 404, { error: 'mock deepgram: unknown endpoint' });
}

/* --------------------------- Groq voice stand-ins --------------------------- */
// Script mode: Whisper + Orpheus stand-ins on the Groq (`llm`) connector so the
// English voice loop (Groq listen → Coarena reply → Groq speak) is testable
// offline. Proxy mode forwards to the real Groq audio endpoints.
const GROQ_WAV = (() => {
  const pcm = Buffer.alloc(4096, 0x11);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(8000, 24);
  h.writeUInt32LE(8000 * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
})();

/** Minimal multipart/form-data reader for the Whisper upload (fields + file). */
function parseFormFields(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType || ''));
  const boundary = m && (m[1] || m[2] || '').trim();
  if (!boundary) return { fields: {}, file: null, filename: '' };
  const marker = Buffer.from(`--${boundary}`);
  const fields = {};
  let file = null;
  let filename = '';
  let pos = buf.indexOf(marker);
  while (pos !== -1) {
    const start = pos + marker.length;
    if (buf.subarray(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(marker, start);
    if (next === -1) break;
    let part = buf.subarray(start, next);
    if (part.subarray(0, 2).toString() === '\r\n') part = part.subarray(2);
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2);
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = part.subarray(0, sep).toString('utf8');
      const data = part.subarray(sep + 4);
      const nameM = /name="([^"]+)"/.exec(head);
      const fileM = /filename="([^"]*)"/.exec(head);
      if (nameM) {
        if (fileM) {
          file = data;
          filename = fileM[1];
        } else {
          fields[nameM[1]] = data.toString('utf8').trim();
        }
      }
    }
    pos = next;
  }
  return { fields, file, filename };
}

async function mockGroqAudio(req, res, sub, rawBuf) {
  if (sub.startsWith('audio/transcriptions')) {
    const { fields, file, filename } = parseFormFields(rawBuf, req.headers['content-type']);
    const lang = fields.language === 'id' ? 'id' : 'en';
    const audio = file || Buffer.alloc(0);
    if (MODE === 'script') {
      const transcript = scriptTranscript(lang, audio);
      record({ connector: 'llm', path: 'transcribe', model: fields.model || '', language: lang, filename, bytes: audio.length, format: fields.response_format || '' });
      const verbose = /verbose/i.test(fields.response_format || '');
      return send(
        res,
        200,
        verbose
          ? { text: transcript, duration: Math.max(0.5, Math.round(audio.length / 4000) / 10), language: lang, segments: [] }
          : { text: transcript, x_groq: { id: 'mock-groq-stt' } }
      );
    }
    const upstream = await fetch(`${LLM_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${LLM_KEY}`, 'content-type': req.headers['content-type'] || '' },
      body: rawBuf,
    });
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' });
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  }
  // audio/speech
  let body = {};
  try {
    body = JSON.parse(rawBuf.toString('utf8') || '{}');
  } catch {
    /* ignore */
  }
  if (MODE === 'script') {
    record({ connector: 'llm', path: 'speak', model: body.model || '', voice: body.voice || '', text: String(body.input || ''), format: body.response_format || '' });
    res.writeHead(200, { 'content-type': 'audio/wav' });
    return res.end(GROQ_WAV);
  }
  const upstream = await fetch(`${LLM_BASE}/audio/speech`, {
    method: 'POST',
    headers: { authorization: `Bearer ${LLM_KEY}`, 'content-type': 'application/json' },
    body: rawBuf,
  });
  res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'audio/wav' });
  return res.end(Buffer.from(await upstream.arrayBuffer()));
}

/** Tiny bag-of-words embedding: shared words mean high cosine similarity. */
function scriptEmbed(text) {
  const v = new Array(PC_DIM).fill(0);
  const words = String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const w of words) {
    let h = 5381;
    for (let i = 0; i < w.length; i++) h = ((h * 33) ^ w.charCodeAt(i)) >>> 0;
    v[h % PC_DIM] += 1;
  }
  const norm = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

function cosine(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] * b[i];
  return d;
}

function mockPinecone(res, p, body) {
  if (p.endsWith('/embed') || p.includes('/embed?')) {
    const text = ((body.inputs && body.inputs[0] && body.inputs[0].text) || '').toString();
    if (MODE === 'script') record({ connector: 'pinecone', path: 'embed', model: body.model, text, inputType: body.parameters && body.parameters.input_type });
    return send(res, 200, { model: body.model, data: [{ values: scriptEmbed(text) }] });
  }
  const m = /\/indexes\/[^/]+\/(vectors\/upsert|query|vectors\/delete)$/.exec(p);
  if (!m) return send(res, 404, { error: 'mock pinecone: unknown endpoint' });
  const op = m[1];
  const ns = String(body.namespace || '');
  if (!PC_STORE.has(ns)) PC_STORE.set(ns, new Map());
  const table = PC_STORE.get(ns);
  if (op === 'vectors/upsert') {
    for (const vec of body.vectors || []) table.set(String(vec.id), { values: vec.values, metadata: vec.metadata || {} });
    if (MODE === 'script') record({ connector: 'pinecone', path: 'upsert', namespace: ns, ids: (body.vectors || []).map((v) => String(v.id)) });
    return send(res, 200, { upsertedCount: (body.vectors || []).length });
  }
  if (op === 'query') {
    const topK = Number(body.topK) || 4;
    const matches = [...table.entries()]
      .map(([id, row]) => ({ id, score: Math.round(cosine(row.values, body.vector || []) * 1e6) / 1e6, metadata: row.metadata }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .filter((x) => x.score > 0);
    if (MODE === 'script') record({ connector: 'pinecone', path: 'query', namespace: ns, topK, ids: matches.map((x) => x.id) });
    return send(res, 200, { matches });
  }
  // vectors/delete
  if (body.deleteAll) {
    table.clear();
  } else {
    for (const id of body.ids || []) table.delete(String(id));
  }
  if (MODE === 'script') record({ connector: 'pinecone', path: 'delete', namespace: ns, ids: body.deleteAll ? '*' : (body.ids || []).map(String) });
  return send(res, 200, {});
}

/* --------------------------------- box mock --------------------------------- */
// Script mode (and proxy mode for tests): an in-memory Box account behind the
// Box connector so save_to_box / box_files / box_read can be exercised offline.

const boxMockState = { folders: [], files: [], nextId: 900000 };

function parseMultipart(rawBuf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || '');
  if (!m) return [];
  const boundary = Buffer.from(`--${m[1] || m[2]}`);
  const parts = [];
  let idx = rawBuf.indexOf(boundary);
  while (idx !== -1) {
    const start = idx + boundary.length;
    if (rawBuf.subarray(start, start + 2).toString('latin1') === '--') break;
    const next = rawBuf.indexOf(boundary, start);
    if (next === -1) break;
    let chunk = rawBuf.subarray(start + 2, next);
    if (chunk.subarray(-2).toString('latin1') === '\r\n') chunk = chunk.subarray(0, -2);
    const sep = chunk.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = chunk.subarray(0, sep).toString('utf8');
      const name = (/name="([^"]+)"/.exec(head) || [])[1] || '';
      const filename = (/filename="([^"]*)"/.exec(head) || [])[1] || null;
      parts.push({ name, filename, body: chunk.subarray(sep + 4) });
    }
    idx = next;
  }
  return parts;
}

function mockBox(req, res, p, query, rawBuf) {
  const sub = '/' + (p.split('/conn_mock_box/')[1] || '');
  const method = req.method;
  const json = (status, obj) => send(res, status, obj);
  const nowIso = () => new Date().toISOString();
  let m = /^\/2\.0\/folders\/([^/]+)\/items$/.exec(sub);
  if (method === 'GET' && m) {
    const fid = decodeURIComponent(m[1]);
    const entries = [
      ...boxMockState.folders.filter((f) => f.parent === fid).map((f) => ({ id: f.id, type: 'folder', name: f.name })),
      ...boxMockState.files.filter((f) => f.parent === fid).map((f) => ({ id: f.id, type: 'file', name: f.name, size: f.bytes.length, modified_at: f.modified_at })),
    ];
    if (MODE === 'script') record({ connector: 'box', path: 'folder_items', folder: fid });
    return json(200, { total_count: entries.length, entries });
  }
  if (method === 'POST' && sub === '/2.0/folders') {
    let body = {};
    try { body = JSON.parse(rawBuf.toString('utf8') || '{}'); } catch { /* ignore */ }
    const f = { id: String(++boxMockState.nextId), name: String(body.name || 'Cocoa'), parent: String((body.parent && body.parent.id) || '0') };
    boxMockState.folders.push(f);
    if (MODE === 'script') record({ connector: 'box', path: 'folder_create', name: f.name, parent: f.parent });
    return json(201, { id: f.id, type: 'folder', name: f.name, parent: { id: f.parent } });
  }
  if (method === 'GET' && sub === '/2.0/search') {
    const q = (query.get('query') || '').toLowerCase();
    const hits = [
      ...boxMockState.folders.map((f) => ({ id: f.id, type: 'folder', name: f.name })),
      ...boxMockState.files.map((f) => ({ id: f.id, type: 'file', name: f.name, size: f.bytes.length, modified_at: f.modified_at })),
    ].filter((e) => e.name.toLowerCase().includes(q));
    if (MODE === 'script') record({ connector: 'box', path: 'search', query: q, hits: hits.length });
    return json(200, { total_count: hits.length, entries: hits });
  }
  if (method === 'POST' && sub === '/upload/files/content') {
    const parts = parseMultipart(rawBuf, req.headers['content-type'] || '');
    let attrs = {};
    try { attrs = JSON.parse((parts.find((x) => x.name === 'attributes') || {}).body?.toString('utf8') || '{}'); } catch { /* ignore */ }
    const filePart = parts.find((x) => x.name === 'file');
    const entry = {
      id: String(++boxMockState.nextId),
      name: String(attrs.name || (filePart && filePart.filename) || 'file'),
      parent: String((attrs.parent && attrs.parent.id) || '0'),
      bytes: Buffer.from(filePart ? filePart.body : []),
      modified_at: nowIso(),
    };
    boxMockState.files.push(entry);
    if (MODE === 'script') record({ connector: 'box', path: 'upload', name: entry.name, folder: entry.parent, bytes: entry.bytes.length });
    return json(201, { total_count: 1, entries: [{ id: entry.id, type: 'file', name: entry.name, size: entry.bytes.length, modified_at: entry.modified_at }] });
  }
  m = /^\/2\.0\/files\/([^/]+)$/.exec(sub);
  if (method === 'GET' && m) {
    const f = boxMockState.files.find((x) => x.id === decodeURIComponent(m[1]));
    if (!f) return json(404, { type: 'error', status: 404, code: 'not_found' });
    return json(200, { type: 'file', id: f.id, name: f.name, size: f.bytes.length, modified_at: f.modified_at });
  }
  m = /^\/2\.0\/files\/([^/]+)\/content$/.exec(sub);
  if (method === 'GET' && m) {
    const f = boxMockState.files.find((x) => x.id === decodeURIComponent(m[1]));
    if (!f) return json(404, { type: 'error', status: 404, code: 'not_found' });
    if (MODE === 'script') record({ connector: 'box', path: 'download', file: f.id, name: f.name });
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    return res.end(f.bytes);
  }
  return json(403, { error: 'endpoint is not supported by the Box connector' });
}

/* -------------------------------- server ------------------------------- */

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (req.method === 'GET' && p === '/v1/gateway/list') return send(res, 200, { connections: CONNECTIONS.connection, restricted: [], available: [] });
    if (req.method === 'GET' && p === '/__mock/box' && MODE === 'script') {
      return send(res, 200, {
        folders: boxMockState.folders,
        files: boxMockState.files.map((f) => ({ id: f.id, name: f.name, parent: f.parent, size: f.bytes.length })),
      });
    }
    if (p === '/__mock/requests' && MODE === 'script') {
      if (req.method === 'DELETE') {
        REQUESTS.length = 0;
        return send(res, 200, { ok: true });
      }
      const since = Number(url.searchParams.get('since') || 0);
      return send(res, 200, { mode: MODE, requests: REQUESTS.filter((r) => r.seq > since) });
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBuf = Buffer.concat(chunks);
    const raw = rawBuf.toString('utf8');

    if (p.includes('/conn_mock_llm/')) {
      const llmSub = p.split('/conn_mock_llm/')[1] || '';
      if (llmSub.startsWith('audio/')) return mockGroqAudio(req, res, llmSub, rawBuf);
      if (process.env.MOCK_FAIL_LLM === '1') return send(res, 503, { error: { message: 'mock: model provider unavailable' } });
      if (MODE === 'script') {
        let body = {};
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          /* ignore */
        }
        record({
          connector: 'llm',
          messages: (body.messages || []).map((m) => ({ role: m.role, content: String(m.content || '') })),
          toolNames: (body.tools || []).map((t) => t.function && t.function.name).filter(Boolean),
          hasTools: (body.tools || []).length > 0,
        });
        // Groq gpt-oss-120b does this for real: a follow-up that drops the tool
        // list after tool results gets HTTP 400 when the model still wants a
        // tool ("Tool choice is none, but model called a tool"). Mirror it so
        // the e2e run catches an agent loop that wraps up without tools.
        const lastMsg = (body.messages || [])[body.messages.length - 1] || {};
        if (lastMsg.role === 'tool' && !(body.tools || []).length) {
          return send(res, 400, { error: { message: 'Tool choice is none, but model called a tool' } });
        }
        return send(res, 200, {
          id: `mock-${Date.now()}`,
          choices: [{ index: 0, message: scriptCompletion(body), finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
        });
      }
      return proxy(res, `${LLM_BASE}/chat/completions`, { authorization: `Bearer ${LLM_KEY}` }, raw);
    }
    if (p.includes('/conn_mock_exa/')) {
      if (process.env.MOCK_FAIL_EXA === '1') return send(res, 500, { error: 'mock: search connector unavailable' });
      const sub = p.split('/conn_mock_exa/')[1] || 'search';
      if (MODE === 'script') {
        let body = {};
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          /* ignore */
        }
        record({ connector: 'exa', path: sub, body });
        return send(res, 200, scriptExa(sub, body));
      }
      return proxy(res, `${EXA_BASE}/${sub}`, { 'x-api-key': EXA_KEY }, raw);
    }
    if (p.includes('/conn_mock_dg/')) {
      return mockDeepgram(res, p, url.searchParams, raw);
    }
    if (p.includes('/conn_mock_box/')) {
      return mockBox(req, res, p, url.searchParams, rawBuf);
    }
    if (p.includes('/conn_mock_pc/')) {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        /* ignore */
      }
      return mockPinecone(res, p, body);
    }
    send(res, 404, { error: 'mock gateway: no such connector' });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`mock gateway (${MODE}) on http://127.0.0.1:${PORT}`));
