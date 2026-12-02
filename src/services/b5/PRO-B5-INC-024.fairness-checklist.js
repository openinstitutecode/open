import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { loadIncident } from '../../kernel/loaders.js';
import { clean } from './_util.js';

export const MANUAL_STEPS = ['candidate_notified', 'evidence_reviewed'];

export default defineService(
  { code: 'PRO-B5-INC-024', key: 'b5FairnessChecklist', name: 'Procedural Fairness Checklist', status: 'built' },
  (ctx) => ({
    /** Steps derived from the case record itself cannot be ticked by hand; the two judgement steps are signed off by a reviewer with their identity and time. */
    async status(principal, incidentId) {
      const inc = await loadIncident(ctx, incidentId, principal?.inst); const hist = await ctx.svc.caseAudit.history(incidentId);
      const manual = new Map((await ctx.db.query('SELECT step, done_by, done_at FROM b5_case_checklist WHERE incident_id=$1', [incidentId])).rows.map((r) => [r.step, r]));
      const coi = (await ctx.db.query('SELECT 1 AS x FROM b5_coi_declarations WHERE incident_id=$1 LIMIT 1', [incidentId])).rows[0]; const finding = [...hist].reverse().find((h) => h.kind === 'finding'); const decision = [...hist].reverse().find((h) => h.kind === 'decision');
      const steps = [
        { step: 'candidate_notified', source: 'reviewer', done: manual.has('candidate_notified'), by: manual.get('candidate_notified')?.done_by },
        { step: 'explanation_window_offered', source: 'system', done: !!inc.explanation_due_at || hist.some((h) => h.kind === 'explanation') },
        { step: 'evidence_reviewed', source: 'reviewer', done: manual.has('evidence_reviewed'), by: manual.get('evidence_reviewed')?.done_by },
        { step: 'coi_declared', source: 'system', done: !!coi },
        { step: 'finding_rationale_recorded', source: 'system', done: !!finding?.rationale },
        { step: 'decision_maker_independent', source: 'system', done: !!decision && decision.actor !== inc.opened_by && decision.actor !== finding?.actor, applicable: !!decision },
      ];
      return { incidentId, steps, complete: steps.filter((s) => s.applicable !== false || s.done).every((s) => s.done || s.applicable === false) };
    },
    async complete(principal, incidentId, step, note) {
      if (!ctx.svc.rbac.hasPermission(principal, 'incident.review') && !ctx.svc.rbac.hasPermission(principal, 'incident.manage')) throw forbidden('incident.review required');
      if (!MANUAL_STEPS.includes(step)) throw badRequest(`only ${MANUAL_STEPS.join(', ')} can be signed off by hand; other steps are derived from the case record`);
      await loadIncident(ctx, incidentId, principal.inst);
      try { await ctx.db.query('INSERT INTO b5_case_checklist (incident_id,step,done_by,done_at,note) VALUES ($1,$2,$3,$4,$5)', [incidentId, step, principal.userRef, iso(ctx.clock.now()), note ? clean(note, 200) : null]); }
      catch (e) { if (ctx.db.isUniqueViolation(e)) throw conflict('step already signed off', 'already_done'); throw e; }
      return { incidentId, step, by: principal.userRef };
    },
  }),
);
