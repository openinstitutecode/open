import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';
import { all, attest } from '../../kernel/attest.js';

const MAX_ATTEMPTS = 3;

export default defineService(
  { code: 'PRO-2CAM-013', key: 'cameraReconnection', name: 'Secondary Camera Reconnection Workflow', status: 'blackbox',
    limitations: 'Re-pairing workflow (up to 3 fresh tokens, each recorded) is tested server-side and the candidate page can request a new code. Whether a real phone reconnects after sleeping or losing network was not tested.', },
  (ctx) => ({
    async begin(session) {
      const s = pj(session.policy_snapshot);
      if (s.secondaryCamera.mode === 'off') throw conflict('No second camera in this examination', 'secondary_not_enabled');
      if (await ctx.svc.pairing.hasActiveSecondary(session.id)) throw conflict('The second camera is already connected', 'already_connected');
      const used = (await all(ctx, session.id, 'secondary_reconnect')).length;
      if (used >= MAX_ATTEMPTS) throw conflict(`Reconnection attempts are used up (${MAX_ATTEMPTS}); ask an invigilator for help`, 'reconnect_limit');
      const last = (await ctx.db.query("SELECT ended_at, bound_at FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' ORDER BY bound_at DESC LIMIT 1", [session.id])).rows[0];
      const lostMs = last?.ended_at ? ctx.clock.now() - ms(last.ended_at) : null;
      const pairing = await ctx.svc.pairing.create(session, 'secondary_camera');
      await attest(ctx, session.id, 'secondary_reconnect', session.student_ref, { attempt: used + 1, missingMs: lostMs });
      return { attempt: used + 1, attemptsLeft: MAX_ATTEMPTS - used - 1, missingMs: lostMs, ...pairing };
    },
    async history(sessionId) { return all(ctx, sessionId, 'secondary_reconnect'); },
  }),
);
