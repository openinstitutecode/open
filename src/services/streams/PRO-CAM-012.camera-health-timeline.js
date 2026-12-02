import { defineService } from '../../kernel/define.js';

const CAMERA = new Set(['camera_lost', 'camera_restored', 'camera_occluded', 'stream_quality_poor', 'face_absence_prolonged']);

export default defineService(
  { code: 'PRO-CAM-012', key: 'cameraHealthTimeline', name: 'Camera Health Timeline', status: 'built' },
  (ctx) => ({
    /** Camera interruptions, warnings and recovery periods (primary and secondary) for one session, derived from events and interruption records. */
    async build(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const out = [];
      for (const e of await ctx.svc.tamperLog.list(sessionId, { limit: 5000 })) {
        const kind = e.payload?.kind;
        const cam = CAMERA.has(e.type) || (['stream_lost', 'stream_recovered', 'stream_quality_poor'].includes(e.type) && /cam/.test(String(kind || '')));
        if (cam) out.push({ at: e.occurredAt, type: e.type, stream: kind || 'primary_cam', severity: e.severity, detail: e.payload });
      }
      for (const w of await ctx.svc.warnings.history(sessionId)) if (/camera/i.test(w.message)) out.push({ at: w.createdAt, type: 'warning_sent', message: w.message });
      const periods = (await ctx.svc.interruptions.list(sessionId)).filter((i) => /cam/.test(i.kind)).map((i) => ({ kind: i.kind, from: i.startedAt, to: i.endedAt, durationMs: i.durationMs, action: i.actionTaken, recovered: !!i.endedAt }));
      return { events: out.sort((a, b) => a.at - b.at), outagePeriods: periods, totalOutageMs: periods.reduce((a, p) => a + (p.durationMs || 0), 0) };
    },
  }),
);
