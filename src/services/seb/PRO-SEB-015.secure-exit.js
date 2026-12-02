import { defineService } from '../../kernel/define.js';
import { b64u, fromB64u, hmacB64u, safeEq } from '../../kernel/util.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

const PERMIT_TTL_MS = 5 * 60 * 1000;

export default defineService(
  { code: 'PRO-SEB-015', key: 'secureExit', name: 'Secure Session Exit', status: 'built' },
  (ctx) => ({
    /** An authorised invigilator issues a one-time, session-bound permit that lets SEB quit early (e.g. emergency). */
    async issuePermit(principal, sessionId, reason) {
      await ctx.svc.rbac.authorize(principal, 'session.lock', { sessionId });
      if (!reason || reason.length < 5) throw badRequest('reason required');
      const body = b64u(JSON.stringify({ s: sessionId, x: ctx.clock.now() + PERMIT_TTL_MS, by: principal.userRef }));
      const permit = `${body}.${hmacB64u(ctx.config.tokenSecret, 'seb-exit|' + body)}`;
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'seb.exit_permit.issue', targetType: 'session', targetId: sessionId, details: { reason } });
      return { permit, expiresInSec: PERMIT_TTL_MS / 1000 };
    },

    /**
     * Quit decision. Allowed when: the exam is submitted/closed/terminated, OR a valid unexpired permit for this
     * session is presented. Otherwise the quit is refused and the session is marked disconnected so crash recovery
     * (PRO-SES-007) applies instead of letting a candidate leave mid-exam unrecorded.
     */
    async evaluateQuit(session, permit) {
      if (['submitted', 'closed', 'terminated', 'abandoned'].includes(session.state)) {
        await ctx.svc.sebAudit.recordExit(session, { via: 'normal', submitted: true });
        return { allowed: true, reason: 'exam_finished' };
      }
      if (permit) {
        const [body, sig] = String(permit).split('.');
        if (body && sig && safeEq(hmacB64u(ctx.config.tokenSecret, 'seb-exit|' + body), sig)) {
          const p = JSON.parse(fromB64u(body).toString());
          if (p.s === session.id && ctx.clock.now() <= p.x) {
            await ctx.svc.sebAudit.recordExit(session, { via: 'permit', submitted: false });
            return { allowed: true, reason: 'permit' };
          }
        }
        throw forbidden('Invalid or expired exit permit', 'bad_permit');
      }
      await ctx.svc.sebAudit.recordExit(session, { via: 'refused_quit', submitted: false });
      return { allowed: false, reason: 'exam_in_progress', guidance: 'Submit your exam before quitting, or ask an invigilator for an exit permit.' };
    },
  }),
);
