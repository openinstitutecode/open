import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, LIVE_STATES, can } from './_b8.js';
import { signalsFor, remainingMs } from './_attention.js';

export default defineService(
  { code: 'PRO-B8-INV-001', key: 'b8InvDashboard', name: 'Invigilator Dashboard', status: 'ui_untested', limitations: 'The summary (counts, attention list, deadlines) is tested through the API; the dashboard page was NOT opened in a browser.' },
  (ctx) => ({
    /** What needs a person right now across the sessions this invigilator may see. */
    async summary(p, { examId = null } = {}) {
      need(ctx, p, 'live.board.view'); const sessions = await scopedSessions(ctx, p, { examId, states: LIVE_STATES }); const sig = await signalsFor(ctx, sessions); const byState = {}; const bands = { critical: 0, attention: 0, normal: 0 }; let alerts = 0; let pause = 0; let lost = 0; let interruptions = 0;
      for (const s of sessions) { const g = sig.get(s.id); byState[s.state] = (byState[s.state] || 0) + 1; bands[g.band]++; alerts += g.openAlerts; pause += g.pendingPause; interruptions += g.openInterruptions; if (g.heartbeatLost) lost++; }
      const attention = sessions.map((s) => ({ sessionId: s.id, studentRef: s.student_ref, state: s.state, score: sig.get(s.id).score, band: sig.get(s.id).band, why: [sig.get(s.id).worstSeverity && `${sig.get(s.id).worstSeverity} alert`, sig.get(s.id).heartbeatLost && 'connection lost', sig.get(s.id).lostStreams.length && `${sig.get(s.id).lostStreams.join(', ')} lost`, sig.get(s.id).pendingPause && 'pause request waiting'].filter(Boolean) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
      const deadlines = sessions.filter((s) => s.deadline_at && ['active', 'paused'].includes(s.state)).map((s) => ({ sessionId: s.id, studentRef: s.student_ref, remainingMs: remainingMs(ctx, s) })).sort((a, b) => a.remainingMs - b.remainingMs).slice(0, 5);
      return { scope: can(ctx, p, 'session.view') ? 'all' : 'assigned', sessions: sessions.length, byState, bands, openAlerts: alerts, pendingPauseRequests: pause, heartbeatLost: lost, openInterruptions: interruptions, attention, nextDeadlines: deadlines };
    },
  }),
);
