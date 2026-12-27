// Cocoa — the one-click "Knit my first reminder" demo, made safe to retry.
//
// The first press goes through the real agent loop (lib/agent.mjs) with the
// exact message in i18n.DEMO.knit. Tools write both records — the cinnamon
// memory and the 20-second bell — as independent rows, each tagged `demo` in
// the same SQLite transaction as the data itself.
//
// If a turn only got half-way (provider error after the first tool, a model
// that called one tool and stopped, a double click), the next press must never
// duplicate what exists and must never re-create a memory the visitor pulled.
// This module decides, from SQLite only, which single missing piece may be
// finished deterministically. Nothing here calls a model.
import * as store from './store.mjs';

export const KNIT_MEMORY = {
  en: 'Likes cinnamon in their hot cocoa.',
  id: 'Suka kayu manis di cokelat panasnya.',
};

export const KNIT_REMINDER = {
  en: 'Stir your cocoa',
  id: 'Aduk cokelat panasmu',
};

export const KNIT_DELAY_MS = 20_000;

/**
 * Inspect the demo's disk state and finish only what is safe to finish.
 *
 * Returns one of:
 *   { complete: false }                      → nothing exists yet; run the agent
 *   { complete: true, cached: true }         → both records already exist
 *   { complete: true, completed: 'reminder' }→ memory existed, bell was missing
 *   { complete: true, completed: 'memory' }  → bell existed, memory was missing
 *   { complete: true, keptPulled: true }     → bell exists, memory was pulled on purpose
 */
export function advanceDemoKnit(sid, lang = 'en', { now = Date.now() } = {}) {
  const state = store.demoKnitState(sid);
  if (state.complete) return { complete: true, cached: true, state };
  if (state.memory && !state.reminder) {
    const reminder = store.addReminder(sid, KNIT_REMINDER[lang] || KNIT_REMINDER.en, new Date(now + KNIT_DELAY_MS).toISOString(), { demo: true, now });
    return { complete: true, completed: 'reminder', reminder, state: store.demoKnitState(sid) };
  }
  if (state.reminder && !state.memory) {
    if (state.pulled) return { complete: true, keptPulled: true, state };
    const memory = store.addMemory(sid, KNIT_MEMORY[lang] || KNIT_MEMORY.en, 'preference', { demo: true });
    return { complete: true, completed: 'memory', memory, state: store.demoKnitState(sid) };
  }
  return { complete: false, state };
}
