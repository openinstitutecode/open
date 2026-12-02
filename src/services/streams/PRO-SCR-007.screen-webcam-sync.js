import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SCR-007', key: 'screenWebcamSync', name: 'Screen and Webcam Synchronization', status: 'built',
    limitations: 'Pairs screen events with camera and audio events within a time window (default ±5 s) in the shared server-timestamped log. It does not align recorded video frames.', },
  (ctx) => ({
    async pair(principal, sessionId, { windowMs = 5000 } = {}) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const all = await ctx.svc.tamperLog.list(sessionId, { limit: 5000 });
      const screen = all.filter((e) => ['focus_lost', 'visibility_hidden', 'fullscreen_exit', 'display_change', 'screen_share_stopped'].includes(e.type));
      const cam = all.filter((e) => ['camera_lost', 'camera_occluded', 'face_absence_prolonged', 'multiple_faces_sustained', 'stream_lost', 'mic_lost', 'audio_activity_sustained', 'indicator_face_absent', 'indicator_multiple_faces'].includes(e.type));
      return screen.map((s) => ({ at: s.occurredAt, screenEvent: s.type, nearby: cam.filter((c) => Math.abs(c.occurredAt - s.occurredAt) <= windowMs).map((c) => ({ type: c.type, offsetMs: c.occurredAt - s.occurredAt })) })).filter((x) => x.nearby.length);
    },
  }),
);
