import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, rows, marks, SEV_RANK, badRequest, pageOf, paged } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-010', key: 'b8InvAlerts', name: 'Real-Time Alert Queue', status: 'ui_untested', limitations: 'Queue ordering, incremental polling and disposal rules are tested through the API; live refresh and sound/visual cues in the page were NOT run in a browser.' },
  (ctx) => ({
    /** Open alerts on the sessions this person may see, worst and oldest first. `since` returns only alerts created after that time so a page can poll cheaply. */
    async queue(p, q = {}) {
      need(ctx, p, 'alert.review', 'live.board.view'); const { since: _since, ...rest } = q; const n = ctx.svc.b8UxFilters.normalize('alert_queue', rest); const sessions = await scopedSessions(ctx, p); const ids = sessions.map((s) => s.id); if (!ids.length) return { ...ctx.svc.b8UxEmpty.wrap([], { view: 'alert_queue', filters: n.filters }), page: { total: 0 } };
      let all = await rows(ctx, `SELECT id,session_id,rule_id,kind,severity,title,confidence,status,created_at FROM proctoring_alerts WHERE session_id IN (${marks(ids)})`, ids); all = all.filter((a) => (n.filters.status ? a.status === n.filters.status : a.status === 'open') && (!n.filters.severity || a.severity === n.filters.severity) && (!n.filters.kind || a.kind === n.filters.kind) && (!q.since || ms(a.created_at) > ms(q.since)));
      const who = new Map(sessions.map((s) => [s.id, s.student_ref])); const now = ctx.clock.now(); const items = all.map((a) => ({ id: a.id, sessionId: a.session_id, studentRef: who.get(a.session_id), rule: a.rule_id, kind: a.kind, severity: a.severity, title: a.title, confidence: a.confidence, status: a.status, ageMs: now - ms(a.created_at), at: a.created_at, advisory: a.kind === 'ai_indicator' }));
      items.sort(n.sort === 'age' ? (a, b) => b.ageMs - a.ageMs : (a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity] || b.ageMs - a.ageMs); const pg = paged(items, n.page); return { ...ctx.svc.b8UxEmpty.wrap(pg.items, { view: 'alert_queue', filters: n.filters }), page: pg.page, newest: items.length ? items.reduce((m, a) => Math.max(m, ms(a.at)), 0) : null };
    },
    /** Dispose through the review service, with one extra rule: dismissing a high or critical alert needs a real explanation. */
    async act(p, alertId, { disposition, note = null }) {
      const a = (await rows(ctx, 'SELECT severity FROM proctoring_alerts WHERE id=$1', [alertId]))[0]; if (a && ['high', 'critical'].includes(a.severity) && ['dismissed', 'irrelevant', 'inconclusive'].includes(disposition) && String(note || '').trim().length < 20) throw badRequest(`Explain in at least 20 characters why a ${a.severity} alert is ${disposition}`, null, 'note_too_short');
      return ctx.svc.alertReview.dispose(p, alertId, { disposition, note });
    },
  }),
);
