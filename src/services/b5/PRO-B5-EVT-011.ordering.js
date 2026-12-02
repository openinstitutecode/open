import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-EVT-011', key: 'b5EventOrdering', name: 'Event Ordering Controls', status: 'built' },
  (ctx) => ({
    /** Per-partition sequence (e.g. one partition per session): events of one partition are delivered to a consumer strictly in order; different partitions are independent. */
    async nextSeq(partitionKey) { return Number((await ctx.db.query('SELECT COALESCE(MAX(seq),0)+1 AS n FROM b5_events WHERE partition_key=$1', [partitionKey])).rows[0].n); },
    /** Deliverable only if no EARLIER event of the same partition is still pending for this consumer. Dead/skipped ones do not block (poison isolation). */
    async canDeliver(consumer, partitionKey, seq) {
      const r = (await ctx.db.query("SELECT 1 AS x FROM b5_event_deliveries WHERE consumer=$1 AND partition_key=$2 AND seq < $3 AND status='pending' LIMIT 1", [consumer, partitionKey, seq])).rows[0];
      return !r;
    },
  }),
);
