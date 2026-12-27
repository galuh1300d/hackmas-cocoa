// Cocoa — the render_blender job runner.
//
// `render_blender` starts a real Blender (Cycles, CPU) render of Cocoa's own
// scene (lib/blender/cocoa_scene.py) on her Sprite and returns at once. The
// script writes status.json after every frame; this module reads it and keeps
// the live frame counter the chat card polls. When Blender finishes, the MP4
// and its first frame stay on the Sprite's disk for the session that asked.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, ROOT } from '../config.mjs';

export const SCENE_PATH = path.join(ROOT, 'lib', 'blender', 'cocoa_scene.py');

export const RENDER_DEFAULTS = {
  width: 432,
  height: 768,
  fps: 12,
  frames: 24,
  samples: 8,
  camera: 'normal',
};

const CAMERAS = ['normal', 'slow', 'fast'];
const ID_RE = /^r_[a-f0-9]{8}$/;
const MAX_JOBS = 8; // finished renders kept on disk (newest win)

/** Blender settings from data/config.json (optional) with safe clamps. */
export function renderSettings(cfg = {}) {
  const b = (cfg && cfg.blender) || {};
  const int = (v, fallback, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.floor(Number(v)))) : fallback);
  return {
    width: int(b.width, RENDER_DEFAULTS.width, 240, 1080),
    height: int(b.height, RENDER_DEFAULTS.height, 240, 1920),
    fps: int(b.fps, RENDER_DEFAULTS.fps, 6, 30),
    frames: int(b.frames, RENDER_DEFAULTS.frames, 4, 96),
    samples: int(b.samples, RENDER_DEFAULTS.samples, 1, 64),
    timeoutMs: int(b.timeoutSec, 300, 10, 900) * 1000,
    keep: int(b.keep, MAX_JOBS, 1, 40),
  };
}

function isExecutable(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Find a Blender binary: COCOA_BLENDER env → config.blender.bin → known installs → PATH. */
export function blenderBin(cfg = {}) {
  const names = [];
  if (process.env.COCOA_BLENDER) names.push(String(process.env.COCOA_BLENDER));
  if (cfg && cfg.blender && cfg.blender.bin) names.push(String(cfg.blender.bin));
  const local = path.join(os.homedir(), '.local', 'blender');
  try {
    for (const dir of fs.readdirSync(local).sort().reverse()) {
      if (/^blender-/i.test(dir)) names.push(path.join(local, dir, 'blender'));
    }
  } catch {
    /* no ~/.local/blender */
  }
  names.push('/Applications/Blender.app/Contents/MacOS/Blender');
  for (const c of names) {
    if (path.isAbsolute(c) || c.includes('/')) {
      if (isExecutable(c)) return c;
    } else {
      for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
        if (dir && isExecutable(path.join(dir, c))) return path.join(dir, c);
      }
    }
  }
  // A bare `blender` on PATH (Linux packages, snap, homebrew).
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir && isExecutable(path.join(dir, 'blender'))) return path.join(dir, 'blender');
  }
  return null;
}

/** True when Blender is installed on this machine (the health endpoint shows it). */
export function renderReady(cfg = {}) {
  return Boolean(blenderBin(cfg));
}

const RENDERS_DIR = () => path.join(DATA_DIR, 'renders');

/** In-memory jobs by id (active and recently finished in this process). */
const jobs = new Map();
let activeId = null;

function writeJsonAtomic(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function cleanTitle(raw, lang = 'en') {
  const t = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 80);
  return t || (lang === 'id' ? 'Cocoa di Blender' : 'Cocoa in Blender');
}

function jobPublic(job) {
  const done = job.state === 'done';
  const total = job.total || job.frames || RENDER_DEFAULTS.frames;
  const frame = Math.min(total, Math.max(0, Number(job.frame) || 0));
  const elapsedSec = Number.isFinite(job.elapsedSec) ? job.elapsedSec : 0;
  const per = Number.isFinite(job.secPerFrame) && job.secPerFrame > 0 ? job.secPerFrame : null;
  let etaSec = null;
  if (job.state === 'rendering' && per) etaSec = Math.max(0, Math.round((total - frame) * per));
  else if (job.state === 'encoding') etaSec = 3;
  return {
    id: job.id,
    title: job.title,
    camera: job.camera,
    width: job.width,
    height: job.height,
    fps: job.fps,
    frames: total,
    total,
    seconds: Math.round((total / job.fps) * 100) / 100,
    samples: job.samples,
    engine: 'Cycles',
    device: job.device || 'CPU',
    state: job.state,
    frame,
    pct: total ? Math.round((frame / total) * 100) : 0,
    elapsedSec: Math.round(elapsedSec * 10) / 10,
    secPerFrame: per ? Math.round(per * 100) / 100 : null,
    etaSec,
    bytes: job.bytes || 0,
    error: job.error || null,
    code: job.code || null,
    videoUrl: done ? `/api/render/${job.id}.mp4` : null,
    posterUrl: done ? `/api/render/${job.id}/poster.png` : null,
  };
}

function saveMeta(job) {
  const meta = {
    id: job.id,
    sid: job.sid,
    title: job.title,
    camera: job.camera,
    width: job.width,
    height: job.height,
    fps: job.fps,
    frames: job.total,
    seconds: Math.round((job.total / job.fps) * 100) / 100,
    samples: job.samples,
    engine: 'Cycles',
    device: job.device || 'CPU',
    state: job.state,
    elapsedSec: job.elapsedSec || 0,
    renderSec: job.renderSec || null,
    secPerFrame: job.secPerFrame || null,
    bytes: job.bytes || 0,
    blender: job.blender || null,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt || null,
    error: job.error || null,
    code: job.code || null,
  };
  try {
    writeJsonAtomic(path.join(job.dir, 'meta.json'), meta);
  } catch {
    /* the disk is the fallback, not the source of truth while the job lives */
  }
}

/** Remove the oldest finished render folders beyond `keep` (never the active one). */
function pruneRenders(keep) {
  let entries;
  try {
    entries = fs.readdirSync(RENDERS_DIR()).filter((n) => ID_RE.test(n));
  } catch {
    return;
  }
  const rows = [];
  for (const name of entries) {
    if (name === activeId) continue;
    try {
      const st = fs.statSync(path.join(RENDERS_DIR(), name));
      rows.push({ name, mtime: st.mtimeMs });
    } catch {
      /* vanished */
    }
  }
  rows.sort((a, b) => b.mtime - a.mtime);
  for (const old of rows.slice(keep)) {
    try {
      fs.rmSync(path.join(RENDERS_DIR(), old.name), { recursive: true, force: true });
      jobs.delete(old.name);
    } catch {
      /* best effort */
    }
  }
}

/** Renders that were mid-flight when the server last stopped can never finish. */
function recoverInterrupted() {
  let entries;
  try {
    entries = fs.readdirSync(RENDERS_DIR()).filter((n) => ID_RE.test(n));
  } catch {
    return;
  }
  for (const name of entries) {
    if (jobs.has(name) && jobs.get(name).state !== 'done') continue;
    const meta = readJson(path.join(RENDERS_DIR(), name, 'meta.json'));
    if (!meta || meta.state === 'done' || meta.state === 'failed') continue;
    meta.state = 'failed';
    meta.code = 'render_interrupted';
    meta.error = 'Interrupted by a restart';
    try {
      writeJsonAtomic(path.join(RENDERS_DIR(), name, 'meta.json'), meta);
    } catch {
      /* ignore */
    }
    const job = Object.assign({ dir: path.join(RENDERS_DIR(), name), total: meta.frames }, meta);
    jobs.set(name, job);
  }
}
recoverInterrupted();

/**
 * Start a real Cycles render in the background. Returns the public job at once.
 * Only one render runs at a time (Blender uses every CPU core of the Sprite).
 */
export function startRender(cfg, { sid, title, camera = 'normal', lang = 'en' } = {}) {
  const cam = CAMERAS.includes(camera) ? camera : 'normal';
  const bin = blenderBin(cfg);
  if (!bin) return { ok: false, code: 'no_blender' };
  if (activeId) return { ok: false, code: 'render_busy' };
  const s = renderSettings(cfg);
  const id = 'r_' + crypto.randomBytes(4).toString('hex');
  const dir = path.join(RENDERS_DIR(), id);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    return { ok: false, code: 'render_failed', detail: String(err.message || err).slice(0, 160) };
  }
  const now = Date.now();
  const job = {
    id,
    sid,
    title: cleanTitle(title, lang),
    camera: cam,
    width: s.width,
    height: s.height,
    fps: s.fps,
    total: s.frames,
    frames: s.frames,
    samples: s.samples,
    engine: 'Cycles',
    device: 'CPU',
    state: 'starting',
    frame: 0,
    elapsedSec: 0,
    secPerFrame: null,
    createdAt: new Date(now).toISOString(),
    dir,
    bytes: 0,
    error: null,
    code: null,
    logTail: '',
  };
  jobs.set(id, job);
  activeId = id;
  saveMeta(job);

  const args = [
    '-b',
    '-noaudio',
    '--factory-startup',
    '-P',
    SCENE_PATH,
    '--',
    '--out',
    dir,
    '--res',
    String(s.width),
    String(s.height),
    '--samples',
    String(s.samples),
    '--frames',
    String(s.frames),
    '--fps',
    String(s.fps),
    '--camera',
    cam,
    '--device',
    'CPU',
    '--encode',
    '1',
  ];
  let child;
  try {
    child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env } });
  } catch (err) {
    job.state = 'failed';
    job.code = 'render_failed';
    job.error = String(err.message || err).slice(0, 200);
    activeId = null;
    saveMeta(job);
    return { ok: false, code: 'render_failed', detail: job.error };
  }
  job.child = child;
  const appendLog = (chunk) => {
    job.logTail = (job.logTail + String(chunk)).slice(-2400);
  };
  child.stdout.on('data', appendLog);
  child.stderr.on('data', appendLog);

  const statusPath = path.join(dir, 'status.json');
  const tick = setInterval(() => {
    const st = readJson(statusPath);
    if (!st) {
      job.elapsedSec = (Date.now() - now) / 1000;
      return;
    }
    if (st.state === 'rendering' || st.state === 'encoding') job.state = st.state;
    if (Number.isFinite(Number(st.frame))) job.frame = Number(st.frame);
    if (Number.isFinite(Number(st.total))) job.total = Number(st.total);
    job.elapsedSec = (Date.now() - now) / 1000;
    if (Number.isFinite(Number(st.secPerFrame)) && Number(st.secPerFrame) > 0) job.secPerFrame = Number(st.secPerFrame);
    else if (job.frame > 0) job.secPerFrame = job.elapsedSec / job.frame;
  }, 250);
  const killTimer = setTimeout(() => {
    job.code = 'render_timeout';
    job.error = 'Blender took too long';
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }, s.timeoutMs);

  let settled = false;
  const finish = (code, signal) => {
    if (settled) return;
    settled = true;
    clearInterval(tick);
    clearTimeout(killTimer);
    job.elapsedSec = (Date.now() - now) / 1000;
    job.finishedAt = new Date().toISOString();
    const mp4 = path.join(dir, 'cocoa.mp4');
    const report = readJson(path.join(dir, 'report.json'));
    const good = code === 0 && report && report.ok && fs.existsSync(mp4) && fs.statSync(mp4).size > 0;
    if (good) {
      const bytes = fs.statSync(mp4).size;
      job.state = 'done';
      job.frame = Number(report.frames) || job.total;
      job.total = Number(report.frames) || job.total;
      job.bytes = bytes;
      job.elapsedSec = Number(report.totalSec) || job.elapsedSec;
      job.renderSec = Number(report.renderSec) || null;
      job.secPerFrame = Number(report.secPerFrame) || job.secPerFrame;
      job.blender = report.blender || null;
      job.error = null;
      job.code = null;
    } else {
      job.state = 'failed';
      job.code = job.code || 'render_failed';
      if (!job.error) {
        const tail = (job.logTail || '').trim().split('\n').slice(-3).join(' | ').slice(0, 240);
        job.error = tail || `Blender exited with code ${code}${signal ? ' (' + signal + ')' : ''}`;
      }
      // A failed render leaves nothing useful behind; free the frames at once
      // (meta.json stays so the card can say what went wrong).
      try {
        fs.rmSync(path.join(dir, 'frames'), { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    }
    saveMeta(job);
    delete job.child;
    if (activeId === id) activeId = null;
    pruneRenders(s.keep);
  };
  child.on('error', (err) => {
    job.code = job.code || 'render_failed';
    job.error = String(err.message || err).slice(0, 200);
    finish(-1, null);
  });
  child.on('close', (code, signal) => finish(code, signal));

  return { ok: true, render: jobPublic(job) };
}

/**
 * Look up a render by id: the live job first, then a finished one on disk
 * (e.g. after the server restarted). Returns null when unknown.
 */
export function findRender(id) {
  if (!ID_RE.test(String(id || ''))) return null;
  if (jobs.has(id)) return jobs.get(id);
  const dir = path.join(RENDERS_DIR(), id);
  const meta = readJson(path.join(dir, 'meta.json'));
  if (!meta || !meta.sid) return null;
  if (meta.state === 'done') {
    if (!fs.existsSync(path.join(dir, 'cocoa.mp4'))) return null;
  } else if (meta.state !== 'failed') {
    return null;
  }
  const job = Object.assign({ dir, total: meta.frames }, meta);
  jobs.set(id, job);
  return job;
}

/** What the chat card / API sees. */
export function publicRender(job) {
  return jobPublic(job);
}

export function renderPaths(id) {
  const dir = path.join(RENDERS_DIR(), id);
  return {
    dir,
    mp4: path.join(dir, 'cocoa.mp4'),
    poster: path.join(dir, 'frames', 'f_0001.png'),
  };
}

/** Stop any running Blender (tests call this so no child outlives the run). */
export function stopActiveRender() {
  if (!activeId) return;
  const job = jobs.get(activeId);
  if (job && job.child) {
    try {
      job.child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
}
