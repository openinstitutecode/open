import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-2CAM-015', key: 'cameraEvidenceLinks', name: 'Camera Evidence Linking', status: 'built' },
  (ctx) => ({
    /** Evidence from ANY camera (and screen/audio) attached to the same event, grouped by source so a reviewer sees both views of one moment. */
    async forEvent(principal, sessionId, eventId) {
      await ctx.svc.rbac.authorize(principal, 'evidence.view', { sessionId });
      const ev = (await ctx.db.query('SELECT id, type, occurred_at FROM proctoring_events WHERE id=$1 AND session_id=$2', [eventId, sessionId])).rows[0];
      if (!ev) throw badRequest('event not in this session');
      const rows = (await ctx.db.query("SELECT id, kind, source, state, captured_at FROM proctoring_evidence WHERE session_id=$1 AND event_id=$2 AND state <> 'deleted'", [sessionId, eventId])).rows;
      const by = {};
      for (const r of rows) (by[r.source] ||= []).push({ id: r.id, kind: r.kind, state: r.state, capturedAt: r.captured_at });
      return { eventId, eventType: ev.type, bySource: by, hasBothCameras: ['primary_cam', 'secondary_cam'].every((k) => Object.keys(by).some((s) => s.includes(k) || s === k)) };
    },
  }),
);
