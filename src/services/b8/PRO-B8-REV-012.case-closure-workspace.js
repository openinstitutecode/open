import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, one, put, nowIso, audit } from './_b8.js';
import { conflict } from '../../kernel/errors.js';
import { ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-REV-012', key: 'b8RevClosure', name: 'Case Closure Workspace', status: 'ui_untested', limitations: 'Readiness rules and closing are tested through the API; the closure page was NOT opened in a browser. Portal notification of the outcome is the existing outcome-release service (not called from here).' },
  (ctx) => ({
    /** A case closes only when the record supports it. */
    async readiness(p, incidentId) {
      need(ctx, p, 'review.workspace'); const inc = await incidentFor(ctx, p, incidentId); const blockers = []; const now = ctx.clock.now();
      if (inc.status === 'closed') blockers.push({ code: 'already_closed', detail: 'The case is already closed' }); if (!['finding_recorded'].includes(inc.status) && inc.status !== 'closed') blockers.push({ code: 'status', detail: `Status is ${inc.status}; closure needs finding_recorded` });
      const dec = await one(ctx, 'SELECT version FROM b5_decisions WHERE incident_id=$1 ORDER BY version DESC LIMIT 1', [incidentId]); if (!dec) blockers.push({ code: 'no_decision', detail: 'No decision with a consequence is recorded' });
      const fair = await ctx.svc.b8RevFairness.evaluate(p, incidentId); if (!fair.ok) blockers.push({ code: 'fairness_checklist', detail: `Failed: ${fair.failed.join(', ') || 'none'}; pending: ${fair.pending.join(', ') || 'none'}` });
      const miss = await ctx.svc.b5ClosureValidation.missing(p, incidentId); if (miss.length) blockers.push({ code: 'mandatory_steps', detail: `Missing: ${miss.join(', ')}` });
      if (!inc.appeal_due_at) blockers.push({ code: 'appeal_deadline_missing', detail: 'No appeal deadline is set, so the candidate has not been told how long they have to appeal' });
      const hold = await one(ctx, "SELECT authority_ref FROM legal_holds WHERE institution_id=$1 AND scope_type='incident' AND scope_ref=$2 AND released_at IS NULL", [p.inst, incidentId]); if (hold) blockers.push({ code: 'legal_hold', detail: `A legal hold (${hold.authority_ref}) is in force` });
      const sign = await one(ctx, 'SELECT 1 AS x FROM b8_fairness_signoffs WHERE incident_id=$1 AND ok=1 LIMIT 1', [incidentId]); if (!sign) blockers.push({ code: 'fairness_signoff', detail: 'No reviewer has signed off the fairness checklist' });
      return { incidentId, ready: blockers.length === 0, blockers };
    },
    async close(p, incidentId, { summary }) {
      need(ctx, p, 'incident.govern', 'incident.manage'); const text = String(summary || '').trim(); if (text.length < 20) throw conflict('Write a closing summary of at least 20 characters', 'summary_required');
      const r = await this.readiness(p, incidentId); if (!r.ready) throw conflict('The case is not ready to close', 'not_ready', { blockers: r.blockers });
      await ctx.db.query("UPDATE proctoring_incidents SET status='closed' WHERE id=$1 AND status='finding_recorded'", [incidentId]); const now = nowIso(ctx);
      await ctx.db.query('INSERT INTO proctoring_incident_reviews (id,incident_id,kind,actor,actor_role,outcome,rationale,data,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uuid(), incidentId, 'status', p.userRef, p.roles[0], 'closed', text, null, now]);
      const id = await put(ctx, 'b8_closures', { incident_id: incidentId, closed_by: p.userRef, summary: { text, checkedAt: now }, at: now }); await audit(ctx, p, 'review.case.close', 'incident', incidentId, {}); return { id, status: 'closed' };
    },
  }),
);
