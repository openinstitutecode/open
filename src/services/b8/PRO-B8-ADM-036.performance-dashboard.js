import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-036', key: 'b8AdmPerformance', name: "Performance Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p, { hours = 24 } = {}) {
      need(ctx, p, 'ops.manage', 'admin.console', 'qa.view'); const since = iso(ctx.clock.now() - Math.min(168, Math.max(1, Number(hours) || 24)) * HOUR); const r = await rows(ctx, 'SELECT route,count,errors,p50,p95,p99,bucket_at FROM b6_latency_rollups WHERE bucket_at>=$1', [since]); const by = {}; for (const x of r) { const e = (by[x.route] ||= { route: x.route, count: 0, errors: 0, p95: [], p99: [] }); e.count += Number(x.count); e.errors += Number(x.errors); e.p95.push(Number(x.p95)); e.p99.push(Number(x.p99)); }
      const routes = Object.values(by).map((e) => ({ route: e.route, requests: e.count, errors: e.errors, errorPct: pct(e.errors, e.count), p95Ms: Math.max(...e.p95), p99Ms: Math.max(...e.p99) })); const slos = await rows(ctx, 'SELECT sli,target,window_days FROM b7_slos'); const total = routes.reduce((a, x) => a + x.requests, 0); const errs = routes.reduce((a, x) => a + x.errors, 0); const availability = total ? round(100 - (errs / total) * 100, 2) : null; const avSlo = slos.find((s) => s.sli === 'availability');
      return { window: { since }, requests: total, errorPct: pct(errs, total), availabilityPct: availability, availabilitySlo: avSlo ? { target: Number(avSlo.target), met: availability === null ? null : availability >= Number(avSlo.target) } : null, slowest: [...routes].sort((a, b) => b.p95Ms - a.p95Ms).slice(0, 8), mostErrors: [...routes].filter((x) => x.errorPct > 0).sort((a, b) => b.errorPct - a.errorPct).slice(0, 8), measuredFrom: 'stored rollups, not a load test' };
    },
  }),
);
