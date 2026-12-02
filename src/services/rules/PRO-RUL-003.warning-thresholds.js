import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

/** Default repeated-interruption thresholds; exams override with policy rules.thresholds. */
export const DEFAULT_THRESHOLDS = [
  { id: 'T-CAMERA-LOSS', types: ['camera_lost', 'stream_lost'], count: 3, windowMin: 15, action: 'review_task' },
  { id: 'T-HEARTBEAT', types: ['heartbeat_lost'], count: 3, windowMin: 20, action: 'support_ticket' },
  { id: 'T-FOCUS', types: ['focus_lost', 'visibility_hidden', 'fullscreen_exit'], count: 8, windowMin: 10, action: 'review_task' },
];

export default defineService(
  { code: 'PRO-RUL-003', key: 'warningThresholds', name: 'Warning Thresholds', status: 'built' },
  (ctx) => ({
    /**
     * Counts matching events inside the window; on reaching the count emits ONE `threshold_exceeded` event per
     * threshold per window bucket (idempotent via clientKey). A threshold is a trigger for review or support,
     * not evidence of misconduct (PRO-RUL-015).
     */
    async check(session, ev) {
      if (ev.type === 'threshold_exceeded') return null;
      const settings = pj(session.policy_snapshot, {});
      const defs = [...DEFAULT_THRESHOLDS, ...(settings.rules?.thresholds || [])];
      for (const t of defs) {
        if (!t.types.includes(ev.type)) continue;
        const since = new Date(ev.occurredAt - t.windowMin * 60000).toISOString();
        const n = Number((await ctx.db.query(
          `SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND occurred_at >= $2 AND type IN (${t.types.map((_, i) => `$${i + 3}`).join(',')})`,
          [session.id, since, ...t.types])).rows[0].n);
        if (n < t.count) continue;
        const bucket = Math.floor(ev.occurredAt / (t.windowMin * 60000));
        await ctx.record(session.id, {
          type: 'threshold_exceeded', source: 'server', clientKey: `thr:${t.id}:${bucket}`,
          payload: { rule: t.id, count: n, windowMin: t.windowMin, action: t.action, types: t.types },
        });
        if (t.action === 'support_ticket') {
          await ctx.svc.supportTickets.open({ sessionId: session.id, kind: 'persistent_failure', summary: `${t.id}: ${n} events in ${t.windowMin} min`, detail: { types: t.types } });
        }
        return { threshold: t.id, count: n };
      }
      return null;
    },
  }),
);
