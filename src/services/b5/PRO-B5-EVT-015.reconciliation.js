import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-015', key: 'b5EventReconciliation', name: 'Event Reconciliation', status: 'built' },
  (ctx) => ({
    /** Authoritative state vs published events: every finalised session needs a session.submitted event, every incident an incident.opened. `repair` publishes the missing ones as producer 'reconciler'. */
    async reconcile(principal, { sinceDays = 7, repair = false } = {}) {
      need(ctx, principal, 'events.manage'); const since = iso(ctx.clock.now() - sinceDays * 86400000); const missing = [];
      const subs = (await ctx.db.query("SELECT s.id, s.exam_id FROM proctoring_sessions s WHERE s.state IN ('submitted','closed') AND s.submitted_at IS NOT NULL AND s.submitted_at >= $1 AND NOT EXISTS (SELECT 1 FROM b5_events e WHERE e.type='session.submitted' AND e.partition_key = 'session:' || s.id)", [since])).rows;
      for (const s of subs) missing.push({ type: 'session.submitted', ref: s.id, payload: { sessionId: s.id, examId: s.exam_id }, partitionKey: `session:${s.id}` });
      const incs = (await ctx.db.query("SELECT i.id, i.session_id FROM proctoring_incidents i WHERE i.created_at >= $1 AND NOT EXISTS (SELECT 1 FROM b5_events e WHERE e.type='incident.opened' AND e.partition_key = 'incident:' || i.id)", [since])).rows;
      for (const i of incs) missing.push({ type: 'incident.opened', ref: i.id, payload: { incidentId: i.id, sessionId: i.session_id }, partitionKey: `incident:${i.id}` });
      let repaired = 0;
      if (repair) for (const m of missing) { await ctx.svc.b5EventOutbox.publish({ type: m.type, producer: 'reconciler', partitionKey: m.partitionKey, payload: m.payload, source: { reconciled: true } }); repaired++; }
      await auditAs(ctx, principal, 'event.reconcile', 'events', 'bulk', { missing: missing.length, repaired });
      return { checkedSince: since, missingEvents: missing.map((m) => ({ type: m.type, ref: m.ref })), repaired };
    },
  }),
);
