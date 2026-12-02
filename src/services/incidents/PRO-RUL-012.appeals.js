import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-RUL-012', key: 'appeals', name: 'Appeal Management', status: 'built' },
  (ctx) => ({
    /** Candidate appeals a closed case before its deadline. */
    async submit(principal, incidentId, grounds) {
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (!principal.roles.includes('candidate') || inc.student_ref !== principal.studentRef) throw forbidden('Not your case');
      if (inc.status === 'appealed') { const r = await ctx.svc.b6AppealDuplicates?.resubmission(principal, inc, grounds); if (r) return r; }
      if (inc.status !== 'closed') throw conflict('Only a decided case can be appealed');
      if (!inc.appeal_due_at || ctx.clock.now() > ms(inc.appeal_due_at)) throw conflict('The appeal period has ended', 'appeal_window_closed');
      if (!grounds || grounds.trim().length < 20) throw badRequest('Appeal grounds must be at least 20 characters');
      await setIncident(ctx, incidentId, { status: 'appealed' });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'appeal', actor: principal.userRef, role: 'candidate', rationale: grounds });
      await ctx.svc.b6AppealDuplicates?.register(incidentId, principal.studentRef, grounds, 'original').catch(() => {});
      await ctx.svc.b7AppealPreservation?.ensure(incidentId).catch(() => {});
      await ctx.svc.b6AppealNotices?.notify(incidentId, 'received').catch(() => {});
      return { id: incidentId, status: 'appealed' };
    },

    /** Appeal outcome by an officer who took no part in the original finding/decision. */
    async decide(principal, incidentId, { outcome, rationale }) {
      ctx.svc.humanDecision.assertHuman(principal, 'Deciding an appeal');
      if (!ctx.svc.rbac.hasPermission(principal, 'appeal.manage')) throw forbidden('appeal.manage required');
      if (!['upheld', 'dismissed', 'referred_back'].includes(outcome)) throw badRequest('outcome must be upheld, dismissed or referred_back');
      if (!rationale || rationale.trim().length < 20) throw badRequest('A rationale of at least 20 characters is required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (inc.status !== 'appealed') throw conflict('Case is not under appeal');
      const hist = await ctx.svc.caseAudit.history(incidentId);
      const involved = new Set(hist.filter((h) => ['finding', 'decision', 'assignment'].includes(h.kind)).map((h) => h.actor).concat(inc.opened_by));
      if (involved.has(principal.userRef)) throw forbidden('Appeal must be decided by someone not previously involved in the case', 'separation_of_duties');
      // "upheld" = the appeal succeeds, so the earlier finding is withdrawn; the outcome is recommended to the registrar.
      await setIncident(ctx, incidentId, { status: outcome === 'referred_back' ? 'under_review' : 'closed', ...(outcome === 'upheld' ? { finding: 'unsubstantiated' } : {}) });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'appeal_outcome', actor: principal.userRef, role: principal.roles[0], outcome, rationale });
      await ctx.svc.registrarOutcomes.publish({ incidentId, sessionId: inc.session_id, finding: outcome === 'upheld' ? 'unsubstantiated' : inc.finding, consequence: outcome === 'upheld' ? 'none' : 'unchanged', appealOutcome: outcome });
      await ctx.svc.b6AppealNotices?.notify(incidentId, outcome).catch(() => {});
      if (outcome !== 'referred_back') await ctx.svc.b7AppealPreservation?.release(incidentId).catch(() => {});
      return { id: incidentId, outcome };
    },
  }),
);
