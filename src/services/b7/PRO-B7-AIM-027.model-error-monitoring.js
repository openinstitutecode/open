import { defineService } from '../../kernel/define.js';
import { need, rows, round } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-AIM-027', key: 'b7ModelErrors', name: 'Model Error Monitoring', status: 'built' },
  (ctx) => ({
    /** Compares the failure rate in the latest window with the window before it, per model. A model is flagged when it fails at least 5% of calls and at least doubles its previous rate (a spike), or fails more than 25% regardless. */
    async detect({ windowMs = 900000, minCalls = 20 } = {}) {
      const now = ctx.clock.now(); const cur = await rows(ctx, 'SELECT model, COUNT(*) AS n, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) AS f FROM b6_inference_calls WHERE at >= $1 GROUP BY model', [iso(now - windowMs)]); const prev = new Map((await rows(ctx, 'SELECT model, COUNT(*) AS n, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) AS f FROM b6_inference_calls WHERE at >= $1 AND at < $2 GROUP BY model', [iso(now - 2 * windowMs), iso(now - windowMs)])).map((r) => [r.model, r]));
      const out = []; for (const c of cur) { const n = Number(c.n), f = Number(c.f); if (n < minCalls) continue; const rate = f / n; const p = prev.get(c.model); const pr = p && Number(p.n) >= minCalls ? Number(p.f) / Number(p.n) : null; const spike = rate >= 0.05 && (pr === null ? rate >= 0.1 : rate >= 2 * pr); const bad = rate > 0.25; if (spike || bad) out.push({ model: c.model, calls: n, failures: f, failureRate: round(rate * 100), previousRate: pr === null ? null : round(pr * 100), reason: bad ? 'high_failure_rate' : 'failure_spike' }); } return out;
    },
    /** Top error messages for a model, grouped so one underlying fault is one line. */
    async topErrors(principal, model, { sinceMs = 3600000, limit = 5 } = {}) { need(ctx, principal, 'ai.eval'); const r = await rows(ctx, 'SELECT error, COUNT(*) AS n FROM b6_inference_calls WHERE model=$1 AND ok=0 AND at >= $2 GROUP BY error ORDER BY COUNT(*) DESC LIMIT $3', [model, iso(ctx.clock.now() - sinceMs), limit]); return r.map((x) => ({ error: String(x.error || 'unknown').slice(0, 120), count: Number(x.n) })); },
    async raise() { const d = await this.detect(); for (const x of d) await ctx.svc.opsAlerts?.raise('model_errors', x.model, x).catch(() => {}); return { raised: d.length, models: d }; },
  }),
);
