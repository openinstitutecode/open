import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-SES-010', key: 'pauseRules', name: 'Approved Pause Rules', status: 'built' },
  (ctx) => ({
    /** Can this session still pause under the frozen policy? */
    evaluate(session, kind = 'technical') {
      const p = pj(session.policy_snapshot).session;
      if (session.state !== 'active' && session.state !== 'disconnected') return { allowed: false, reason: `session_${session.state}` };
      if (!p.pauseAllowed) return { allowed: false, reason: 'pause_not_allowed' };
      if (Number(session.pause_count) >= p.maxPauses && kind !== 'welfare') return { allowed: false, reason: 'pause_limit_reached' };
      return { allowed: true, maxMinutes: p.maxPauseMinutes };
    },

    /** Starts a pause (callers have already authorised it). Emergency pauses do not consume the candidate's allowance. */
    async begin(sessionId, { kind = 'technical', countAgainstLimit = true } = {}) {
      const s = await loadSession(ctx, sessionId);
      if (!['active', 'disconnected'].includes(s.state)) throw conflict(`Cannot pause a ${s.state} session`, 'bad_state');
      await ctx.db.query("UPDATE proctoring_sessions SET state='paused', paused_at=$1, pause_count=pause_count+$2, updated_at=$1 WHERE id=$3", [ctx.nowIso(), countAgainstLimit ? 1 : 0, sessionId]);
      await ctx.record(sessionId, { type: 'session_paused', payload: { kind, counted: countAgainstLimit } });
      await ctx.svc.interruptions.open(sessionId, 'paused', 'system');
      return { paused: true };
    },

    /** Ends a pause; the paused time is added to the deadline (INT-009 formula) so the candidate loses no exam time. */
    async end(sessionId, { by, reason = 'resumed' } = {}) {
      const s = await loadSession(ctx, sessionId);
      if (!['paused', 'locked'].includes(s.state)) throw conflict('Session is not paused or locked', 'bad_state');
      const dur = ctx.clock.now() - ms(s.paused_at);
      const newDeadline = new Date(ms(s.deadline_at) + dur).toISOString();
      await ctx.db.query("UPDATE proctoring_sessions SET state='active', paused_at=NULL, lock_reason=NULL, paused_total_ms=paused_total_ms+$1, deadline_at=$2, last_heartbeat_at=$3, updated_at=$3 WHERE id=$4 AND state IN ('paused','locked')", [dur, newDeadline, ctx.nowIso(), sessionId]);
      await ctx.record(sessionId, { type: 'session_resumed', payload: { pausedMs: dur, by: by || 'system', reason } });
      await ctx.svc.interruptions.close(sessionId, 'paused', { action: reason });
      await ctx.svc.interruptions.close(sessionId, 'locked', { action: reason });
      return { resumed: true, pausedMs: dur, deadlineAt: newDeadline };
    },

    /** Scheduler: pauses that exceed maxPauseMinutes end automatically (a pause is not an open-ended time-out). */
    async sweepExpired() {
      const rows = (await ctx.db.query("SELECT * FROM proctoring_sessions WHERE state='paused'")).rows;
      const ended = [];
      for (const s of rows) {
        const max = pj(s.policy_snapshot).session.maxPauseMinutes * 60000;
        if (ctx.clock.now() - ms(s.paused_at) < max) continue;
        if (s.lock_reason && s.lock_reason.startsWith('emergency')) continue; // emergency pauses end only by the declared resolution
        await this.end(s.id, { by: 'system', reason: 'maximum pause duration reached' });
        ended.push(s.id);
      }
      return { ended };
    },
  }),
);
