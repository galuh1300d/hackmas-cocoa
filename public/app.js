// Cocoa — the living sweater front-end. Zero dependencies; plain ES module.
// The sweater only changes when the server confirms something really happened:
// patches are rendered from the session's stitches/memory/reminders/fired rows
// in SQLite on the Sprite.

import { createCare } from './inside-out.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* --------------------------------- copy -------------------------------- */

const T = {
  en: {
    tagline: 'Your cozy AI companion on her own Fly.io Sprite',
    repo: 'Code & demo',
    loading: 'Waking Cocoa…',
    openTitle: 'My AI has a loose thread.',
    openSub:
      'Cocoa wears what she remembers. Turn her sweater inside out and pull a thread to remove one saved fact. The reminder still rings.',
    btnKnit: '🧶 Knit my first reminder',
    btnKnitting: '🧶 Knitting…',
    btnKnitDone: '✓ Reminder knitted',
    btnFinishReminder: '⏰ Finish: set the reminder',
    btnFinishMemory: '🧠 Finish: remember the cinnamon',
    willFinishReminder: 'Only the missing step will run: Cocoa sets the 20-second reminder. Your saved memory is not touched.',
    willFinishMemory: 'Only the missing step will run: Cocoa saves the cinnamon memory. Your reminder is not touched.',
    partialMemoryOnly: 'Saved: 🧠 your cinnamon memory. Still missing: ⏰ the 20-second reminder.',
    partialReminderOnly: 'Saved: ⏰ your 20-second reminder. Still missing: 🧠 the cinnamon memory.',
    pulledKept: 'Reminder kept. The cinnamon memory you pulled out stays out.',
    btnRecipe: '🔎 Find a cocoa recipe',
    btnRecipeBusy: '🔎 Searching via Exa…',
    btnRecipeRetry: '🔁 Retry the search',
    willSendKnit: (x) => `Cocoa will receive: “${x}”`,
    willSendRecipe: (x) => `Next, one click: “${x}”`,
    openAlt: '…or just say hi to Cocoa below.',
    inputPlaceholder: 'Tell Cocoa something worth remembering…',
    send: 'Send',
    hint: 'Cocoa checks her Sprite every 15 s while she is awake, and a 5-minute Sprites automation checks while she sleeps — a reminder can arrive a little late.',
    stageEmpty: 'Every memory knits a stitch. Every reminder gets a bell.',
    stageFired: 'Delivered to your inbox. The bell and marshmallows stay on her sweater.',
    countdown: (time, text) => `⏰ ${text} in ${time}`,
    countdownSoft: 'You can close this tab and come back.',
    waiting: '⏰ Due now — waiting for Cocoa’s heartbeat to deliver it…',
    waitingSoft: 'Her Sprite checks every 15 s while awake; a 5-minute automation covers her sleep.',
    deliveredNote: (when) => `arrived in your inbox at ${when} — while you were away.`,
    timeToStir: 'Time to stir!',
    thinking: 'Cocoa is thinking…',
    stillThinking: 'Still thinking — she may be calling a tool…',
    genericReply:
      'Cocoa finished her turn, but the reply arrived in an unreadable form so it is not shown here. Anything she saved is already on your sweater.',
    networkError: 'Cocoa could not be reached just now. Check your connection and try again.',
    retry: 'Try again',
    watchVideo: 'Watch the demo video',
    reset: 'Start over',
    resetConfirm: 'Clear this browser’s session — memories, reminders and all patches on the sweater?',
    footerNote:
      'Demo sessions live in this browser only and expire after 24 hours of inactivity — one browser, one sweater. Nothing here is shared with other visitors.',
    videoLink: 'Watch the demo video',
    voiceTakeLink: 'Voice take (83.8 s)',
    blenderReelLink: 'Blender reel (42 s)',
    about1h: '🧶 A Sprite with a wardrobe',
    about1p:
      "Cocoa runs on her own Fly.io Sprite: a tiny Linux computer that sleeps when idle and wakes when called. Her memories, reminders and sweater patches live in SQLite on the Sprite's disk, so they survive restarts and closed tabs.",
    about2h: '🔑 Keys stay in Fly',
    about2p:
      'Model, search, voice, memory and Box API keys stay off the Sprite. Calls go through Sprites connectors; the gateway attaches the keys inside Fly. Your messages, saved facts, upcoming reminders and the text of documents you attach are sent to the model provider, search queries to Exa, saved facts to Pinecone for semantic recall, voice recordings and spoken replies to Deepgram, and — only when you ask Cocoa to save or open something in Box — that document or file name to your own Box account — nothing else.',
    chipRemember: '🧠 remembered',
    chipRememberDup: '🧠 already in memory',
    chipRememberFail: '🧠 not saved',
    chipReminder: '⏰ reminder set',
    chipReminderDup: '⏰ already set',
    chipReminderFail: '⏰ not set',
    chipSearch: (n) => `🔎 Exa · ${n} source${n === 1 ? '' : 's'}`,
    chipSearchEmpty: '🔎 no results',
    chipSearchFail: '🔎 search failed',
    chipRead: '📖 page read',
    chipReadFail: '📖 page not read',
    chipForget: '🧽 forgot',
    chipForgetFail: '🧽 nothing forgotten',
    chipList: (n) => `⏰ ${n} reminder${n === 1 ? '' : 's'}`,
    chipDocWord: '📝 Word document',
    chipDocExcel: '📊 Excel spreadsheet',
    chipDocPdf: '📄 PDF document',
    chipDocPptx: '📽️ PowerPoint presentation',
    chipDocFail: '📄 document not made',
    docsTitle: 'Documents in this conversation',
    docsNote: 'Real Word, Excel, PDF and PowerPoint files Cocoa made, plus documents you attached — kept on her Sprite until you start over.',
    docKindWord: 'Word document',
    docKindExcel: 'Excel spreadsheet',
    docKindPdf: 'PDF document',
    docKindPptx: 'PowerPoint presentation',
    docKindText: 'Text file',
    docKindMd: 'Markdown',
    docKindCsv: 'CSV file',
    docKindJson: 'JSON file',
    docDownload: 'Download',
    docUploaded: 'attached by you',
    docView: 'Open',
    attachTitle: 'Attach a document',
    attachAria: 'Attach a document (Word, Excel, PowerPoint, PDF, text, CSV or JSON)',
    attachUploading: 'Uploading…',
    attachRemove: (name) => `Remove ${name}`,
    attachMax: 'Up to 3 documents can go with one message.',
    attachedOnly: '📎 Attached a document',
    attachedLabel: 'Attached',
    uploadPrompt: 'I attached a document. Read it and give me a short summary, then ask what I would like to do with it.',
    uploadName: 'The uploaded file needs a name.',
    uploadEmpty: 'That file is empty.',
    uploadTooLarge: 'That file is too large to upload (max 4 MB).',
    chipReadDoc: '📖 document read',
    chipReadDocFail: '📖 document not read',
    foundViaExa: 'Found via Exa',
    popMemory: '🧠 Cinnamon stick — a memory',
    popReminder: '⏰ Bell — a reminder',
    popFired: '🔔 Bell — delivered',
    popSearch: '⭐ Star — found via Exa',
    popBriefing: '☀️ Sunrise — morning briefing',
    popEmptySearch: 'No star yet — ask Cocoa to find something.',
    popEmptyBriefing: 'No briefing yet — it arrives at 07:00 UTC+7.',
    savedAt: 'Saved',
    scheduledFor: 'Scheduled for',
    dueAt: 'Due',
    deliveredAt: 'Arrived in inbox',
    searchedAt: 'Searched',
    writtenAt: 'Written',
    fromDemo: 'from the one-click demo',
    close: 'Close',
    whoCocoa: '☕ Cocoa',
    whoReminder: '⏰ Reminder',
    briefingLabel: 'Morning briefing',
    briefingMeta: (when) => `Written by Cocoa on her Sprite · ${when}`,
    chipRecall: (n) => `🧠 semantic recall · ${n}`,
    chipRecallFail: '🧠 recall failed',
    chipBoxSave: (name) => `📦 Box · saved ${name}`,
    chipBoxSaveFail: '📦 not saved to Box',
    chipBoxList: (n) => `📦 Box · ${n} file${n === 1 ? '' : 's'}`,
    chipBoxListFail: '📦 Box not reachable',
    chipBoxRead: '📦 Box file read',
    chipBoxReadFail: '📦 Box file not read',
    boxOpen: 'Open in Box',
    chipRenderFail: '🎬 Blender render failed',
    renderTitle: 'Render · Blender',
    renderStarting: 'starting Blender…',
    renderRendering: 'rendering…',
    renderEncoding: 'encoding MP4…',
    renderDone: 'done',
    renderFailed: 'render failed — try again',
    renderSamples: (n) => `${n} samples`,
    renderCamera: (c) => `camera ${c}`,
    renderCamNormal: 'normal',
    renderCamSlow: 'slow',
    renderCamFast: 'fast',
    renderFrame: 'Frame',
    renderPerFrame: 's/frame',
    renderEta: (s) => (s >= 60 ? `~${Math.ceil(s / 60)} min left` : `~${s} s left`),
    renderCanResume: 'Cycles runs on Cocoa’s Sprite — you can close the tab, Blender keeps going.',
    renderClip: (s) => `${s} s clip`,
    renderFramesWord: 'frames',
    renderDownload: '⬇ MP4',
    micTitle: 'Tap to talk, tap again to send',
    micAria: 'Record a voice message',
    micStopTitle: 'Tap to stop and send',
    micStop: 'Stop recording and send',
    micRecording: (s) => `🔴 Recording… ${s}s — tap ⏹ to send`,
    micUnsupported: 'Voice recording is not supported in this browser.',
    micDenied: 'Cocoa could not open the microphone. Allow the mic in your browser and try again.',
    transcribing: 'Cocoa is listening…',
    transcribeEmpty: 'I did not catch any words in that recording. Try again a little closer to the mic.',
    speakTitle: 'Read this reply aloud',
    speakStopTitle: 'Stop speaking',
    speakFail: 'Cocoa’s voice did not answer just now. Please try again in a moment.',
    welcomeBack: 'Welcome back! Your sweater is exactly as you left it — I restored every patch from the disk on my Sprite.',
    ariaMemory: 'Memory patch: cinnamon stick in the mug. Open the evidence.',
    ariaReminder: 'Reminder patch: bell. Open the evidence.',
    ariaFired: 'Delivered reminder patch: marshmallows. Open the evidence.',
    ariaSearch: 'Search patch: star. Open the evidence.',
    ariaBriefing: 'Morning briefing patch: sunrise. Open the evidence.',
    reminderSent: 'Reminder welcomed onto the sweater.',
  },
  id: {
    tagline: 'Teman AI hangatmu, tinggal di Sprite Fly.io miliknya sendiri',
    repo: 'Kode & demo',
    loading: 'Membangunkan Cocoa…',
    openTitle: 'Ada benang lepas di sweater AI-ku.',
    openSub:
      'Ingatan Cocoa terajut di sweaternya. Balik sweater, lalu tarik satu benang untuk menghapus satu ingatan. Lonceng pengingat tetap berbunyi.',
    btnKnit: '🧶 Rajut pengingat pertamaku',
    btnKnitting: '🧶 Sedang merajut…',
    btnKnitDone: '✓ Pengingat sudah dirajut',
    btnFinishReminder: '⏰ Selesaikan: pasang pengingatnya',
    btnFinishMemory: '🧠 Selesaikan: ingat kayu manisnya',
    willFinishReminder: 'Hanya langkah yang belum jalan: Cocoa memasang pengingat 20 detik. Ingatanmu yang sudah tersimpan tidak disentuh.',
    willFinishMemory: 'Hanya langkah yang belum jalan: Cocoa menyimpan ingatan kayu manis. Pengingatmu tidak disentuh.',
    partialMemoryOnly: 'Tersimpan: 🧠 ingatan kayu manismu. Belum ada: ⏰ pengingat 20 detik.',
    partialReminderOnly: 'Tersimpan: ⏰ pengingat 20 detikmu. Belum ada: 🧠 ingatan kayu manis.',
    pulledKept: 'Pengingat tetap ada. Ingatan kayu manis yang kamu tarik tetap lepas.',
    btnRecipe: '🔎 Cari resep cokelat panas',
    btnRecipeBusy: '🔎 Mencari lewat Exa…',
    btnRecipeRetry: '🔁 Coba cari lagi',
    willSendKnit: (x) => `Cocoa akan menerima: “${x}”`,
    willSendRecipe: (x) => `Satu klik lagi: “${x}”`,
    openAlt: '…atau sapa Cocoa langsung di bawah.',
    inputPlaceholder: 'Ceritakan sesuatu yang layak diingat…',
    send: 'Kirim',
    hint: 'Cocoa memeriksa Sprite-nya tiap 15 detik saat terjaga, dan automasi Sprites tiap 5 menit saat dia tidur — pengingat bisa datang sedikit terlambat.',
    stageEmpty: 'Tiap ingatan merajut satu motif. Tiap pengingat mendapat lonceng.',
    stageFired: 'Sudah masuk inbox-mu. Lonceng dan marshmallow-nya tetap di sweater-nya.',
    countdown: (time, text) => `⏰ ${text} dalam ${time}`,
    countdownSoft: 'Kamu boleh menutup tab ini dan kembali nanti.',
    waiting: '⏰ Sudah waktunya — menunggu heartbeat Cocoa mengantarkannya…',
    waitingSoft: 'Sprite-nya memeriksa tiap 15 detik saat terjaga; automasi 5 menit menjaganya saat tidur.',
    deliveredNote: (when) => `masuk ke inbox-mu pukul ${when} — saat kamu sedang pergi.`,
    timeToStir: 'Waktunya mengaduk!',
    thinking: 'Cocoa sedang berpikir…',
    stillThinking: 'Masih berpikir — mungkin dia sedang memanggil sebuah tool…',
    genericReply:
      'Cocoa menyelesaikan gilirannya, tapi balasannya datang dalam bentuk yang tidak terbaca jadi tidak ditampilkan di sini. Apa pun yang sudah dia simpan sudah ada di sweater-mu.',
    networkError: 'Cocoa tidak bisa dihubungi barusan. Periksa koneksimu lalu coba lagi.',
    retry: 'Coba lagi',
    watchVideo: 'Tonton video demo',
    reset: 'Mulai ulang',
    resetConfirm: 'Hapus sesi browser ini — ingatan, pengingat, dan semua motif di sweater?',
    footerNote:
      'Sesi demo hanya hidup di browser ini dan berakhir setelah 24 jam tanpa aktivitas — satu browser, satu sweater. Tidak ada yang dibagikan ke pengunjung lain.',
    videoLink: 'Tonton video demo',
    voiceTakeLink: 'Versi suara (83,8 dtk)',
    blenderReelLink: 'Reel Blender (42 dtk)',
    about1h: '🧶 Sprite dengan lemari pakaian',
    about1p:
      'Cocoa berjalan di Sprite Fly.io miliknya sendiri: komputer Linux mungil yang tidur saat sepi dan bangun saat dipanggil. Ingatan, pengingat, dan motif sweater-nya tersimpan di SQLite pada disk Sprite, jadi tetap ada setelah restart dan tab ditutup.',
    about2h: '🔑 Kunci tetap di Fly',
    about2p:
      'Kunci API model, pencarian, suara, ingatan, dan Box tidak pernah masuk ke Sprite. Panggilan lewat Sprites connector; gateway yang menempelkan kuncinya di dalam Fly. Pesanmu, fakta yang disimpan, pengingat mendatang, dan teks dokumen yang kamu lampirkan dikirim ke provider model, kueri pencarian ke Exa, fakta yang disimpan ke Pinecone untuk ingatan semantik, rekaman suara dan balasan yang dibacakan ke Deepgram, dan — hanya saat kamu minta Cocoa menyimpan atau membuka sesuatu di Box — dokumen atau nama file itu ke akun Box milikmu sendiri — tidak ada yang lain.',
    chipRemember: '🧠 diingat',
    chipRememberDup: '🧠 sudah ada di ingatan',
    chipRememberFail: '🧠 gagal disimpan',
    chipReminder: '⏰ pengingat dipasang',
    chipReminderDup: '⏰ sudah dipasang',
    chipReminderFail: '⏰ gagal dipasang',
    chipSearch: (n) => `🔎 Exa · ${n} sumber`,
    chipSearchEmpty: '🔎 tidak ada hasil',
    chipSearchFail: '🔎 pencarian gagal',
    chipRead: '📖 halaman dibaca',
    chipReadFail: '📖 halaman gagal dibaca',
    chipForget: '🧽 dilupakan',
    chipForgetFail: '🧽 tidak ada yang dilupakan',
    chipList: (n) => `⏰ ${n} pengingat`,
    chipDocWord: '📝 dokumen Word',
    chipDocExcel: '📊 spreadsheet Excel',
    chipDocPdf: '📄 dokumen PDF',
    chipDocPptx: '📽️ presentasi PowerPoint',
    chipDocFail: '📄 dokumen gagal dibuat',
    docsTitle: 'Dokumen di percakapan ini',
    docsNote: 'File Word, Excel, PDF, dan PowerPoint asli buatan Cocoa, plus dokumen yang kamu lampirkan — tersimpan di Sprite-nya sampai kamu mulai ulang.',
    docKindWord: 'Dokumen Word',
    docKindExcel: 'Spreadsheet Excel',
    docKindPdf: 'Dokumen PDF',
    docKindPptx: 'Presentasi PowerPoint',
    docKindText: 'File teks',
    docKindMd: 'Markdown',
    docKindCsv: 'File CSV',
    docKindJson: 'File JSON',
    docDownload: 'Unduh',
    docUploaded: 'dilampirkan olehmu',
    docView: 'Buka',
    attachTitle: 'Lampirkan dokumen',
    attachAria: 'Lampirkan dokumen (Word, Excel, PowerPoint, PDF, teks, CSV, atau JSON)',
    attachUploading: 'Mengunggah…',
    attachRemove: (name) => `Hapus ${name}`,
    attachMax: 'Maksimal 3 dokumen dalam satu pesan.',
    attachedOnly: '📎 Melampirkan dokumen',
    attachedLabel: 'Dilampirkan',
    uploadPrompt: 'Aku melampirkan sebuah dokumen. Tolong baca dan beri ringkasan singkat, lalu tanya mau diapakan.',
    uploadName: 'File yang diunggah butuh nama.',
    uploadEmpty: 'File itu kosong.',
    uploadTooLarge: 'File itu terlalu besar untuk diunggah (maks 4 MB).',
    chipReadDoc: '📖 dokumen dibaca',
    chipReadDocFail: '📖 dokumen gagal dibaca',
    foundViaExa: 'Ditemukan lewat Exa',
    popMemory: '🧠 Kayu manis — sebuah ingatan',
    popReminder: '⏰ Lonceng — sebuah pengingat',
    popFired: '🔔 Lonceng — sudah berbunyi',
    popSearch: '⭐ Bintang — ditemukan lewat Exa',
    popBriefing: '☀️ Matahari terbit — pesan pagi',
    popEmptySearch: 'Belum ada bintang — minta Cocoa mencarikan sesuatu.',
    popEmptyBriefing: 'Belum ada pesan pagi — datang tiap 07.00 WIB (UTC+7).',
    savedAt: 'Disimpan',
    scheduledFor: 'Dijadwalkan',
    dueAt: 'Jatuh tempo',
    deliveredAt: 'Masuk inbox',
    searchedAt: 'Dicari',
    writtenAt: 'Ditulis',
    fromDemo: 'dari demo sekali klik',
    close: 'Tutup',
    whoCocoa: '☕ Cocoa',
    whoReminder: '⏰ Pengingat',
    briefingLabel: 'Pesan pagi',
    briefingMeta: (when) => `Ditulis Cocoa di Sprite-nya · ${when}`,
    chipRecall: (n) => `🧠 ingatan semantik · ${n}`,
    chipRecallFail: '🧠 gagal mengingat',
    chipBoxSave: (name) => `📦 Box · tersimpan ${name}`,
    chipBoxSaveFail: '📦 gagal simpan ke Box',
    chipBoxList: (n) => `📦 Box · ${n} file`,
    chipBoxListFail: '📦 Box tidak terjangkau',
    chipBoxRead: '📦 file Box dibaca',
    chipBoxReadFail: '📦 file Box gagal dibaca',
    boxOpen: 'Buka di Box',
    chipRenderFail: '🎬 render Blender gagal',
    renderTitle: 'Render · Blender',
    renderStarting: 'menyalakan Blender…',
    renderRendering: 'merender…',
    renderEncoding: 'mengemas MP4…',
    renderDone: 'selesai',
    renderFailed: 'render gagal — coba lagi',
    renderSamples: (n) => `${n} sampel`,
    renderCamera: (c) => `kamera ${c}`,
    renderCamNormal: 'normal',
    renderCamSlow: 'pelan',
    renderCamFast: 'cepat',
    renderFrame: 'Frame',
    renderPerFrame: 'dtk/frame',
    renderEta: (s) => (s >= 60 ? `sisa ~${Math.ceil(s / 60)} mnt` : `sisa ~${s} dtk`),
    renderCanResume: 'Cycles jalan di Sprite Cocoa — tab boleh ditutup, Blender terus merender.',
    renderClip: (s) => `klip ${s} dtk`,
    renderFramesWord: 'frame',
    renderDownload: '⬇ MP4',
    micTitle: 'Tekan untuk bicara, tekan lagi untuk kirim',
    micAria: 'Rekam pesan suara',
    micStopTitle: 'Tekan untuk berhenti dan kirim',
    micStop: 'Berhenti merekam dan kirim',
    micRecording: (s) => `🔴 Merekam… ${s} dtk — tekan ⏹ untuk kirim`,
    micUnsupported: 'Rekaman suara tidak didukung di browser ini.',
    micDenied: 'Cocoa tidak bisa membuka mikrofon. Izinkan mikrofon di browser lalu coba lagi.',
    transcribing: 'Cocoa sedang mendengarkan…',
    transcribeEmpty: 'Aku tidak menangkap kata apa pun di rekaman itu. Coba lagi lebih dekat ke mikrofon.',
    speakTitle: 'Bacakan balasan ini',
    speakStopTitle: 'Berhenti berbicara',
    speakFail: 'Suara Cocoa tidak menjawab barusan. Coba lagi sebentar.',
    welcomeBack: 'Selamat datang kembali! Sweater-mu persis seperti yang kamu tinggalkan — semua motifnya kupulihkan dari disk di Sprite-ku.',
    ariaMemory: 'Motif ingatan: kayu manis di mug. Buka buktinya.',
    ariaReminder: 'Motif pengingat: lonceng. Buka buktinya.',
    ariaFired: 'Motif pengingat terkirim: marshmallow. Buka buktinya.',
    ariaSearch: 'Motif pencarian: bintang. Buka buktinya.',
    ariaBriefing: 'Motif pesan pagi: matahari terbit. Buka buktinya.',
    reminderSent: 'Pengingat disambut di sweater.',
  },
};

const DEMO_FALLBACK = {
  knit: 'Remember I like cinnamon in my cocoa. In 20 seconds, remind me to stir it.',
  recipe: 'Search the web for a classic hot cocoa recipe.',
};

/* -------------------------------- state -------------------------------- */

let lang = 'en';
let S = null; // last state from /api/state
let skew = 0; // server clock − browser clock, ms
let busy = false; // a chat turn is in flight
let demoBusy = null; // 'knit' | 'recipe' | null
let pendingUploads = []; // uploaded documents waiting to be sent with the next message
let uploadingCount = 0; // files currently being uploaded
let voiceRecorder = null; // MediaRecorder while a voice message is being recorded
let voiceChunks = [];
let voiceStream = null; // microphone MediaStream while recording
let voiceStartedAt = 0;
let voiceTimer = null;
let voiceTranscribing = false;
let speaker = null; // { token, btn, audio, url } — the reply currently being read aloud
let opened = false; // opening scene shrinks after first interaction
let historyVersion = null;
let stateRequest = 0;
function newTranscript() {
  historyVersion = null;
  chatHistory = [];
  pendingUploads = [];
  renderAttachments();
  $('messages').replaceChildren();
  closePopover();
}
let chatHistory = []; // [{role:'user'|'assistant', content}] sent back as history
let pollTimer = null;
let swingTimer = null;
let popKind = null;
let firstSweaterRender = true;
let inboxSeen = new Set();
let deliveredList = []; // unread inbox items found when arriving
let toAck = [];
let knownFired = new Set();
let firstStateDone = false;

const t = (key, ...args) => {
  const table = T[lang] || T.en;
  const v = table[key] !== undefined ? table[key] : T.en[key];
  return typeof v === 'function' ? v(...args) : v === undefined ? key : v;
};

/* ------------------------------- helpers ------------------------------- */

class HttpError extends Error {
  constructor(status, data) {
    super((data && data.error) || `HTTP ${status}`);
    this.status = status;
    this.data = data || {};
    this.code = (data && data.code) || null;
    this.retryAfterSec = (data && data.retryAfterSec) || null;
  }
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new HttpError(0, { error: t('networkError'), code: 'network' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new HttpError(res.status, data || {});
  return data;
}

const wibWhen = (iso, { seconds = false } = {}) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const opts = { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  if (seconds) opts.second = '2-digit';
  const text = new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-GB', opts).format(d);
  return lang === 'id' ? `${text} WIB (UTC+7)` : `${text} UTC+7`;
};

const wibClock = (iso) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

const fmtCountdown = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

const domainOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

const safeUrl = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

const looksLikeJson = (s) => {
  const x = String(s || '').trim();
  if (!x || (x[0] !== '{' && x[0] !== '[')) return false;
  try {
    const v = JSON.parse(x);
    return v !== null && typeof v === 'object';
  } catch {
    return false;
  }
};

/* ---------------------------- static copy ---------------------------- */

function applyTexts({ silent = false } = {}) {
  document.documentElement.lang = lang;
  $('tagline').textContent = t('tagline');
  $('repo-link').textContent = t('repo');
  $('opening-loading').textContent = t('loading');
  $('open-title').textContent = t('openTitle');
  $('open-sub').textContent = t('openSub');
  $('open-alt').textContent = t('openAlt');
  $('input').placeholder = t('inputPlaceholder');
  $('send').textContent = t('send');
  $('attach').setAttribute('aria-label', t('attachAria'));
  $('attach').title = t('attachTitle');
  if ($('mic')) setMicState(voiceRecorder ? 'recording' : voiceTranscribing ? 'transcribing' : 'idle');
  $('hint').textContent = t('hint');
  $('btn-reset').textContent = t('reset');
  $('video-link').textContent = t('videoLink');
  if ($('voice-take-link')) $('voice-take-link').textContent = t('voiceTakeLink');
  if ($('blender-reel-link')) $('blender-reel-link').textContent = t('blenderReelLink');
  $('footer-note').textContent = t('footerNote');
  $('about-1-h').textContent = t('about1h');
  $('about-1').textContent = t('about1p');
  $('about-2-h').textContent = t('about2h');
  $('about-2').textContent = t('about2p');
  $('lang-en').setAttribute('aria-pressed', String(lang === 'en'));
  $('lang-id').setAttribute('aria-pressed', String(lang === 'id'));
  $('patch-pop-close').setAttribute('aria-label', t('close'));
  $('btn-knit').removeAttribute('aria-label');
  renderOpening();
  renderSweater({ silent });
  renderBriefing();
  renderDelivered();
  renderDocuments();
  renderAttachments();
  if (popKind) fillPopover(popKind);
  tickCountdown();
}

/* ------------------------------ state sync ------------------------------ */

async function refreshState(opts = {}) {
  const request = ++stateRequest;
  const st = await api('/api/state');
  if (request !== stateRequest) return S;
  applyState(st, opts);
  schedulePoll();
  return st;
}

function applyState(st, { initial = false, away = false } = {}) {
  const prev = S;
  // A poll that lands while this tab's own chat turn is still in flight sees the
  // context change the turn itself just made (e.g. remember): keep the
  // transcript. The reply carries the new contextVersion, and a reset from
  // another tab still comes back as historyAccepted=false and clears it then.
  if (!busy && historyVersion && st.contextVersion !== historyVersion) newTranscript();
  S = st;
  if (st.now) skew = Date.parse(st.now) - Date.now();
  if (st.session && st.session.lang && st.session.lang !== lang) {
    lang = st.session.lang;
    applyTexts({ silent: true }); // e.g. the owner session starts in Indonesian
  }

  // unread inbox → "delivered while you were away" banner
  for (const n of st.inbox || []) {
    if (inboxSeen.has(n.id)) continue;
    inboxSeen.add(n.id);
    if (!n.seen && (initial || away)) {
      deliveredList.push(n);
      toAck.push(n.id);
    }
  }

  // newly fired reminders (live): ring the bell, float the marshmallows
  const firedNow = st.fired || [];
  if (prev && !initial) {
    const prevIds = new Set((prev.fired || []).map((r) => r.id));
    for (const f of firedNow) {
      if (!prevIds.has(f.id)) onFired(f);
    }
  }
  for (const f of firedNow) knownFired.add(f.id);

  if (initial && !firstStateDone) {
    firstStateDone = true;
    if ((st.stitches || []).length) opened = true;
  }
  // First state is in: the opening can show its real prompt instead of the loading line.
  document.documentElement.classList.remove('loading');

  renderOpening();
  renderSweater({ silent: firstSweaterRender });
  firstSweaterRender = false;
  renderBriefing();
  renderDelivered();
  renderDocuments();
  tickCountdown();

  if (initial && (st.stitches || []).length && !$('messages').children.length) {
    pushCocoa(t('welcomeBack'), [], {});
  }

  if (toAck.length) {
    const ids = toAck.splice(0);
    api('/api/inbox/ack', { method: 'POST', body: { ids } }).catch(() => {});
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  let delay = 10000;
  if (S && (S.reminders || []).length) {
    const next = S.reminders[0];
    const remaining = Date.parse(next.when) - (Date.now() + skew);
    if (remaining < 30000) delay = 2000; // faster only around the due time
  }
  pollTimer = setTimeout(async () => {
    try {
      await refreshState({ away: false });
    } catch {
      schedulePoll();
    }
  }, delay);
}

/* ------------------------------ the sweater ------------------------------ */

function togglePatch(el, on, label) {
  if (!el) return;
  const was = !el.classList.contains('off');
  el.classList.toggle('off', !on);
  el.setAttribute('tabindex', on ? '0' : '-1');
  el.setAttribute('aria-hidden', on ? 'false' : 'true');
  if (label) el.setAttribute('aria-label', label);
  if (on && !was && !firstSweaterRender) {
    el.classList.remove('pop');
    void el.getBoundingClientRect();
    el.classList.add('pop');
    setTimeout(() => el.classList.remove('pop'), 650);
  }
}

function renderSweater({ silent = false } = {}) {
  if (!S) return;
  const svg = $('sweater');
  const silentBefore = firstSweaterRender;
  // A restoring visitor gets every patch back in one frame — no fade from an
  // empty sweater — while later changes keep their soft transitions.
  if (silent) {
    firstSweaterRender = true;
    if (svg) svg.classList.add('instant');
  }

  const memories = S.memory || [];
  const upcoming = S.reminders || [];
  const fired = S.fired || [];
  const searches = (S.stitches || []).filter((s) => s.kind === 'search');
  const briefing = S.briefing && S.briefing.real ? S.briefing : null;

  togglePatch($('p-memory'), memories.length > 0, t('ariaMemory'));
  togglePatch($('p-fired'), fired.length > 0, t('ariaFired'));
  togglePatch($('p-reminder'), upcoming.length > 0 || fired.length > 0, t('ariaReminder'));
  togglePatch($('p-briefing'), Boolean(briefing), t('ariaBriefing'));
  for (let i = 0; i < 4; i++) togglePatch($('p-search-' + i), i < searches.length, t('ariaSearch'));

  const bell = $('p-reminder');
  bell.classList.toggle('fired', fired.length > 0 && upcoming.length === 0);
  const tag = $('bell-tag');
  if (upcoming.length) {
    tag.textContent = wibClock(upcoming[0].when);
    tag.hidden = false;
  } else if (fired.length) {
    tag.textContent = wibClock(fired[0].when);
    tag.hidden = false;
  } else {
    tag.hidden = true;
    tag.textContent = '';
  }

  if (silent) {
    firstSweaterRender = silentBefore;
    if (svg) requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.remove('instant')));
  }
}

function onFired(f) {
  const bell = $('p-reminder');
  bell.classList.remove('swing');
  void bell.getBoundingClientRect();
  bell.classList.add('swing');
  clearTimeout(swingTimer);
  swingTimer = setTimeout(() => bell.classList.remove('swing'), 5000);

  const marsh = $('p-fired');
  if (marsh && !marsh.classList.contains('off')) {
    marsh.classList.remove('pop');
    void marsh.getBoundingClientRect();
    marsh.classList.add('pop');
  }

  // Name the reminder itself, then show both times: what was scheduled and when the inbox really got it.
  pushReminder(`⏰ ${f.text}`, `${t('scheduledFor')} ${wibWhen(f.when, { seconds: true })} · ${t('deliveredAt')} ${wibWhen(f.firedAt || f.at, { seconds: true })}`);
}

function tickCountdown() {
  const el = $('countdown');
  const note = $('stage-note');
  if (!el || !note) return;
  if (!S) return;
  const next = (S.reminders || [])[0];
  if (next) {
    const remaining = Date.parse(next.when) - (Date.now() + skew);
    el.hidden = false;
    note.hidden = true;
    const soft = document.createElement('span');
    soft.className = 'soft';
    if (remaining > 0) {
      el.classList.remove('waiting');
      el.replaceChildren(document.createTextNode(t('countdown', fmtCountdown(remaining), next.text)), soft);
      soft.textContent = t('countdownSoft');
    } else {
      el.classList.add('waiting');
      el.replaceChildren(document.createTextNode(t('waiting')), soft);
      soft.textContent = t('waitingSoft');
    }
  } else {
    el.hidden = true;
    note.hidden = false;
    note.textContent = (S.fired || []).length ? t('stageFired') : t('stageEmpty');
  }
}

/* ----------------------------- evidence popover ---------------------------- */

function fillPopover(kind) {
  const title = $('patch-pop-title');
  const body = $('patch-pop-body');
  body.replaceChildren();
  const p = (text, cls) => {
    const el = document.createElement('p');
    if (cls) el.className = cls;
    el.textContent = text;
    body.appendChild(el);
    return el;
  };
  const meta = (text) => p(text, 'meta');

  if (kind === 'memory') {
    title.textContent = t('popMemory');
    const list = (S.memory || []).slice(-3).reverse();
    if (!list.length) meta('—');
    for (const m of list) {
      p(`“${m.text}”`);
      meta(`${t('savedAt')} ${wibWhen(m.at)}${m.demo ? ' · ' + t('fromDemo') : ''}`);
    }
  } else if (kind === 'reminder') {
    const up = S.reminders || [];
    const fired = S.fired || [];
    if (up.length) {
      const r = up[0];
      title.textContent = t('popReminder');
      p(`“${r.text}”`);
      meta(`${t('scheduledFor')} ${wibWhen(r.when, { seconds: true })}`);
      meta(`${t('savedAt')} ${wibWhen(r.at)}`);
    } else if (fired.length) {
      fillFired(fired[0], title, p, meta);
    } else {
      title.textContent = t('popReminder');
      meta('—');
    }
  } else if (kind === 'fired') {
    const fired = S.fired || [];
    if (fired.length) fillFired(fired[0], title, p, meta);
    else {
      title.textContent = t('popFired');
      meta('—');
    }
  } else if (kind === 'search') {
    title.textContent = t('popSearch');
    const stars = (S.stitches || []).filter((s) => s.kind === 'search').slice(-2).reverse();
    if (!stars.length) meta(t('popEmptySearch'));
    for (const s of stars) {
      const meta0 = s.meta || {};
      const href = safeUrl(meta0.url);
      if (href) {
        const line = document.createElement('p');
        const a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = meta0.title || domainOf(href) || href;
        line.appendChild(a);
        body.appendChild(line);
      }
      meta(`${meta0.domain || ''} · ${t('searchedAt')} ${wibWhen(s.at)}`);
      if (meta0.query) meta(`“${meta0.query}”`);
    }
  } else if (kind === 'briefing') {
    title.textContent = t('popBriefing');
    const b = S.briefing;
    if (b && b.real) {
      p(b.dateLabel || b.date);
      meta(`${t('writtenAt')} ${wibWhen(b.generatedAt)}`);
      meta(b.provider ? `${b.provider}` : '');
    } else {
      meta(t('popEmptyBriefing'));
    }
  }
}

function fillFired(f, title, p, meta) {
  title.textContent = t('popFired');
  p(`“${f.text}”`);
  meta(`${t('dueAt')} ${wibWhen(f.when, { seconds: true })}`);
  meta(`${t('deliveredAt')} ${wibWhen(f.firedAt || f.at, { seconds: true })}`);
}

function showEvidence(kind, anchorEl) {
  const pop = $('patch-pop');
  const box = $('sweater-box');
  let anchor = anchorEl || document.querySelector(`.patch[data-patch="${kind}"]`);
  if (anchor && anchor.closest && anchor.closest('.chips')) {
    anchor = document.querySelector(`.patch[data-patch="${kind}"]`);
  }
  if (!S || !anchor) return;
  popKind = kind;
  fillPopover(kind);
  pop.hidden = false;
  const boxRect = box.getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  const popW = pop.offsetWidth;
  const popH = pop.offsetHeight;
  let left = r.left + r.width / 2 - boxRect.left - popW / 2;
  left = Math.max(6, Math.min(left, boxRect.width - popW - 6));
  let top = r.bottom - boxRect.top + 6;
  if (top + popH > boxRect.height - 4) top = Math.max(4, r.top - boxRect.top - popH - 6);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function closePopover() {
  $('patch-pop').hidden = true;
  popKind = null;
}

/* ------------------------------- briefings ------------------------------- */

function renderBriefing() {
  if (!S) return;
  const el = $('briefing');
  const b = S.briefing;
  if (b && b.real) {
    el.hidden = false;
    el.replaceChildren();
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = t('briefingLabel');
    const h = document.createElement('h3');
    h.textContent = `☀️ ${b.dateLabel || b.date}`;
    const q = document.createElement('blockquote');
    q.textContent = b.text;
    const m = document.createElement('p');
    m.className = 'meta';
    m.textContent = t('briefingMeta', wibWhen(b.generatedAt));
    el.append(label, h, q, m);
  } else {
    el.hidden = true;
    el.replaceChildren();
  }

  // synthetic sample — guests only, clearly labelled, never mixed with their data
  const sampleCard = $('sample-card');
  if (S.sample) {
    sampleCard.hidden = false;
    sampleCard.classList.add('sample');
    $('sample-label').textContent = S.sample.label || 'Sample morning briefing';
    $('sample-note').textContent = S.sample.note || '';
    $('sample-text').textContent = S.sample.text || '';
  } else {
    sampleCard.hidden = true;
  }
}

function renderDelivered() {
  const el = $('delivered');
  if (!deliveredList.length || !S) {
    el.hidden = true;
    el.replaceChildren();
    return;
  }
  el.hidden = false;
  el.replaceChildren();
  for (const n of deliveredList) {
    const rem = (S.fired || []).find((r) => r.id === n.reminderId);
    const isDemo = Boolean(n.demo || (rem && rem.demo));
    const strong = document.createElement('strong');
    strong.textContent = isDemo ? `🔔 ${t('timeToStir')}` : n.text;
    const soft = document.createElement('span');
    soft.className = 'soft';
    const what = rem ? `“${rem.text}” · ` : '';
    soft.textContent = `${what}${t('deliveredNote', wibWhen(n.at))}`;
    el.append(strong, soft);
  }
}

/* ------------------------------- documents ------------------------------- */

function docIcon(kind) {
  if (kind === 'docx') return '📝';
  if (kind === 'pptx') return '📽️';
  if (kind === 'xlsx' || kind === 'csv') return '📊';
  if (kind === 'txt' || kind === 'md') return '📃';
  if (kind === 'json') return '🧾';
  return '📄';
}

function docKindText(kind) {
  if (kind === 'docx') return t('docKindWord');
  if (kind === 'xlsx') return t('docKindExcel');
  if (kind === 'pdf') return t('docKindPdf');
  if (kind === 'pptx') return t('docKindPptx');
  if (kind === 'md') return t('docKindMd');
  if (kind === 'csv') return t('docKindCsv');
  if (kind === 'json') return t('docKindJson');
  return t('docKindText');
}

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / (1024 * 1024)).toFixed(2)} MB`;
}

/** A downloadable file card. Only same-origin ids from the session's own state are linked. */
function docCard(doc) {
  const id = doc && typeof doc.id === 'string' ? doc.id : '';
  if (!/^[a-z0-9_]+$/i.test(id)) return null;
  const a = document.createElement('a');
  a.className = 'doc-card';
  a.href = `/api/documents/${id}`;
  a.setAttribute('download', String(doc.name || 'document'));
  const icon = document.createElement('span');
  icon.className = 'doc-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = docIcon(doc.kind);
  const main = document.createElement('span');
  main.className = 'doc-main';
  const title = document.createElement('strong');
  title.className = 'doc-title';
  title.textContent = doc.title || doc.name || 'Document';
  const meta = document.createElement('span');
  meta.className = 'doc-meta';
  const upload = doc.source === 'uploaded';
  const bits = [docKindText(doc.kind), doc.name || '', formatBytes(doc.size)];
  if (upload) bits.push(t('docUploaded'));
  else if (doc.chars) bits.push(`${doc.chars} chars`);
  meta.textContent = bits.filter(Boolean).join(' · ');
  main.append(title, meta);
  const dl = document.createElement('span');
  dl.className = 'doc-dl';
  dl.textContent = upload ? `📎 ${t('docView')}` : `⬇ ${t('docDownload')}`;
  a.append(icon, main, dl);
  return a;
}

function renderDocuments() {
  const box = $('documents');
  if (!box) return;
  const docs = S && Array.isArray(S.documents) ? S.documents : [];
  if (!docs.length) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  box.hidden = false;
  box.replaceChildren();
  const h = document.createElement('h3');
  h.className = 'docs-title';
  h.id = 'docs-title';
  h.textContent = t('docsTitle');
  const note = document.createElement('p');
  note.className = 'docs-note';
  note.textContent = t('docsNote');
  const list = document.createElement('div');
  list.className = 'docs-list';
  for (const d of docs) {
    const c = docCard(d);
    if (c) list.appendChild(c);
  }
  box.append(h, note, list);
}

/* --------------------------- Blender render card --------------------------- */

const RENDER_ID_RE = /^r_[a-f0-9]{8}$/;
const RENDER_MP4_RE = /^\/api\/render\/(r_[a-f0-9]{8})\.mp4$/;

function renderCamLabel(cam) {
  if (cam === 'slow') return t('renderCamSlow');
  if (cam === 'fast') return t('renderCamFast');
  return t('renderCamNormal');
}

function renderMetaBits(r) {
  const bits = [r.engine || 'Cycles'];
  if (r.width && r.height) bits.push(`${r.width}×${r.height}`);
  if (r.fps) bits.push(`${r.fps} fps`);
  if (r.samples) bits.push(t('renderSamples', r.samples));
  bits.push(t('renderCamera', renderCamLabel(r.camera || 'normal')));
  return bits.join(' · ');
}

// Paint every piece of a render card from a job snapshot (the /api/render JSON).
function paintRenderCard(card, r) {
  const total = Math.max(0, Number(r.total || r.frames) || 0);
  const frame = Math.min(total, Math.max(0, Number(r.frame) || 0));
  card.dataset.state = r.state || 'rendering';
  const titleEl = card.querySelector('.render-title');
  if (titleEl && r.title) titleEl.textContent = r.title;
  const meta = card.querySelector('.render-meta');
  if (meta) meta.textContent = renderMetaBits(r);
  const stateEl = card.querySelector('.render-state');
  const bar = card.querySelector('.render-bar');
  const fill = card.querySelector('.render-bar span');
  const count = card.querySelector('.render-count');
  const pace = card.querySelector('.render-pace');
  const note = card.querySelector('.render-note');
  const slot = card.querySelector('.render-video-slot');

  if (r.state === 'done') {
    stateEl.textContent = `✅ ${t('renderDone')}`;
    stateEl.classList.remove('fail');
    stateEl.classList.add('done');
    bar.hidden = true;
    note.hidden = true;
    count.textContent = `${t('renderFrame')} ${frame} / ${total}`;
    pace.textContent = t('renderClip', Math.round((Number(r.seconds) || 0) * 10) / 10);
    if (!slot.querySelector('video') && typeof r.videoUrl === 'string' && RENDER_MP4_RE.test(r.videoUrl)) {
      const wrap = document.createElement('div');
      wrap.className = 'render-player';
      const video = document.createElement('video');
      video.className = 'render-video';
      video.src = r.videoUrl;
      if (typeof r.posterUrl === 'string' && /^\/api\/render\/r_[a-f0-9]{8}\/poster\.png$/.test(r.posterUrl)) video.poster = r.posterUrl;
      video.controls = true;
      video.loop = true;
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.setAttribute('aria-label', r.title || t('renderTitle'));
      wrap.appendChild(video);
      const row = document.createElement('div');
      row.className = 'render-actions';
      const info = document.createElement('span');
      info.className = 'render-info';
      info.textContent = `${r.engine || 'Cycles'} · ${total} ${t('renderFramesWord')}`;
      const dl = document.createElement('a');
      dl.className = 'render-dl';
      dl.href = r.videoUrl;
      dl.setAttribute('download', 'cocoa-blender.mp4');
      dl.textContent = t('renderDownload');
      row.append(info, dl);
      wrap.appendChild(row);
      slot.replaceChildren(wrap);
    }
    return;
  }

  if (r.state === 'failed') {
    stateEl.textContent = `⚠️ ${t('renderFailed')}`;
    stateEl.classList.remove('done');
    stateEl.classList.add('fail');
    bar.hidden = true;
    note.hidden = true;
    fill.style.width = '0%';
    count.textContent = '';
    pace.textContent = '';
    slot.replaceChildren();
    return;
  }

  stateEl.classList.remove('done', 'fail');
  stateEl.textContent = r.state === 'encoding' ? t('renderEncoding') : r.state === 'starting' ? t('renderStarting') : t('renderRendering');
  bar.hidden = false;
  note.hidden = false;
  fill.style.width = `${total ? Math.round((frame / total) * 100) : 0}%`;
  count.textContent = `${t('renderFrame')} ${frame} / ${total}`;
  const bits = [];
  if (r.state === 'encoding') bits.push(t('renderEncoding'));
  else {
    if (r.secPerFrame) bits.push(`${Number(r.secPerFrame).toFixed(1)} ${t('renderPerFrame')}`);
    if (Number.isFinite(r.etaSec) && r.etaSec > 0) bits.push(t('renderEta', r.etaSec));
  }
  pace.textContent = bits.join(' · ');
  slot.replaceChildren();
}

// Poll one card until Blender finishes (or the card leaves the page).
function pollRenderCard(card, id) {
  let stopped = false;
  const tick = async () => {
    if (stopped || !card.isConnected) return;
    try {
      const res = await fetch(`/api/render/${id}`, { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 404 || res.status === 401) {
        stopped = true;
        return;
      }
      if (res.ok) {
        const r = await res.json();
        paintRenderCard(card, r);
        if (r.state === 'done' || r.state === 'failed') {
          stopped = true;
          return;
        }
      }
    } catch {
      /* offline for a moment — try again on the next tick */
    }
    if (!stopped && card.isConnected) setTimeout(tick, 1000);
  };
  setTimeout(tick, 800);
}

function renderCard(render) {
  const id = render && typeof render.id === 'string' ? render.id : '';
  if (!RENDER_ID_RE.test(id)) return null;
  const card = document.createElement('div');
  card.className = 'render-card';
  card.dataset.renderId = id;

  const head = document.createElement('div');
  head.className = 'render-head';
  const badge = document.createElement('span');
  badge.className = 'render-badge';
  badge.textContent = `🎬 ${t('renderTitle')}`;
  const stateEl = document.createElement('span');
  stateEl.className = 'render-state';
  head.append(badge, stateEl);

  const title = document.createElement('strong');
  title.className = 'render-title';
  title.textContent = render.title || t('renderTitle');

  const meta = document.createElement('div');
  meta.className = 'render-meta';

  const bar = document.createElement('div');
  bar.className = 'render-bar';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const fill = document.createElement('span');
  bar.appendChild(fill);

  const line = document.createElement('div');
  line.className = 'render-line';
  const count = document.createElement('span');
  count.className = 'render-count';
  const pace = document.createElement('span');
  pace.className = 'render-pace';
  line.append(count, pace);

  const note = document.createElement('div');
  note.className = 'render-note';
  note.textContent = t('renderCanResume');

  const slot = document.createElement('div');
  slot.className = 'render-video-slot';

  card.append(head, title, meta, bar, line, note, slot);
  card._render = render;
  paintRenderCard(card, render);
  if (render.state !== 'done' && render.state !== 'failed') pollRenderCard(card, id);
  return card;
}

/* ------------------------------ attachments ------------------------------ */

const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
const UPLOAD_MAX_FILES = 3;

async function uploadFile(file) {
  const name = String((file && file.name) || '').trim();
  if (!name) throw new HttpError(400, { error: t('uploadName'), code: 'upload_name' });
  if (!file.size) throw new HttpError(400, { error: t('uploadEmpty'), code: 'upload_empty' });
  if (file.size > UPLOAD_MAX_BYTES) throw new HttpError(413, { error: t('uploadTooLarge'), code: 'upload_too_large' });
  let res;
  try {
    res = await fetch('/api/uploads', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/octet-stream', 'x-filename': encodeURIComponent(name) },
      body: file,
    });
  } catch {
    throw new HttpError(0, { error: t('networkError'), code: 'network' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || !data.upload) throw new HttpError(res.status, data || {});
  return data.upload;
}

function attachmentChip(upload, { removable = true } = {}) {
  const chip = document.createElement('span');
  chip.className = 'attach-chip';
  const icon = document.createElement('span');
  icon.className = 'attach-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = docIcon(upload.kind);
  chip.appendChild(icon);
  const text = document.createElement('span');
  text.className = 'attach-text';
  const name = document.createElement('span');
  name.className = 'attach-name';
  name.textContent = upload.name || upload.title || 'document';
  const meta = document.createElement('span');
  meta.className = 'attach-meta';
  meta.textContent = `${docKindText(upload.kind)} · ${formatBytes(upload.size)}`;
  text.append(name, meta);
  chip.appendChild(text);
  if (removable) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'attach-remove';
    x.disabled = busy;
    x.setAttribute('aria-label', t('attachRemove', upload.name || upload.title || 'document'));
    x.textContent = '✕';
    x.addEventListener('click', () => {
      pendingUploads = pendingUploads.filter((p) => p.id !== upload.id);
      renderAttachments();
      $('input').focus();
      // The file was never sent: drop it on the server too so it does not sit in
      // the Documents panel. A failed discard is harmless (it expires with the session).
      fetch(`/api/documents/${encodeURIComponent(upload.id)}`, { method: 'DELETE', credentials: 'same-origin', cache: 'no-store' })
        .then(() => refreshState())
        .catch(() => {});
    });
    chip.appendChild(x);
  }
  return chip;
}

function renderAttachments() {
  const box = $('attachments');
  if (!box) return;
  box.replaceChildren();
  const show = pendingUploads.length > 0 || uploadingCount > 0;
  box.hidden = !show;
  if (!show) return;
  for (const u of pendingUploads) box.appendChild(attachmentChip(u));
  for (let i = 0; i < uploadingCount; i++) {
    const chip = document.createElement('span');
    chip.className = 'attach-chip uploading';
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-busy', 'true');
    chip.textContent = `☕ ${t('attachUploading')}`;
    box.appendChild(chip);
  }
}

async function attachFiles(fileList) {
  if (busy || care.active) return;
  const files = Array.from(fileList || []);
  for (const file of files) {
    if (uploadingCount >= UPLOAD_MAX_FILES || pendingUploads.length + uploadingCount >= UPLOAD_MAX_FILES) {
      pushError(new HttpError(400, { error: t('attachMax'), code: 'attach_max' }));
      break;
    }
    uploadingCount += 1;
    renderAttachments();
    try {
      const up = await uploadFile(file);
      pendingUploads.push(up);
      if (!opened) {
        opened = true;
        renderOpening();
      }
    } catch (err) {
      pushError(err);
    } finally {
      uploadingCount -= 1;
      renderAttachments();
      if (typeof setComposerBusy === 'function') setComposerBusy(busy);
    }
  }
  if (pendingUploads.length) $('input').focus();
}

/* -------------------------------- opening -------------------------------- */

function renderOpening() {
  const opening = $('opening');
  opening.classList.toggle('shrunk', opened);
  const knit = $('btn-knit');
  const recipe = $('btn-recipe');
  const demo = (S && S.demo) || {};
  // Server truth (SQLite): which half of the one-click demo exists, and
  // whether a demo memory was pulled on purpose. Never inferred from the DOM.
  const dk = (S && S.demoKnit) || { memory: false, reminder: false, pulled: false, complete: false };
  const finishReminder = Boolean(S && dk.memory && !dk.reminder);
  const finishMemory = Boolean(S && dk.reminder && !dk.memory && !dk.pulled);
  const done = Boolean(S && dk.reminder && !finishMemory);

  care.render(S, lang, busy || !!demoBusy);
  knit.hidden = !S ? false : !(finishReminder || finishMemory || !(dk.reminder || (S.memory || []).length));
  knit.disabled = busy || !S || demoBusy === 'knit';
  knit.textContent = demoBusy === 'knit' ? t('btnKnitting') : finishReminder ? t('btnFinishReminder') : finishMemory ? t('btnFinishMemory') : done ? t('btnKnitDone') : t('btnKnit');

  recipe.hidden = !opened || care.active;
  recipe.disabled = busy;
  recipe.textContent = demoBusy === 'recipe' ? t('btnRecipeBusy') : t('btnRecipe');

  const will = $('will-send');
  if (finishReminder) will.textContent = t('willFinishReminder');
  else if (finishMemory) will.textContent = t('willFinishMemory');
  else if (done) will.textContent = t('willSendRecipe', demo.recipe || DEMO_FALLBACK.recipe);
  else will.textContent = t('willSendKnit', demo.knit || DEMO_FALLBACK.knit);

  const note = $('demo-note');
  let noteText = '';
  if (finishReminder) noteText = t('partialMemoryOnly');
  else if (finishMemory) noteText = t('partialReminderOnly');
  else if (dk.reminder && dk.pulled && !dk.memory) noteText = t('pulledKept');
  note.hidden = !noteText;
  note.textContent = noteText;
}

/* ------------------------------- messages ------------------------------- */

function scrollMessages() {
  const box = $('messages');
  box.scrollTop = box.scrollHeight;
}

function bubble(cls, who, text) {
  const el = document.createElement('div');
  el.className = `msg ${cls}`;
  const w = document.createElement('span');
  w.className = 'who';
  w.textContent = who;
  const b = document.createElement('span');
  b.className = 'msg-text';
  b.textContent = text;
  el.append(w, b);
  $('messages').appendChild(el);
  scrollMessages();
  return el;
}

// Cocoa writes light markdown (**bold**, *italic*, `code`). Show it as such:
// build DOM nodes, never innerHTML, so a reply can never inject markup.
function renderRichText(el, text) {
  el.replaceChildren();
  const re = /(\*\*\*([^*\n]+?)\*\*\*|\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*|`([^`\n]+?)`)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
    if (m[2] !== undefined) {
      const strong = document.createElement('strong');
      const em = document.createElement('em');
      em.textContent = m[2];
      strong.appendChild(em);
      el.appendChild(strong);
    } else if (m[3] !== undefined) {
      const strong = document.createElement('strong');
      strong.textContent = m[3];
      el.appendChild(strong);
    } else if (m[4] !== undefined) {
      const em = document.createElement('em');
      em.textContent = m[4];
      el.appendChild(em);
    } else {
      const code = document.createElement('code');
      code.textContent = m[5];
      el.appendChild(code);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
}

const pushUser = (text, uploads = []) => {
  const el = bubble('user', 'You', text);
  if (Array.isArray(uploads) && uploads.length) {
    const row = document.createElement('div');
    row.className = 'msg-files';
    for (const u of uploads) row.appendChild(attachmentChip(u, { removable: false }));
    el.appendChild(row);
    scrollMessages();
  }
  return el;
};
const pushReminder = (text, sub) => bubble('reminder', t('whoReminder'), sub ? `${text}\n${sub}` : text);

function pushCocoa(text, toolEvents, meta = {}) {
  const el = bubble('cocoa', t('whoCocoa'), text || '');
  const body = el.querySelector('.msg-text');
  if (body && text) renderRichText(body, text);

  if (Array.isArray(toolEvents) && toolEvents.length) {
    const chips = document.createElement('div');
    chips.className = 'chips';
    for (const ev of toolEvents) {
      const chip = chipFor(ev);
      if (chip) chips.appendChild(chip);
    }
    if (chips.children.length) el.appendChild(chips);
  }

  // Documents made in this turn: a real download card right in the bubble.
  for (const ev of toolEvents || []) {
    if (ev.name !== 'make_document' || ev.ok === false || !ev.result || !ev.result.document) continue;
    const card = docCard(ev.result.document);
    if (card) el.appendChild(card);
  }

  // Real Blender renders started in this turn: a Render · Blender card that
  // counts frames live while Cycles runs on the Sprite, then plays the MP4.
  for (const ev of toolEvents || []) {
    if (ev.name !== 'render_blender' || ev.ok === false || !ev.result || !ev.result.render) continue;
    const card = renderCard(ev.result.render);
    if (card) el.appendChild(card);
  }

  const searchEv = (toolEvents || []).find(
    (ev) => ev.name === 'web_search' && ev.ok && ev.result && Array.isArray(ev.result.results) && ev.result.results.length
  );
  if (searchEv) {
    const r = searchEv.result.results[0];
    if (safeUrl(r && r.url)) el.appendChild(sourceCard(r));
  }

  const failedSearch = (toolEvents || []).find((ev) => ev.name === 'web_search' && ev.result && ev.result.ok === false);
  if (failedSearch) {
    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn small ghost';
    retry.textContent = t('btnRecipeRetry');
    retry.addEventListener('click', () => {
      if (meta.demo === 'recipe') runDemo('recipe');
      else if (meta.userText) sendChat(meta.userText, { source: 'typed' });
    });
    actions.appendChild(retry);
    el.appendChild(actions);
  }

  // Every reply can be read aloud through Deepgram (Cocoa's voice).
  if (text) {
    const speakRow = document.createElement('div');
    speakRow.className = 'msg-actions';
    const speak = document.createElement('button');
    speak.type = 'button';
    speak.className = 'btn small ghost speak';
    setSpeakBtn(speak, 'idle');
    speak.addEventListener('click', () => speakReply(el, text, speak));
    speakRow.appendChild(speak);
    el.appendChild(speakRow);
  }
  return el;
}

function sourceCard(r) {
  const box = document.createElement('div');
  box.className = 'source';
  const a = document.createElement('a');
  a.href = safeUrl(r.url);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = r.title || domainOf(r.url) || r.url;
  const dom = document.createElement('span');
  dom.className = 'domain';
  dom.textContent = domainOf(r.url) || r.url;
  const sn = document.createElement('p');
  sn.className = 'snippet';
  sn.textContent = r.snippet || '';
  const found = document.createElement('span');
  found.className = 'found';
  found.textContent = t('foundViaExa');
  box.append(a, dom, sn, found);
  return box;
}

function chipFor(ev) {
  const r = ev.result || {};
  let label = null;
  let kind = null;
  let fail = false;

  if (ev.name === 'remember') {
    if (r.ok) {
      label = r.duplicate ? t('chipRememberDup') : t('chipRemember');
      kind = 'memory';
    } else {
      label = t('chipRememberFail');
      fail = true;
    }
  } else if (ev.name === 'set_reminder') {
    if (r.ok) {
      label = r.duplicate ? t('chipReminderDup') : t('chipReminder');
      kind = 'reminder';
    } else {
      label = t('chipReminderFail');
      fail = true;
    }
  } else if (ev.name === 'web_search') {
    const n = (r.results || []).length;
    if (r.ok && n > 0) {
      label = t('chipSearch', n);
      kind = 'search';
    } else if (r.ok) {
      label = t('chipSearchEmpty');
      fail = true;
    } else {
      label = t('chipSearchFail');
      fail = true;
    }
  } else if (ev.name === 'read_page') {
    label = r.ok ? t('chipRead') : t('chipReadFail');
    fail = !r.ok;
  } else if (ev.name === 'forget') {
    label = r.ok ? t('chipForget') : t('chipForgetFail');
    fail = !r.ok;
  } else if (ev.name === 'save_to_box') {
    if (r.ok && r.file && safeUrl(r.file.url)) {
      const a = document.createElement('a');
      a.className = 'chip chip-link';
      a.href = r.file.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = t('boxOpen');
      a.textContent = `${t('chipBoxSave', r.file.name)} ↗`;
      return a;
    }
    label = t('chipBoxSaveFail');
    fail = true;
  } else if (ev.name === 'box_files') {
    label = r.ok ? t('chipBoxList', r.count || 0) : t('chipBoxListFail');
    fail = !r.ok;
  } else if (ev.name === 'box_read') {
    label = r.ok ? t('chipBoxRead') : t('chipBoxReadFail');
    fail = !r.ok;
  } else if (ev.name === 'recall_memory') {
    label = r.ok ? t('chipRecall', r.count || 0) : t('chipRecallFail');
    fail = !r.ok;
  } else if (ev.name === 'list_reminders') {
    label = t('chipList', r.count || 0);
  } else if (ev.name === 'read_document') {
    label = r.ok ? t('chipReadDoc') : t('chipReadDocFail');
    fail = !r.ok;
  } else if (ev.name === 'render_blender') {
    // A started render gets its own card (renderCard); only failures leave a chip.
    if (r.ok && r.render) return null;
    label = t('chipRenderFail');
    fail = true;
  } else if (ev.name === 'make_document') {
    if (r.ok && r.document) {
      label = r.document.kind === 'xlsx' ? t('chipDocExcel') : r.document.kind === 'docx' ? t('chipDocWord') : r.document.kind === 'pptx' ? t('chipDocPptx') : t('chipDocPdf');
    } else {
      label = t('chipDocFail');
      fail = true;
    }
  } else {
    return null;
  }

  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip' + (fail ? ' fail' : '');
  chip.textContent = label;
  if (fail || !kind) {
    chip.disabled = true;
  } else {
    chip.addEventListener('click', () => showEvidence(kind, chip));
  }
  return chip;
}

function pushPending(text) {
  const el = bubble('pending', '☕', text);
  el.setAttribute('aria-busy', 'true');
  return el;
}

function pushError(err) {
  const text = (err && err.message) || t('networkError');
  const el = bubble('error', '⚠️', text);
  return el;
}

function setComposerBusy(on) {
  $('input').disabled = on;
  $('send').disabled = on;
  const attach = $('attach');
  if (attach) attach.disabled = on || uploadingCount > 0;
  const fileInput = $('file-input');
  if (fileInput) fileInput.disabled = on || uploadingCount > 0;
  setMicState(voiceRecorder ? 'recording' : voiceTranscribing ? 'transcribing' : 'idle');
}

/* --------------------------------- voice --------------------------------- */

function voiceSupported() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window !== 'undefined' &&
      typeof window.MediaRecorder === 'function'
  );
}

// Safari records audio/mp4, Chrome/Firefox audio/webm; pick whatever the
// browser can actually produce. The server accepts both.
function pickRecorderMime() {
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const m of options) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

function setMicState(state) {
  const btn = $('mic');
  if (!btn) return;
  const recording = state === 'recording';
  const transcribing = state === 'transcribing';
  btn.classList.toggle('recording', recording);
  btn.classList.toggle('busy', transcribing);
  btn.setAttribute('aria-pressed', String(recording));
  btn.textContent = recording ? '⏹️' : '🎙️';
  const label = recording ? t('micStop') : t('micAria');
  btn.setAttribute('aria-label', label);
  btn.title = recording ? t('micStopTitle') : t('micTitle');
  btn.disabled = transcribing || busy || uploadingCount > 0;
}

function voiceSeconds() {
  return Math.max(0, Math.floor((Date.now() - voiceStartedAt) / 1000));
}

async function startVoiceRecording() {
  if (busy || voiceTranscribing || voiceRecorder) return;
  if (!voiceSupported()) {
    pushError(new Error(t('micUnsupported')));
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    pushError(new Error(t('micDenied')));
    return;
  }
  voiceStream = stream;
  voiceChunks = [];
  voiceStartedAt = Date.now();
  const mime = pickRecorderMime();
  try {
    voiceRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  } catch {
    try {
      voiceRecorder = new MediaRecorder(stream);
    } catch {
      for (const tr of stream.getTracks()) tr.stop();
      voiceStream = null;
      pushError(new Error(t('micUnsupported')));
      return;
    }
  }
  voiceRecorder.addEventListener('dataavailable', (e) => {
    if (e.data && e.data.size) voiceChunks.push(e.data);
  });
  voiceRecorder.addEventListener('stop', finishVoiceRecording);
  voiceRecorder.start();
  setMicState('recording');
  $('input').placeholder = t('micRecording', 0);
  clearInterval(voiceTimer);
  voiceTimer = setInterval(() => {
    if (!voiceRecorder) return;
    const s = voiceSeconds();
    $('input').placeholder = t('micRecording', s);
    if (s >= 30) stopVoiceRecording();
  }, 250);
}

function stopVoiceRecording() {
  if (!voiceRecorder) return;
  if (voiceRecorder.state !== 'inactive') {
    try {
      voiceRecorder.stop();
    } catch {
      /* the stop event still fires */
    }
  }
}

function releaseVoiceStream() {
  clearInterval(voiceTimer);
  voiceTimer = null;
  if (voiceStream) {
    for (const tr of voiceStream.getTracks()) {
      try {
        tr.stop();
      } catch {
        /* ignore */
      }
    }
    voiceStream = null;
  }
}

async function finishVoiceRecording() {
  releaseVoiceStream();
  const rec = voiceRecorder;
  const type = (rec && rec.mimeType) || 'audio/webm';
  const blob = new Blob(voiceChunks, { type });
  voiceRecorder = null;
  voiceChunks = [];
  $('input').placeholder = t('transcribing');
  if (!blob.size) {
    setMicState('idle');
    return;
  }
  // Bytes in, words out: Deepgram Nova-3 hears the clip, then the transcript
  // is sent as a normal chat message — and Cocoa answers out loud.
  voiceTranscribing = true;
  setMicState('transcribing');
  const pending = pushPending(t('transcribing'));
  try {
    let res;
    try {
      res = await fetch('/api/voice/transcribe', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': blob.type || 'audio/webm' },
        body: blob,
      });
    } catch {
      throw new HttpError(0, { error: t('networkError'), code: 'network' });
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    pending.remove();
    if (!res.ok) throw new HttpError(res.status, data || {});
    const text = String((data && data.text) || '').trim();
    if (!text) throw new HttpError(422, { error: t('transcribeEmpty'), code: 'voice_no_speech' });
    voiceTranscribing = false;
    $('input').placeholder = t('inputPlaceholder');
    setMicState('idle');
    await sendChat(text, { source: 'voice' });
    return;
  } catch (err) {
    pending.remove();
    $('input').placeholder = t('inputPlaceholder');
    pushError(err);
  } finally {
    voiceTranscribing = false;
    setMicState('idle');
  }
}

function setSpeakBtn(btn, state) {
  if (!btn) return;
  btn.classList.toggle('speaking', state !== 'idle');
  btn.textContent = state === 'playing' ? '⏹' : state === 'loading' ? '…' : '🔊';
  btn.title = state === 'idle' ? t('speakTitle') : t('speakStopTitle');
  btn.setAttribute('aria-label', btn.title);
  btn.setAttribute('aria-pressed', String(state !== 'idle'));
}

function stopSpeaking() {
  const cur = speaker;
  speaker = null;
  if (!cur) return;
  if (cur.audio) {
    try {
      cur.audio.pause();
    } catch {
      /* ignore */
    }
  }
  if (cur.url) {
    try {
      URL.revokeObjectURL(cur.url);
    } catch {
      /* ignore */
    }
  }
  setSpeakBtn(cur.btn, 'idle');
}

async function speakReply(el, text, explicitBtn) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const btn = explicitBtn || (el && el.querySelector ? el.querySelector('.btn.speak') : null);
  if (speaker && speaker.btn && speaker.btn === btn) {
    stopSpeaking();
    return;
  }
  stopSpeaking();
  const token = {};
  speaker = { token, btn, audio: null, url: '' };
  setSpeakBtn(btn, 'loading');
  try {
    let res;
    try {
      res = await fetch('/api/voice/speak', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
    } catch {
      throw new HttpError(0, { error: t('networkError'), code: 'network' });
    }
    if (!res.ok) {
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      throw new HttpError(res.status, data || { error: t('speakFail') });
    }
    if (!speaker || speaker.token !== token) return;
    const blob = await res.blob();
    if (!speaker || speaker.token !== token) return;
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    speaker.audio = audio;
    speaker.url = url;
    setSpeakBtn(btn, 'playing');
    audio.addEventListener('ended', () => {
      if (speaker && speaker.token === token) stopSpeaking();
    });
    audio.addEventListener('error', () => {
      if (speaker && speaker.token === token) {
        stopSpeaking();
        pushError(new Error(t('speakFail')));
      }
    });
    const started = audio.play();
    if (started && typeof started.catch === 'function') {
      started.catch(() => {
        if (speaker && speaker.token === token) {
          stopSpeaking();
          pushError(new Error(t('speakFail')));
        }
      });
    }
  } catch (err) {
    if (speaker && speaker.token === token) stopSpeaking();
    pushError(new Error(err && err.message ? err.message : t('speakFail')));
  }
}

/* ------------------------------- chat flow ------------------------------- */

function historyForApi() {
  return chatHistory.slice(-12);
}

async function sendChat(text, { source = 'typed' } = {}) {
  if (busy || care.active) return { ok: false, code: 'busy_local' };
  if (uploadingCount > 0) return { ok: false, code: 'uploading' };
  const clean = String(text || '').trim();
  const attached = pendingUploads.slice();
  if (!clean && !attached.length) return { ok: false, code: 'empty' };
  const bubbleText = clean || t('attachedOnly');
  const historyText = clean || t('uploadPrompt');

  busy = true;
  opened = true;
  setComposerBusy(true);
  renderOpening();
  pushUser(bubbleText, attached);
  if (attached.length) {
    // The attachments are in the message now: clear the composer row at once.
    pendingUploads = pendingUploads.filter((p) => !attached.some((a) => a.id === p.id));
    renderAttachments();
  }
  const pending = pushPending(t('thinking'));
  const still = setTimeout(() => {
    if (pending.isConnected) {
      const b = pending.querySelector('.msg-text');
      if (b) b.textContent = t('stillThinking');
    }
  }, 4500);

  try {
    const sentHistory = historyForApi();
    const data = await api('/api/chat', { method: 'POST', body: { text: clean, history: sentHistory, contextVersion: historyVersion, uploadIds: attached.map((u) => u.id) } });
    clearTimeout(still);
    pending.remove();

    const forgot = data.toolEvents?.some(ev => ev.name === 'forget' && ev.result?.removed);
    // If this tab sent a transcript the server refused (a thread was pulled or
    // reset in another tab), the old transcript must not be kept either.
    const staleHistory = sentHistory.length > 0 && data.historyAccepted === false;
    if (forgot || staleHistory) newTranscript();
    const dropped = forgot || staleHistory;
    historyVersion = data.contextVersion || null;
    if (!dropped) chatHistory.push({ role: 'user', content: historyText });
    let reply = String(data.reply || '');
    if (looksLikeJson(reply)) reply = t('genericReply');
    if (reply && !dropped) chatHistory.push({ role: 'assistant', content: reply });
    if (chatHistory.length > 24) chatHistory = chatHistory.slice(-24);

    const replyEl = pushCocoa(reply, data.toolEvents || [], { demo: data.demo, userText: clean });
    if (source === 'voice' && reply) {
      // Spoken question → spoken answer. The reply's 🔊 button stops it early.
      speakReply(replyEl, reply);
    }
    try {
      await refreshState();
    } catch {
      /* the reply arrived; state will sync on the next poll */
    }
    return { ok: true, data };
  } catch (err) {
    clearTimeout(still);
    pending.remove();
    if (attached.length) {
      // The turn did not go through: put the files back so Try again keeps them.
      const have = new Set(pendingUploads.map((p) => p.id));
      pendingUploads = [...attached.filter((a) => !have.has(a.id)), ...pendingUploads].slice(0, UPLOAD_MAX_FILES);
      renderAttachments();
    }
    return presentChatError(err, clean, source);
  } finally {
    busy = false;
    setComposerBusy(false);
    renderAttachments();
    renderOpening();
  }
}

function presentChatError(err, text, source) {
  const code = err.code || 'error';
  if (code === 'cooldown' || code === 'busy') {
    return { ok: false, code, retryAfterSec: err.retryAfterSec || 2 };
  }
  const bubbleEl = pushError(err);
  const providerProblem = code === 'provider_down' || code === 'not_configured' || err.status === 502 || err.status === 503 || err.status === 504;
  if (providerProblem || code === 'network') {
    // Tools may have written before the provider failed: pull fresh state so
    // the sweater and the demo note show exactly what was saved.
    refreshState().catch(() => {});
    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn small primary';
    retry.textContent = t('retry');
    retry.addEventListener('click', () => {
      actions.remove();
      if (source === 'demo:knit') runDemo('knit');
      else if (source === 'demo:recipe') runDemo('recipe');
      else sendChat(text, { source: 'typed' });
    });
    actions.appendChild(retry);
    if (providerProblem) {
      const link = document.createElement('a');
      link.className = 'btn small';
      link.href = '/media/cocoa-demo.mp4';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = t('watchVideo');
      actions.appendChild(link);
    }
    bubbleEl.appendChild(actions);
  }
  return { ok: false, code };
}

async function runDemo(kind) {
  if (busy) return;
  const text = (S && S.demo && S.demo[kind]) || DEMO_FALLBACK[kind];
  demoBusy = kind;
  renderOpening();
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await sendChat(text, { source: `demo:${kind}` });
      if (r.ok) return;
      if ((r.code === 'cooldown' || r.code === 'busy' || r.code === 'busy_local') && attempt < 3) {
        await sleep((Math.min(r.retryAfterSec || 2, 5) + 0.15) * 1000);
        continue;
      }
      return;
    }
  } finally {
    demoBusy = null;
    renderOpening();
  }
}

/* ------------------------------- language ------------------------------- */

async function switchLang(next) {
  if (next === lang || busy) return;
  try {
    await api('/api/lang', { method: 'POST', body: { lang: next } });
  } catch {
    return;
  }
  lang = next;
  applyTexts();
  try {
    await refreshState();
  } catch {
    /* texts are already switched */
  }
}

/* ---------------------------------- reset --------------------------------- */

async function resetSession() {
  if (busy || care.active) return;
  if (!window.confirm(t('resetConfirm'))) return;
  stopSpeaking();
  if (voiceRecorder) stopVoiceRecording();
  try {
    await api('/api/reset', { method: 'POST', body: {} });
  } catch {
    return;
  }
  newTranscript();
  opened = false;
  deliveredList = [];
  inboxSeen = new Set();
  knownFired = new Set();
  closePopover();
  $('messages').replaceChildren();
  S = null;
  firstSweaterRender = true;
  await refreshState({ initial: true });
}

/* ---------------------------------- boot --------------------------------- */

function bind() {
  $('btn-knit').addEventListener('click', () => runDemo('knit'));
  $('btn-recipe').addEventListener('click', () => runDemo('recipe'));
  $('lang-en').addEventListener('click', () => switchLang('en'));
  $('lang-id').addEventListener('click', () => switchLang('id'));
  $('btn-reset').addEventListener('click', resetSession);

  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('input');
    const text = input.value;
    if (busy) return;
    if (!text.trim() && !pendingUploads.length) return;
    if (uploadingCount > 0) return;
    input.value = '';
    sendChat(text, { source: 'typed' });
  });

  $('attach').addEventListener('click', () => {
    if (!busy && uploadingCount === 0) $('file-input').click();
  });
  const mic = $('mic');
  if (mic) {
    mic.addEventListener('click', () => {
      if (voiceRecorder) stopVoiceRecording();
      else startVoiceRecording();
    });
  }
  $('file-input').addEventListener('change', async (e) => {
    const files = e.target.files;
    await attachFiles(files);
    e.target.value = '';
  });
  const composer = $('composer');
  composer.addEventListener('dragover', (e) => {
    e.preventDefault();
    composer.classList.add('dropping');
  });
  composer.addEventListener('dragleave', () => composer.classList.remove('dropping'));
  composer.addEventListener('drop', (e) => {
    e.preventDefault();
    composer.classList.remove('dropping');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) attachFiles(e.dataTransfer.files);
  });

  $('patch-pop-close').addEventListener('click', closePopover);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && popKind) closePopover();
  });
  document.addEventListener('click', (e) => {
    if (!popKind) return;
    const target = e.target;
    if (target && target.closest && (target.closest('#patch-pop') || target.closest('.patch') || target.closest('.chip'))) return;
    closePopover();
  });

  const svg = $('sweater');
  svg.addEventListener('click', (e) => {
    const p = e.target.closest ? e.target.closest('.patch') : null;
    if (p && !p.classList.contains('off')) showEvidence(p.dataset.patch, p);
  });
  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const p = e.target.closest ? e.target.closest('.patch') : null;
    if (p && !p.classList.contains('off')) {
      e.preventDefault();
      showEvidence(p.dataset.patch, p);
    }
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    try {
      await refreshState({ away: true });
    } catch {
      /* ignore */
    }
  });
  window.addEventListener('focus', async () => {
    try {
      await refreshState({ away: deliveredList.length === 0 });
    } catch {
      /* ignore */
    }
  });
}

async function boot() {
  bind();
  applyTexts();
  setInterval(tickCountdown, 250);
  try {
    const st = await api('/api/state');
    applyState(st, { initial: true });
    schedulePoll();
  } catch (err) {
    document.documentElement.classList.remove('loading');
    pushError(err);
    renderOpening();
  }
  renderOpening();
}

const care = createCare({ api, refreshState, newTranscript, renderOpening, closePopover });
boot();
