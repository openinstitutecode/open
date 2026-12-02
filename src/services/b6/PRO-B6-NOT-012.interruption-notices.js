import { defineService } from '../../kernel/define.js';

/** Interruption kinds a candidate should be told about (their exam was affected by a technical problem, not by their own action). */
export const NOTIFY_KINDS = ['network', 'heartbeat_lost', 'camera', 'microphone', 'screen_share', 'power', 'platform', 'emergency'];

export default defineService(
  { code: 'PRO-B6-NOT-012', key: 'b6InterruptionNotices', name: 'Technical Interruption Notices', status: 'built' },
  (ctx) => ({
    async onOpen(sessionId, kind, interruptionId) {
      if (!NOTIFY_KINDS.includes(kind)) return { sent: false, reason: 'kind_not_notified' };
      const s = (await ctx.db.query('SELECT student_ref, exam_id FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0]; if (!s) return { sent: false, reason: 'no_session' };
      await ctx.svc.b5NotifTemplates.ensureDefaults();
      const r = await ctx.svc.b5NotifOutbox.enqueue({ templateCode: 'technical_interruption', recipientKind: 'candidate', recipientRef: s.student_ref, scope: `interruption:${interruptionId}`, vars: { reference: interruptionId.slice(0, 8) } });
      return { sent: !r.duplicate, notificationId: r.id };
    },
  }),
);
