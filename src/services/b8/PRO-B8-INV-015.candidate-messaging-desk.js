import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, count, badRequest, tooMany } from './_b8.js';
import { iso } from '../../kernel/util.js';

export const LIMITS = { perSession: 4, windowMs: 300000 };
export default defineService(
  { code: 'PRO-B8-INV-015', key: 'b8InvMessaging', name: 'Candidate Messaging Desk', status: 'ui_untested', limitations: 'Template listing, the per-candidate rate limit and the addition checks are tested through the API; the message form was NOT used in a browser.' },
  (ctx) => ({
    templates() { return ctx.svc.messaging.templates(); },
    /** Standard wording only, at most LIMITS.perSession messages to one candidate in five minutes (so the exam is not turned into a conversation), and an addition may not accuse. */
    async send(p, sessionId, { templateKey, addition = null }) {
      need(ctx, p, 'session.message', 'session.message.assigned'); await oneScoped(ctx, p, sessionId);
      if (addition && /\b(cheat|cheating|liar|lying|fraud|guilty|caught|disqualif|fail you|expel)\w*/i.test(addition)) throw badRequest('A message must not accuse or prejudge; use the standard wording', null, 'accusatory_wording');
      const recent = await count(ctx, 'SELECT COUNT(*) AS n FROM warnings WHERE session_id=$1 AND created_at>=$2', [sessionId, iso(ctx.clock.now() - LIMITS.windowMs)]); if (recent >= LIMITS.perSession) throw tooMany(`Already ${recent} messages to this candidate in the last 5 minutes; use a supervisor or the pause flow`, 60);
      return { ...(await ctx.svc.messaging.send(p, sessionId, { templateKey, addition })), sentInWindow: recent + 1, limit: LIMITS.perSession };
    },
    async history(p, sessionId) { need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); return rows(ctx, 'SELECT template_key,message,severity,sent_by,created_at,acknowledged_at FROM warnings WHERE session_id=$1 ORDER BY created_at', [sessionId]); },
  }),
);
