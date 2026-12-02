import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B6-MED-006', key: 'b6StreamTeardown', name: 'Stream Teardown', status: 'built' },
  (ctx) => ({
    /** Everything media-related for a session, closed at once: rooms, viewers, waiting signalling messages (they contain connection details), stream rows and reconnect counters. Idempotent. */
    async teardown(sessionId, reason = 'session_ended') {
      const now = iso(ctx.clock.now()); const rooms = (await ctx.db.query("SELECT id, kind, provider, external_room FROM media_rooms WHERE session_id=$1 AND state <> 'closed'", [sessionId])).rows; let viewers = 0;
      for (const r of rooms) {
        await ctx.db.query("UPDATE media_rooms SET state='closed', closed_at=$1 WHERE id=$2", [now, r.id]);
        const open = (await ctx.db.query('SELECT id, user_ref FROM media_viewers WHERE room_id=$1 AND left_at IS NULL', [r.id])).rows;
        for (const v of open) { await ctx.db.query('UPDATE media_viewers SET left_at=$1 WHERE id=$2', [now, v.id]); viewers++; await ctx.record(sessionId, { type: 'media_viewer_left', payload: { kind: r.kind, viewerId: v.id, user: v.user_ref, reason } }).catch(() => {}); }
      }
      const signals = await ctx.db.query('DELETE FROM media_signals WHERE room_id IN (SELECT id FROM media_rooms WHERE session_id=$1) AND consumed_at IS NULL', [sessionId]);
      const streams = await ctx.db.query("UPDATE proctoring_streams SET state='ended' WHERE session_id=$1 AND state <> 'ended'", [sessionId]);
      await ctx.db.query('DELETE FROM b6_reconnects WHERE session_id=$1', [sessionId]); for (const k of [...(ctx.b6LastCounters?.keys() || [])]) if (k.startsWith(`${sessionId}:`)) ctx.b6LastCounters.delete(k);
      // A third-party room is not ours to delete; it is listed so the provider adapter or an operator can end it.
      return { sessionId, reason, roomsClosed: rooms.length, viewersEnded: viewers, pendingSignalsDeleted: signals.rowCount || 0, streamsEnded: streams.rowCount || 0, externalRoomsToClose: rooms.filter((r) => r.provider === 'external').map((r) => r.external_room) };
    },
  }),
);
