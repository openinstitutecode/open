import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-018', key: 'b8CanActive', name: "Active Session Status", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async status(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const now = ctx.clock.now(); const base = s.paused_at ? ms(s.paused_at) : now; const left = s.deadline_at ? Math.max(0, ms(s.deadline_at) - base) : null; const hb = s.last_heartbeat_at ? now - ms(s.last_heartbeat_at) : null; const unack = await count(ctx, 'SELECT COUNT(*) AS n FROM warnings WHERE session_id=$1 AND acknowledged_at IS NULL', [sessionId]); const pend = await one(ctx, "SELECT kind FROM pause_requests WHERE session_id=$1 AND status='pending'", [sessionId]);
      const connection = hb === null ? 'unknown' : hb > 90000 ? 'lost' : hb > 30000 ? 'unsteady' : 'good'; return { sessionId, state: s.state, label: ctx.svc.b8UxStatusLabels.label('session', s.state), remainingMs: left, clockStopped: !!s.paused_at, connection, unacknowledgedWarnings: unack, pauseRequested: pend?.kind || null, message: s.state === 'paused' ? 'The exam is paused. The clock is stopped.' : s.state === 'locked' ? 'Your exam is locked. Wait for a member of staff.' : connection === 'lost' ? 'Your connection was lost. Your answers are kept. Reconnect to continue.' : null };
    },
  }),
);
