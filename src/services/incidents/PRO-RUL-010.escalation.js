import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-RUL-010', key: 'escalation', name: 'Escalation Workflow', status: 'built' },
  (ctx) => ({
    /** Sends a case to the designated assessment/disciplinary authority through the outbox. Does not decide anything. */
    async escalate(principal, incidentId, { authority, reason }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'escalation.manage') && !ctx.svc.rbac.hasPermission(principal, 'incident.open') && !ctx.svc.rbac.hasPermission(principal, 'incident.open.assigned')) throw forbidden('escalation permission required');
      if (!authority || !reason || reason.length < 10) throw badRequest('authority and a reason (min 10 chars) are required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (inc.classification !== 'integrity_concern') throw conflict('Technical incidents are not escalated to the disciplinary process', 'technical_not_escalable');
      if (inc.status === 'closed') throw conflict('Case is closed');
      await setIncident(ctx, incidentId, { status: 'escalated' });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'escalation', actor: principal.userRef, role: principal.roles[0], outcome: authority, rationale: reason });
      await ctx.svc.assessmentOffice.escalate({ incidentId, caseNo: inc.case_no, sessionId: inc.session_id, authority, reason });
      return { id: incidentId, status: 'escalated', authority };
    },
  }),
);
