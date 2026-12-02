import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, LIVE_STATES } from './_b8.js';
import { signalsFor, remainingMs } from './_attention.js';

export default defineService(
  { code: 'PRO-B8-INV-003', key: 'b8InvBoard', name: 'Live Session Status Board', status: 'ui_untested', limitations: 'Tile content, grouping and staleness stamping are tested through the API; the board page and its refresh loop were NOT run in a browser.' },
  (ctx) => ({
    async board(p, examId = null) {
      need(ctx, p, 'live.board.view'); const sessions = await scopedSessions(ctx, p, { examId, states: LIVE_STATES }); const sig = await signalsFor(ctx, sessions); const L = ctx.svc.b8UxStatusLabels;
      const tiles = sessions.map((s) => { const g = sig.get(s.id); return { sessionId: s.id, studentRef: s.student_ref, examId: s.exam_id, state: s.state, label: L.label('session', s.state), remainingMs: remainingMs(ctx, s), heartbeatAgeMs: g.heartbeatAgeMs, connection: g.heartbeatLost ? L.label('health', 'down') : L.label('health', 'ok'), streams: { live: g.liveStreams, lost: g.lostStreams }, alerts: g.alerts, openAlerts: g.openAlerts, pendingPause: g.pendingPause, band: g.band, score: g.score }; }).sort((a, b) => b.score - a.score || a.studentRef.localeCompare(b.studentRef));
      const groups = { critical: tiles.filter((t) => t.band === 'critical'), attention: tiles.filter((t) => t.band === 'attention'), normal: tiles.filter((t) => t.band === 'normal') };
      return ctx.svc.b8UxStale.stamp('live_board', { counts: { critical: groups.critical.length, attention: groups.attention.length, normal: groups.normal.length, total: tiles.length }, groups });
    },
  }),
);
