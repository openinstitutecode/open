import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';

const APPEAL_DAYS = 14;

export default defineService(
  { code: 'PRO-RUL-011', key: 'decisions', name: 'Decision Separation', status: 'built' },
  (ctx) => ({
    /**
     * The proctor's observations (events, notes, findings) are separate from the final decision, which is taken by
     * an exam officer with escalation authority who did NOT author the finding or open the case.
     * The decision RECOMMENDS an outcome to the academic authority; it never edits grades (PRO-INTG-008).
     */
    async record(principal, incidentId, { consequence, rationale }) {
      ctx.svc.humanDecision.assertHuman(principal, 'Recording a decision');
      if (!ctx.svc.rbac.hasPermission(principal, 'escalation.manage')) throw forbidden('escalation.manage required for decisions');
      if (!rationale || rationale.trim().length < 20) throw badRequest('A rationale of at least 20 characters is required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (inc.status !== 'finding_recorded' && inc.status !== 'escalated') throw conflict('A finding must be recorded before a decision', 'no_finding');
      const hist = await ctx.svc.caseAudit.history(incidentId);
      const findingAuthor = [...hist].reverse().find((h) => h.kind === 'finding')?.actor;
      if (inc.opened_by === principal.userRef || findingAuthor === principal.userRef) {
        throw forbidden('The decision-maker must be different from the person who opened the case or recorded the finding', 'separation_of_duties');
      }
      if (inc.finding !== 'substantiated' && consequence && consequence !== 'none') throw conflict('Only substantiated findings can carry a consequence', 'no_consequence_without_substantiation');
      await ctx.svc.consequences.validate(inc.session_id, consequence || 'none');
      await ctx.svc.b5Coi?.assertCleared(incidentId, principal.userRef);
      await ctx.svc.b5ClosureValidation?.assertCanClose(principal, incidentId);
      const appealDue = iso(ctx.clock.now() + APPEAL_DAYS * 86400000);
      await setIncident(ctx, incidentId, { status: 'closed', appeal_due_at: appealDue });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'decision', actor: principal.userRef, role: principal.roles[0], outcome: consequence || 'none', rationale, data: { appealDueAt: appealDue } });
      await ctx.svc.b5DecisionVersions?.record(incidentId, { finding: inc.finding, consequence: consequence || 'none', rationale, decidedBy: principal.userRef });
      await ctx.svc.registrarOutcomes.publish({ incidentId, sessionId: inc.session_id, finding: inc.finding, consequence: consequence || 'none' });
      await ctx.svc.notifications.notifyCandidate({ studentRef: inc.student_ref, template: 'decision_issued', refs: { caseNo: inc.case_no, appealDueAt: appealDue } });
      return { id: incidentId, status: 'closed', appealDueAt: appealDue };
    },
  }),
);
