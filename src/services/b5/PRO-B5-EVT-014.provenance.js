import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { currentRequest } from '../../kernel/reqctx.js';

export default defineService(
  { code: 'PRO-B5-EVT-014', key: 'b5EventProvenance', name: 'Event Provenance', status: 'built' },
  (ctx) => ({
    /** Captures where an event came from: producer, correlation id, trace id and the originating route — never payload content or credentials. */
    capture(producer, extra = {}) { const rc = currentRequest(); return { producer, correlationId: rc?.correlationId || null, traceId: rc?.trace?.traceId || null, route: rc?.route || null, ...extra }; },
    async trace(eventId) {
      const e = (await ctx.db.query('SELECT id,type,partition_key,seq,producer,correlation_id,source,sensitivity,occurred_at,created_at FROM b5_events WHERE id=$1', [eventId])).rows[0]; if (!e) throw notFound('event not found');
      const deliveries = (await ctx.db.query('SELECT consumer,status,attempts,last_error,delivered_at FROM b5_event_deliveries WHERE event_id=$1 ORDER BY consumer', [eventId])).rows;
      return { event: { id: e.id, type: e.type, partitionKey: e.partition_key, seq: Number(e.seq), producer: e.producer, correlationId: e.correlation_id, source: pj(e.source), sensitivity: e.sensitivity, occurredAt: e.occurred_at, publishedAt: e.created_at }, deliveries };
    },
  }),
);
