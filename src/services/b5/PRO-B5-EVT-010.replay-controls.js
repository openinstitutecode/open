import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-010', key: 'b5EventReplay', name: 'Event Replay Controls', status: 'built' },
  (ctx) => ({
    /** Re-delivers one event to one consumer. Requires events.replay and a written reason; recorded in the replay log and the tamper-evident audit log. The consumer's inbox entry is cleared on purpose so the effect is applied again. */
    async replay(principal, eventId, consumer, reason) {
      need(ctx, principal, 'events.replay'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
      const d = (await ctx.db.query('SELECT * FROM b5_event_deliveries WHERE event_id=$1 AND consumer=$2', [eventId, consumer])).rows[0]; if (!d) throw notFound('no delivery of that event to that consumer');
      const ev = (await ctx.db.query('SELECT type, sensitivity FROM b5_events WHERE id=$1', [eventId])).rows[0];
      await ctx.svc.b5EventInbox.forget(consumer, eventId);
      await ctx.db.query("UPDATE b5_event_deliveries SET status='pending', attempts=0, next_attempt_at=$1, last_error=NULL, delivered_at=NULL, started_at=NULL WHERE event_id=$2 AND consumer=$3", [iso(ctx.clock.now()), eventId, consumer]);
      await ctx.db.query('INSERT INTO b5_event_replays (id,event_id,consumer,requested_by,reason,at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), eventId, consumer, principal.userRef, clean(reason, 300), iso(ctx.clock.now())]);
      await auditAs(ctx, principal, 'event.replay', 'event', eventId, { consumer, type: ev.type, sensitivity: ev.sensitivity });
      return { eventId, consumer, status: 'pending' };
    },
  }),
);
