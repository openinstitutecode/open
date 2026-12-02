import { defineService } from '../../kernel/define.js';
import { examFilter, pct, requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-005', key: 'alertAnalytics', name: 'Alert Analytics', status: 'built' },
  (ctx) => ({
    /** Volumes by rule and review outcome. "irrelevant" and "dismissed" outcomes are the false-positive proxy; it is a reviewer-judgement measure, not ground truth. */
    async report(principal, { examId = null } = {}) {
      requireReport(ctx, principal);
      const f = examFilter(examId);
      const rows = (await ctx.db.query(`SELECT a.rule_id, a.kind, a.status, a.severity, a.confidence FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows;
      const byRule = {};
      for (const r of rows) {
        const x = (byRule[r.rule_id] ||= { kind: r.kind, total: 0, open: 0, reviewed: 0, falsePositiveProxy: 0 });
        x.total++;
        if (['open', 'acknowledged'].includes(r.status)) x.open++; else { x.reviewed++; if (['irrelevant', 'dismissed'].includes(r.status)) x.falsePositiveProxy++; }
      }
      for (const x of Object.values(byRule)) x.falsePositiveProxyPct = pct(x.falsePositiveProxy, x.reviewed);
      return { total: rows.length, byRule, byStatus: rows.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m), {}), bySeverity: rows.reduce((m, r) => ((m[r.severity] = (m[r.severity] || 0) + 1), m), {}),
        caveat: 'Outcomes reflect reviewer decisions; unreviewed alerts are excluded from the false-positive proxy.' };
    },
  }),
);
