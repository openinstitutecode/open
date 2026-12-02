import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import { pct, requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-015', key: 'slaMonitoring', name: 'Service-Level Monitoring', status: 'built' },
  (ctx) => ({
    /** Availability and latency from stored health probes, and time-to-resolve for operational alerts and security incidents. */
    async report(principal, { sinceMs = 0 } = {}) {
      requireReport(ctx, principal);
      const since = new Date(sinceMs).toISOString();
      const probes = (await ctx.db.query('SELECT service, status, latency_ms FROM proctoring_service_health WHERE checked_at >= $1', [since])).rows;
      const bySvc = {};
      for (const p of probes) { const s = (bySvc[p.service] ||= { probes: 0, ok: 0, lat: [] }); s.probes++; if (p.status === 'ok') s.ok++; if (p.latency_ms != null) s.lat.push(Number(p.latency_ms)); }
      const services = Object.entries(bySvc).map(([service, s]) => { s.lat.sort((a, b) => a - b); return { service, probes: s.probes, availabilityPct: pct(s.ok, s.probes), p95LatencyMs: s.lat.length ? s.lat[Math.min(s.lat.length - 1, Math.floor(s.lat.length * 0.95))] : null }; });
      const ops = (await ctx.db.query('SELECT created_at, resolved_at FROM ops_alerts WHERE created_at >= $1', [since])).rows;
      const resolved = ops.filter((o) => o.resolved_at).map((o) => ms(o.resolved_at) - ms(o.created_at)).sort((a, b) => a - b);
      return { services, opsAlerts: { total: ops.length, open: ops.length - resolved.length, medianTimeToResolveMs: resolved.length ? resolved[Math.floor(resolved.length / 2)] : null },
        note: 'Availability is measured by this service\'s own probes; it does not observe outages of the whole host.' };
    },
  }),
);
