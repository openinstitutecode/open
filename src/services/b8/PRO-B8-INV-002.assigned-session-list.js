import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, paged, SEV_RANK } from './_b8.js';
import { signalsFor, remainingMs } from './_attention.js';

export default defineService(
  { code: 'PRO-B8-INV-002', key: 'b8InvSessions', name: 'Assigned Session List', status: 'ui_untested', limitations: 'Scoping, validated filters, sorting and paging are tested through the API; the list page was NOT opened in a browser.' },
  (ctx) => ({
    async list(p, q = {}) {
      need(ctx, p, 'live.board.view'); const n = ctx.svc.b8UxFilters.normalize('sessions', q); const states = n.filters.state ? [n.filters.state] : null; const sessions = await scopedSessions(ctx, p, { examId: n.filters.examId, states }); const sig = await signalsFor(ctx, sessions);
      const items = sessions.map((s) => { const g = sig.get(s.id); return { sessionId: s.id, studentRef: s.student_ref, examId: s.exam_id, attempt: Number(s.attempt_no), state: s.state, label: ctx.svc.b8UxStatusLabels.label('session', s.state), remainingMs: remainingMs(ctx, s), openAlerts: g.openAlerts, worstSeverity: g.worstSeverity, attention: g.score, band: g.band, connection: g.heartbeatLost ? 'lost' : g.heartbeatAgeMs === null ? 'unknown' : 'ok' }; });
      const dir = n.dir === 'desc' ? -1 : 1; const cmp = { attention: (a, b) => b.attention - a.attention || SEV_RANK[b.worstSeverity || 'info'] - SEV_RANK[a.worstSeverity || 'info'], state: (a, b) => a.state.localeCompare(b.state), student: (a, b) => a.studentRef.localeCompare(b.studentRef) }[n.sort]; items.sort((a, b) => dir * cmp(a, b) || a.sessionId.localeCompare(b.sessionId));
      return { ...ctx.svc.b8UxEmpty.wrap(paged(items, n.page).items, { view: 'sessions', filters: n.filters }), page: paged(items, n.page).page, query: { filters: n.filters, sort: n.sort, dir: n.dir } };
    },
  }),
);
