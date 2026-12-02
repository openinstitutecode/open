import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j, pj } from '../../kernel/util.js';
import { auditAs, need, RANK } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-018', key: 'b5EventBoundaries', name: 'Event Authorization Boundaries', status: 'built' },
  (ctx) => ({
    /** A consumer sees an event only if it subscribes to the type AND its clearance covers the event's sensitivity. */
    allows(consumer, event) { return !!Number(consumer.enabled) && pj(consumer.event_types, []).includes(event.type) && RANK[consumer.max_sensitivity] >= RANK[event.sensitivity]; },
    async consumers() { return (await ctx.db.query('SELECT * FROM b5_event_consumers ORDER BY name')).rows; },
    async upsert({ name, eventTypes, maxSensitivity = 'internal', enabled = true }) {
      if (!/^[a-z0-9-]{3,50}$/.test(name)) throw badRequest('consumer name must be 3-50 characters of a-z 0-9 -'); if (!(maxSensitivity in RANK)) throw badRequest('invalid clearance');
      const now = iso(ctx.clock.now()); const ex = (await ctx.db.query('SELECT name FROM b5_event_consumers WHERE name=$1', [name])).rows[0];
      if (ex) await ctx.db.query('UPDATE b5_event_consumers SET event_types=$1, max_sensitivity=$2, enabled=$3, updated_at=$4 WHERE name=$5', [j(eventTypes), maxSensitivity, enabled ? 1 : 0, now, name]);
      else await ctx.db.query('INSERT INTO b5_event_consumers (name,event_types,max_sensitivity,enabled,updated_at) VALUES ($1,$2,$3,$4,$5)', [name, j(eventTypes), maxSensitivity, enabled ? 1 : 0, now]);
    },
    /** Raising a consumer's clearance is a privileged, audited act. */
    async setClearance(principal, name, maxSensitivity) {
      need(ctx, principal, 'events.manage'); if (!(maxSensitivity in RANK)) throw badRequest('invalid clearance');
      const r = await ctx.db.query('UPDATE b5_event_consumers SET max_sensitivity=$1, updated_at=$2 WHERE name=$3', [maxSensitivity, iso(ctx.clock.now()), name]);
      if (!r.rowCount) throw badRequest('unknown consumer'); await auditAs(ctx, principal, 'event.consumer.clearance', 'event_consumer', name, { maxSensitivity });
      return { name, maxSensitivity };
    },
  }),
);
