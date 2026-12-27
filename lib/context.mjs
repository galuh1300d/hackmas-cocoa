// The browser's chat transcript is only trusted while it describes the same
// set of saved facts (and the same reset generation) that is on disk now.
// Pulling a thread in one tab, a `forget` call, "Start over", or the guest
// session expiring all change this string — so no other tab can keep feeding
// the model a conversation that still mentions a fact the user removed.
import * as store from './store.mjs';

export function chatContextVersion(s, rows = store.listMemory(s.id)) {
  return s.createdAt + '/' + store.resetEpoch(s.id) + '/' + rows.map((m) => m.id).join('.');
}
