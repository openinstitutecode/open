import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-013', key: 'b5EventRetention', name: 'Event Retention Policies', status: 'built' },
  (ctx) => ({
    policy: { deliveredDays: 30, deadDays: 180 },
    /** Deletes events whose deliveries are all finished and older than the retention window; events with a dead delivery are kept longer for investigation. Deliveries cascade. */
    async purge(principal = null) {
      if (principal) need(ctx, principal, 'events.manage');
      const cutD = iso(ctx.clock.now() - this.policy.deliveredDays * 86400000); const cutDead = iso(ctx.clock.now() - this.policy.deadDays * 86400000);
      const r = await ctx.db.query("DELETE FROM b5_events WHERE created_at < $1 AND NOT EXISTS (SELECT 1 FROM b5_event_deliveries d WHERE d.event_id=b5_events.id AND d.status='pending') AND (NOT EXISTS (SELECT 1 FROM b5_event_deliveries d WHERE d.event_id=b5_events.id AND d.status='dead') OR created_at < $2)", [cutD, cutDead]);
      if (principal) await auditAs(ctx, principal, 'event.retention.purge', 'events', 'bulk', { deleted: r.rowCount });
      return { deleted: r.rowCount, policy: this.policy };
    },
  }),
);
