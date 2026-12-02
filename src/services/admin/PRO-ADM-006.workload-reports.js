import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import { examFilter, requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-006', key: 'workloadReports', name: 'Invigilator Workload Reports', status: 'built' },
  (ctx) => ({
    async report(principal, { examId = null } = {}) {
      requireReport(ctx, principal);
      const f = examFilter(examId);
      const out = {};
      const get = (u) => (out[u] ||= { invigilator: u, sessionsAssigned: 0, alertsResolved: 0, responseMsSamples: [], pauseDecisionMsSamples: [], openAlertsOnAssigned: 0 });
      for (const r of (await ctx.db.query(`SELECT a.invigilator, a.session_id FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id WHERE s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows) get(r.invigilator).sessionsAssigned++;
      for (const r of (await ctx.db.query(`SELECT a.resolved_by, a.created_at, a.resolved_at FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.resolved_by IS NOT NULL AND s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows) { const g = get(r.resolved_by); g.alertsResolved++; g.responseMsSamples.push(ms(r.resolved_at) - ms(r.created_at)); }
      for (const r of (await ctx.db.query(`SELECT p.decided_by, p.requested_at, p.decided_at FROM pause_requests p JOIN proctoring_sessions s ON s.id=p.session_id WHERE p.decided_by IS NOT NULL AND s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows) get(r.decided_by).pauseDecisionMsSamples.push(ms(r.decided_at) - ms(r.requested_at));
      for (const r of (await ctx.db.query(`SELECT a.invigilator, COUNT(*) AS n FROM invigilator_assignments a JOIN proctoring_alerts al ON al.session_id=a.session_id AND al.status IN ('open','acknowledged') JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.ended_at IS NULL AND s.institution_id=$1${f.sql} GROUP BY a.invigilator`, [principal.inst, ...f.params])).rows) get(r.invigilator).openAlertsOnAssigned = Number(r.n);
      const med = (a) => (a.length ? a.sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
      return Object.values(out).map(({ responseMsSamples, pauseDecisionMsSamples, ...x }) => ({ ...x, medianAlertResponseMs: med(responseMsSamples), medianPauseDecisionMs: med(pauseDecisionMsSamples) }));
    },
  }),
);
