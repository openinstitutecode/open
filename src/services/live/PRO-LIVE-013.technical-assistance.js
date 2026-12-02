import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-013', key: 'technicalAssistance', name: 'Technical Assistance', status: 'built' },
  (ctx) => ({
    /**
     * Support staff see only what is needed to help: connection state, stream health, interruptions, the last technical events and the device
     * class. No identity images, no alerts or risk score, no warnings text, no notes, no answers, no evidence, no student name.
     */
    async view(principal, sessionId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'session.view.limited') && !ctx.svc.rbac.hasPermission(principal, 'session.view')) throw forbidden('Not permitted');
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!s || s.institution_id !== principal.inst) throw forbidden('Session outside your institution');
      const tech = (await ctx.svc.tamperLog.list(sessionId, { limit: 5000 })).filter((e) => e.category === 'technical').slice(-15);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'support.view_session', targetType: 'session', targetId: sessionId, details: {} });
      return {
        sessionId, state: s.state, lastHeartbeatAgoMs: s.last_heartbeat_at ? ctx.clock.now() - ms(s.last_heartbeat_at) : null,
        streams: (await ctx.svc.captureHealth.forSession(sessionId)).map(({ kind, health, lastFrameAgoMs }) => ({ kind, health, lastFrameAgoMs })),
        interruptions: (await ctx.svc.interruptions.list(sessionId)).map(({ kind, startedAt, endedAt, durationMs }) => ({ kind, startedAt, endedAt, durationMs })),
        recentTechnicalEvents: tech.map((e) => ({ type: e.type, at: e.occurredAt })), device: { userAgent: s.user_agent },
        canAssist: ['reconnect_guidance', 'open_ticket'],
      };
    },
    /** Opens a support ticket carrying only the technical summary above. */
    async openTicket(principal, sessionId, summary) {
      const v = await this.view(principal, sessionId);
      return ctx.svc.supportTickets.open({ sessionId, kind: 'assistance', summary: summary || 'Assistance requested', detail: { state: v.state, streams: v.streams } });
    },
  }),
);
