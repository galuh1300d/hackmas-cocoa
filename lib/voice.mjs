// Cocoa — voice helpers. English speech runs through the Groq connector
// (Whisper listens, Orpheus speaks — the same pair Nova uses in coarena-chat);
// Indonesian and any Groq hiccup fall back to the Deepgram connector. The
// gateway attaches the key inside Fly, so no audio key ever lands on the
// Sprite. Everything here is pure and unit-tested.

export const SPEAK_MODEL = 'aura-2-thalia-en';
// Deepgram's Indonesian voice is a Flux model (served on /v2/speak). English
// keeps the Aura-2 voice; a Flux model automatically picks the v2 path.
export const SPEAK_MODEL_ID = 'flux-dewi-id';
export const LISTEN_MODEL = 'nova-3';
export const SPEAK_MAX_CHARS = 600;

// Audio the browser may record or upload (MediaRecorder differs by browser:
// Safari records audio/mp4, Chrome records audio/webm).
// Groq voice (English): Whisper large-v3-turbo listens, Orpheus speaks. Orpheus
// is an English-only voice, so Indonesian keeps the Deepgram Flux voice.
export const GROQ_STT_MODEL = 'whisper-large-v3-turbo';
export const GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';
export const GROQ_LISTEN_PATH = 'audio/transcriptions';
export const GROQ_SPEAK_PATH = 'audio/speech';
export const GROQ_TTS_MAX_CHARS = 200; // Orpheus reads at most ~200 characters per request
export const GROQ_VOICES = ['autumn', 'diana', 'hannah', 'troy', 'austin', 'daniel'];
export const GROQ_DEFAULT_VOICE = 'autumn';

export const VOICE_MIME = {
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/aac': 'audio/aac',
  'audio/flac': 'audio/flac',
};

/** Normalise an incoming audio Content-Type; null when it is not audio we accept. */
export function audioContentType(header) {
  const c = String(header || '').split(';')[0].trim().toLowerCase();
  return VOICE_MIME[c] || null;
}

/** Deepgram listen path for the session language (Nova-3 understands both en and id). */
export function listenPath(lang = 'en') {
  const language = lang === 'id' ? 'id' : 'en';
  return `/v1/listen?model=${LISTEN_MODEL}&language=${language}&smart_format=true&punctuate=true`;
}

/** Pick the speak model: voice.speakModel may be a string or per-language map. */
export function speakModelFor(setting, lang = 'en') {
  const fallback = lang === 'id' ? SPEAK_MODEL_ID : SPEAK_MODEL;
  if (!setting) return fallback;
  if (typeof setting === 'string') return setting;
  if (typeof setting === 'object') {
    const picked = setting[lang] || setting.en || setting.default;
    if (typeof picked === 'string' && picked.trim()) return picked.trim();
  }
  return fallback;
}

/** Deepgram speak path. Aura-2 (/v1/speak) and Flux (/v2/speak) both return MP3. */
export function speakPath(model = SPEAK_MODEL) {
  const chosen = model || SPEAK_MODEL;
  const version = /^flux-/i.test(chosen) ? 'v2' : 'v1';
  return `/${version}/speak?model=${encodeURIComponent(chosen)}&encoding=mp3`;
}

/** Pull the transcript out of a Deepgram /v1/listen response. */
export function parseListen(json) {
  const alt = json && json.results && json.results.channels && json.results.channels[0] && json.results.channels[0].alternatives && json.results.channels[0].alternatives[0];
  const text = String((alt && alt.transcript) || '').replace(/\s+/g, ' ').trim();
  const meta = (json && json.metadata) || {};
  return {
    text,
    seconds: Number(meta.duration) || 0,
    confidence: alt && typeof alt.confidence === 'number' ? alt.confidence : null,
  };
}

/**
 * Make a reply safe and pleasant to hear: drop code fences, markdown marks,
 * link targets and raw URLs, collapse whitespace, and cut long text at a
 * sentence or word boundary so speech never runs for minutes.
 */
export function cleanSpeakText(input, maxChars = SPEAK_MAX_CHARS) {
  let s = String(input || '');
  s = s.replace(/```[\s\S]*?```/g, ' ');
  s = s.replace(/`([^`]*)`/g, '$1');
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/https?:\/\/\S+/g, ' ');
  s = s.replace(/[*_#>~|]+/g, ' ');
  s = s.replace(/^\s*[-•]\s*/gm, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/\s+([,.!?;:])/g, '$1');
  const limit = Math.max(40, Number(maxChars) || SPEAK_MAX_CHARS);
  if (s.length <= limit) return s;
  const cut = s.slice(0, limit);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentence > limit * 0.5) return cut.slice(0, sentence + 1).trim();
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.5 ? cut.slice(0, space) : cut).trim()}…`;
}

/* ------------------------------- Groq voice ------------------------------- */
// English conversation: Groq Whisper hears the clip, Coarena writes the reply,
// Groq Orpheus reads it back (the same pair Nova uses in coarena-chat).

/** Whisper picks the decoder from the file extension, so send one that fits. */
export function groqAudioFilename(ctype) {
  const ext = {
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mp4': 'mp4',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/aac': 'aac',
    'audio/flac': 'flac',
  }[ctype] || 'webm';
  return `voice.${ext}`;
}

/** Resolve the Orpheus voice: a valid setting, else the built-in default. */
export function groqVoice(setting) {
  const pick = typeof setting === 'string' ? setting.trim() : '';
  return GROQ_VOICES.includes(pick) ? pick : GROQ_DEFAULT_VOICE;
}

/** Pull the transcript (and duration, when Whisper's verbose_json sent one). */
export function parseGroqTranscribe(json) {
  const text = String((json && json.text) || '').replace(/\s+/g, ' ').trim();
  const seconds = Number(json && json.duration) || 0;
  const confidence = json && typeof json.confidence === 'number' ? json.confidence : null;
  return { text, seconds, confidence };
}

function splitLongPiece(value, limit) {
  const out = [];
  let rest = value;
  while (rest.length > limit) {
    const window = rest.slice(0, limit + 1);
    const clause = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
    const space = window.lastIndexOf(' ');
    const cut = clause > limit / 2 ? clause + 1 : space > 0 ? space : limit;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Sentence-first packing for Orpheus: markdown is stripped first, then whole
 * sentences are packed into requests that stay under the ~200-char limit.
 */
export function groqSpeakChunks(text, limit = GROQ_TTS_MAX_CHARS) {
  const clean = cleanSpeakText(text, SPEAK_MAX_CHARS);
  if (!clean) return [];
  const max = Math.max(40, Number(limit) || GROQ_TTS_MAX_CHARS);
  const pieces = [];
  for (const sentence of clean.split(/(?<=[.!?…])\s+/)) {
    const trimmed = sentence.trim();
    if (trimmed) pieces.push(...splitLongPiece(trimmed, max));
  }
  const chunks = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) current = piece;
    else if (current.length + 1 + piece.length <= max) current += ` ${piece}`;
    else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function readWav(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.byteLength < 12) return null;
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) return null;
  let format = null;
  let samples = null;
  let offset = 12;
  while (offset + 8 <= u8.byteLength) {
    const id = view.getUint32(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = Math.min(start + size, u8.byteLength);
    if (id === 0x666d7420) format = u8.subarray(start, end);
    else if (id === 0x64617461) samples = u8.subarray(start, end);
    offset = end + (size % 2);
  }
  return format && samples ? { format, samples } : null;
}

/**
 * Joins Orpheus WAV chunks into one playable file, patching both RIFF sizes.
 * Returns null when a part is not a WAV the browser could play.
 */
export function concatWav(parts) {
  if (!Array.isArray(parts) || !parts.length) return null;
  if (parts.length === 1) {
    const one = parts[0] instanceof Uint8Array ? parts[0] : new Uint8Array(parts[0]);
    return readWav(one) ? one : null;
  }
  const wavs = [];
  for (const part of parts) {
    const wav = readWav(part);
    if (!wav) return null;
    wavs.push(wav);
  }
  const format = wavs[0].format;
  const formatSize = format.byteLength + (format.byteLength % 2);
  const total = wavs.reduce((sum, wav) => sum + wav.samples.byteLength, 0);
  const out = new Uint8Array(20 + formatSize + 8 + total);
  const view = new DataView(out.buffer);
  const tag = (offset, value) => {
    for (let index = 0; index < 4; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  tag(0, 'RIFF');
  view.setUint32(4, out.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, format.byteLength, true);
  out.set(format, 20);
  const dataStart = 20 + formatSize;
  tag(dataStart, 'data');
  view.setUint32(dataStart + 4, total, true);
  let cursor = dataStart + 8;
  for (const wav of wavs) {
    out.set(wav.samples, cursor);
    cursor += wav.samples.byteLength;
  }
  return out;
}
