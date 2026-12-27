// Cocoa — the heartbeat. Fires due reminders into each session's inbox.
// The server runs it every 15 seconds while awake; the `reminder-heartbeat`
// Sprites automation runs it every 5 minutes while the Sprite is asleep.
// Both call the same atomic store.fireDue(), so a reminder fires exactly once.
import { fireDue } from './store.mjs';

export function tick(now = new Date()) {
  return fireDue(now);
}

// Allow `node lib/tick.mjs` as the automation command.
if (process.argv[1] && process.argv[1].endsWith('tick.mjs')) {
  try {
    const fired = tick();
    console.log(fired.length ? `[tick] fired ${fired.length} reminder(s)` : '[tick] no reminders due');
  } catch (err) {
    console.error(`[tick] failed: ${err.message}`);
    process.exitCode = 1;
  }
}
