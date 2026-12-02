import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-INTG-008', key: 'resultsProtection', name: 'Official Results Protection', status: 'built' },
  (ctx) => ({
    /**
     * Structural guarantee: this subsystem holds no write path to grades. The only grade-adjacent data it emits is a
     * recommendation with gradeAction:"none" (see registrarOutcomes). This check inspects the outbox and fails if
     * any queued payload ever carries a grade/mark field, so a future change cannot silently add one.
     */
    async assertNoGradeMutation() {
      const rows = (await ctx.db.query('SELECT id, payload FROM integration_outbox')).rows;
      const bad = rows.filter((r) => /"(grade|mark|score|result)"\s*:/i.test(typeof r.payload === 'string' ? r.payload : JSON.stringify(r.payload)));
      return { ok: bad.length === 0, offending: bad.map((b) => b.id) };
    },
    /** Alerts/risk scores are labelled advisory in every outward payload. */
    advisoryLabel: 'review_priority_only_not_a_finding',
  }),
);
