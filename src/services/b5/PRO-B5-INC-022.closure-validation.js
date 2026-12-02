import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B5-INC-022', key: 'b5ClosureValidation', name: 'Case Closure Validation', status: 'built' },
  (ctx) => ({
    /** Required before closure: candidate notified, explanation window offered, evidence reviewed, finding with rationale, and a COI declaration when the institution requires it. */
    async missing(principal, incidentId) {
      const st = await ctx.svc.b5FairnessChecklist.status(principal, incidentId); const need = ['candidate_notified', 'explanation_window_offered', 'evidence_reviewed', 'finding_rationale_recorded', ...(ctx.config.b5.requireCoi ? ['coi_declared'] : [])];
      return st.steps.filter((s) => need.includes(s.step) && !s.done).map((s) => s.step);
    },
    /** Enforced by the decision service when PROCTOR_REQUIRE_CLOSURE_CHECKLIST=1; always available as a pre-check (GET .../closure-check). */
    async assertCanClose(principal, incidentId) {
      if (!ctx.config.b5.requireClosureChecklist) return;
      const m = await this.missing(principal, incidentId); if (m.length) throw conflict('Mandatory review steps are incomplete', 'closure_checklist_incomplete', { missing: m });
    },
  }),
);
