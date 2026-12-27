// Cocoa — language helpers shared by the server, tools and scheduled messages.
// English is the default for new (guest) visitors; Indonesian is one click away.
export const TZ = 'Asia/Jakarta';
export const LANGS = ['en', 'id'];

export function normalizeLang(value, fallback = 'en') {
  return value === 'en' || value === 'id' ? value : fallback;
}

function fmt(lang, options) {
  return new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-GB', options);
}

const whenFmt = {
  en: fmt('en', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }),
  id: fmt('id', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }),
};

/** "Sat, 27 Dec, 20:31 UTC+7" / "Sab, 27 Des, 20.31 WIB (UTC+7)" — seconds optional. */
export function formatWhen(iso, lang = 'en', { seconds = false } = {}) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  let text = whenFmt[normalizeLang(lang)].format(d);
  if (!seconds) text = text.replace(/:?\d{2}$/, (m) => (m.startsWith(':') || m.startsWith('.') ? '' : ''));
  return lang === 'id' ? `${text} WIB (UTC+7)` : `${text} UTC+7`;
}

/** Calendar date (YYYY-MM-DD) of `date` in Asia/Jakarta (UTC+7). */
export function wibDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Long local date label, e.g. "Sunday, 27 December 2026". */
export function wibDateLabel(date = new Date(), lang = 'en') {
  const d = date instanceof Date ? date : new Date(date);
  return fmt(normalizeLang(lang), {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function wibTime(date = new Date(), lang = 'en') {
  const d = date instanceof Date ? date : new Date(date);
  const text = fmt(normalizeLang(lang), { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return lang === 'id' ? `${text} WIB (UTC+7)` : `${text} UTC+7`;
}

/* ------------------------------ demo script ------------------------------ */
// The one-click judge demo sends one of these exact messages through the normal
// agent path. The server recognises them only to tag the result for the UI.

export const DEMO = {
  knit: {
    en: 'Remember I like cinnamon in my cocoa. In 20 seconds, remind me to stir it.',
    id: 'Ingat ya aku suka kayu manis di cokelat panasku. 20 detik lagi, ingatkan aku untuk mengaduknya.',
  },
  recipe: {
    en: 'Search the web for a classic hot cocoa recipe.',
    id: 'Cari di web resep cokelat panas klasik.',
  },
};

/** 'knit' | 'recipe' | null for an exact canonical demo message. */
export function demoKindForText(text) {
  const t = String(text || '').trim();
  for (const [kind, byLang] of Object.entries(DEMO)) {
    for (const lang of LANGS) if (byLang[lang] === t) return kind;
  }
  return null;
}

/* --------------------------- public sample data -------------------------- */
// Synthetic and clearly labelled. Never mixed with a visitor's own data.

export const SAMPLE_BRIEFING = {
  en: {
    label: 'Sample morning briefing',
    note: 'Synthetic example of what Cocoa writes for her owner at 07:00 WIB (UTC+7) — not generated from your data.',
    text: 'Good morning! ☀️ A fresh page is waiting for you today. Start it with something warm, pick one small thing you truly want to finish, and be kind to yourself while you do. Cocoa is keeping your reminders safe on her Sprite — come back whenever you need her.',
  },
  id: {
    label: 'Sample morning briefing',
    note: 'Contoh sintetis pesan yang Cocoa tulis untuk pemiliknya pukul 07.00 WIB (UTC+7) — bukan dibuat dari datamu.',
    text: 'Selamat pagi! ☀️ Lembaran baru menantimu hari ini. Mulai dengan sesuatu yang hangat, pilih satu hal kecil yang benar-benar ingin kamu selesaikan, dan bersikap lembutlah pada dirimu. Cocoa menjaga pengingatmu tetap aman di Sprite-nya — kembalilah kapan pun kamu membutuhkannya.',
  },
};

export function sampleBriefing(lang = 'en') {
  return { ...SAMPLE_BRIEFING[normalizeLang(lang)], synthetic: true };
}

/* ------------------------------ server copy ------------------------------ */

export const MSG = {
  reminderInbox: {
    en: (text) => `⏰ Reminder: ${text}`,
    id: (text) => `⏰ Pengingat: ${text}`,
  },
  rateLimited: {
    en: (s) => `Cocoa needs a little breather — too many requests right now. Please try again in ${s} seconds.`,
    id: (s) => `Cocoa butuh istirahat sebentar — terlalu banyak permintaan. Coba lagi dalam ${s} detik.`,
  },
  busy: {
    en: 'Cocoa is still stirring the last cup. Please wait a moment and try again.',
    id: 'Cocoa masih mengaduk cangkir sebelumnya. Tunggu sebentar lalu coba lagi.',
  },
  providerDown: {
    en: "Cocoa's model provider didn't answer just now. Nothing you saved is lost — please try again in a moment.",
    id: 'Provider model Cocoa tidak menjawab barusan. Yang sudah tersimpan tidak hilang — coba lagi sebentar.',
  },
  searchQuota: {
    en: 'Cocoa has used up her web searches for now. Please try again later.',
    id: 'Jatah pencarian web Cocoa sudah habis untuk saat ini. Coba lagi nanti.',
  },
  docQuota: {
    en: 'Cocoa has made as many documents as she can for now. Please try again later.',
    id: 'Cocoa sudah membuat dokumen sebanyak yang dia bisa untuk saat ini. Coba lagi nanti.',
  },
  uploadQuota: {
    en: 'Cocoa has received as many documents as she can for now. Please try again later.',
    id: 'Cocoa sudah menerima dokumen sebanyak yang dia bisa untuk saat ini. Coba lagi nanti.',
  },
  renderQuota: {
    en: 'Cocoa has used up her Blender renders for now. Please try again later.',
    id: 'Jatah render Blender Cocoa sudah habis untuk saat ini. Coba lagi nanti.',
  },
  renderBusy: {
    en: 'Blender is still rendering another clip on Cocoa\'s Sprite. Please try again in a minute.',
    id: 'Blender masih merender klip lain di Sprite Cocoa. Coba lagi sebentar lagi.',
  },
  renderNoBlender: {
    en: 'Blender is not installed on Cocoa\'s Sprite right now, so she cannot render the 3D scene.',
    id: 'Blender belum terpasang di Sprite Cocoa saat ini, jadi dia belum bisa merender adegan 3D-nya.',
  },
  renderFailed: {
    en: 'Blender stopped before the render finished. Please try again in a moment.',
    id: 'Blender berhenti sebelum render selesai. Coba lagi sebentar.',
  },
  uploadName: {
    en: 'The uploaded file needs a name.',
    id: 'File yang diunggah butuh nama.',
  },
  uploadEmpty: {
    en: 'That file is empty.',
    id: 'File itu kosong.',
  },
  uploadTooLarge: {
    en: 'That file is too large to upload (max 4 MB).',
    id: 'File itu terlalu besar untuk diunggah (maks 4 MB).',
  },
  uploadBadType: {
    en: 'Cocoa can read Word (.docx), Excel (.xlsx), PowerPoint (.pptx), PDF, TXT, MD, CSV and JSON files.',
    id: 'Cocoa bisa membaca file Word (.docx), Excel (.xlsx), PowerPoint (.pptx), PDF, TXT, MD, CSV, dan JSON.',
  },
  uploadNoText: {
    en: 'Cocoa could not find readable text in that file.',
    id: 'Cocoa tidak menemukan teks yang bisa dibaca di file itu.',
  },
  uploadInvalid: {
    en: 'That file looks damaged or incomplete.',
    id: 'File itu tampak rusak atau tidak lengkap.',
  },
  uploadFailed: {
    en: 'The upload did not finish. Please try again.',
    id: 'Unggahan tidak selesai. Coba lagi.',
  },
  uploadPrompt: {
    en: 'I attached a document. Read it and give me a short summary, then ask what I would like to do with it.',
    id: 'Aku melampirkan sebuah dokumen. Tolong baca dan beri ringkasan singkat, lalu tanya mau diapakan.',
  },
  emptyMessage: {
    en: 'Write a message for Cocoa first.',
    id: 'Tulis dulu pesan untuk Cocoa.',
  },
  messageTooLong: {
    en: 'That message is too long for Cocoa (max 2000 characters).',
    id: 'Pesan itu terlalu panjang untuk Cocoa (maksimal 2000 karakter).',
  },
  bodyTooLarge: {
    en: 'That request is too large.',
    id: 'Permintaan itu terlalu besar.',
  },
  badJson: {
    en: 'The request was not valid JSON.',
    id: 'Permintaan bukan JSON yang valid.',
  },
  factRequired: {
    en: 'A memory needs a fact.',
    id: 'Ingatan butuh sebuah fakta.',
  },
  reminderTextRequired: {
    en: 'A reminder needs some text.',
    id: 'Pengingat butuh teks.',
  },
  reminderWhenInvalid: {
    en: 'That reminder time is not valid.',
    id: 'Waktu pengingat itu tidak valid.',
  },
  reminderWhenPast: {
    en: 'That reminder time is already in the past.',
    id: 'Waktu pengingat itu sudah lewat.',
  },
  langInvalid: {
    en: 'Language must be "en" or "id".',
    id: 'Bahasa harus "en" atau "id".',
  },
  searchDown: {
    en: 'Cocoa could not reach her search connector just now.',
    id: 'Cocoa tidak bisa menghubungi connector pencariannya barusan.',
  },

  memoryQuota: {
    en: 'Cocoa has used up her memory recalls for now. Please try again later.',
    id: 'Jatah mengingat semantik Cocoa sudah habis untuk saat ini. Coba lagi nanti.',
  },
  memoryDown: {
    en: 'Cocoa could not reach her semantic memory just now. Please try again in a moment.',
    id: 'Cocoa tidak bisa membuka memori semantiknya barusan. Coba lagi sebentar.',
  },
  voiceQuota: {
    en: 'Cocoa has listened and spoken a lot today. Please try again later.',
    id: 'Cocoa sudah banyak mendengar dan berbicara hari ini. Coba lagi nanti.',
  },
  voiceDown: {
    en: "Cocoa's voice service didn't answer just now. Please try again in a moment.",
    id: 'Layanan suara Cocoa tidak menjawab barusan. Coba lagi sebentar.',
  },
  voiceNoSpeech: {
    en: "I didn't catch any words in that recording. Try again a little closer to the mic.",
    id: 'Aku tidak menangkap kata apa pun di rekaman itu. Coba lagi lebih dekat ke mikrofon.',
  },
  voiceBadType: {
    en: 'That audio format is not supported.',
    id: 'Format audio itu tidak didukung.',
  },
  voiceTooLarge: {
    en: 'That voice clip is too long. Keep it under a few seconds.',
    id: 'Rekaman suara itu terlalu panjang. Buat di bawah beberapa detik.',
  },
  voiceEmpty: {
    en: 'The recording was empty. Please try again.',
    id: 'Rekamannya kosong. Coba lagi.',
  },
  speakEmpty: {
    en: 'There is nothing to read aloud.',
    id: 'Tidak ada yang bisa dibacakan.',
  },
  boxDown: {
    en: "Cocoa couldn't reach her Box archive just now. Please try again in a moment.",
    id: 'Cocoa tidak bisa membuka arsip Box-nya barusan. Coba lagi sebentar.',
  },
  boxQuota: {
    en: 'Cocoa has used up her Box saves for now. Please try again later.',
    id: 'Jatah menyimpan ke Box Cocoa sudah habis untuk saat ini. Coba lagi nanti.',
  },
  boxNoDoc: {
    en: 'There is no document in this conversation to save to Box yet — ask Cocoa to make one first.',
    id: 'Belum ada dokumen di percakapan ini untuk disimpan ke Box — minta Cocoa membuatnya dulu.',
  },
  boxNotFound: {
    en: "That file isn't in the Box archive (or has been removed).",
    id: 'File itu tidak ada di arsip Box (atau sudah dihapus).',
  },
  boxBadType: {
    en: 'Cocoa can only read Word, Excel, PowerPoint, PDF, text, Markdown, CSV or JSON files from Box.',
    id: 'Cocoa hanya bisa membaca file Word, Excel, PowerPoint, PDF, teks, Markdown, CSV, atau JSON dari Box.',
  },
  boxNoText: {
    en: 'Cocoa found no readable text in that Box file.',
    id: 'Cocoa tidak menemukan teks yang bisa dibaca di file Box itu.',
  },
  boxTooLarge: {
    en: 'That Box file is too large for Cocoa to read (max 4 MB).',
    id: 'File Box itu terlalu besar untuk dibaca Cocoa (maks 4 MB).',
  },
  boxInvalid: {
    en: 'That Box file looks damaged or incomplete.',
    id: 'File Box itu tampak rusak atau tidak lengkap.',
  },
  alreadyKnitted: {
    en: 'Already knitted! The cinnamon is in your cocoa and the bell is hanging on your sweater. No need to send it twice.',
    id: 'Sudah dirajut! Kayu manisnya ada di cokelatmu dan loncengnya sudah tergantung di sweater-mu. Tidak perlu kirim dua kali.',
  },
  demoFinishedReminder: {
    en: 'Your cinnamon memory was already saved, so I only finished the missing step: the 20-second reminder is set now. The bell is on your sweater — you can close this tab.',
    id: 'Ingatan kayu manismu sudah tersimpan, jadi aku hanya menyelesaikan langkah yang belum: pengingat 20 detik baru saja dipasang. Loncengnya ada di sweater-mu — kamu boleh menutup tab ini.',
  },
  demoFinishedMemory: {
    en: 'Your 20-second reminder was already set, so I only finished the missing step: the cinnamon memory is saved now. The bell is untouched.',
    id: 'Pengingat 20 detikmu sudah terpasang, jadi aku hanya menyelesaikan langkah yang belum: ingatan kayu manisnya kini tersimpan. Loncengnya tidak diubah.',
  },
  demoKeptPulled: {
    en: 'I kept your reminder exactly as it was. I did not knit the cinnamon memory back — you pulled that thread out on purpose, so it stays out.',
    id: 'Pengingatmu tetap seperti semula. Aku tidak merajut ulang ingatan kayu manisnya — benang itu sengaja kamu tarik, jadi biar tetap lepas.',
  },
  noSession: {
    en: 'Your session has ended. Refresh the page to start a new one.',
    id: 'Sesimu sudah berakhir. Muat ulang halaman untuk membuat sesi baru.',
  },
  internal: {
    en: 'Something went wrong inside Cocoa. Nothing you saved is lost — please try again.',
    id: 'Ada yang macet di dalam Cocoa. Yang sudah tersimpan tidak hilang — coba lagi sebentar.',
  },
  notFound: { en: 'Not found.', id: 'Tidak ditemukan.' },
};

/** Is this briefing row for "today" in Asia/Jakarta (UTC+7)? */
export function isBriefingForToday(briefing, now = new Date()) {
  return Boolean(briefing && typeof briefing.date === 'string' && briefing.text && briefing.date === wibDate(now));
}

export function msg(key, lang = 'en', ...args) {
  const entry = MSG[key] || MSG.notFound;
  const fn = entry[normalizeLang(lang)] || entry.en;
  return typeof fn === 'function' ? fn(...args) : fn;
}
