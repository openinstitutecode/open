import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-ID-010', key: 'identityAppeal', name: 'Identity Appeal', status: 'built' },
  (ctx) => ({
    /** A candidate whose identity check FAILED challenges it; the check moves to 'appealed' and appears for an override-capable reviewer. */
    async submit(principal, sessionId, checkId, grounds) {
      const s = await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
      const c = (await ctx.db.query('SELECT * FROM identity_checks WHERE id=$1 AND session_id=$2', [checkId, s.id])).rows[0];
      if (!c) throw badRequest('check not found');
      if (c.status !== 'failed') throw conflict('Only a failed identity check can be appealed');
      if (!grounds || grounds.trim().length < 10) throw badRequest('Please explain why the decision is wrong (min 10 chars)');
      await ctx.db.query("UPDATE identity_checks SET status='appealed', notes=$1, updated_at=$2 WHERE id=$3", [`APPEAL: ${grounds.trim()}\n--- previous: ${c.notes || ''}`, ctx.nowIso(), checkId]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: 'candidate', action: 'identity.appeal', targetType: 'session', targetId: sessionId, details: { checkId } });
      return { checkId, status: 'appealed' };
    },
    /** Different reviewer (not the one who failed it) re-decides the appealed check. */
    async decide(principal, sessionId, checkId, { status, notes }) {
      const c = (await ctx.db.query('SELECT * FROM identity_checks WHERE id=$1 AND session_id=$2', [checkId, sessionId])).rows[0];
      if (!c || c.status !== 'appealed') throw conflict('Check is not under appeal');
      if (c.reviewer === principal.userRef) throw forbidden('The original reviewer cannot decide the appeal', 'separation_of_duties');
      if (!['passed', 'failed'].includes(status)) throw badRequest('status must be passed or failed');
      await ctx.db.query("UPDATE identity_checks SET status='pending' WHERE id=$1", [checkId]); // reopen so the standard decision path (permissions, audit, admission) applies
      return ctx.svc.identityStatus.decide(principal, sessionId, checkId, { status, notes: `Appeal outcome: ${notes || ''}` });
    },
  }),
);
