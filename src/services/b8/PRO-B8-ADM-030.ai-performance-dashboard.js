import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-030', key: 'b8AdmAiPerformance', name: "AI Performance Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p, { days = 30 } = {}) {
      need(ctx, p, 'models.manage', 'ai.eval', 'admin.console'); const since = iso(ctx.clock.now() - Math.min(180, Math.max(1, Number(days) || 30)) * DAY); const al = await rows(ctx, "SELECT rule_id,status FROM proctoring_alerts WHERE kind='ai_indicator' AND created_at>=$1", [since]); const rules = {}; for (const a of al) { const r = (rules[a.rule_id] ||= { raised: 0, resolved: 0, dismissed: 0, investigate: 0 }); r.raised++; if (a.status !== 'open') r.resolved++; if (['dismissed', 'irrelevant'].includes(a.status)) r.dismissed++; if (a.status === 'investigate') r.investigate++; }
      const calls = await rows(ctx, 'SELECT model,latency_ms,ok FROM b6_inference_calls WHERE at>=$1', [since]); const models = {}; for (const c of calls) { (models[c.model] ||= { calls: 0, errors: 0, lat: [] }); models[c.model].calls++; if (!Number(c.ok)) models[c.model].errors++; models[c.model].lat.push(Number(c.latency_ms)); } const drift = await rows(ctx, "SELECT model,feature,status,psi FROM b6_drift_checks WHERE status<>'stable' ORDER BY at DESC LIMIT 20");
      return { period: { since }, rules: Object.entries(rules).map(([rule, r]) => ({ rule, ...r, dismissedPct: pct(r.dismissed, r.resolved), note: r.resolved < 10 ? 'Too few reviewed alerts to judge' : r.dismissed / r.resolved > 0.8 ? 'Mostly dismissed: consider a higher threshold' : null })).sort((a, b) => b.raised - a.raised), models: Object.entries(models).map(([model, m]) => ({ model, calls: m.calls, errorPct: pct(m.errors, m.calls), p50Ms: round(median(m.lat)), p95Ms: round(percentile(m.lat, 0.95)) })), driftWatch: drift, killSwitches: await rows(ctx, 'SELECT capability,disabled,reason FROM b5_ai_kill_switches WHERE disabled=1') };
    },
  }),
);
