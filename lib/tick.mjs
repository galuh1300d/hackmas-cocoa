// Cocoa — the heartbeat. Fires due reminders into the inbox; the server runs
// it every 15 seconds while awake, and the automation runs it between.
import { dueReminders, markReminderFired, pushInbox, formatWhen } from './store.mjs';

export function tick(now = new Date()) {
  const fired = [];
  for (const r of dueReminders(now)) {
    markReminderFired(r.id);
    const entry = pushInbox({
      kind: 'reminder',
      reminderId: r.id,
      text: `⏰ Pengingat: ${r.text}`,
      when: r.when,
      when_local: formatWhen(r.when),
    });
    fired.push({ reminderId: r.id, entry });
  }
  return fired;
}

// Allow `node lib/tick.mjs` as the automation command.
if (process.argv[1] && process.argv[1].endsWith('tick.mjs')) {
  const fired = tick();
  console.log(fired.length ? `fired ${fired.length} reminder(s)` : 'no reminders due');
}
