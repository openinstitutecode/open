import { defineService } from '../../kernel/define.js';
import { tooMany } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';

export const POLICY = { baseMs: 1000, maxMs: 30000, resetAfterMs: 300000, maxAttempts: 12 };

export default defineService(
  { code: 'PRO-B6-MED-007', key: 'b6ReconnectBackoff', name: 'Reconnection Backoff', status: 'built' },
  (ctx) => ({
    delayFor(attempts) { return Math.min(POLICY.maxMs, POLICY.baseMs * 2 ** Math.max(0, attempts - 1)); },
    /** The server, not the browser, enforces the pace: an early retry is refused with Retry-After, and a runaway client is stopped after 12 attempts until it has been quiet for five minutes. */
    async admit(sessionId, kind) {
      const now = ctx.clock.now(); const r = (await ctx.db.query('SELECT * FROM b6_reconnects WHERE session_id=$1 AND stream_kind=$2', [sessionId, kind])).rows[0];
      if (!r) { await ctx.db.query('INSERT INTO b6_reconnects (session_id,stream_kind,attempts,last_attempt_at,blocked_until) VALUES ($1,$2,1,$3,$4)', [sessionId, kind, iso(now), iso(now + POLICY.baseMs)]); return { attempt: 1, nextAllowedInMs: POLICY.baseMs }; }
      let attempts = Number(r.attempts); if (now - ms(r.last_attempt_at) >= POLICY.resetAfterMs) attempts = 0;
      if (r.blocked_until && ms(r.blocked_until) > now && attempts > 0) { const wait = ms(r.blocked_until) - now; throw tooMany('Reconnecting too quickly; wait before retrying', Math.max(1, Math.ceil(wait / 1000))); }
      if (attempts >= POLICY.maxAttempts) { await ctx.record(sessionId, { type: 'stream_quality_poor', payload: { stream: kind, reason: 'reconnect_limit', attempts } }).catch(() => {}); throw tooMany('Too many reconnection attempts; contact the invigilator', 300); }
      attempts += 1; const wait = this.delayFor(attempts); await ctx.db.query('UPDATE b6_reconnects SET attempts=$1, last_attempt_at=$2, blocked_until=$3 WHERE session_id=$4 AND stream_kind=$5', [attempts, iso(now), iso(now + wait), sessionId, kind]); return { attempt: attempts, nextAllowedInMs: wait };
    },
    /** Applies pacing only to a genuine RECONNECT: the stream reported failed/poor connectivity in the last five minutes. A first or ordinary open is never throttled. */
    async admitReconnect(sessionId, kind) {
      const since = iso(ctx.clock.now() - 300000); const bad = (await ctx.db.query("SELECT 1 AS x FROM b6_media_samples WHERE session_id=$1 AND stream_kind=$2 AND at >= $3 AND (ice_state IN ('failed','disconnected','closed') OR loss_pct > 8) LIMIT 1", [sessionId, kind, since])).rows[0];
      return bad ? this.admit(sessionId, kind) : { attempt: 0, nextAllowedInMs: 0, paced: false };
    },
    /** Called when the stream is confirmed healthy again. */
    async succeeded(sessionId, kind) { await ctx.db.query('DELETE FROM b6_reconnects WHERE session_id=$1 AND stream_kind=$2', [sessionId, kind]); return { reset: true }; },
    async state(sessionId) { return (await ctx.db.query('SELECT stream_kind, attempts, last_attempt_at, blocked_until FROM b6_reconnects WHERE session_id=$1', [sessionId])).rows; },
  }),
);
