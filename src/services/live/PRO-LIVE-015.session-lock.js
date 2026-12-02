import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-LIVE-015', key: 'sessionLock', name: 'Authorized Session Lock', status: 'built' },
  (ctx) => ({
    /**
     * Temporarily freezes a session (answers cannot be saved). The clock stops like a pause, so a lock never costs
     * the candidate exam time; the reason is mandatory and audited, and the candidate is shown a standard message.
     */
    async lock(principal, sessionId, reason) {
      await ctx.svc.rbac.authorize(principal, 'session.lock', { sessionId });
      if (!reason || reason.trim().length < 10) throw badRequest('A reason of at least 10 characters is required');
      const s = await loadSession(ctx, sessionId);
      if (!['active', 'disconnected'].includes(s.state)) throw conflict(`Cannot lock a ${s.state} session`, 'bad_state');
      await ctx.db.query("UPDATE proctoring_sessions SET state='locked', paused_at=$1, lock_reason=$2, updated_at=$1 WHERE id=$3 AND state IN ('active','disconnected')", [ctx.nowIso(), reason.trim(), sessionId]);
      await ctx.record(sessionId, { type: 'session_locked', payload: { reason: reason.trim(), by: principal.userRef } });
      await ctx.svc.interruptions.open(sessionId, 'locked', principal.userRef);
      await ctx.svc.warnings.deliver(sessionId, { templateKey: 'invigilator_will_contact', message: 'Your session has been paused by an invigilator. Please wait for instructions. Your exam time is not being used.', severity: 'info', sentBy: principal.userRef });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'session.lock', targetType: 'session', targetId: sessionId, details: { reason: reason.trim() } });
      return { locked: true };
    },

    /**
     * Ends a session on staff authority (supervisor level). Saved answers are submitted (reason "invigilator") so
     * nothing is lost; the termination event and audit record carry the reason. This is an administrative act — it is
     * not a misconduct finding and cannot change a grade (PRO-INTG-008).
     */
    async terminate(principal, sessionId, reason) {
      await ctx.svc.rbac.authorize(principal, 'session.terminate', { sessionId });
      if (!reason || reason.trim().length < 15) throw badRequest('A reason of at least 15 characters is required');
      const s = await loadSession(ctx, sessionId);
      if (!['active', 'paused', 'locked', 'disconnected'].includes(s.state)) throw conflict(`Cannot terminate a ${s.state} session`, 'bad_state');
      await ctx.record(sessionId, { type: 'session_terminated', payload: { reason: reason.trim(), by: principal.userRef, misconduct: false } });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'session.terminate', targetType: 'session', targetId: sessionId, details: { reason: reason.trim() } });
      return ctx.svc.submission.finalize(sessionId, 'invigilator');
    },
  }),
);
