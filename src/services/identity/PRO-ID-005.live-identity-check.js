import { defineService } from '../../kernel/define.js';
import { conflict, forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

const OVERDUE_MS = 10 * 60000;

export default defineService(
  { code: 'PRO-ID-005', key: 'liveIdentityCheck', name: 'Live Identity Check', status: 'blackbox',
    limitations: 'Live-check request, scheduling and outcome are tested server-side and the console has a request button. The video conversation between reviewer and candidate was not exercised end to end in a browser test.', },
  (ctx) => ({
    async request(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'identity.review', { sessionId });
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!['admitted', 'active', 'paused', 'waiting'].includes(s.state)) throw conflict('The session is not live', 'not_live');
      if (pj(s.policy_snapshot).webcam.mode === 'off') throw forbidden('This examination does not use the camera; a live visual check is not part of its policy', 'camera_not_in_policy');
      const checkId = await ctx.svc.identityStatus.open(s, 'live_review');
      await ctx.svc.warnings.deliver(sessionId, { templateKey: 'live_identity_check', message: 'An invigilator will ask you to confirm your identity on camera. Please stay at your desk and keep your ID card ready.', severity: 'info', sentBy: principal.userRef });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'identity.live_request', targetType: 'session', targetId: sessionId, details: { checkId } });
      return { checkId, status: 'pending' };
    },
    async pending(principal, examId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'identity.review') && !ctx.svc.rbac.hasPermission(principal, 'identity.review.assigned')) throw forbidden('identity.review required');
      const rows = (await ctx.db.query(`SELECT c.id, c.session_id, c.created_at, s.student_ref FROM identity_checks c JOIN proctoring_sessions s ON s.id=c.session_id
        WHERE s.exam_id=$1 AND s.institution_id=$2 AND c.method='live_review' AND c.status='pending' ORDER BY c.created_at`, [examId, principal.inst])).rows;
      const now = ctx.clock.now();
      return rows.map((r) => ({ checkId: r.id, sessionId: r.session_id, studentRef: r.student_ref, waitingMs: now - ms(r.created_at), overdue: now - ms(r.created_at) > OVERDUE_MS }));
    },
  }),
);
