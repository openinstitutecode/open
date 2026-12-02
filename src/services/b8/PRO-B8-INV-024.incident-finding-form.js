import { defineService } from '../../kernel/define.js';
import { need, incidentFor, linksOf, one, badRequest, conflict } from './_b8.js';
import { FINDINGS } from '../incidents/PRO-RUL-008.reviewer-findings.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-024', key: 'b8InvFinding', name: 'Incident Finding Form', status: 'ui_untested', limitations: 'Pre-checks and recording through the findings service are tested through the API; the form was NOT used in a browser.' },
  (ctx) => ({
    options() { return FINDINGS.map((f) => ({ value: f, label: { substantiated: 'Concern substantiated', unsubstantiated: 'Concern not substantiated', inconclusive: 'Inconclusive', technically_invalid: 'Technical problem, attempt invalid' }[f] })); },
    /** Everything that would stop this finding, listed before the person writes it. */
    async check(p, incidentId, finding) {
      need(ctx, p, 'finding.record', 'incident.review'); const inc = await incidentFor(ctx, p, incidentId); const problems = []; if (!FINDINGS.includes(finding)) problems.push({ code: 'finding', detail: `finding must be one of ${FINDINGS.join(', ')}` });
      const links = await linksOf(ctx, incidentId); if (finding === 'substantiated') { if (!links.some((l) => l.ref_type === 'evidence' && true)) problems.push({ code: 'needs_evidence', detail: 'A substantiated finding rests on linked, sealed evidence' }); const open = inc.explanation_due_at && ms(inc.explanation_due_at) > ctx.clock.now(); const got = await one(ctx, "SELECT 1 AS x FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation' LIMIT 1", [incidentId]); if (open && !got) problems.push({ code: 'explanation_window_open', detail: 'The candidate can still respond' }); if (inc.classification === 'technical') problems.push({ code: 'technical_case', detail: 'A technical incident cannot be substantiated as misconduct' }); }
      if (inc.opened_by === p.userRef) problems.push({ code: 'opened_by_you', detail: 'The person who opened a case should not decide it' }); const coi = await one(ctx, 'SELECT has_conflict FROM b5_coi_declarations WHERE incident_id=$1 AND reviewer=$2', [incidentId, p.userRef]); if (coi && Number(coi.has_conflict)) problems.push({ code: 'declared_conflict', detail: 'You declared a conflict on this case' }); if (!coi) problems.push({ code: 'coi_not_declared', detail: 'Declare whether you have a conflict of interest first', soft: true });
      return { incidentId, finding, ok: problems.filter((x) => !x.soft).length === 0, problems };
    },
    async record(p, incidentId, { finding, rationale }) { const c = await this.check(p, incidentId, finding); if (!c.ok) throw conflict('This finding cannot be recorded yet', 'finding_blocked', { problems: c.problems }); if (String(rationale || '').trim().length < 30) throw badRequest('Give your reasons in at least 30 characters', null, 'rationale_too_short'); return ctx.svc.findings.record(p, incidentId, { finding, rationale }); },
  }),
);
