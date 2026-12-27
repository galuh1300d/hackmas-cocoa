// Cocoa — the tools she can call. Every tool receives the server-derived
// session context ({ sid, lang, limiter }); the model never supplies a session.
// Memory and reminders live on the Sprite's own disk; web_search and read_page
// go through the Exa connector gateway.
import { loadConfig } from './config.mjs';
import { gatewayFetch } from './gateway.mjs';
import { msg, formatWhen, TZ } from './i18n.mjs';
import {
  addMemory,
  removeMemory,
  addReminder,
  findDemoReminder,
  listReminders as upcomingReminders,
  recordSearchStitch,
} from './store.mjs';
import { KNIT_REMINDER, KNIT_DELAY_MS } from './demo.mjs';

export const CATEGORIES = ['people', 'preference', 'habit', 'important', 'other'];

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'remember',
      description:
        'Save one long-term fact about the user (name, people close to them, preferences, habits, important plans). Call this whenever they tell you something worth remembering next time.',
      parameters: {
        type: 'object',
        properties: {
          fact: { type: 'string', description: 'One short, clear sentence of fact.' },
          category: { type: 'string', enum: CATEGORIES, description: 'Kind of fact.' },
        },
        required: ['fact'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget',
      description: 'Delete one fact from memory by its id.',
      parameters: {
        type: 'object',
        properties: { memory_id: { type: 'string' } },
        required: ['memory_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_reminder',
      description:
        'Schedule a reminder. Cocoa delivers it into the conversation automatically when the time comes, even if the user closed the tab.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'What to remind the user about.' },
          when_iso: { type: 'string', description: 'Reminder time as ISO 8601 with timezone, e.g. 2026-12-27T20:31:00+07:00.' },
        },
        required: ['text', 'when_iso'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_reminders',
      description: 'List the reminders that have not fired yet.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the web for current information (news, prices, schedules, recent facts). Returns titles, URLs and text snippets.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keywords.' },
          num_results: { type: 'integer', description: 'Number of results (1–5), default 3.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_page',
      description: 'Fetch the text of a web page by URL.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'URL of the page to read.' } },
        required: ['url'],
      },
    },
  },
];

function errorFor(err, lang) {
  switch (err.code) {
    case 'fact_required':
      return msg('factRequired', lang);
    case 'text_required':
      return msg('reminderTextRequired', lang);
    case 'when_invalid':
      return msg('reminderWhenInvalid', lang);
    case 'when_past':
      return msg('reminderWhenPast', lang);
    default:
      return err.message || 'error';
  }
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * @param {{sid: string, lang: 'en'|'id', limiter?: object, demo?: string|null}} ctx
 */
export async function runTool(ctx, name, rawArgs) {
  const { sid, lang } = ctx;
  let args = {};
  try {
    args = rawArgs ? (typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs) : {};
  } catch {
    args = {};
  }
  const cfg = loadConfig();

  switch (name) {
    case 'remember': {
      try {
        const item = addMemory(sid, args.fact, args.category, { demo: ctx.demo === 'knit' });
        return {
          ok: true,
          saved: { id: item.id, text: item.text, category: item.category, at: item.at },
          duplicate: Boolean(item.duplicate),
          note: 'Fact saved in Cocoa\'s memory on her Sprite.',
        };
      } catch (err) {
        return { ok: false, error: errorFor(err, lang) };
      }
    }
    case 'forget': {
      const n = removeMemory(sid, args.memory_id);
      return { ok: n > 0, removed: n };
    }
    case 'set_reminder': {
      // One-click demo retries must not create a second bell.
      if (ctx.demo === 'knit') {
        const existing = findDemoReminder(sid);
        if (existing) {
          return { ok: true, reminder: existing, when_local: formatWhen(existing.when, lang), timezone: TZ, duplicate: true };
        }
      }
      try {
        // The canonical demo asks for exactly 20 seconds. Start the timer when
        // the tool runs. Never copy a food preference into the independent bell.
        const item = ctx.demo === 'knit'
          ? addReminder(sid, KNIT_REMINDER[lang] || KNIT_REMINDER.en,
              new Date(Date.now() + KNIT_DELAY_MS).toISOString(), { demo: true })
          : addReminder(sid, args.text, args.when_iso);
        return { ok: true, reminder: item, when_local: formatWhen(item.when, lang, { seconds: true }), timezone: TZ };
      } catch (err) {
        return { ok: false, error: errorFor(err, lang) };
      }
    }
    case 'list_reminders': {
      const items = upcomingReminders(sid).map((r) => ({ ...r, when_local: formatWhen(r.when, lang) }));
      return { ok: true, reminders: items, timezone: TZ };
    }
    case 'web_search': {
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'search') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('searchQuota', lang) };
      const query = String(args.query || '').slice(0, 300);
      const num = Math.min(5, Math.max(1, Number(args.num_results) || 3));
      let out;
      try {
        out = await gatewayFetch(cfg, 'exa', '/search', {
          body: { query, numResults: num, contents: { text: { maxCharacters: 400 } } },
          timeoutMs: 30000,
        });
      } catch (err) {
        return { ok: false, code: 'search_down', error: msg('searchDown', lang), detail: err.message.slice(0, 160) };
      }
      const results = (out.results || []).map((r) => ({
        title: r.title,
        url: r.url,
        published: r.publishedDate || null,
        snippet: (r.text || r.snippet || r.summary || '').replace(/\s+/g, ' ').slice(0, 500),
      }));
      const first = results.find((r) => r && r.url);
      if (first) {
        recordSearchStitch(sid, { query, url: first.url, title: first.title || null, domain: domainOf(first.url) });
      }
      return { ok: true, query, results };
    }
    case 'read_page': {
      const quota = ctx.limiter ? ctx.limiter.tryTool(sid, 'read') : { ok: true };
      if (!quota.ok) return { ok: false, code: 'quota', error: msg('searchQuota', lang) };
      let out;
      try {
        out = await gatewayFetch(cfg, 'exa', '/contents', {
          body: { urls: [String(args.url || '')], text: { maxCharacters: 4000 } },
          timeoutMs: 30000,
        });
      } catch (err) {
        return { ok: false, code: 'search_down', error: msg('searchDown', lang), detail: err.message.slice(0, 160) };
      }
      const page = (out.results || [])[0] || {};
      return {
        ok: true,
        url: args.url,
        title: page.title || null,
        text: (page.text || '').replace(/\n{3,}/g, '\n\n').slice(0, 4000),
      };
    }
    default:
      return { ok: false, error: `unknown tool: ${name}` };
  }
}
