import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B6-OBS-010', key: 'b6AiMonitoring', name: 'AI Inference Monitoring', status: 'built' },
  (ctx) => ({
    /** Combines latency/failure (AIM-012), host resources (AIM-011), circuit state and queue backlog into one picture, with breaches called out. */
    async report({ sinceMs = 900000 } = {}) {
      const models = await ctx.svc.b6InferenceMetrics.report({ sinceMs }); const breaches = await ctx.svc.b6InferenceMetrics.breaches({ sinceMs, minCalls: 5 }); const res = (await ctx.svc.b6ResourceMonitor.history(1))[0] || null;
      const queue = (await ctx.db.query("SELECT status, COUNT(*) AS n FROM ai_jobs GROUP BY status")).rows.reduce((o, r) => ({ ...o, [r.status]: Number(r.n) }), {}); const circuits = (await ctx.db.query('SELECT detector, state, consecutive_failures FROM ai_circuits')).rows;
      const open = circuits.filter((c) => c.state === 'open').map((c) => c.detector); const alerts = [...breaches.map((b) => ({ kind: 'inference_slo_breach', model: b.model, failureRate: b.failureRate, p95: b.latencyMs.p95 })), ...open.map((d) => ({ kind: 'circuit_open', detector: d }))]; if (res && res.level === 'critical') alerts.push({ kind: 'host_resources_critical' });
      return { sinceMs, models, queue, circuitsOpen: open, resources: res, alerts, advisoryOnly: true };
    },
    async raiseAlerts(opts) { const r = await this.report(opts); for (const a of r.alerts) await ctx.svc.opsAlerts?.raise('ai_inference', a.model || a.detector || 'host', a).catch(() => {}); return { raised: r.alerts.length }; },
  }),
);
