import { defineService } from '../../kernel/define.js';
import { j, uuid } from '../../kernel/util.js';

export default defineService(
  {
    code: 'PRO-INTG-006', key: 'supportTickets', name: 'Support Ticket Integration', status: 'built',
  },
  (ctx) => ({
    /** Opens a technical-support ticket request. Deduplicated per (session, kind) so persistent failures do not spam. */
    async open({ sessionId, kind, summary, detail = {} }) {
      const key = `ticket:${sessionId}:${kind}`;
      const payload = { type: 'support_ticket', sessionId, kind, summary, detail, at: ctx.nowIso() };
      const r = await ctx.svc.webhooks.enqueue({ kind: 'ticket', payload, idempotencyKey: key });
      const a = ctx.svc.delivery.available();
      if (!r.duplicate && a.helpdesk) await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:helpdesk', payload: { type: 'support_ticket', subject: `[MEASUR proctoring] ${kind}: ${summary}`.slice(0, 200), text: `Technical support requested (${kind}): ${summary}\nSession: ${sessionId}\nNo evidence or media is attached.`, sessionId, kind, detail }, idempotencyKey: key + ':helpdesk' });
      await ctx.svc.auditLog.record({ actor: 'system', role: 'service', action: 'ticket.open', targetType: 'session', targetId: sessionId, details: { kind, summary } });
      return { queued: true, duplicate: r.duplicate, key };
    },
  }),
);
