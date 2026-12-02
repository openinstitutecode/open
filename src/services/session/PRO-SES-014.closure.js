import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-014', key: 'closure', name: 'Session Closure', status: 'built' },
  (ctx) => ({
    /**
     * Ends monitoring after a final state: streams ended, open interruptions closed, pairing tokens expired,
     * secondary devices released, tokens revoked, and the session marked 'closed' only after submission.
     * Idempotent. Evidence retention clocks are already running from capture time (PRO-EVD-007).
     */
    async close(sessionId) {
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!s) return { closed: false };
      const now = ctx.nowIso();
      await ctx.db.query("UPDATE proctoring_streams SET state='ended' WHERE session_id=$1 AND state <> 'ended'", [sessionId]);
      await ctx.db.query('UPDATE proctoring_device_pairings SET expires_at=$1 WHERE session_id=$2 AND consumed_at IS NULL AND expires_at > $1', [now, sessionId]);
      await ctx.db.query("UPDATE proctoring_devices SET status='disconnected', ended_at=$1 WHERE session_id=$2 AND status='active' AND role <> 'primary'", [now, sessionId]);
      const open = (await ctx.db.query('SELECT kind FROM session_interruptions WHERE session_id=$1 AND ended_at IS NULL', [sessionId])).rows;
      for (const o of open) await ctx.svc.interruptions.close(sessionId, o.kind, { action: 'session closed' });
      await ctx.svc.b6StreamTeardown?.teardown(sessionId, 'session_closed');
      await ctx.svc.sessionToken.revokeAll(sessionId);
      if (s.state === 'submitted') {
        await ctx.db.query("UPDATE proctoring_sessions SET state='closed', closed_at=$1, updated_at=$1 WHERE id=$2 AND state='submitted'", [now, sessionId]);
        await ctx.record(sessionId, { type: 'session_closed', payload: {} });
      }
      await ctx.svc.b7OutcomeDelivery?.deliver(sessionId).catch(() => {});
      return { closed: true };
    },
  }),
);
