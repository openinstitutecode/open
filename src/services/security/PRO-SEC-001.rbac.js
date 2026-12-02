import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

/**
 * Least-privilege matrix. A permission "x.y" grants unrestricted access; "x.y.assigned" grants access only
 * to sessions the principal is currently assigned to (invigilators).
 */
export const PERMISSIONS = {
  candidate: ['session.self', 'evidence.upload.self', 'explanation.submit', 'appeal.submit', 'privacy.request'],
  invigilator: [
    'session.view.assigned', 'session.message.assigned', 'pause.decide.assigned', 'session.lock.assigned', 'session.resume.assigned',
    'note.write.assigned', 'bookmark.write.assigned', 'alert.review.assigned', 'incident.open.assigned', 'identity.review.assigned',
    'evidence.view.assigned', 'interruption.record.assigned', 'live.board.view', 'live.media.view.assigned', 'audio.live.view.assigned', 'practical.assess.assigned', 'camera.confirm.assigned',
  ],
  supervisor: [
    'session.view', 'session.message', 'pause.decide', 'session.lock', 'session.resume', 'session.terminate', 'note.write', 'bookmark.write',
    'alert.review', 'incident.open', 'identity.review', 'identity.override', 'evidence.view', 'interruption.record', 'live.board.view',
    'assignment.manage', 'oversight.view', 'handover.manage', 'queue.view', 'report.view', 'live.media.view', 'audio.live.view', 'practical.assess', 'camera.confirm',
    'turnaround.view', 'staffing.view', 'staffing.manage',
  ],
  exam_officer: [
    'session.view', 'incident.open', 'incident.manage', 'finding.record', 'escalation.manage', 'evidence.view', 'evidence.export',
    'report.view', 'policy.view', 'accommodation.manage', 'identity.review', 'identity.override', 'appeal.manage', 'extension.manage',
    'emergency.manage', 'incident.govern', 'incident.coi', 'incident.reopen', 'queue.view', 'alert.review', 'live.board.view', 'live.media.view', 'audio.live.view', 'practical.assess', 'redaction.manage', 'qa.view', 'ai.eval', 'camera.confirm', 'review.workspace',
    'turnaround.view', 'turnaround.manage', 'staffing.view',
  ],
  reviewer: ['session.view', 'alert.review', 'incident.review', 'evidence.view', 'queue.view', 'incident.coi', 'review.workspace', 'turnaround.view'],
  support: ['session.view.limited', 'ticket.create', 'interruption.record', 'session.reconnect.assist', 'health.view', 'support.console'],
  registrar: ['outcome.view'],
  admin: [
    'policy.view', 'policy.edit', 'config.manage', 'report.view', 'report.export', 'rollout.manage', 'retention.manage', 'legalhold.manage',
    'accommodation.approve', 'audit.view', 'health.view', 'seb.manage', 'privacy.manage', 'session.view', 'ops.manage', 'portal.sync',
    'vendor.manage', 'pentest.run', 'qa.run', 'qa.view', 'ai.jobs.manage', 'ai.eval', 'video.manage', 'redaction.manage',
    'jobs.manage', 'jobs.replay', 'events.manage', 'events.replay', 'notifications.manage', 'models.manage', 'models.approve', 'sessions.reconcile', 'incident.govern',
    'hardening.manage', 'breakglass.approve', 'security.manage', 'release.manage', 'recovery.manage', 'perf.run', 'qa.verify', 'datasets.manage', 'risk.manage', 'notices.manage', 'diag.export', 'backup.access',
    'support.console', 'integration.manage', 'evidence.admin', 'admin.console', 'review.workspace',
    'turnaround.view', 'turnaround.manage', 'staffing.view', 'staffing.manage',
  ],
  service: ['portal.sync', 'webhook.receive'],
};

export default defineService(
  { code: 'PRO-SEC-001', key: 'rbac', name: 'Role-Based Permissions', status: 'built' },
  (ctx) => ({
    permissionsFor(role) { return PERMISSIONS[role] || []; },

    /** Pure role check, no resource scoping. */
    hasPermission(principal, perm) {
      return principal.roles.some((r) => (PERMISSIONS[r] || []).includes(perm)) || !!ctx.svc.b6BreakGlass?.grants(principal, perm);
    },

    /**
     * Authorise `perm`; when a sessionId is supplied, assigned-only permissions require an active assignment.
     * Always enforces institution scope on the session.
     */
    async authorize(principal, perm, { sessionId } = {}) {
      const unrestricted = principal.roles.some((r) => (PERMISSIONS[r] || []).includes(perm));
      const assignedOnly = principal.roles.some((r) => (PERMISSIONS[r] || []).includes(`${perm}.assigned`));
      if (!unrestricted && !assignedOnly) throw forbidden(`Role not permitted: ${perm}`);
      if (!sessionId) return { scope: unrestricted ? 'all' : 'assigned' };
      const s = (await ctx.db.query('SELECT id, institution_id FROM proctoring_sessions WHERE id = $1', [sessionId])).rows[0];
      if (!s || s.institution_id !== principal.inst) throw forbidden('Session outside your institution scope');
      if (unrestricted) return { scope: 'all' };
      const a = (await ctx.db.query('SELECT id FROM invigilator_assignments WHERE session_id = $1 AND invigilator = $2 AND ended_at IS NULL', [sessionId, principal.userRef])).rows[0];
      if (!a) throw forbidden('Session is not assigned to you');
      return { scope: 'assigned' };
    },

    /** Candidates may only touch their own session. */
    async authorizeCandidate(principal, sessionId) {
      if (!principal.roles.includes('candidate')) throw forbidden('Candidate role required');
      const s = (await ctx.db.query('SELECT id, student_ref, institution_id FROM proctoring_sessions WHERE id = $1', [sessionId])).rows[0];
      if (!s || s.institution_id !== principal.inst || s.student_ref !== principal.studentRef) throw forbidden('Not your session');
      return s;
    },
  }),
);
