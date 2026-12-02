import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-SES-017', key: 'extension', name: 'Exam Extension Integration', status: 'built' },
  (ctx) => ({
    /**
     * Applies an extension granted by the authoritative assessment system (service principal with portal.sync) or an
     * exam officer. Needs an external reference and reason; extends a running session immediately (deadline moves),
     * and stays in extra_minutes for not-yet-started sessions. Idempotent per reference.
     */
    async apply(principal, sessionId, { minutes, reason, authorityRef }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'extension.manage') && !ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw forbidden('extension.manage or portal.sync required');
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480) throw badRequest('minutes must be an integer 1-480');
      if (!reason || reason.length < 5 || !authorityRef) throw badRequest('reason and authorityRef are required');
      const s = await loadSession(ctx, sessionId);
      if (s.institution_id !== principal.inst) throw forbidden('Session outside your institution');
      if (['submitted', 'closed', 'terminated'].includes(s.state)) throw conflict(`Session is ${s.state}`, 'bad_state');
      const dup = (await ctx.db.query("SELECT id FROM proctoring_events WHERE session_id=$1 AND client_key=$2", [sessionId, `ext:${authorityRef}`])).rows[0];
      if (dup) return { applied: false, duplicate: true };
      const newDeadline = s.deadline_at ? iso(ms(s.deadline_at) + minutes * 60000) : null;
      await ctx.db.query('UPDATE proctoring_sessions SET extra_minutes=extra_minutes+$1, deadline_at=COALESCE($2, deadline_at), updated_at=$3 WHERE id=$4', [minutes, newDeadline, ctx.nowIso(), sessionId]);
      await ctx.record(sessionId, { type: 'extension_applied', clientKey: `ext:${authorityRef}`, payload: { minutes, reason, authorityRef, appliedBy: principal.userRef, deadlineAt: newDeadline } });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'session.extension', targetType: 'session', targetId: sessionId, details: { minutes, reason, authorityRef } });
      return { applied: true, deadlineAt: newDeadline };
    },
  }),
);
