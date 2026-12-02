import { defineService } from '../../kernel/define.js';
import { iso, uuid } from '../../kernel/util.js';
import { stats } from './_util.js';

export default defineService(
  { code: 'PRO-B6-AIM-012', key: 'b6InferenceMetrics', name: 'Inference Latency Metrics', status: 'built' },
  (ctx) => ({
    /** One completed (or failed) inference. Called by the AI job runner (PRO-AI-017) and by any server-side detector. */
    async record({ model, capability = 'unknown', latencyMs, ok, error = null }) {
      if (!model || !Number.isFinite(latencyMs) || latencyMs < 0) return { recorded: false };
      await ctx.db.query('INSERT INTO b6_inference_calls (id,model,capability,latency_ms,ok,error,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), String(model).slice(0, 80), String(capability).slice(0, 60), latencyMs, ok ? 1 : 0, error ? String(error).slice(0, 160) : null, iso(ctx.clock.now())]); return { recorded: true };
    },
    /** Percentiles and failure rate per model over a window. */
    async report({ model = null, sinceMs = 3600000 } = {}) {
      const rows = (await ctx.db.query(`SELECT model, latency_ms, ok, error FROM b6_inference_calls WHERE at >= $1 ${model ? 'AND model=$2' : ''}`, model ? [iso(ctx.clock.now() - sinceMs), model] : [iso(ctx.clock.now() - sinceMs)])).rows; const by = new Map();
      for (const r of rows) { const e = by.get(r.model) || { ok: [], failed: 0, errors: {} }; if (Number(r.ok)) e.ok.push(Number(r.latency_ms)); else { e.failed++; const k = String(r.error || 'unknown').slice(0, 60); e.errors[k] = (e.errors[k] || 0) + 1; } by.set(r.model, e); }
      return [...by.entries()].map(([m, e]) => { const total = e.ok.length + e.failed; return { model: m, calls: total, failed: e.failed, failureRate: Math.round((e.failed / total) * 1000) / 10, latencyMs: stats(e.ok), topErrors: Object.entries(e.errors).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([error, count]) => ({ error, count })) }; });
    },
    /** True when failure rate or p95 latency breaches the objective (the objective is passed in, so the figures come from the SLO service, not from here). */
    async breaches({ maxFailureRate = 10, maxP95Ms = 2000, minCalls = 20, sinceMs = 900000 } = {}) { return (await this.report({ sinceMs })).filter((r) => r.calls >= minCalls && (r.failureRate > maxFailureRate || (r.latencyMs.p95 ?? 0) > maxP95Ms)); },
    async purge(olderThanMs = 14 * 86400000) { return { purged: (await ctx.db.query('DELETE FROM b6_inference_calls WHERE at < $1', [iso(ctx.clock.now() - olderThanMs)])).rowCount || 0 }; },
  }),
);
