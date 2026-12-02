import { defineService } from '../../kernel/define.js';
import { iso, ms } from '../../kernel/util.js';
import { registerHandler } from './_util.js';

const FINISHED = ['submitted', 'closed', 'terminated', 'expired', 'abandoned', 'cancelled'];

export default defineService(
  { code: 'PRO-B6-MED-027', key: 'b6AbandonedStreams', name: 'Abandoned Stream Cleanup', status: 'built' },
  (ctx) => {
    const run = async (payload = {}) => {
      const idleMs = Number(payload.idleMs ?? 15 * 60000); const now = ctx.clock.now(); const out = { sessionsTornDown: 0, idleRoomsClosed: 0, staleViewersEnded: 0, oldSignalsPurged: 0, samplesPurged: 0 };
      const done = (await ctx.db.query(`SELECT DISTINCT r.session_id FROM media_rooms r JOIN proctoring_sessions s ON s.id=r.session_id WHERE r.state <> 'closed' AND s.state IN (${FINISHED.map((_, i) => `$${i + 1}`).join(',')})`, FINISHED)).rows;
      for (const r of done) { await ctx.svc.b6StreamTeardown.teardown(r.session_id, 'abandoned_session'); out.sessionsTornDown++; }
      // a room that was opened and never went live, or went quiet, while its session is still running
      const idle = (await ctx.db.query("SELECT r.id, r.session_id, r.kind, r.created_at FROM media_rooms r WHERE r.state='open' AND r.created_at < $1", [iso(now - idleMs)])).rows;
      for (const r of idle) { const live = (await ctx.db.query('SELECT 1 AS x FROM media_signals WHERE room_id=$1 AND created_at >= $2 LIMIT 1', [r.id, iso(now - idleMs)])).rows[0]; if (live) continue; await ctx.db.query("UPDATE media_rooms SET state='closed', closed_at=$1 WHERE id=$2 AND state='open'", [iso(now), r.id]); out.idleRoomsClosed++; }
      const stale = await ctx.db.query('UPDATE media_viewers SET left_at=$1 WHERE left_at IS NULL AND joined_at < $2 AND room_id IN (SELECT id FROM media_rooms WHERE state=\'closed\')', [iso(now), iso(now - 60000)]); out.staleViewersEnded = stale.rowCount || 0;
      out.oldSignalsPurged = (await ctx.db.query('DELETE FROM media_signals WHERE created_at < $1', [iso(now - 3600000)])).rowCount || 0;
      out.samplesPurged = (await ctx.db.query('DELETE FROM b6_media_samples WHERE at < $1', [iso(now - 7 * 86400000)])).rowCount || 0; return out;
    };
    registerHandler(ctx, { type: 'media.cleanup', priority: 3, timeoutMs: 60000, expectedMs: 10000, maxAttempts: 3, concurrency: 1, fn: async (payload) => run(payload) });
    return { run, ms };
  },
);
