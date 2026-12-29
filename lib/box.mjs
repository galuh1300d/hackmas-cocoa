// Cocoa — her Box archive, through the Sprites Box connector.
//
// Files live in one folder named "Cocoa" at the root of the owner's Box
// account. The gateway attaches the Box token inside Fly; Cocoa only ever
// knows the connector id. Endpoints used (all allowed by the connector):
//   GET  /2.0/folders/0/items            find the archive folder
//   POST /2.0/folders                   create it on first use
//   GET  /2.0/folders/<id>/items        list the archive
//   POST /upload/files/content          upload a document (multipart)
//   GET  /2.0/files/<id>                file name/size
//   GET  /2.0/files/<id>/content        download a file
import crypto from 'node:crypto';
import { gatewayFetch } from './gateway.mjs';

export const DEFAULT_BOX_FOLDER = 'Cocoa';
export const BOX_READ_MAX_BYTES = 4 * 1024 * 1024; // keep one read light on the Sprite
export const BOX_LIST_MAX = 25;

export function boxReady(cfg) {
  const c = cfg && cfg.connectors && cfg.connectors.box;
  return Boolean(c && c.id);
}

/** Sanitised archive folder name from config (default "Cocoa"). */
export function boxFolderName(cfg) {
  const raw = cfg && cfg.box && typeof cfg.box.folder === 'string' ? cfg.box.folder : '';
  const clean = raw.replace(/[\\/\u0000-\u001f\u007f]/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60);
  return clean || DEFAULT_BOX_FOLDER;
}

export function boxFileUrl(id) {
  return `https://app.box.com/file/${encodeURIComponent(String(id))}`;
}

export function boxFolderUrl(id) {
  return `https://app.box.com/folder/${encodeURIComponent(String(id))}`;
}

/** Trim a Box item to the fields Cocoa needs. */
export function cleanBoxEntry(e) {
  const type = e && e.type ? String(e.type) : 'file';
  const id = e && e.id !== undefined ? String(e.id) : '';
  return {
    id,
    type,
    name: String((e && e.name) || ''),
    size: Number((e && e.size) || 0) || 0,
    updated: (e && (e.modified_at || e.created_at)) || null,
    url: type === 'file' ? boxFileUrl(id) : type === 'folder' ? boxFolderUrl(id) : null,
  };
}

// The folder id is remembered for the life of the process so a save does not
// search Box again every time. Cleared by tests.
const folderCache = new Map();
export function clearBoxCache() {
  folderCache.clear();
}

function errWith(code, message) {
  return Object.assign(new Error(message || code), { code });
}

/**
 * Resolve (and with `create`, make) Cocoa's archive folder.
 * Order: explicit config folderId → listing the owner's root → create.
 */
export async function ensureBoxFolder(cfg, { create = true, timeoutMs = 30000 } = {}) {
  const fixed = cfg && cfg.box && cfg.box.folderId ? String(cfg.box.folderId) : '';
  if (fixed) return { id: fixed, name: boxFolderName(cfg), created: false };
  const connector = cfg.connectors.box;
  const name = boxFolderName(cfg);
  const key = `${connector.id}|${name.toLowerCase()}`;
  const hit = folderCache.get(key);
  if (hit) return { ...hit, created: false };

  const root = await gatewayFetch(cfg, 'box', '/2.0/folders/0/items?fields=id,type,name&limit=1000', { method: 'GET', timeoutMs });
  const entries = Array.isArray(root && root.entries) ? root.entries : [];
  const found = entries.find((e) => e && e.type === 'folder' && String(e.name || '').toLowerCase() === name.toLowerCase());
  if (found) {
    const folder = { id: String(found.id), name: String(found.name) };
    folderCache.set(key, folder);
    return { ...folder, created: false };
  }
  if (!create) return null;
  const made = await gatewayFetch(cfg, 'box', '/2.0/folders', { method: 'POST', body: { name, parent: { id: '0' } }, timeoutMs });
  if (!made || !made.id) throw errWith('box_folder', 'Box did not return the new folder');
  const folder = { id: String(made.id), name: String(made.name || name) };
  folderCache.set(key, folder);
  return { ...folder, created: true };
}

/**
 * List the contents of Cocoa's archive folder only. With `query`, filter those
 * folder entries by name locally — Cocoa never searches the rest of the Box account.
 * Returns { scope, folder, query, total, entries }.
 */
export async function listBox(cfg, { query = '', limit = BOX_LIST_MAX, timeoutMs = 30000 } = {}) {
  const max = Math.min(50, Math.max(1, Number(limit) || BOX_LIST_MAX));
  const q = String(query || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const all = q ? 1000 : max;
  const folder = await ensureBoxFolder(cfg, { timeoutMs });
  const out = await gatewayFetch(cfg, 'box', `/2.0/folders/${encodeURIComponent(folder.id)}/items?fields=id,type,name,size,modified_at&limit=${all}`, { method: 'GET', timeoutMs });
  let entries = (Array.isArray(out && out.entries) ? out.entries : [])
    .filter((e) => e && (e.type === 'file' || e.type === 'folder'))
    .map(cleanBoxEntry);
  if (q) {
    const needle = q.toLowerCase();
    entries = entries.filter((e) => e.name.toLowerCase().includes(needle));
    return { scope: 'folder', folder, query: q, total: entries.length, entries: entries.slice(0, max) };
  }
  return { scope: 'folder', folder, query: '', total: Number((out && out.total_count) || entries.length) || entries.length, entries: entries.slice(0, max) };
}

/**
 * Is this file id directly inside Cocoa's archive folder? Used for the owner's
 * box_read allow-list: an id outside "Cocoa" is never fetched or downloaded.
 */
export async function boxFileInArchive(cfg, fileId, { timeoutMs = 30000 } = {}) {
  const id = String(fileId || '').trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(id)) return null;
  const folder = await ensureBoxFolder(cfg, { timeoutMs });
  const out = await gatewayFetch(cfg, 'box', `/2.0/folders/${encodeURIComponent(folder.id)}/items?fields=id,type,name,size,modified_at&limit=1000`, { method: 'GET', timeoutMs });
  const entries = Array.isArray(out && out.entries) ? out.entries : [];
  const hit = entries.find((e) => e && String(e.id) === id && (e.type || 'file') === 'file');
  return hit ? { folder, entry: cleanBoxEntry({ ...hit, type: 'file' }) } : null;
}

/** Build the multipart body Box expects: `attributes` first, then `file`. */
export function buildBoxUpload({ boundary, name, parentId, mime, bytes }) {
  const attrs = JSON.stringify({ name: String(name || 'file').slice(0, 200), parent: { id: String(parentId || '0') } });
  const safeName = String(name || 'file').replace(/["\\\r\n]/g, '_').slice(0, 200);
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="attributes"\r\nContent-Type: application/json\r\n\r\n${attrs}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${mime || 'application/octet-stream'}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([head, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []), tail]);
}

/** "surat.docx" → "surat (2).docx" — the next free name Box accepts in a folder. */
export function nextBoxName(name, n) {
  const s = String(name || 'file').slice(0, 190);
  const dot = s.lastIndexOf('.');
  const stem = dot > 0 ? s.slice(0, dot) : s;
  const ext = dot > 0 ? s.slice(dot) : '';
  return `${stem} (${n})${ext}`;
}

/** Box answers 409 item_name_in_use when a file with that name already sits in the folder. */
function isBoxNameConflict(err) {
  if (!err) return false;
  if (err.status === 409) return true;
  try {
    return /item_name_in_use/.test(JSON.stringify(err.body || ''));
  } catch {
    return false;
  }
}

/**
 * Upload one file to a folder in the owner's Box (the archive folder by default).
 * Box refuses a second file with the same name in one folder (409 item_name_in_use);
 * Cocoa then saves it as "name (2).ext", "name (3).ext", … so a repeated save never
 * overwrites or fails.
 */
export async function uploadToBox(cfg, { name, mime, bytes, folderId, timeoutMs = 60000 } = {}) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (!buf.length) throw errWith('box_empty', 'nothing to upload');
  const folder = folderId ? { id: String(folderId), name: null } : await ensureBoxFolder(cfg);
  const baseName = String(name || 'file').slice(0, 200);
  const MAX_TRIES = 6;
  let out = null;
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    const candidate = attempt === 1 ? baseName : nextBoxName(baseName, attempt);
    const boundary = `----cocoa-${crypto.randomBytes(12).toString('hex')}`;
    const body = buildBoxUpload({ boundary, name: candidate, parentId: folder.id, mime, bytes: buf });
    try {
      out = await gatewayFetch(cfg, 'box', '/upload/files/content', {
        method: 'POST',
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        body,
        timeoutMs,
      });
      break;
    } catch (err) {
      if (!isBoxNameConflict(err) || attempt === MAX_TRIES) throw err;
    }
  }
  const entry = (out && Array.isArray(out.entries) && out.entries[0]) || null;
  if (!entry || !entry.id) throw errWith('box_upload', 'Box did not return the uploaded file');
  return { file: cleanBoxEntry({ ...entry, type: 'file' }), folder: { id: folder.id, name: folder.name || boxFolderName(cfg) } };
}

/**
 * Download a file's metadata and bytes. Throws {code:'box_too_large'} before
 * downloading when Box already reports the file is bigger than Cocoa reads.
 */
export async function downloadBoxFile(cfg, fileId, { timeoutMs = 45000 } = {}) {
  const id = String(fileId || '').trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(id)) throw errWith('box_bad_id', 'file id is required');
  const meta = await gatewayFetch(cfg, 'box', `/2.0/files/${encodeURIComponent(id)}?fields=id,type,name,size,extension,modified_at`, { method: 'GET', timeoutMs });
  if (!meta || meta.type !== 'file') throw errWith('box_not_found', 'file not found');
  const size = Number(meta.size) || 0;
  if (size > BOX_READ_MAX_BYTES) throw errWith('box_too_large', 'file is too large to read');
  const dl = await gatewayFetch(cfg, 'box', `/2.0/files/${encodeURIComponent(id)}/content`, { method: 'GET', binary: true, timeoutMs });
  if (!dl.bytes || !dl.bytes.length) throw errWith('box_empty', 'file is empty');
  if (dl.bytes.length > BOX_READ_MAX_BYTES) throw errWith('box_too_large', 'file is too large to read');
  return { file: cleanBoxEntry({ ...meta, type: 'file' }), bytes: dl.bytes, contentType: dl.contentType || 'application/octet-stream' };
}
