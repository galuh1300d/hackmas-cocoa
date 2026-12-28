// Cocoa — configuration helpers.
// Secrets never live here: connectors are addressed by id through the
// Sprites gateway, which attaches the stored credential inside Fly.
// `data/config.json` only carries connector ids, model names, and optional
// limit overrides (see DEFAULT_LIMITS below).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.COCOA_DATA_DIR || path.join(ROOT, 'data');

// Sprites 2 gateway (reachable only from inside a Sprite).
export const GATEWAY = (process.env.SPRITES_GATEWAY || 'http://sprite.internal/v1/gateway').replace(/\/+$/, '');

// Nebius Token Factory (OpenAI-compatible inference API). Only used when an
// entry in data/config.json → llm opts in with "provider": "nebius"; the key
// is read from the environment (NEBIUS_API_KEY by default), never from config.
export const NEBIUS_API_BASE = 'https://api.tokenfactory.nebius.com/v1';

// Defaults for guest sessions and paid calls (LLM turns + Exa tools). Every
// value is a numeric knob that `data/config.json → "limits"` may override.
export const DEFAULT_LIMITS = {
  sessions: {
    maxGuests: 500, // guest sessions kept at once (oldest idle ones are pruned first)
    guestTtlHours: 24, // guest session + its data expire after this much inactivity
    ownerTtlDays: 30, // owner cookie lifetime
  },
  chat: {
    maxMessageChars: 2000,
    maxHistoryItems: 12,
    maxHistoryChars: 4000,
    minIntervalMs: 1500, // per-session cooldown between chat turns
    windowMs: 10 * 60 * 1000, // rolling window for windowMax
    windowMax: 8,
    dayMs: 24 * 60 * 60 * 1000, // rolling day
    dayMax: 40, // paid chat turns per session per day
    globalWindowMs: 60 * 60 * 1000,
    globalWindowMax: 120, // paid chat turns across all sessions per hour
    globalDayMax: 400, // paid chat turns across all sessions per day
    maxConcurrent: 3, // provider calls in flight at once (per session: 1)
  },
  tools: {
    searchSessionDayMax: 12,
    searchGlobalDayMax: 150,
    readSessionDayMax: 12,
    readGlobalDayMax: 60,
    docSessionDayMax: 20,
    docGlobalDayMax: 80,
    memorySessionDayMax: 40, // semantic recalls from Pinecone
    memoryGlobalDayMax: 200,
    boxSessionDayMax: 20, // documents saved to the owner's Box archive
    boxGlobalDayMax: 60,
    boxListSessionDayMax: 60, // Box folder listings / searches
    boxListGlobalDayMax: 200,
    boxReadSessionDayMax: 40, // files read from Box
    boxReadGlobalDayMax: 150,
  },
  uploads: {
    maxBytes: 4 * 1024 * 1024, // one uploaded document
    sessionDayMax: 15, // uploaded documents per session per day
    globalDayMax: 60, // uploaded documents across all sessions per day
  },
  voice: {
    maxAudioBytes: 2 * 1024 * 1024, // one voice clip (a few seconds of audio)
    sessionDayMax: 80, // speech-to-text calls per session per day
    globalDayMax: 400, // speech-to-text calls across all sessions per day
    speakSessionDayMax: 80, // text-to-speech calls per session per day
    speakGlobalDayMax: 400, // text-to-speech calls across all sessions per day
    maxSpeakChars: 600, // one spoken reply is cut at a sentence boundary past this
  },
};

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Deep-merge `over` into a copy of `base`, keeping only numeric known knobs. */
export function mergeLimits(base = DEFAULT_LIMITS, over = null) {
  const out = {};
  for (const [group, knobs] of Object.entries(base)) {
    out[group] = { ...knobs };
    if (isObj(over) && isObj(over[group])) {
      for (const key of Object.keys(knobs)) {
        const v = over[group][key];
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[group][key] = v;
      }
    }
  }
  return out;
}

export function loadConfig(dataDir = DATA_DIR) {
  const file = path.join(dataDir, 'config.json');
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    cfg = {};
  }
  if (!isObj(cfg)) cfg = {};
  cfg.connectors = isObj(cfg.connectors) ? cfg.connectors : {};
  cfg.llm = Array.isArray(cfg.llm) ? cfg.llm : [];
  cfg.timezone = cfg.timezone || 'Asia/Jakarta';
  cfg.limits = mergeLimits(DEFAULT_LIMITS, cfg.limits);
  return cfg;
}
