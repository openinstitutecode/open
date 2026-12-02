import { defineService } from '../../kernel/define.js';
import { iso, pj } from '../../kernel/util.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-007', key: 'b5EventAck', name: 'Consumer Acknowledgment', status: 'built' },
  (ctx) => ({
    /**
     * Acknowledges ONLY after the consumer finished: handler effects, inbox record and the 'delivered' flag are one transaction. A handler error rolls back
     * its own effects and leaves the delivery pending (retry) or parked (poison). A duplicate delivery is acknowledged without running the handler again.
     */
    async deliverOne(d, event, handler) {
      const S = ctx.svc;
      if (await S.b5EventInbox.seen(d.consumer, d.event_id)) { await ctx.db.query("UPDATE b5_event_deliveries SET status='delivered', delivered_at=$1 WHERE event_id=$2 AND consumer=$3", [iso(ctx.clock.now()), d.event_id, d.consumer]); S.b5EventMetrics.count('deduplicated'); return 'duplicate'; }
      const env = { id: event.id, type: event.type, schemaVersion: Number(event.schema_version), partitionKey: event.partition_key, seq: Number(event.seq), producer: event.producer, correlationId: event.correlation_id, sensitivity: event.sensitivity, occurredAt: event.occurred_at, payload: S.b5EventEvolution.upcast(event.type, Number(event.schema_version), pj(event.payload, {})) };
      try {
        await ctx.db.tx(async () => { await handler(env); await S.b5EventInbox.record(d.consumer, d.event_id); await ctx.db.query("UPDATE b5_event_deliveries SET status='delivered', delivered_at=$1, attempts=attempts+1, last_error=NULL WHERE event_id=$2 AND consumer=$3", [iso(ctx.clock.now()), d.event_id, d.consumer]); });
        S.b5EventMetrics.count('delivered'); S.b5EventMetrics.latency(Math.max(0, ctx.clock.now() - Date.parse(event.created_at))); return 'delivered';
      } catch (e) {
        const attempts = Number(d.attempts) + 1; const next = S.b5EventRetry.nextAttemptAt(attempts, e);
        if (next) { await ctx.db.query("UPDATE b5_event_deliveries SET attempts=$1, next_attempt_at=$2, last_error=$3 WHERE event_id=$4 AND consumer=$5", [attempts, next, clean(e.message, 300), d.event_id, d.consumer]); S.b5EventMetrics.count('retried'); return 'retry'; }
        await S.b5EventPoison.park(d, e.message); return 'dead';
      }
    },
  }),
);
