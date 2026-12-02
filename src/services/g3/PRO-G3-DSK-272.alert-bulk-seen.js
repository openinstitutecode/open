import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  scopedSessions,
  marks,
  badRequest,
  conflict,
  audit,
  SEVERITIES,
  text,
} from './_g3.js';

const MAX_BATCH = 25;
const BULK_OK = ['info', 'low', 'medium'];

export default defineService(
  {
    code: 'PRO-G3-DSK-272',
    key: 'g3DskAlertBulkSeen',
    name: 'Mark a Group of Low Alerts as Seen',
    status: 'ui_untested',
    limitations:
      'Only marks alerts "seen" (acknowledged). It never dismisses, and never touches a high or critical alert: those must be looked at one by one. At most 25 at a time.',
  },
  (ctx) => ({
    /** The open alerts of one candidate or one kind that may be marked seen together, and those that may not. */
    async preview(p, { sessionId = null, ruleId = null } = {}) {
      need(ctx, p, 'alert.review', 'alert.review.assigned');
      if (!sessionId && !ruleId)
        throw badRequest(
          'Say which candidate or which kind of alert',
          { fields: ['sessionId'] },
          'no_group',
        );
      const sessions = await scopedSessions(ctx, p, sessionId ? { sessionId } : {});
      if (!sessions.length) return { eligible: [], excluded: [], max: MAX_BATCH };
      const ids = sessions.map((s) => s.id);
      const who = new Map(sessions.map((s) => [s.id, s.student_ref]));
      let alerts = await rows(
        ctx,
        `SELECT id, session_id, rule_id, severity, title, created_at FROM proctoring_alerts WHERE status='open' AND session_id IN (${marks(ids)})`,
        ids,
      );
      if (ruleId) alerts = alerts.filter((a) => a.rule_id === ruleId);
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
      const shape = (a) => ({
        id: a.id,
        title: a.title,
        severity: a.severity,
        studentRef: who.get(a.session_id),
        sessionId: a.session_id,
        at: a.created_at,
      });
      const eligible = alerts.filter((a) => BULK_OK.includes(a.severity) && !snoozed.has(a.id));
      return {
        eligible: eligible.slice(0, MAX_BATCH).map(shape),
        moreThanMax: eligible.length > MAX_BATCH,
        excluded: alerts
          .filter((a) => !eligible.includes(a))
          .map((a) => ({
            ...shape(a),
            why:
              SEVERITIES.indexOf(a.severity) >= 3
                ? 'High and critical alerts must be looked at one by one.'
                : 'It is snoozed.',
          })),
        max: MAX_BATCH,
      };
    },

    async markSeen(p, { sessionId = null, ruleId = null, expected, note = null } = {}) {
      need(ctx, p, 'alert.review', 'alert.review.assigned');
      const plan = await this.preview(p, { sessionId, ruleId });
      if (!plan.eligible.length)
        throw conflict(
          'There is nothing here that can be marked seen together.',
          'nothing_eligible',
        );
      if (Number(expected) !== plan.eligible.length)
        throw conflict(
          `The list changed: ${plan.eligible.length} can be marked seen now, not ${expected}.`,
          'list_changed',
        );
      const why = text(note, 'note', { required: false, max: 200 });
      const done = [];
      const failed = [];
      for (const a of plan.eligible) {
        try {
          await ctx.svc.b8InvAlerts.act(p, a.id, {
            disposition: 'acknowledged',
            note: why || 'Marked seen together with similar low alerts',
          });
          done.push(a.id);
        } catch (e) {
          failed.push({ id: a.id, reason: e.message });
        }
      }
      await audit(ctx, p, 'desk.alerts_bulk_seen', 'session', sessionId || ruleId, {
        count: done.length,
      });
      return { marked: done.length, failed, skipped: plan.excluded.length };
    },
  }),
);
