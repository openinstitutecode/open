import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { registerHandler } from '../b5/_util.js';

export default defineService(
  { code: 'PRO-B8-SES-020', key: 'b8TerminationCleanup', name: "Session Termination Cleanup", status: 'blackbox', limitations: "Cleanup is tested on real sessions with rooms, pairings, devices, interruptions and requests, and it is idempotent. Third-party video rooms (external provider) are only listed, not closed: that needs the provider." },
  (ctx) => {
    const svc = ({

    /** Everything that must stop when a session ends: media rooms, second-camera pairing codes and devices, open interruptions, pending requests, and the candidate's tokens. Safe to run twice. Afterwards it re-reads the data and reports anything still live. */
    async run(sessionId, { by = 'system' } = {}) {
      const s = await one(ctx, 'SELECT id,state,token_epoch FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!s) throw notFound('No such session'); if (!['submitted', 'closed', 'terminated', 'abandoned'].includes(s.state)) throw conflict(`Session is ${s.state}; it has not ended`, 'not_ended'); const now = nowIso(ctx); const steps = [];
      const td = await ctx.svc.b6StreamTeardown.teardown(sessionId, `cleanup_by_${by}`); steps.push({ step: 'media', roomsClosed: td.roomsClosed, streamsEnded: td.streamsEnded, externalRoomsToClose: td.externalRoomsToClose });
      const pr = await ctx.db.query('UPDATE proctoring_device_pairings SET consumed_at=$1 WHERE session_id=$2 AND consumed_at IS NULL', [now, sessionId]); steps.push({ step: 'pairing_codes', revoked: pr.rowCount || 0 });
      const dv = await ctx.db.query("UPDATE proctoring_devices SET status='disconnected', ended_at=$1 WHERE session_id=$2 AND status='active' AND role<>'primary'", [now, sessionId]); steps.push({ step: 'secondary_devices', ended: dv.rowCount || 0 });
      const it = await ctx.db.query('UPDATE session_interruptions SET ended_at=$1 WHERE session_id=$2 AND ended_at IS NULL', [now, sessionId]); steps.push({ step: 'interruptions', closed: it.rowCount || 0 });
      const pa = await ctx.db.query("UPDATE pause_requests SET status='denied', decided_at=$1, decided_by='system' WHERE session_id=$2 AND status='pending'", [now, sessionId]); steps.push({ step: 'pending_pause_requests', cancelled: pa.rowCount || 0 });
      const ep = await ctx.db.query('UPDATE proctoring_sessions SET token_epoch=token_epoch+1 WHERE id=$1', [sessionId]); steps.push({ step: 'tokens', revokedByEpoch: ep.rowCount || 0 });
      const left = { liveRooms: await count(ctx, "SELECT COUNT(*) AS n FROM media_rooms WHERE session_id=$1 AND state<>'closed'", [sessionId]), liveStreams: await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_streams WHERE session_id=$1 AND state<>'ended'", [sessionId]), openPairings: await count(ctx, 'SELECT COUNT(*) AS n FROM proctoring_device_pairings WHERE session_id=$1 AND consumed_at IS NULL', [sessionId]), activeSecondary: await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_devices WHERE session_id=$1 AND status='active' AND role<>'primary'", [sessionId]), openInterruptions: await count(ctx, 'SELECT COUNT(*) AS n FROM session_interruptions WHERE session_id=$1 AND ended_at IS NULL', [sessionId]) };
      const ok = Object.values(left).every((n) => n === 0); await put(ctx, 'b8_termination_cleanups', { session_id: sessionId, steps: { steps, left }, ok: ok ? 1 : 0, at: now }); return { sessionId, ok, steps, left };
    },
    /** Cleans every ended session that has no cleanup on record, up to `limit` per run. Registered as the job type b8.termination.sweep, so it can run on a schedule with nobody pressing anything. */
    async sweep({ by = 'sweep', limit = 50 } = {}) {
      const todo = await rows(ctx, "SELECT s.id FROM proctoring_sessions s WHERE s.state IN ('submitted','closed','terminated','abandoned') AND NOT EXISTS (SELECT 1 FROM b8_termination_cleanups c WHERE c.session_id=s.id AND c.ok=1) ORDER BY s.updated_at DESC LIMIT $1", [Math.min(200, Math.max(1, Number(limit) || 50))]); const done = []; const failed = [];
      for (const s of todo) { try { const r = await this.run(s.id, { by }); (r.ok ? done : failed).push(s.id); } catch (e) { failed.push(s.id); } } return { examined: todo.length, cleaned: done.length, failed: failed.length };
    },
    });
    registerHandler(ctx, { type: 'b8.termination.sweep', handler: async () => svc.sweep({ by: 'job' }) });
    return svc;
  },
);
