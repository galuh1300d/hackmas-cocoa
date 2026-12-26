// Cocoa — LLM calls go through a Sprites connector (custom API), so the model
// provider's key stays in Fly. Providers are tried in order; the first one that
// answers wins, which keeps Cocoa chatty even when one provider is down.
import { loadConfig } from './config.mjs';
import { gatewayFetch } from './gateway.mjs';

export async function chatCompletion({ messages, tools, maxTokens = 2048, temperature = 0.7, timeoutMs = 90000 }) {
  const cfg = loadConfig();
  const providers = (cfg.llm || []).filter((p) => p && p.connector && p.model);
  if (!providers.length) {
    const err = new Error('Belum ada provider LLM di data/config.json');
    err.status = 503;
    throw err;
  }

  const errors = [];
  for (const p of providers) {
    try {
      const body = {
        model: p.model,
        messages,
        max_tokens: p.maxTokens ?? maxTokens,
      };
      const temp = p.temperature ?? temperature;
      if (typeof temp === 'number') body.temperature = temp;
      if (tools && tools.length) {
        body.tools = tools;
        body.tool_choice = 'auto';
      }
      if (p.reasoning) body.reasoning_effort = p.reasoning;
      if (p.extra && typeof p.extra === 'object') Object.assign(body, p.extra);

      const out = await gatewayFetch(cfg, p.connector, '/chat/completions', { body, timeoutMs });
      const choice = out && out.choices && out.choices[0];
      if (!choice || !choice.message) throw new Error('balasan provider tidak berisi choices[0].message');
      return {
        message: choice.message,
        finishReason: choice.finish_reason || null,
        usage: out.usage || null,
        provider: p.name || p.model,
        model: p.model,
      };
    } catch (err) {
      errors.push(`${p.name || p.model}: ${err.message}`);
    }
  }
  const err = new Error(`Semua provider LLM gagal → ${errors.join(' | ')}`);
  err.status = 502;
  throw err;
}
