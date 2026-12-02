import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-019', key: 'oversight', name: 'Supervisory Oversight', status: 'built' },
  (ctx) => ({
    /** Everything one invigilator did in a period: warnings sent, notes written, alerts resolved, pauses decided, locks. */
    async actionsBy(principal, invigilator, { sinceMs = 0 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'oversight.view')) throw forbidden('oversight.view required');
      const since = new Date(sinceMs).toISOString();
      const q = async (sql, params) => (await ctx.db.query(sql, params)).rows;
      const warnings = await q('SELECT w.id, w.session_id, w.template_key, w.created_at FROM warnings w JOIN proctoring_sessions s ON s.id=w.session_id WHERE w.sent_by=$1 AND w.created_at >= $2 AND s.institution_id=$3', [invigilator, since, principal.inst]);
      const notes = await q('SELECT n.id, n.session_id, n.visibility, n.created_at FROM invigilator_notes n JOIN proctoring_sessions s ON s.id=n.session_id WHERE n.author=$1 AND n.created_at >= $2 AND s.institution_id=$3', [invigilator, since, principal.inst]);
      const alerts = await q('SELECT a.id, a.session_id, a.status, a.resolved_at FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.resolved_by=$1 AND a.resolved_at >= $2 AND s.institution_id=$3', [invigilator, since, principal.inst]);
      const pauses = await q('SELECT p.id, p.session_id, p.status, p.decided_at FROM pause_requests p JOIN proctoring_sessions s ON s.id=p.session_id WHERE p.decided_by=$1 AND p.decided_at >= $2 AND s.institution_id=$3', [invigilator, since, principal.inst]);
      const audit = await q('SELECT seq, action, target_type, target_id, at FROM proctoring_audit_logs WHERE actor=$1 AND at >= $2 ORDER BY seq', [invigilator, since]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'oversight.review', targetType: 'user', targetId: invigilator, details: { sinceMs } });
      return {
        invigilator, warningsSent: warnings.length, notesWritten: notes.length, alertsResolved: alerts.length, pausesDecided: pauses.length,
        dismissedWithoutNote: alerts.filter((a) => a.status === 'dismissed').length,
        auditTrail: audit.map((a) => ({ seq: Number(a.seq), action: a.action, target: `${a.target_type}:${a.target_id}`, at: ms(a.at) })),
      };
    },
  }),
);
