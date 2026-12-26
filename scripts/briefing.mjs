// Cocoa's morning ritual — run by a Sprites automation every morning at 07:00
// WIB. The automation wakes the sleeping Sprite, Cocoa writes her greeting to
// data/briefing.json, and the Sprite can go back to sleep.
import { generateMorningBriefing } from '../lib/agent.mjs';
import { setBriefing } from '../lib/store.mjs';

try {
  const briefing = await generateMorningBriefing();
  setBriefing(briefing);
  console.log(`[briefing] ${briefing.date}: ${briefing.text.slice(0, 140)}…`);
} catch (err) {
  console.error(`[briefing] gagal: ${err.message}`);
  process.exitCode = 1;
}
