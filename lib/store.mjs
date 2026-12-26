// Cocoa — tiny JSON-file store on the Sprite's persistent disk.
// Memory, reminders and the latest morning briefing survive sleep and restarts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.mjs';

function file(name) {
  return path.join(DATA_DIR, name);
}

function read(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function write(name, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = file(`${name}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file(name));
}

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(3).toString('hex')}`;
}

export const TZ = 'Asia/Jakarta';

const whenFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${whenFmt.format(d)} WIB`;
}

/* ----------------------------- memory ----------------------------- */

const MAX_MEMORY = 60;

export function listMemory() {
  const items = read('memory.json', []);
  return Array.isArray(items) ? items : [];
}

export function addMemory(fact, category = 'lainnya') {
  const clean = String(fact || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  if (!clean) throw new Error('Fakta kosong.');
  const items = listMemory();
  const dup = items.find((i) => i.text.toLowerCase() === clean.toLowerCase());
  if (dup) return dup;
  const item = {
    id: uid('m'),
    text: clean,
    category: String(category || 'lainnya').slice(0, 20),
    at: new Date().toISOString(),
  };
  items.push(item);
  if (items.length > MAX_MEMORY) items.splice(0, items.length - MAX_MEMORY);
  write('memory.json', items);
  return item;
}

export function removeMemory(id) {
  const items = listMemory();
  const left = items.filter((i) => i.id !== id);
  if (left.length !== items.length) write('memory.json', left);
  return items.length - left.length;
}

/* ---------------------------- reminders --------------------------- */

const MAX_REMINDERS = 40;

export function listReminders() {
  const items = read('reminders.json', []);
  return (Array.isArray(items) ? items : []).sort((a, b) => new Date(a.when) - new Date(b.when));
}

export function addReminder(text, whenIso) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!clean) throw new Error('Teks pengingat kosong.');
  const d = new Date(whenIso);
  if (Number.isNaN(d.getTime())) throw new Error('Waktu pengingat tidak valid.');
  const items = listReminders();
  const item = { id: uid('r'), text: clean, when: d.toISOString(), at: new Date().toISOString(), firedAt: null };
  items.push(item);
  items.sort((a, b) => new Date(a.when) - new Date(b.when));
  if (items.length > MAX_REMINDERS) items.splice(0, items.length - MAX_REMINDERS);
  write('reminders.json', items);
  return item;
}

export function removeReminder(id) {
  const items = listReminders();
  const left = items.filter((i) => i.id !== id);
  if (left.length !== items.length) write('reminders.json', left);
  return items.length - left.length;
}

/** Reminders that have not fired yet, soonest first. */
export function upcomingReminders(now = new Date()) {
  return listReminders().filter((r) => !r.firedAt && new Date(r.when).getTime() >= now.getTime() - 60 * 1000);
}

/** Reminders whose time has come (or passed within the last day) and not fired yet. */
export function dueReminders(now = new Date()) {
  const edge = now.getTime();
  return listReminders().filter((r) => {
    const t = new Date(r.when).getTime();
    return !r.firedAt && t <= edge && t >= edge - 24 * 3600 * 1000;
  });
}

export function markReminderFired(id) {
  const items = listReminders();
  const it = items.find((r) => r.id === id);
  if (!it) return null;
  it.firedAt = new Date().toISOString();
  write('reminders.json', items);
  return it;
}

/* ------------------------------ inbox ----------------------------- */
// Messages Cocoa sends on her own (fired reminders), shown in the chat thread.

const MAX_INBOX = 30;

export function listInbox() {
  const items = read('inbox.json', []);
  return Array.isArray(items) ? items : [];
}

export function pushInbox(item) {
  const items = listInbox();
  const entry = { id: uid('n'), at: new Date().toISOString(), ...item };
  items.push(entry);
  if (items.length > MAX_INBOX) items.splice(0, items.length - MAX_INBOX);
  write('inbox.json', items);
  return entry;
}

/* ----------------------------- briefing --------------------------- */

export function getBriefing() {
  const b = read('briefing.json', null);
  return b && typeof b === 'object' ? b : null;
}

export function setBriefing(briefing) {
  write('briefing.json', briefing);
  return briefing;
}

/* -------------------------- demo housekeeping --------------------- */

export function resetAll() {
  write('memory.json', []);
  write('reminders.json', []);
  try {
    fs.rmSync(file('briefing.json'), { force: true });
  } catch {
    /* ignore */
  }
}
