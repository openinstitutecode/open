import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-NOT-010', key: 'b5NotifSchedule', name: 'Scheduled Notifications', status: 'built' },
  (ctx) => ({
    /** Only policy-approved purposes can be scheduled, at most 30 days ahead, and always through the normal consent/dedupe rules. */
    async schedule(principal, { templateCode, recipientRef, sendAt, vars, scope, locale, consent }) {
      need(ctx, principal, 'notifications.manage'); const t = Date.parse(sendAt); if (Number.isNaN(t) || t < ctx.clock.now() - 1000 || t > ctx.clock.now() + 30 * 86400000) throw badRequest('sendAt must be within the next 30 days');
      const tpl = await ctx.svc.b5NotifTemplates.get(templateCode, ctx.svc.b5NotifLocale.resolve(locale)); if (!['exam_reminder', 'appeal_status', 'technical_notice'].includes(tpl.purpose)) throw badRequest('only reminder-type purposes can be scheduled');
      const r = await ctx.svc.b5NotifOutbox.enqueue({ templateCode, recipientKind: 'candidate', recipientRef, vars, scope, locale, sendAt: iso(t), consent });
      await auditAs(ctx, principal, 'notification.schedule', 'notification', r.id, { templateCode, sendAt: iso(t) }); return r;
    },
    async cancel(principal, id) {
      need(ctx, principal, 'notifications.manage'); const n = (await ctx.db.query('SELECT status FROM b5_notifications WHERE id=$1', [id])).rows[0]; if (!n) throw notFound('notification not found');
      if (n.status !== 'queued') throw conflict(`a ${n.status} notification cannot be cancelled`, 'not_cancellable');
      await ctx.svc.b5NotifHistory.transition(id, 'suppressed', { reason: 'cancelled by staff' }); await auditAs(ctx, principal, 'notification.cancel', 'notification', id, {}); return { id, status: 'suppressed' };
    },
  }),
);
