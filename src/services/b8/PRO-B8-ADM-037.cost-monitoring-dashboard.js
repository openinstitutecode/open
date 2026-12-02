import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-037', key: 'b8AdmCosts', name: "Cost Monitoring Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Spend this month by channel and by AI capability against the configured budgets, and a straight-line forecast of month end. The forecast is arithmetic on spend so far, not a prediction. */
    async dashboard(p) {
      need(ctx, p, 'ops.manage', 'admin.console', 'report.view'); const d = new Date(ctx.clock.now()); const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); const days = new Date(d.getUTCFullYear(), d.getUTCMonth() + 1, 0).getDate(); const elapsed = Math.max(1, (ctx.clock.now() - first) / DAY); const since = iso(first);
      const nc = await rows(ctx, 'SELECT channel, SUM(units * unit_cost) * 1000000 AS micro FROM b6_notification_costs WHERE at>=$1 GROUP BY channel', [since]); const budgets = await rows(ctx, 'SELECT channel,monthly_limit,currency FROM b6_cost_budgets'); const ai = await rows(ctx, 'SELECT capability, SUM(cost_micro) AS micro, SUM(units) AS units FROM b7_ai_usage WHERE at>=$1 GROUP BY capability', [since]);
      const line = (name, micro, limit) => { const spent = Number(micro || 0) / 1e6; const fc = spent / elapsed * days; return { name, spent: round(spent, 2), forecast: round(fc, 2), limit: limit ?? null, forecastOverLimit: limit != null && fc > limit, percentOfLimit: limit ? pct(spent, limit) : null }; };
      return { month: since.slice(0, 7), dayOfMonth: Math.floor(elapsed), notifications: nc.map((r) => line(r.channel, r.micro, budgets.find((b) => b.channel === r.channel)?.monthly_limit)), ai: ai.map((r) => ({ ...line(r.capability, r.micro, null), units: Number(r.units) })), overBudget: nc.filter((r) => budgets.some((b) => b.channel === r.channel && Number(r.micro) / 1e6 > Number(b.monthly_limit))).map((r) => r.channel) };
    },
  }),
);
