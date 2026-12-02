import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-SES-007', key: 'recovery', name: 'Connection Recovery', status: 'built' },
  (ctx) => ({
    /**
     * A candidate whose session token expired or connection dropped re-authenticates (portal JWT) and resumes.
     * The same device fingerprint resumes immediately; a different device is NOT resumed here (it needs a staff-approved
     * replacement, PRO-INT-005) so a stolen login cannot silently take over a running exam.
     * All previous tokens are revoked and a fresh one is issued.
     */
    async resume(principal, sessionId, { traits = {} } = {}) {
      await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
      if (await ctx.svc.timer.expireIfDue(sessionId)) return { state: 'submitted', reason: 'deadline' };
      const s = await loadSession(ctx, sessionId);
      if (!['active', 'disconnected', 'paused'].includes(s.state)) throw conflict(`Session is ${s.state}; it cannot be resumed`, 'bad_state');
      const dev = await ctx.svc.deviceBinding.bindPrimary(s, traits);
      if (dev.mismatch) {
        await ctx.record(sessionId, { type: 'duplicate_session', payload: { reason: 'different_device_resume_attempt', boundDeviceId: dev.deviceId } });
        throw conflict('This is a different device from the one the exam started on. Ask an invigilator to approve a device change.', 'device_mismatch');
      }
      await ctx.svc.sessionToken.revokeAll(sessionId);
      const wasDown = s.state === 'disconnected';
      if (wasDown) {
        await ctx.db.query("UPDATE proctoring_sessions SET state='active', last_heartbeat_at=$1, updated_at=$1 WHERE id=$2 AND state='disconnected'", [ctx.nowIso(), sessionId]);
        await ctx.record(sessionId, { type: 'heartbeat_recovered', payload: { downMs: ctx.clock.now() - ms(s.last_heartbeat_at), via: 'resume' } });
        await ctx.svc.interruptions.close(sessionId, 'heartbeat_lost', { action: 'candidate resumed session' });
      }
      const fresh = await loadSession(ctx, sessionId);
      const tok = ctx.svc.sessionToken.issue(fresh, dev.deviceId);
      return { state: fresh.state, serverTime: ctx.clock.now(), remainingMs: ctx.svc.serverTiming.remaining(fresh), ...tok };
    },
  }),
);
