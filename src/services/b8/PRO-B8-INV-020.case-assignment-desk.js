import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, one, badRequest } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-INV-020', key: 'b8InvAssign', name: 'Case Assignment Desk', status: 'ui_untested', limitations: 'Eligibility screening, workload ordering and assignment are tested through the API; the page was NOT used in a browser.' },
  (ctx) => ({
    /** Reviewers who may take this case, fewest open cases first. A reviewer is ineligible when the record shows a link to the case or they declared a conflict; they are listed with the reason, not hidden. */
    async candidates(p, incidentId, reviewers) {
      need(ctx, p, 'assignment.manage', 'incident.manage'); const inc = await incidentFor(ctx, p, incidentId); if (!Array.isArray(reviewers) || !reviewers.length || reviewers.length > 50) throw badRequest('reviewers must be a list of 1 to 50 user references'); const out = [];
      for (const r of [...new Set(reviewers)]) { let reason = null; if (r === inc.opened_by) reason = 'opened the case'; else if (await one(ctx, 'SELECT 1 AS x FROM invigilator_assignments WHERE session_id=$1 AND invigilator=$2', [inc.session_id, r])) reason = 'invigilated the session'; else if (await one(ctx, 'SELECT 1 AS x FROM b5_coi_declarations WHERE incident_id=$1 AND reviewer=$2 AND has_conflict=1', [incidentId, r])) reason = 'declared a conflict'; else if (r === inc.student_ref) reason = 'is the candidate';
        const open = Number((await one(ctx, "SELECT COUNT(*) AS n FROM proctoring_incidents WHERE assignee=$1 AND status NOT IN ('closed')", [r])).n); out.push({ reviewer: r, eligible: !reason, reason, openCases: open }); }
      out.sort((a, b) => Number(b.eligible) - Number(a.eligible) || a.openCases - b.openCases || a.reviewer.localeCompare(b.reviewer)); return { incidentId, candidates: out, suggested: out.find((c) => c.eligible)?.reviewer || null };
    },
    async assign(p, incidentId, assignee) { const inc = await incidentFor(ctx, p, incidentId); const c = await this.candidates(p, incidentId, [assignee]); if (!c.candidates[0].eligible) throw badRequest(`${assignee} cannot take this case: ${c.candidates[0].reason}`, null, 'ineligible_reviewer'); void inc; return ctx.svc.caseAssignment.assign(p, incidentId, assignee); },
  }),
);
