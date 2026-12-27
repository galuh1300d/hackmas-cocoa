// Cocoa — LLM calls go through a Sprites connector (custom API), so the model
// provider's key stays in Fly. Providers are tried in order; the first one that
// answers wins. Every attempt is recorded so /api/health can tell "process
// healthy" apart from "gateway reachable" and "provider call succeeded".
import { loadConfig } from './config.mjs';
import { gatewayFetch } from './gateway.mjs';
import { recordProvider } from './status.mjs';

export async function chatCompletion({ messages, tools, maxTokens = 2048, temperature = 0.7, timeoutMs = 90000 }) {
  const cfg = loadConfig();
  const providers = (cfg.llm || []).filter((p) => p && p.connector && p.model);
  if (!providers.length) {
    const err = new Error('No LLM provider is configured in data/config.json');
    err.status = 503;
    err.code = 'not_configured';
    throw err;
  }

  const errors = [];
  for (const p of providers) {
    const name = p.name || p.model;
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
      if (!choice || !choice.message) throw new Error('provider response had no choices[0].message');
      recordProvider(name, true);
      return {
        message: choice.message,
        finishReason: choice.finish_reason || null,
        usage: out.usage || null,
        provider: name,
        model: p.model,
      };
    } catch (err) {
      recordProvider(name, false, err.message);
      errors.push(`${name}: ${err.message}`);
    }
  }
  const err = new Error(`All LLM providers failed → ${errors.join(' | ')}`);
  err.status = 502;
  err.code = 'provider_down';
  throw err;
}
