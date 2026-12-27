// Cocoa — voice helpers. Speech-to-text and text-to-speech run through the
// Deepgram connector: the gateway attaches the key inside Fly, so no audio key
// ever lands on the Sprite. Everything here is pure and unit-tested.

export const SPEAK_MODEL = 'aura-2-thalia-en';
// Deepgram's Indonesian voice is a Flux model (served on /v2/speak). English
// keeps the Aura-2 voice; a Flux model automatically picks the v2 path.
export const SPEAK_MODEL_ID = 'flux-dewi-id';
export const LISTEN_MODEL = 'nova-3';
export const SPEAK_MAX_CHARS = 600;

// Audio the browser may record or upload (MediaRecorder differs by browser:
// Safari records audio/mp4, Chrome records audio/webm).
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
