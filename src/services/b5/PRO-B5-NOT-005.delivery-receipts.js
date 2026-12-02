import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-NOT-005', key: 'b5NotifReceipts', name: 'Delivery Receipt Processing', status: 'built' },
  (ctx) => ({
    /** Provider callback: delivered | bounced | failed for a notification id. Idempotent; a late 'delivered' never overwrites a terminal 'dead'/'suppressed'. */
    async record({ notificationId, status, detail }) {
      if (!['delivered', 'bounced', 'failed'].includes(status)) throw badRequest('status must be delivered|bounced|failed');
      const n = (await ctx.db.query('SELECT id, status FROM b5_notifications WHERE id=$1', [notificationId])).rows[0]; if (!n) throw notFound('unknown notification');
      if (n.status === status || ['dead', 'suppressed'].includes(n.status)) return { id: n.id, status: n.status, ignored: true };
      if (status === 'delivered') { if (!['sent', 'sending', 'failed'].includes(n.status)) return { id: n.id, status: n.status, ignored: true }; await ctx.svc.b5NotifHistory.transition(n.id, 'delivered', { detail: clean(detail, 120) }); return { id: n.id, status: 'delivered' }; }
      await ctx.svc.b5NotifHistory.transition(n.id, 'failed', { receipt: status, detail: clean(detail, 120) }, { last_error: status === 'bounced' ? 'invalid_recipient' : 'provider_failed' });
      return { id: n.id, status: 'failed' };
    },
  }),
);
