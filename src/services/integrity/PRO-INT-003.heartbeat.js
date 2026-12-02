import { defineService } from '../../kernel/define.js';
import { iso, ms, pj } from '../../kernel/util.js';
import { conflict } from '../../kernel/errors.js';

const LIVE_STATES = ['active', 'paused', 'disconnected'];

export default defineService(
  { code: 'PRO-INT-003', key: 'heartbeat', name: 'Session Heartbeat', status: 'built' },
  (ctx) => ({
    /** Candidate client heartbeat. Marks a disconnected session recovered (event + technical, never misconduct). */
    async beat(session, { counter } = {}) {
      if (!LIVE_STATES.includes(session.state)) throw conflict(`Session is ${session.state}`, 'session_not_live');
      const wasDown = session.state === 'disconnected';
      const now = iso(ctx.clock.now());
      await ctx.db.query("UPDATE proctoring_sessions SET last_heartbeat_at=$1, hb_counter=hb_counter+1, state=CASE WHEN state='disconnected' THEN 'active' ELSE state END, updated_at=$1 WHERE id=$2", [now, session.id]);
      if (wasDown) {
        const lostFor = ctx.clock.now() - ms(session.last_heartbeat_at);
        await ctx.record(session.id, { type: 'heartbeat_recovered', payload: { downMs: lostFor } });
        await ctx.svc.interruptions.close(session.id, 'heartbeat_lost', { action: 'client reconnected automatically' });
      }
      return { serverTime: ctx.clock.now(), remainingMs: ctx.svc.serverTiming.remaining({ ...session, state: 'active' }), recovered: wasDown };
    },

    /**
     * Sweep (run by the scheduler): active sessions silent for longer than heartbeatLossSec become 'disconnected'.
     * This is a TECHNICAL event; the interruption record lets staff see duration without implying misconduct.
     */
    async sweep() {
      const rows = (await ctx.db.query("SELECT * FROM proctoring_sessions WHERE state = 'active'")).rows;
      const lost = [];
      for (const s of rows) {
        const lossSec = pj(s.policy_snapshot).integrity.heartbeatLossSec;
        const last = ms(s.last_heartbeat_at) ?? ms(s.started_at);
        if (ctx.clock.now() - last > lossSec * 1000) {
          const r = await ctx.db.query("UPDATE proctoring_sessions SET state='disconnected', updated_at=$1 WHERE id=$2 AND state='active'", [ctx.nowIso(), s.id]);
          if (!r.rowCount) continue;
          await ctx.record(s.id, { type: 'heartbeat_lost', payload: { silentMs: ctx.clock.now() - last, limitSec: lossSec } });
          await ctx.svc.interruptions.open(s.id, 'heartbeat_lost', 'system');
          lost.push(s.id);
        }
      }
      return { lost };
    },
  }),
);
