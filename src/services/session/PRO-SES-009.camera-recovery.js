import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

const MAX_RECOVERIES = 5;

export default defineService(
  { code: 'PRO-SES-009', key: 'cameraRecovery', name: 'Camera Recovery', status: 'built' },
  (ctx) => ({
    /**
     * Candidate restores a lost camera. Allowed only while the stream is 'lost' (there is something to recover), at
     * most MAX_RECOVERIES times, and a different camera label than before is flagged (informational) so reviewers can
     * see it was a device change, not just a reconnect. A new camera does not need staff approval; the feed must still
     * start delivering frames (stream.report) for the stream to count as live again.
     */
    async restore(session, { kind = 'primary_cam', cameraLabel = null }) {
      if (!['primary_cam', 'secondary_cam'].includes(kind)) throw badRequest('kind must be primary_cam or secondary_cam');
      const st = await ctx.svc.streams.get(session.id, kind);
      if (!st) throw conflict('That stream is not enabled for this examination', 'stream_not_enabled');
      if (st.state !== 'lost') throw conflict('The camera is not currently lost', 'nothing_to_recover');
      const n = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='camera_restored'", [session.id])).rows[0].n);
      if (n >= MAX_RECOVERIES) throw conflict('Too many camera recoveries; ask an invigilator for help', 'recovery_limit');
      const prevLabel = pj(st.last_metrics, {}).label ?? null;
      await ctx.record(session.id, { type: 'camera_restored', payload: { kind, cameraLabel, previousLabel: prevLabel, changed: !!(prevLabel && cameraLabel && prevLabel !== cameraLabel), lostMs: st.lost_since ? ctx.clock.now() - ms(st.lost_since) : null } });
      return { accepted: true, waitingForFrames: true };
    },
  }),
);
