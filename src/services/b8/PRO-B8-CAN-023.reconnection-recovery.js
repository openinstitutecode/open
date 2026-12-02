import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-023', key: 'b8CanReconnect', name: "Reconnection Recovery", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** After a drop: how long the candidate was away, whether the clock ran, and what will happen on reconnecting. Nothing is hidden about the clock. */
    async status(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const now = ctx.clock.now(); const away = s.last_heartbeat_at ? now - ms(s.last_heartbeat_at) : null; const open = await one(ctx, 'SELECT kind,started_at FROM session_interruptions WHERE session_id=$1 AND ended_at IS NULL ORDER BY started_at DESC', [sessionId]); const lost = ['disconnected'].includes(s.state) || (away !== null && away > 90000 && ['active', 'paused'].includes(s.state)); const left = s.deadline_at ? Math.max(0, ms(s.deadline_at) - (s.paused_at ? ms(s.paused_at) : now)) : null; const clockRuns = !s.paused_at && ['active', 'disconnected'].includes(s.state);
      return { sessionId, connected: !lost, awayMs: lost ? away : 0, interruption: open ? { kind: open.kind } : null, clockRunning: clockRuns, remainingMs: left, steps: lost ? ['Check your internet is working.', 'Keep this page open; it reconnects by itself.', 'If it does not reconnect in a minute, press "I have a problem".'] : [], reassurance: 'Answers you entered before the drop are kept. After you reconnect you return to the same question.', timeNote: clockRuns && lost ? 'Your exam time keeps running while you are disconnected unless staff pause it.' : null };
    },
  }),
);
