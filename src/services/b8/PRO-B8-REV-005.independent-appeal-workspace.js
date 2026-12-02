import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, one, linksOf, audit, pseudo, can } from './_b8.js';
import { forbidden, conflict } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-REV-005', key: 'b8RevAppeal', name: 'Independent Appeal Workspace', status: 'ui_untested', limitations: 'Independence rules, blinding and the case bundle are tested through the API; the appeal page was NOT opened in a browser. The appeal decision itself is recorded by the existing appeals service.' },
  (ctx) => ({
    /** Everyone who touched the case before the appeal: they may not hear it. */
    async priorParticipants(incidentId, inc) {
      const set = new Set([inc.opened_by, inc.assignee].filter(Boolean));
      for (const r of await rows(ctx, "SELECT DISTINCT actor FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind IN ('finding','decision','assignment','escalation','status','explanation')", [incidentId])) set.add(r.actor);
      for (const r of await rows(ctx, 'SELECT DISTINCT decided_by FROM b5_decisions WHERE incident_id=$1', [incidentId])) set.add(r.decided_by);
      for (const r of await rows(ctx, 'SELECT DISTINCT invigilator FROM invigilator_assignments WHERE session_id=$1', [inc.session_id])) set.add(r.invigilator);
      return set;
    },
    async assertIndependent(p, incidentId, inc) {
      const prior = await this.priorParticipants(incidentId, inc); if (prior.has(p.userRef)) throw forbidden('You took part in this case earlier and cannot hear its appeal', 'not_independent');
      const c = await one(ctx, 'SELECT has_conflict FROM b5_coi_declarations WHERE incident_id=$1 AND reviewer=$2', [incidentId, p.userRef]); if (c && Number(c.has_conflict)) throw forbidden('You declared a conflict on this case', 'declared_conflict');
    },
    async open(p, incidentId) {
      need(ctx, p, 'review.workspace'); const inc = await incidentFor(ctx, p, incidentId); const hist = await rows(ctx, "SELECT actor,kind,outcome,rationale,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 ORDER BY created_at, id", [incidentId]);
      if (inc.status !== 'appealed' && !hist.some((h) => h.kind === 'appeal')) throw conflict('This case has no appeal', 'no_appeal'); await this.assertIndependent(p, incidentId, inc);
      const alias = new Map(); const blind = (a) => { if (!a) return null; if (!alias.has(a)) alias.set(a, `Reviewer ${String.fromCharCode(65 + alias.size)}`); return alias.get(a); };
      const appeal = [...hist].reverse().find((h) => h.kind === 'appeal'); const decisions = (await rows(ctx, 'SELECT version,finding,consequence,rationale,decided_by,change_reason FROM b5_decisions WHERE incident_id=$1 ORDER BY version', [incidentId])).map((d) => ({ version: Number(d.version), finding: d.finding, consequence: d.consequence, rationale: d.rationale, decidedBy: blind(d.decided_by), changeReason: d.change_reason }));
      const links = await linksOf(ctx, incidentId); await audit(ctx, p, 'review.appeal.open', 'incident', incidentId, {});
      return { incidentId, caseNo: inc.case_no, candidate: can(ctx, p, 'incident.manage') ? inc.student_ref : pseudo(ctx, inc.student_ref), appeal: appeal ? { grounds: appeal.rationale, at: ms(appeal.created_at) } : null, appealDueAt: inc.appeal_due_at, originalFinding: inc.finding, decisions, history: hist.map((h) => ({ kind: h.kind, by: blind(h.actor), outcome: h.outcome, rationale: h.rationale, at: ms(h.created_at) })), linkedItems: links.length, blinded: true };
    },
  }),
);
