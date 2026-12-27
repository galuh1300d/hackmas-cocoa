// Cocoa — what actually happened on the last paid provider call. Health of the
// Sprite process, reachability of the Sprites gateway and success of provider
// calls are three different things; this module tracks the third.
const state = new Map();

export function recordProvider(name, ok, detail = '') {
  const prev = state.get(name) || { attempts: 0, successes: 0, failures: 0 };
  const at = new Date().toISOString();
  state.set(name, {
    name,
    attempts: prev.attempts + 1,
    successes: prev.successes + (ok ? 1 : 0),
    failures: prev.failures + (ok ? 0 : 1),
    lastOk: ok ? at : prev.lastOk || null,
    lastErrorAt: ok ? prev.lastErrorAt || null : at,
    lastError: ok ? null : String(detail || '').slice(0, 200),
  });
}

export function providerStatus() {
  return [...state.values()];
}

export function resetProviderStatus() {
  state.clear();
}

/** Overall summary for /api/health: ok unless the most recent call failed. */
export function providerSummary() {
  const all = providerStatus();
  if (!all.length) return { state: 'no_calls_yet', lastOkAt: null, lastErrorAt: null, lastError: null, providers: [] };
  const lastOkAt = all.map((p) => p.lastOk).filter(Boolean).sort().pop() || null;
  const lastErr = all.map((p) => ({ at: p.lastErrorAt, err: p.lastError })).filter((x) => x.at).sort((a, b) => (a.at < b.at ? 1 : -1))[0] || null;
  const failedLast = lastErr && (!lastOkAt || lastErr.at > lastOkAt);
  return {
    state: failedLast ? 'last_call_failed' : 'last_call_ok',
    lastOkAt,
    lastErrorAt: lastErr ? lastErr.at : null,
    lastError: lastErr ? lastErr.err : null,
    providers: all,
  };
}
