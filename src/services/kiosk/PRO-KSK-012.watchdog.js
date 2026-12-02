import { defineService } from '../../kernel/define.js';
import { iso, j, uuid } from '../../kernel/util.js';

export default defineService(
  {
    code: 'PRO-KSK-012', key: 'kioskWatchdog', name: 'Watchdog Alerts and Instance Close-Out', status: 'built',
    limitations: 'The watchdog is a separate process that talks to this endpoint with the session credentials it was given at start. Its behaviour when the machine itself is shut down hard is not tested here.',
  },
  (ctx) => ({
    /** The watchdog saw the kiosk die without a clean-exit proof. Recorded as a signal for review and the window is left to the invigilator. */
    async alert(session, { reason, silentMs, instanceId, at }) {
      const r = String(reason || 'unknown').slice(0, 60);
      await ctx.db.query('INSERT INTO kiosk_watchdog_alerts (id, session_id, instance_id, reason, detail, received_at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), session.id, instanceId || null, r, j({ silentMs: Number(silentMs) || null, at: Number(at) || null }), ctx.nowIso()]);
      await ctx.record(session.id, { type: 'kiosk_watchdog_alert', source: 'server', payload: { reason: r, silentMs: Number(silentMs) || null, instance: instanceId || null } });
      return { ok: true, relaunch: ['active', 'paused', 'disconnected'].includes(session.state) };
    },

    /** A clean exit closes the instance row so a later relaunch is recognised as a new process. */
    async closeInstance(sessionId, instanceId, reason) {
      await ctx.db.query('UPDATE kiosk_instances SET ended_at=$1, end_reason=$2 WHERE session_id=$3 AND instance_id=$4 AND ended_at IS NULL', [iso(ctx.clock.now()), String(reason || 'exit').slice(0, 60), sessionId, instanceId]);
    },
  }),
);
