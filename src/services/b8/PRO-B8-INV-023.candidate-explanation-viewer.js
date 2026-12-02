import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, can, audit, pseudo } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-023', key: 'b8InvExplanations', name: 'Candidate Explanation Viewer', status: 'ui_untested', limitations: 'Timing flags and access rules are tested through the API; the viewer page was NOT opened in a browser.' },
  (ctx) => ({
    /** The candidate's own words, when they were written against the deadline, and whether the window is still open. Viewing is audited. */
    async view(p, incidentId) {
      need(ctx, p, 'incident.review', 'incident.manage', 'review.workspace'); const inc = await incidentFor(ctx, p, incidentId); const reqs = await rows(ctx, "SELECT rationale,data,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation' ORDER BY created_at", [incidentId]); const due = inc.explanation_due_at ? ms(inc.explanation_due_at) : null; const now = ctx.clock.now();
      const items = reqs.map((r) => ({ text: r.rationale, at: ms(r.created_at), late: due !== null && ms(r.created_at) > due, attachments: (() => { try { const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; return Array.isArray(d?.attachments) ? d.attachments.length : 0; } catch { return 0; } })() })); await audit(ctx, p, 'explanation.view', 'incident', incidentId, { count: items.length });
      return { incidentId, candidate: can(ctx, p, 'incident.manage') ? inc.student_ref : pseudo(ctx, inc.student_ref), windowOffered: due !== null, dueAt: inc.explanation_due_at, windowOpen: due !== null && due > now, remainingMs: due !== null && due > now ? due - now : 0, received: items.length, items, guidance: items.length ? 'Read the whole explanation before deciding. A late explanation is still the candidate\'s account.' : due !== null && due > now ? 'The candidate may still respond. Do not record a finding yet.' : 'No explanation was received.' };
    },
  }),
);
