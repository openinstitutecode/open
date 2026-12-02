import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';

export const FINDINGS = ['substantiated', 'unsubstantiated', 'inconclusive', 'technically_invalid'];

export default defineService(
  { code: 'PRO-RUL-008', key: 'findings', name: 'Reviewer Findings', status: 'built' },
  (ctx) => ({
    /**
     * Records a human reviewer's finding. Rules enforced here:
     *  - human reviewing role only (PRO-AI-014)
     *  - the finding must carry a written rationale
     *  - technical incidents cannot be substantiated (PRO-RUL-015)
     *  - a substantiated finding requires the candidate to have had the chance to respond: an explanation was
     *    received, or the explanation window was offered and has expired (Workflow B step 9)
     */
    async record(principal, incidentId, { finding, rationale }) {
      ctx.svc.humanDecision.assertHuman(principal, 'Recording a finding');
      if (!ctx.svc.rbac.hasPermission(principal, 'finding.record') && !ctx.svc.rbac.hasPermission(principal, 'incident.review')) throw forbidden('finding.record required');
      if (!FINDINGS.includes(finding)) throw badRequest(`finding must be one of ${FINDINGS.join(', ')}`);
      if (!rationale || rationale.trim().length < 20) throw badRequest('A rationale of at least 20 characters is required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (['closed', 'appealed'].includes(inc.status)) throw conflict(`Case is ${inc.status}`);
      await ctx.svc.b5Coi?.assertCleared(incidentId, principal.userRef);
      ctx.svc.nonPunitive.guardFinding(inc, finding);
      if (finding === 'substantiated') {
        const hist = await ctx.svc.caseAudit.history(incidentId);
        const gotExplanation = hist.some((h) => h.kind === 'explanation');
        const windowExpired = inc.explanation_due_at && ctx.clock.now() > ms(inc.explanation_due_at);
        if (!gotExplanation && !windowExpired) throw conflict('Candidate has not yet had the opportunity to respond', 'right_to_respond');
      }
      await setIncident(ctx, incidentId, { finding, status: 'finding_recorded' });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'finding', actor: principal.userRef, role: principal.roles[0], outcome: finding, rationale });
      return { id: incidentId, finding, status: 'finding_recorded' };
    },
  }),
);
