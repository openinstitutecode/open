import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INT-007', key: 'networkChanges', name: 'Network Change Events', status: 'built' },
  (ctx) => ({
    /** Counts client-reported network changes in the last 10 minutes; at the policy limit records one instability event per window. */
    async observe(session, ev) {
      if (ev.type !== 'network_change') return null;
      const limit = pj(session.policy_snapshot).integrity.maxNetworkChangesBeforeWarn;
      const since = new Date(ev.occurredAt - 600000).toISOString();
      const n = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='network_change' AND occurred_at >= $2", [session.id, since])).rows[0].n);
      if (n < limit) return null;
      return ctx.record(session.id, { type: 'network_instability', clientKey: `net:${Math.floor(ev.occurredAt / 600000)}`, payload: { changes: n, windowMin: 10, limit } });
    },
  }),
);
