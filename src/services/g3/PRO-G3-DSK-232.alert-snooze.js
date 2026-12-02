import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  int,
  conflict,
  notFound,
  scopedSessions,
  audit,
  marks,
  MINUTE,
  ms,
} from './_g3.js';

const MAX_MINUTES = { critical: 5, high: 15, medium: 30, low: 60, info: 60 };
const MAX_ACTIVE = 10;

export default defineService(
  {
    code: 'PRO-G3-DSK-232',
    key: 'g3DskAlertSnooze',
    name: 'Alert Snooze',
    status: 'ui_untested',
    limitations:
      'Snoozing only hides an alert from the queue for a short time; it does not resolve it, and it ends by itself. A critical alert can be snoozed for five minutes at most. The alert stays visible on the session page.',
  },
  (ctx) => ({
    maxMinutes: () => MAX_MINUTES,

    async snooze(p, alertId, { minutes, reason } = {}) {
      need(ctx, p, 'alert.review', 'alert.review.assigned');
      const a = await one(ctx, 'SELECT * FROM proctoring_alerts WHERE id=$1', [alertId]);
      if (!a) throw notFound('No such alert');
      const ok = await scopedSessions(ctx, p, { sessionId: a.session_id });
      if (!ok.length) throw notFound('No such alert in your scope');
      if (a.status !== 'open')
        throw conflict(
          `This alert is ${a.status}, so there is nothing to snooze.`,
          'alert_not_open',
        );
      const cap = MAX_MINUTES[a.severity] ?? 30;
      const mins = int(minutes, 'minutes', { min: 1, max: cap });
      const why = text(reason, 'reason', { min: 5, max: 200 });
      const now = nowIso(ctx);
      const mine = await rows(
        ctx,
        'SELECT id FROM g3_alert_snoozes WHERE actor=$1 AND ended_at IS NULL AND until_at>$2',
        [p.userRef, now],
      );
      if (mine.length >= MAX_ACTIVE)
        throw conflict(
          `You already have ${mine.length} snoozed alerts. Look at some of them first.`,
          'too_many_snoozes',
        );
      await ctx.db.query(
        'UPDATE g3_alert_snoozes SET ended_at=$1 WHERE alert_id=$2 AND ended_at IS NULL',
        [now, alertId],
      );
      const until = new Date(ctx.clock.now() + mins * MINUTE).toISOString();
      const id = await put(ctx, 'g3_alert_snoozes', {
        alert_id: alertId,
        session_id: a.session_id,
        actor: p.userRef,
        until_at: until,
        reason: why,
        ended_at: null,
        created_at: now,
      });
      await audit(ctx, p, 'desk.alert_snoozed', 'alert', alertId, {
        minutes: mins,
        reason: why,
        severity: a.severity,
      });
      return { id, alertId, until, minutes: mins, maxForSeverity: cap };
    },

    async unsnooze(p, alertId) {
      need(ctx, p, 'alert.review', 'alert.review.assigned');
      const r = await ctx.db.query(
        'UPDATE g3_alert_snoozes SET ended_at=$1 WHERE alert_id=$2 AND ended_at IS NULL',
        [nowIso(ctx), alertId],
      );
      return { ended: r.rowCount ?? 1 };
    },

    /** Alerts this person has snoozed that are still hidden, soonest to return first. */
    async mine(p) {
      need(ctx, p, 'live.board.view');
      const now = nowIso(ctx);
      const list = await rows(
        ctx,
        `SELECT z.*, a.title, a.severity FROM g3_alert_snoozes z JOIN proctoring_alerts a ON a.id=z.alert_id
         WHERE z.actor=$1 AND z.ended_at IS NULL AND z.until_at>$2 AND a.status='open' ORDER BY z.until_at`,
        [p.userRef, now],
      );
      return {
        items: list.map((z) => ({
          id: z.id,
          alertId: z.alert_id,
          sessionId: z.session_id,
          title: z.title,
          severity: z.severity,
          reason: z.reason,
          until: z.until_at,
          secondsLeft: Math.max(0, Math.round((ms(z.until_at) - ctx.clock.now()) / 1000)),
        })),
      };
    },

    /** Alert ids hidden right now for anyone, for the queue to leave out. */
    async hiddenIds(p, ids) {
      need(ctx, p, 'live.board.view');
      if (!ids.length) return [];
      const list = await rows(
        ctx,
        `SELECT DISTINCT alert_id FROM g3_alert_snoozes WHERE ended_at IS NULL AND until_at>$1 AND alert_id IN (${marks(ids, 2)})`,
        [nowIso(ctx), ...ids],
      );
      return list.map((r) => r.alert_id);
    },
  }),
);
