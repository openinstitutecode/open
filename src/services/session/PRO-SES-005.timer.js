import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-005', key: 'timer', name: 'Authoritative Timer', status: 'built' },
  (ctx) => ({
    /** Server-authoritative status that clients display; the client never decides when time is up. */
    async status(sessionId) {
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      return { state: s.state, serverTime: ctx.clock.now(), deadlineAt: ms(s.deadline_at), remainingMs: ctx.svc.serverTiming.remaining(s) };
    },

    /** If the deadline has passed for an ACTIVE session, auto-submit whatever is saved. Returns true when it expired it. */
    async expireIfDue(sessionId) {
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!s || !ctx.svc.serverTiming.expired(s)) return false;
      await ctx.svc.submission.finalize(sessionId, 'deadline');
      return true;
    },

    /** Scheduler sweep for sessions whose clients vanished at the deadline (nobody is calling the API). */
    async sweep() {
      const rows = (await ctx.db.query("SELECT id FROM proctoring_sessions WHERE state IN ('active','disconnected') AND deadline_at IS NOT NULL AND deadline_at < $1", [ctx.nowIso()])).rows;
      const done = [];
      for (const r of rows) { await ctx.svc.submission.finalize(r.id, 'deadline'); done.push(r.id); }
      return { expired: done };
    },
  }),
);
