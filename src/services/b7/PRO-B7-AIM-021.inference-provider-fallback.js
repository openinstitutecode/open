import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, rows, nowIso } from './_util.js';

export default defineService(
  { code: 'PRO-B7-AIM-021', key: 'b7ProviderFallback', name: 'Inference Provider Fallback', status: 'built' },
  (ctx) => {
    const circuits = (ctx.b7InferCircuits ||= new Map());
    const open = (name) => { const c = circuits.get(name); return !!c && c.until > ctx.clock.now(); };
    return {
      /** Tries providers in order: [{ name, run(input) }]. A provider that failed three times in a row is skipped for 60 s. Returns the first success with the provider that served it; if every provider fails the result says so (the caller then treats AI as unavailable and the session continues with human monitoring). */
      async run(capability, input, providers) {
        if (!Array.isArray(providers) || !providers.length) throw badRequest('providers required'); const tried = [];
        for (const p of providers) {
          if (open(p.name)) { tried.push({ provider: p.name, skipped: 'circuit_open' }); continue; } const t0 = Date.now();
          try { const out = await p.run(input); circuits.delete(p.name); await put(ctx, 'b7_provider_calls', { capability, provider: p.name, ok: 1, latency_ms: Date.now() - t0, at: nowIso(ctx) }); return { ok: true, provider: p.name, result: out, fallbackUsed: tried.length > 0, tried }; }
          catch (e) { const c = circuits.get(p.name) || { fails: 0, until: 0 }; c.fails++; if (c.fails >= 3) c.until = ctx.clock.now() + 60000; circuits.set(p.name, c); tried.push({ provider: p.name, error: String(e.message).slice(0, 100) }); await put(ctx, 'b7_provider_calls', { capability, provider: p.name, ok: 0, latency_ms: Date.now() - t0, at: nowIso(ctx) }); }
        }
        return { ok: false, provider: null, result: null, fallbackUsed: false, tried, humanMonitoringOnly: true };
      },
      async usage(sinceMs = 3600000) { return rows(ctx, 'SELECT capability, provider, SUM(ok) AS ok, COUNT(*) AS total FROM b7_provider_calls WHERE at >= $1 GROUP BY capability, provider ORDER BY capability, provider', [new Date(ctx.clock.now() - sinceMs).toISOString()]); },
      circuitState() { return [...circuits.entries()].map(([name, c]) => ({ name, fails: c.fails, open: c.until > ctx.clock.now() })); },
    };
  },
);
