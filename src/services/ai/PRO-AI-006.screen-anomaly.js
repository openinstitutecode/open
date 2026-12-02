import { defineService } from '../../kernel/define.js';

const WINDOW_MS = 60000, THRESHOLD = 6, MIN_KINDS = 3;
export const WEIGHTS = { focus_lost: 1, visibility_hidden: 1.5, fullscreen_exit: 1, display_change: 2, screen_share_stopped: 2 };

export default defineService(
  { code: 'PRO-AI-006', key: 'screenAnomaly', name: 'Screen Anomaly Indicators', status: 'built' },
  (ctx) => ({
    /** Weighted burst score from signals the browser really reports (focus, visibility, full-screen, display, share); at least three DIFFERENT kinds are needed so one flapping signal never qualifies. */
    score(events) {
      const kinds = new Set(events.map((e) => e.type));
      const total = events.reduce((s, e) => s + (WEIGHTS[e.type] || 0), 0);
      return { total, kinds: kinds.size, anomalous: total >= THRESHOLD && kinds.size >= MIN_KINDS };
    },
    /** Called for every recorded event (rule engine hook). */
    async observe(session, ev) {
      if (!(ev.type in WEIGHTS)) return null;
      const since = new Date(ev.occurredAt - WINDOW_MS).toISOString();
      const rows = (await ctx.db.query(`SELECT id, type FROM proctoring_events WHERE session_id=$1 AND occurred_at >= $2 AND type IN (${Object.keys(WEIGHTS).map((_, i) => `$${i + 3}`).join(',')})`, [session.id, since, ...Object.keys(WEIGHTS)])).rows;
      const res = this.score(rows);
      if (!res.anomalous) return null;
      const breakdown = Object.fromEntries([...new Set(rows.map((r) => r.type))].map((t) => [t, rows.filter((r) => r.type === t).length]));
      return ctx.record(session.id, { type: 'screen_anomaly_sustained', source: 'server:screen-burst', confidence: Math.min(0.9, 0.4 + res.total / 20), modelRef: { name: 'screen-burst-rule', version: '1', threshold: THRESHOLD }, clientKey: `ai6:${Math.floor(ev.occurredAt / 120000)}`,
        payload: { windowSec: WINDOW_MS / 1000, score: res.total, kinds: res.kinds, breakdown, sourceEventIds: rows.map((r) => r.id), note: 'focus and display changes have many innocent causes (notifications, docking, system dialogs)' } });
    },
  }),
);
