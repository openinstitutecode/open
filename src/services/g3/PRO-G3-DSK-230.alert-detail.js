import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  oneScoped,
  asJson,
  ms,
  minutesOf,
  text,
  oneOfList,
  badRequest,
  notFound,
  eventWords,
} from './_g3.js';
import { guideFor } from './PRO-G3-DSK-214.risk-in-words.js';

export const QUICK_REASONS = {
  dismissed: [
    'I watched the live view and saw nothing unusual',
    'The candidate explained and I am satisfied',
    'It was caused by a technical problem, now fixed',
  ],
  irrelevant: [
    'This indicator does not apply to this exam',
    'The arrangement for this candidate explains it',
  ],
  inconclusive: [
    'I could not tell from the record what happened',
    'The recording was too poor to judge',
  ],
  investigate: ['I will watch this session closely', 'I will ask a reviewer to look'],
  acknowledged: ['Seen'],
};

export default defineService(
  {
    code: 'PRO-G3-DSK-230',
    key: 'g3DskAlertDetail',
    name: 'Alert Detail with Acknowledge and Dismiss',
    status: 'ui_untested',
    limitations:
      'Shows what the alert recorded, the events around it and what other alerts the session has. Disposing goes through the ordinary alert service, which keeps its own rule that dismissing a high or critical alert needs a real explanation.',
  },
  (ctx) => ({
    quickReasons: () => QUICK_REASONS,

    async detail(p, alertId) {
      need(ctx, p, 'alert.review', 'alert.review.assigned', 'live.board.view');
      const a = await one(ctx, 'SELECT * FROM proctoring_alerts WHERE id=$1', [alertId]);
      if (!a) throw notFound('No such alert');
      const s = await oneScoped(ctx, p, a.session_id);
      const at = ms(a.created_at);
      const around = await rows(
        ctx,
        'SELECT type, severity, occurred_at FROM proctoring_events WHERE session_id=$1 AND occurred_at>=$2 AND occurred_at<=$3 ORDER BY occurred_at LIMIT 40',
        [
          a.session_id,
          new Date(at - 2 * 60000).toISOString(),
          new Date(at + 2 * 60000).toISOString(),
        ],
      );
      const same = await rows(
        ctx,
        'SELECT id, title, severity, status, created_at FROM proctoring_alerts WHERE session_id=$1 AND rule_id=$2 AND id<>$3 ORDER BY created_at DESC LIMIT 10',
        [a.session_id, a.rule_id, alertId],
      );
      const other = await rows(
        ctx,
        "SELECT id, title, severity, status FROM proctoring_alerts WHERE session_id=$1 AND id<>$2 AND status='open' ORDER BY created_at DESC LIMIT 10",
        [a.session_id, alertId],
      );
      const snooze = await one(
        ctx,
        'SELECT until_at, reason, actor FROM g3_alert_snoozes WHERE alert_id=$1 AND ended_at IS NULL ORDER BY created_at DESC LIMIT 1',
        [alertId],
      );
      const g = guideFor({ title: a.title, rule: a.rule_id });
      const ex = asJson(a.explanation, {});
      const strong = ['high', 'critical'].includes(a.severity);
      return {
        id: a.id,
        sessionId: a.session_id,
        studentRef: s.student_ref,
        examId: s.exam_id,
        title: a.title,
        severity: a.severity,
        kind: a.kind,
        status: a.status,
        at: a.created_at,
        ageMinutes: minutesOf(ctx.clock.now() - at),
        advisory: a.kind === 'ai_indicator',
        observed: Object.entries(ex)
          .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
          .map(([k, v]) => ({ factor: k.replace(/_/g, ' '), value: v })),
        means: g.means,
        doesNotMean: g.doesNotMean,
        firstStep: g.firstStep,
        around: around.map((e) => ({
          type: e.type,
          words: eventWords(e.type),
          severity: e.severity,
          at: e.occurred_at,
        })),
        sameKind: same.map((x) => ({
          id: x.id,
          title: x.title,
          status: x.status,
          at: x.created_at,
        })),
        otherOpen: other,
        snoozedUntil: snooze?.until_at || null,
        resolution: a.resolved_by
          ? { by: a.resolved_by, at: a.resolved_at, note: a.resolution_note }
          : null,
        rules: { dismissNeedsNote: strong, minimumNoteLength: strong ? 20 : 0 },
        quickReasons: QUICK_REASONS,
      };
    },

    async act(p, alertId, { disposition, note = null, quickReason = null } = {}) {
      oneOfList(disposition, Object.keys(QUICK_REASONS), 'disposition');
      const a = await one(ctx, 'SELECT severity, status FROM proctoring_alerts WHERE id=$1', [
        alertId,
      ]);
      if (!a) throw notFound('No such alert');
      if (a.status !== 'open' && a.status !== 'acknowledged')
        throw badRequest(`This alert is already ${a.status}`, null, 'alert_closed');
      let final = text(note, 'note', { required: false, max: 500 });
      if (quickReason) {
        if (!QUICK_REASONS[disposition].includes(quickReason))
          throw badRequest('That ready-made reason does not fit this choice', {
            fields: ['quickReason'],
          });
        final = final ? `${quickReason}. ${final}` : quickReason;
      }
      const out = await ctx.svc.b8InvAlerts.act(p, alertId, { disposition, note: final || null });
      await ctx.db.query(
        'UPDATE g3_alert_snoozes SET ended_at=$1 WHERE alert_id=$2 AND ended_at IS NULL',
        [new Date(ctx.clock.now()).toISOString(), alertId],
      );
      return out;
    },
  }),
);
