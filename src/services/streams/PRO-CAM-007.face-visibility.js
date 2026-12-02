import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

const WINDOW_MS = 30000, NEEDED = 4;

export default defineService(
  {
    code: 'PRO-CAM-007', key: 'faceVisibility', name: 'Face Visibility Events', status: 'blackbox',
    limitations: 'Gaze/head-pose aggregation is tested with simulated indicators. No client detector for pose runs here (FaceDetector API unavailable in the test browser); never run on real video.',
  },
  (ctx) => ({
    async observe(session, ev) {
      if (ev.type !== 'indicator_face_absent') return null;
      if (!pj(session.policy_snapshot).ai.acceptClientIndicators) return null;
      const since = new Date(ev.occurredAt - WINDOW_MS).toISOString();
      const rows = (await ctx.db.query("SELECT id, confidence FROM proctoring_events WHERE session_id=$1 AND type='indicator_face_absent' AND occurred_at >= $2", [session.id, since])).rows;
      if (rows.length < NEEDED) return null;
      const conf = rows.reduce((m, r) => m + (r.confidence ?? 0), 0) / rows.length;
      return ctx.record(session.id, {
        type: 'face_absence_prolonged', source: 'server:aggregation', clientKey: `fa:${Math.floor(ev.occurredAt / WINDOW_MS)}`, confidence: Math.round(conf * 100) / 100,
        modelRef: { name: 'face-absence-aggregator', version: '1', threshold: NEEDED }, payload: { indicators: rows.length, windowSec: WINDOW_MS / 1000, sourceEventIds: rows.map((r) => r.id) },
      });
    },
  }),
);
