import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-EVT-003', key: 'b5EventInbox', name: 'Consumer Inbox Deduplication', status: 'built' },
  (ctx) => ({
    async seen(consumer, eventId) { return !!(await ctx.db.query('SELECT 1 AS x FROM b5_event_inbox WHERE consumer=$1 AND event_id=$2', [consumer, eventId])).rows[0]; },
    /** Written in the SAME transaction as the consumer's effects, so "processed" and "effect applied" cannot disagree. */
    async record(consumer, eventId) { await ctx.db.query('INSERT INTO b5_event_inbox (consumer,event_id,processed_at) VALUES ($1,$2,$3)', [consumer, eventId, iso(ctx.clock.now())]); },
    async forget(consumer, eventId) { await ctx.db.query('DELETE FROM b5_event_inbox WHERE consumer=$1 AND event_id=$2', [consumer, eventId]); },
  }),
);
