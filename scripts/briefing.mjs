// Cocoa's morning ritual — run by a Sprites automation every morning at 07:00
// WIB. The automation wakes the sleeping Sprite, Cocoa writes her greeting for
// her owner into the database, and the Sprite can go back to sleep.
import { generateMorningBriefing } from '../lib/agent.mjs';
import { setBriefing } from '../lib/store.mjs';
import { ownerSession } from '../lib/sessions.mjs';

try {
  const owner = ownerSession();
  const briefing = await generateMorningBriefing();
  setBriefing(owner.id, briefing);
  console.log(`[briefing] ${briefing.date}: ${briefing.text.slice(0, 140)}…`);
} catch (err) {
  console.error(`[briefing] failed: ${err.message}`);
  process.exitCode = 1;
}
