import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-029', key: 'b8AdmThresholds', name: "AI Threshold Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Before a threshold changes, shows how many alerts of that rule in the last 30 days would have been raised at the new value compared with the old. Approval is the existing two-person service. */
    async impact(p, ruleRef, newValue) {
      need(ctx, p, 'models.manage', 'admin.console'); if (newValue === '' || newValue === null || newValue === undefined) throw badRequest('value required'); const v = Number(newValue); if (!Number.isFinite(v) || v < 0 || v > 1) throw badRequest('value must be between 0 and 1'); const cur = (await rows(ctx, "SELECT value,version FROM b5_threshold_versions WHERE rule_ref=$1 AND status='active' ORDER BY version DESC LIMIT 1", [ruleRef]))[0]; const alerts = await rows(ctx, 'SELECT confidence,status FROM proctoring_alerts WHERE rule_id=$1 AND created_at>=$2 AND confidence IS NOT NULL', [ruleRef, iso(ctx.clock.now() - 30 * DAY)]);
      const old = cur ? Number(cur.value) : null; const at = (t) => alerts.filter((a) => a.confidence >= t); const falsePos = (list) => list.filter((a) => ['dismissed', 'irrelevant'].includes(a.status)).length; return { ruleRef, current: old, proposed: v, alertsLast30Days: alerts.length, atCurrent: old === null ? null : at(old).length, atProposed: at(v).length, change: old === null ? null : at(v).length - at(old).length, dismissedAtCurrent: old === null ? null : falsePos(at(old)), dismissedAtProposed: falsePos(at(v)), note: alerts.length < 20 ? 'Fewer than 20 alerts: this estimate is weak.' : null };
    },
    async history(p, ruleRef) { need(ctx, p, 'models.manage', 'admin.console'); return rows(ctx, 'SELECT version,value,status,proposed_by,approved_by,reason,created_at FROM b5_threshold_versions WHERE rule_ref=$1 ORDER BY version DESC', [ruleRef]); },
    async propose(p, ruleRef, value, reason) { const i = await this.impact(p, ruleRef, value); if (String(reason || '').trim().length < 15) throw badRequest('Give a reason (at least 15 characters)'); const r = await ctx.svc.b5Thresholds.propose(p, { ruleRef, value: Number(value), reason }); return { ...r, impact: i }; },
  }),
);
