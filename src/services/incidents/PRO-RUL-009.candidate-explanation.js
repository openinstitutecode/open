import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';

const WINDOW_MS = 72 * 3600 * 1000;

export default defineService(
  { code: 'PRO-RUL-009', key: 'candidateExplanation', name: 'Candidate Explanation', status: 'built' },
  (ctx) => ({
    /** Reviewer opens the candidate's right-to-respond window (default 72 h). */
    async request(principal, incidentId, { hours = 72, question = null } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'incident.manage')) throw forbidden('incident.manage required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (inc.status === 'closed') throw conflict('Case is closed');
      const due = iso(ctx.clock.now() + (hours ? hours * 3600000 : WINDOW_MS));
      await setIncident(ctx, incidentId, { status: 'awaiting_candidate', explanation_due_at: due });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'status', actor: principal.userRef, role: principal.roles[0], outcome: 'awaiting_candidate', data: { due, question } });
      await ctx.svc.notifications.notifyCandidate({ studentRef: inc.student_ref, template: 'explanation_requested', refs: { caseNo: inc.case_no, due } });
      return { dueAt: due };
    },

    /** The candidate (and only the candidate whose session it is) submits an explanation before the deadline. */
    async submit(principal, incidentId, { text, attachments = [] }) {
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (!principal.roles.includes('candidate') || inc.student_ref !== principal.studentRef) throw forbidden('Not your case');
      if (inc.status !== 'awaiting_candidate') throw conflict('No explanation is currently requested');
      if (ctx.clock.now() > ms(inc.explanation_due_at)) throw conflict('The explanation window has closed', 'window_closed');
      if (!text || text.trim().length < 10) throw badRequest('Explanation must be at least 10 characters');
      await ctx.svc.caseAudit.add(incidentId, { kind: 'explanation', actor: principal.userRef, role: 'candidate', rationale: text.slice(0, 5000), data: { attachments } });
      await setIncident(ctx, incidentId, { status: 'under_review' });
      return { received: true };
    },
  }),
);
