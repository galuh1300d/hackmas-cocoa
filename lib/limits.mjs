// Cocoa — in-process rate limits and quotas for paid calls (model turns and
// Exa searches). Limits apply per guest session and globally, and are checked
// before any provider call. The counters live in the server process that
// handles chat; a restart resets them (documented in the README).

export function createLimiter(limits, { now = () => Date.now() } = {}) {
  const perSid = new Map();
  const global = { turns: [], searches: [], reads: [], docs: [], uploads: [], memory: [], voice: [], speak: [], box: [], boxlist: [], boxread: [], render: [], inflight: 0 };

  function bucket(sid) {
    let b = perSid.get(sid);
    if (!b) {
      b = { lastChatAt: 0, turns: [], searches: [], reads: [], docs: [], uploads: [], memory: [], voice: [], speak: [], box: [], boxlist: [], boxread: [], render: [], inflight: 0 };
      perSid.set(sid, b);
    }
    return b;
  }

  function prune(arr, edge) {
    while (arr.length && arr[0] <= edge) arr.shift();
  }

  function countIn(arr, edge) {
    let n = 0;
    for (let i = arr.length - 1; i >= 0 && arr[i] > edge; i--) n++;
    return n;
  }

  /** Ask for permission to run one chat turn (one or more paid model calls). */
  function tryChat(sid) {
    const t = now();
    const b = bucket(sid);
    const c = limits.chat;
    if (b.inflight > 0 || global.inflight >= c.maxConcurrent) return { ok: false, reason: 'busy', retryAfterSec: 3 };
    if (b.lastChatAt && t - b.lastChatAt < c.minIntervalMs) {
      return { ok: false, reason: 'cooldown', retryAfterSec: Math.max(1, Math.ceil((c.minIntervalMs - (t - b.lastChatAt)) / 1000)) };
    }
    prune(b.turns, t - c.dayMs);
    prune(global.turns, t - c.dayMs);
    const inWindow = b.turns.filter((x) => x > t - c.windowMs).length;
    if (inWindow >= c.windowMax) {
      const oldest = b.turns.find((x) => x > t - c.windowMs) || t;
      return { ok: false, reason: 'window', retryAfterSec: Math.max(1, Math.ceil((oldest + c.windowMs - t) / 1000)) };
    }
    if (b.turns.length >= c.dayMax) return { ok: false, reason: 'day', retryAfterSec: null };
    const gWindow = countIn(global.turns, t - c.globalWindowMs);
    if (gWindow >= c.globalWindowMax) return { ok: false, reason: 'global_window', retryAfterSec: 60 };
    if (global.turns.length >= c.globalDayMax) return { ok: false, reason: 'global_day', retryAfterSec: null };
    b.lastChatAt = t;
    b.turns.push(t);
    global.turns.push(t);
    b.inflight++;
    global.inflight++;
    let released = false;
    return {
      ok: true,
      release() {
        if (released) return;
        released = true;
        b.inflight = Math.max(0, b.inflight - 1);
        global.inflight = Math.max(0, global.inflight - 1);
      },
    };
  }

  function tryTool(sid, kind) {
    const t = now();
    const b = bucket(sid);
    const toolLimits = limits.tools;
    const uploadLimits = limits.uploads || { sessionDayMax: 15, globalDayMax: 60 };
    const voiceLimits = limits.voice || { sessionDayMax: 80, globalDayMax: 400, speakSessionDayMax: 80, speakGlobalDayMax: 400 };
    const spec =
      kind === 'search'
        ? { perKey: 'searches', sessionMax: toolLimits.searchSessionDayMax, globalMax: toolLimits.searchGlobalDayMax }
        : kind === 'doc'
          ? { perKey: 'docs', sessionMax: toolLimits.docSessionDayMax, globalMax: toolLimits.docGlobalDayMax }
          : kind === 'upload'
            ? { perKey: 'uploads', sessionMax: uploadLimits.sessionDayMax, globalMax: uploadLimits.globalDayMax }
            : kind === 'memory'
              ? { perKey: 'memory', sessionMax: toolLimits.memorySessionDayMax ?? 40, globalMax: toolLimits.memoryGlobalDayMax ?? 200 }
              : kind === 'voice'
                ? { perKey: 'voice', sessionMax: voiceLimits.sessionDayMax, globalMax: voiceLimits.globalDayMax }
                : kind === 'speak'
                  ? { perKey: 'speak', sessionMax: voiceLimits.speakSessionDayMax, globalMax: voiceLimits.speakGlobalDayMax }
                  : kind === 'box'
                    ? { perKey: 'box', sessionMax: toolLimits.boxSessionDayMax ?? 20, globalMax: toolLimits.boxGlobalDayMax ?? 60 }
                    : kind === 'boxlist'
                      ? { perKey: 'boxlist', sessionMax: toolLimits.boxListSessionDayMax ?? 60, globalMax: toolLimits.boxListGlobalDayMax ?? 200 }
                      : kind === 'boxread'
                        ? { perKey: 'boxread', sessionMax: toolLimits.boxReadSessionDayMax ?? 40, globalMax: toolLimits.boxReadGlobalDayMax ?? 150 }
                        : kind === 'render'
                          ? { perKey: 'render', sessionMax: toolLimits.renderSessionDayMax ?? 3, globalMax: toolLimits.renderGlobalDayMax ?? 12 }
                          : { perKey: 'reads', sessionMax: toolLimits.readSessionDayMax, globalMax: toolLimits.readGlobalDayMax };
    const { perKey, sessionMax, globalMax } = spec;
    prune(b[perKey], t - 86400000);
    prune(global[perKey], t - 86400000);
    if (b[perKey].length >= sessionMax) return { ok: false, reason: `${kind === 'doc' ? 'doc' : kind}_session` };
    if (global[perKey].length >= globalMax) return { ok: false, reason: `${kind === 'doc' ? 'doc' : kind}_global` };
    b[perKey].push(t);
    global[perKey].push(t);
    return { ok: true };
  }

  function reset() {
    perSid.clear();
    global.turns = [];
    global.searches = [];
    global.reads = [];
    global.docs = [];
    global.uploads = [];
    global.memory = [];
    global.voice = [];
    global.speak = [];
    global.box = [];
    global.boxlist = [];
    global.boxread = [];
    global.render = [];
    global.inflight = 0;
  }

  return { tryChat, tryTool, reset };
}
