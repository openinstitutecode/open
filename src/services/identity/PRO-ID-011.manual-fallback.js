import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

const REASONS = ['poor_lighting', 'camera_failure', 'no_identity_document', 'accessibility', 'other'];

export default defineService(
  { code: 'PRO-ID-011', key: 'manualFallback', name: 'Manual Verification Fallback', status: 'built' },
  (ctx) => ({
    /** Candidate asks for supervised manual verification when the standard route is impossible. Opens a pending 'manual_fallback' check. */
    async request(principal, sessionId, { reason, detail }) {
      const s = await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
      if (!REASONS.includes(reason)) throw badRequest(`reason must be one of ${REASONS.join(', ')}`);
      const session = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [s.id])).rows[0];
      const id = await ctx.svc.identityStatus.open(session, 'manual_fallback');
      await ctx.db.query('UPDATE identity_checks SET notes=$1 WHERE id=$2', [`candidate request: ${reason}${detail ? ' — ' + detail : ''}`, id]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: 'candidate', action: 'identity.manual_requested', targetType: 'session', targetId: sessionId, details: { reason } });
      return { checkId: id, status: 'pending' };
    },
    /** Staff with override rights complete the supervised check (e.g. in person or by video call). */
    async complete(principal, sessionId, checkId, { passed, notes }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'identity.override')) throw forbidden('identity.override required');
      if (!notes || notes.length < 10) throw badRequest('Describe how identity was verified (min 10 chars)');
      return ctx.svc.identityStatus.decide(principal, sessionId, checkId, { status: passed ? 'manual_passed' : 'failed', notes });
    },
  }),
);
