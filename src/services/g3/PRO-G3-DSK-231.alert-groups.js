import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, rows, marks, oneOfList, SEVERITIES, ms, minutesOf } from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-231',
    key: 'g3DskAlertGroups',
    name: 'Alert Grouping',
    status: 'ui_untested',
    limitations:
      'Groups open alerts (optionally including snoozed ones) by candidate or by kind. Counts are of alerts, not of misconduct.',
  },
  (ctx) => ({
    async groups(p, { by = 'candidate', includeSnoozed = false, severity = null } = {}) {
      need(ctx, p, 'alert.review', 'alert.review.assigned', 'live.board.view');
      oneOfList(by, ['candidate', 'kind'], 'by');
      if (severity) oneOfList(severity, SEVERITIES, 'severity');
      const sessions = await scopedSessions(ctx, p);
      if (!sessions.length) return { by, groups: [], total: 0, snoozedHidden: 0 };
      const ids = sessions.map((s) => s.id);
      const who = new Map(sessions.map((s) => [s.id, s]));
      const alerts = await rows(
        ctx,
        `SELECT id, session_id, rule_id, kind, severity, title, created_at FROM proctoring_alerts WHERE status='open' AND session_id IN (${marks(ids)})`,
        ids,
      );
      const now = new Date(ctx.clock.now()).toISOString();
      const snoozed = new Set(
        (
          await rows(
            ctx,
            'SELECT alert_id FROM g3_alert_snoozes WHERE ended_at IS NULL AND until_at>$1',
            [now],
          )
        ).map((r) => r.alert_id),
      );
      const visible = alerts.filter(
        (a) => (includeSnoozed || !snoozed.has(a.id)) && (!severity || a.severity === severity),
      );
      const key = by === 'candidate' ? (a) => who.get(a.session_id).student_ref : (a) => a.rule_id;
      const map = new Map();
      for (const a of visible) {
        const k = key(a);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(a);
      }
      const groups = [...map.entries()].map(([k, list]) => {
        const worst = list.reduce(
          (m, a) => (SEVERITIES.indexOf(a.severity) > SEVERITIES.indexOf(m) ? a.severity : m),
          'info',
        );
        const oldest = Math.min(...list.map((a) => ms(a.created_at)));
        return {
          key: k,
          label: by === 'candidate' ? k : list[0].title,
          count: list.length,
          worst,
          oldestMinutes: minutesOf(ctx.clock.now() - oldest),
          sessions: [...new Set(list.map((a) => a.session_id))].length,
          sessionId: by === 'candidate' ? list[0].session_id : null,
          kinds: [...new Set(list.map((a) => a.kind))],
          alerts: list
            .sort(
              (a, b) =>
                SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity) ||
                ms(a.created_at) - ms(b.created_at),
            )
            .map((a) => ({
              id: a.id,
              title: a.title,
              severity: a.severity,
              sessionId: a.session_id,
              studentRef: who.get(a.session_id).student_ref,
              at: a.created_at,
              snoozed: snoozed.has(a.id),
            })),
        };
      });
      groups.sort(
        (a, b) => SEVERITIES.indexOf(b.worst) - SEVERITIES.indexOf(a.worst) || b.count - a.count,
      );
      return {
        by,
        groups,
        total: visible.length,
        snoozedHidden: includeSnoozed ? 0 : alerts.filter((a) => snoozed.has(a.id)).length,
      };
    },
  }),
);
