// Cocoa — the tools she can call. Memory and reminders live on the Sprite's
// own disk; web_search and read_page go through the Exa connector gateway.
import { loadConfig } from './config.mjs';
import { gatewayFetch } from './gateway.mjs';
import {
  addMemory,
  removeMemory,
  listMemory,
  addReminder,
  removeReminder,
  upcomingReminders,
  formatWhen,
  TZ,
} from './store.mjs';

const CATEGORIES = ['orang', 'preferensi', 'kebiasaan', 'penting', 'lainnya'];

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'remember',
      description:
        'Simpan satu fakta jangka panjang tentang pemilikmu (nama, orang terdekat, preferensi, kebiasaan, rencana penting). Pakai ini setiap kali pemilik memberitahu hal yang layak diingat lain kali.',
      parameters: {
        type: 'object',
        properties: {
          fact: { type: 'string', description: 'Satu kalimat fakta yang ringkas dan jelas.' },
          category: { type: 'string', enum: CATEGORIES, description: 'Jenis fakta.' },
        },
        required: ['fact'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget',
      description: 'Hapus satu fakta dari memori berdasarkan id-nya.',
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
        'Pasang pengingat. Cocoa akan otomatis mengirim pesan ke pemilik saat waktunya tiba, walaupun pemilik sedang tidak membuka chat.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Apa yang diingatkan.' },
          when_iso: { type: 'string', description: 'Waktu pengingat dalam ISO 8601 dengan zona waktu, mis. 2026-12-26T17:00:00+07:00.' },
        },
        required: ['text', 'when_iso'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_reminders',
      description: 'Lihat daftar pengingat yang belum lewat.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        'Cari informasi terkini di web (berita, harga, jadwal, fakta terbaru). Hasilnya berisi judul, URL, dan cuplikan teks.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Kata kunci pencarian.' },
          num_results: { type: 'integer', description: 'Jumlah hasil (1–5), default 3.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_page',
      description: 'Ambil isi teks sebuah halaman web berdasarkan URL-nya.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'URL halaman yang mau dibaca.' } },
        required: ['url'],
      },
    },
  },
];

export async function runTool(name, rawArgs) {
  let args = {};
  try {
    args = rawArgs ? (typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs) : {};
  } catch {
    args = {};
  }
  const cfg = loadConfig();

  switch (name) {
    case 'remember': {
      const item = addMemory(args.fact, args.category);
      return { ok: true, saved: item, note: 'Fakta tersimpan di memori Cocoa.' };
    }
    case 'forget': {
      const n = removeMemory(args.memory_id);
      return { ok: n > 0, removed: n };
    }
    case 'set_reminder': {
      const item = addReminder(args.text, args.when_iso);
      return { ok: true, reminder: item, when_local: formatWhen(item.when), timezone: TZ };
    }
    case 'list_reminders': {
      const items = upcomingReminders().map((r) => ({ ...r, when_local: formatWhen(r.when) }));
      return { ok: true, reminders: items, timezone: TZ };
    }
    case 'web_search': {
      const num = Math.min(5, Math.max(1, Number(args.num_results) || 3));
      const out = await gatewayFetch(cfg, 'exa', '/search', {
        body: {
          query: String(args.query || '').slice(0, 300),
          numResults: num,
          contents: { text: { maxCharacters: 400 } },
        },
        timeoutMs: 30000,
      });
      const results = (out.results || []).map((r) => ({
        title: r.title,
        url: r.url,
        published: r.publishedDate || null,
        snippet: (r.text || r.snippet || r.summary || '').replace(/\s+/g, ' ').slice(0, 500),
      }));
      return { ok: true, query: args.query, results };
    }
    case 'read_page': {
      const out = await gatewayFetch(cfg, 'exa', '/contents', {
        body: { urls: [String(args.url || '')], text: { maxCharacters: 4000 } },
        timeoutMs: 30000,
      });
      const page = (out.results || [])[0] || {};
      return {
        ok: true,
        url: args.url,
        title: page.title || null,
        text: (page.text || '').replace(/\n{3,}/g, '\n\n').slice(0, 4000),
      };
    }
    default:
      return { ok: false, error: `tool tak dikenal: ${name}` };
  }
}
