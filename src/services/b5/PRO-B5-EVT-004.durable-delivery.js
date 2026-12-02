import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-EVT-004', key: 'b5EventDelivery', name: 'Durable Event Delivery', status: 'built' },
  (ctx) => ({
    /** Makes sure each in-process consumer has its subscription/clearance row (admin edits are never overwritten). Publishers call this first so an event published before the first dispatch pass is not missed by a consumer. */
    async ensureConsumers() {
      const names = [...(ctx.b5Consumers || new Map()).keys()].sort().join(','); if (ctx.b5ConsumersEnsured === names) return; // cheap after the first call
      for (const c of (ctx.b5Consumers || new Map()).values()) { const ex = (await ctx.db.query('SELECT name FROM b5_event_consumers WHERE name=$1', [c.name])).rows[0]; if (!ex) await ctx.svc.b5EventBoundaries.upsert({ name: c.name, eventTypes: c.eventTypes, maxSensitivity: c.maxSensitivity }); }
      ctx.b5ConsumersEnsured = names;
    },
    /** Deliveries live in the database, so a crash or restart loses nothing; this pass is safe to run on several instances (each delivery is claimed by compare-and-swap). */
    async dispatchDue({ limit = 50 } = {}) {
      await this.ensureConsumers(); const S = ctx.svc; const now = iso(ctx.clock.now()); const out = { delivered: 0, retried: 0, dead: 0, duplicate: 0, blockedByOrder: 0, notAllowed: 0 };
      const due = (await ctx.db.query("SELECT d.*, e.id AS eid FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE d.status='pending' AND d.next_attempt_at <= $1 ORDER BY d.partition_key, d.seq LIMIT $2", [now, limit])).rows;
      const cons = new Map((await S.b5EventBoundaries.consumers()).map((c) => [c.name, c]));
      for (const d of due) {
        const event = (await ctx.db.query('SELECT * FROM b5_events WHERE id=$1', [d.event_id])).rows[0]; const c = cons.get(d.consumer); const reg = ctx.b5Consumers?.get(d.consumer);
        if (!c || !reg || !S.b5EventBoundaries.allows(c, { type: event.type, sensitivity: event.sensitivity })) { await ctx.db.query("UPDATE b5_event_deliveries SET status='skipped', last_error='consumer not authorised or not registered' WHERE event_id=$1 AND consumer=$2", [d.event_id, d.consumer]); out.notAllowed++; continue; }
        if (!(await S.b5EventOrdering.canDeliver(d.consumer, d.partition_key, Number(d.seq)))) { out.blockedByOrder++; continue; }
        const claim = await ctx.db.query("UPDATE b5_event_deliveries SET started_at=$1 WHERE event_id=$2 AND consumer=$3 AND status='pending' AND (started_at IS NULL OR started_at < $4)", [now, d.event_id, d.consumer, iso(ctx.clock.now() - 60000)]);
        if (!claim.rowCount) continue;
        const r = await S.b5EventAck.deliverOne(d, event, reg.handler); out[r === 'delivered' ? 'delivered' : r === 'retry' ? 'retried' : r === 'dead' ? 'dead' : 'duplicate']++;
        if (r === 'retry') await ctx.db.query('UPDATE b5_event_deliveries SET started_at=NULL WHERE event_id=$1 AND consumer=$2', [d.event_id, d.consumer]);
      }
      return out;
    },
  }),
);
