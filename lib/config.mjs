// Cocoa — configuration helpers.
// Secrets never live here: connectors are addressed by id through the
// Sprites gateway, which attaches the stored credential inside Fly.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.COCAO_DATA_DIR || path.join(ROOT, 'data');

// Sprites 2 gateway (reachable only from inside a Sprite).
export const GATEWAY = (process.env.SPRITES_GATEWAY || 'http://sprite.internal/v1/gateway').replace(/\/+$/, '');

export function loadConfig() {
  const file = path.join(DATA_DIR, 'config.json');
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    cfg = {};
  }
  cfg.connectors = cfg.connectors && typeof cfg.connectors === 'object' ? cfg.connectors : {};
  cfg.llm = Array.isArray(cfg.llm) ? cfg.llm : [];
  cfg.timezone = cfg.timezone || 'Asia/Jakarta';
  return cfg;
}
