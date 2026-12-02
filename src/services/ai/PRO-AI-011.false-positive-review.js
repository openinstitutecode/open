import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';

export const DISPOSITIONS = ['acknowledged', 'dismissed', 'irrelevant', 'inconclusive', 'investigate'];

export default defineService(
  { code: 'PRO-AI-011', key: 'alertReview', name: 'False-Positive Review', status: 'built' },
  (ctx) => ({
    /**
     * A human marks an alert: irrelevant (false positive), inconclusive, worth investigating, dismissed or acknowledged.
     * The disposition and rationale are audited and later feed alert analytics (PRO-ADM-005). Disposition never creates a finding.
     */
    async dispose(principal, alertId, { disposition, note = null }) {
      const a = (await ctx.db.query('SELECT * FROM proctoring_alerts WHERE id=$1', [alertId])).rows[0];
      if (!a) throw notFound('alert not found');
      await ctx.svc.rbac.authorize(principal, 'alert.review', { sessionId: a.session_id });
      if (!DISPOSITIONS.includes(disposition)) throw badRequest(`disposition must be one of ${DISPOSITIONS.join(', ')}`);
      if (['irrelevant', 'dismissed', 'inconclusive'].includes(disposition) && (!note || note.trim().length < 3)) throw badRequest(`A note is required to mark an alert ${disposition}`);
      if (a.status !== 'open' && a.status !== 'acknowledged') throw conflict(`Alert already ${a.status}`);
      await ctx.db.query('UPDATE proctoring_alerts SET status=$1, resolved_by=$2, resolved_at=$3, resolution_note=$4 WHERE id=$5', [disposition, principal.userRef, ctx.nowIso(), note, alertId]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'alert.dispose', targetType: 'alert', targetId: alertId, details: { disposition, note, rule: a.rule_id, sessionId: a.session_id } });
      return { alertId, status: disposition };
    },
    async openFor(sessionId) {
      return (await ctx.db.query("SELECT id, rule_id, kind, severity, title, confidence, status, created_at FROM proctoring_alerts WHERE session_id=$1 AND status IN ('open','acknowledged') ORDER BY created_at", [sessionId])).rows;
    },
  }),
);
