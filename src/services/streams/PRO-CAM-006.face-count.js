import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

const WINDOW_MS = 60000, NEEDED = 3;

export default defineService(
  {
    code: 'PRO-CAM-006', key: 'faceCount', name: 'Face Count Detection', status: 'blackbox',
    limitations: 'Face-count aggregation and the review-priority rules are tested with simulated indicators. The client detector that produces face counts uses the browser FaceDetector API, which is absent in the Chromium used for testing, so it was never run on real video.',
  },
  (ctx) => ({
    async observe(session, ev) {
      if (ev.type !== 'indicator_multiple_faces') return null;
      if (!pj(session.policy_snapshot).ai.acceptClientIndicators) return null;
      const since = new Date(ev.occurredAt - WINDOW_MS).toISOString();
      const rows = (await ctx.db.query("SELECT id, confidence FROM proctoring_events WHERE session_id=$1 AND type='indicator_multiple_faces' AND occurred_at >= $2", [session.id, since])).rows;
      if (rows.length < NEEDED) return null;
      const conf = rows.reduce((m, r) => m + (r.confidence ?? 0), 0) / rows.length;
      return ctx.record(session.id, {
        type: 'multiple_faces_sustained', source: 'server:aggregation', clientKey: `mf:${Math.floor(ev.occurredAt / WINDOW_MS)}`, confidence: Math.round(conf * 100) / 100,
        modelRef: { name: 'multi-face-aggregator', version: '1', threshold: NEEDED }, payload: { indicators: rows.length, windowSec: WINDOW_MS / 1000, sourceEventIds: rows.map((r) => r.id) },
      });
    },
  }),
);
