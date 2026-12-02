import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, rows, marks, LIVE_STATES, round, median } from './_b8.js';
import { signalsFor } from './_attention.js';

export default defineService(
  { code: 'PRO-B8-INV-025', key: 'b8InvConnection', name: 'Connection-Health Dashboard', status: 'ui_untested', limitations: 'Grading from stored samples is tested through the API with seeded measurements; real network behaviour was not observed and the page was NOT opened in a browser.' },
  (ctx) => ({
    /** Per candidate: heartbeat state and the latest measured round-trip, loss and jitter, graded good / fair / poor against fixed limits. */
    async dashboard(p, { examId = null } = {}) {
      need(ctx, p, 'live.board.view'); const sessions = await scopedSessions(ctx, p, { examId, states: LIVE_STATES }); const sig = await signalsFor(ctx, sessions); const ids = sessions.map((s) => s.id); const latest = new Map();
      if (ids.length) for (const m of await rows(ctx, `SELECT session_id,rtt_ms,loss_pct,jitter_ms,bitrate_kbps,at FROM b6_media_samples WHERE session_id IN (${marks(ids)}) ORDER BY at`, ids)) latest.set(m.session_id, m);
      const grade = (m, g) => { if (g.heartbeatLost) return 'poor'; if (!m) return 'unknown'; if (m.loss_pct > 8 || m.rtt_ms > 600 || m.jitter_ms > 80) return 'poor'; if (m.loss_pct > 3 || m.rtt_ms > 300 || m.jitter_ms > 40) return 'fair'; return 'good'; };
      const items = sessions.map((s) => { const g = sig.get(s.id); const m = latest.get(s.id); return { sessionId: s.id, studentRef: s.student_ref, heartbeatAgeMs: g.heartbeatAgeMs, heartbeatLost: g.heartbeatLost, lostStreams: g.lostStreams, rttMs: m ? round(m.rtt_ms) : null, lossPct: m ? round(m.loss_pct) : null, jitterMs: m ? round(m.jitter_ms) : null, bitrateKbps: m ? round(m.bitrate_kbps) : null, grade: grade(m, g) }; }).sort((a, b) => ({ poor: 0, fair: 1, unknown: 2, good: 3 }[a.grade] - { poor: 0, fair: 1, unknown: 2, good: 3 }[b.grade]));
      const rtts = items.map((i) => i.rttMs).filter((x) => x !== null); return { summary: { good: items.filter((i) => i.grade === 'good').length, fair: items.filter((i) => i.grade === 'fair').length, poor: items.filter((i) => i.grade === 'poor').length, unknown: items.filter((i) => i.grade === 'unknown').length, medianRttMs: round(median(rtts)) }, items };
    },
  }),
);
