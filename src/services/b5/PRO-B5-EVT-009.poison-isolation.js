import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-009', key: 'b5EventPoison', name: 'Poison-Event Isolation', status: 'built' },
  (ctx) => ({
    /** A message that can never succeed is parked as 'dead' for that consumer only; later events of the partition are no longer blocked behind it (ordering treats dead as passed). */
    async park(delivery, error) {
      await ctx.db.query("UPDATE b5_event_deliveries SET status='dead', last_error=$1, attempts=$2 WHERE event_id=$3 AND consumer=$4", [clean(error, 300), Number(delivery.attempts) + 1, delivery.event_id, delivery.consumer]);
      ctx.svc.b5EventMetrics.count('dead');
      await ctx.svc.opsAlerts.raise('event_poison', `${delivery.consumer}:${delivery.event_id}`, { consumer: delivery.consumer, eventId: delivery.event_id, at: iso(ctx.clock.now()) }).catch(() => {});
    },
    async list({ limit, offset }) { return (await ctx.db.query("SELECT d.event_id, d.consumer, d.attempts, d.last_error, e.type FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE d.status='dead' ORDER BY e.created_at DESC LIMIT $1 OFFSET $2", [limit + 1, offset])).rows; },
  }),
);
