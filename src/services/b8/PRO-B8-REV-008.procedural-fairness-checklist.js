import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, one, put, nowIso, audit, DAY } from './_b8.js';
import { conflict } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export const FINDING_SLA_DAYS = 14;
export default defineService(
  { code: 'PRO-B8-REV-008', key: 'b8RevFairness', name: 'Procedural Fairness Checklist (computed sign-off)', status: 'ui_untested', limitations: 'Computed checks and the sign-off rules are tested through the API; the checklist page was NOT opened in a browser.' },
  (ctx) => ({
    /** Every item is computed from the case record; the only human act is the reviewer's sign-off that these facts have been read. */
    async evaluate(p, incidentId) {
      need(ctx, p, 'review.workspace'); const inc = await incidentFor(ctx, p, incidentId); const now = ctx.clock.now(); const items = []; const add = (code, state, detail) => items.push({ code, state, detail });
      add('notice_given', (await one(ctx, 'SELECT 1 AS x FROM consents WHERE session_id=$1 LIMIT 1', [inc.session_id])) ? 'pass' : 'fail', 'Candidate acknowledged the proctoring notice before the attempt');
      const exp = await one(ctx, "SELECT 1 AS x FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation' LIMIT 1", [incidentId]); const open = inc.explanation_due_at && ms(inc.explanation_due_at) > now;
      add('explanation_opportunity', exp ? 'pass' : !inc.explanation_due_at ? (inc.classification === 'technical' ? 'not_applicable' : 'fail') : open ? 'pending' : 'pass', exp ? 'Explanation received' : inc.explanation_due_at ? (open ? 'Window still open' : 'Window offered and has closed') : 'No window offered');
      const hist = await rows(ctx, "SELECT actor,kind,rationale,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind IN ('finding','decision') ORDER BY created_at", [incidentId]); const finding = hist.filter((h) => h.kind === 'finding').pop(); const decision = (await rows(ctx, 'SELECT decided_by,rationale FROM b5_decisions WHERE incident_id=$1 ORDER BY version DESC LIMIT 1', [incidentId]))[0];
      add('finding_rationale', finding ? (String(finding.rationale || '').trim().length >= 30 ? 'pass' : 'fail') : 'pending', finding ? 'A written rationale of at least 30 characters' : 'No finding yet');
      add('finding_independent_of_opener', finding ? (finding.actor !== inc.opened_by ? 'pass' : 'fail') : 'pending', 'The person who opened the case did not decide it');
      add('decision_independent_of_finding', decision && finding ? (decision.decided_by !== finding.actor ? 'pass' : 'fail') : 'pending', 'Finding and decision were made by different people');
      const makers = [...new Set([finding?.actor, decision?.decided_by].filter(Boolean))]; let coiBad = 0; let coiMissing = 0; for (const m of makers) { const c = await one(ctx, 'SELECT has_conflict FROM b5_coi_declarations WHERE incident_id=$1 AND reviewer=$2', [incidentId, m]); if (!c) coiMissing++; else if (Number(c.has_conflict)) coiBad++; }
      add('conflicts_cleared', makers.length === 0 ? 'pending' : coiBad ? 'fail' : coiMissing ? 'fail' : 'pass', coiBad ? 'A decision maker declared a conflict' : coiMissing ? 'A decision maker has no declaration' : 'Every decision maker declared no conflict');
      if (finding) add('finding_timely', ms(finding.created_at) - ms(inc.created_at) <= FINDING_SLA_DAYS * DAY ? 'pass' : 'fail', `Finding recorded within ${FINDING_SLA_DAYS} days of opening`);
      add('appeal_rights_stated', finding ? (inc.appeal_due_at ? 'pass' : 'fail') : 'pending', 'An appeal deadline was set when the finding was recorded');
      const failed = items.filter((i) => i.state === 'fail'); const pending = items.filter((i) => i.state === 'pending');
      return { incidentId, items, failed: failed.map((i) => i.code), pending: pending.map((i) => i.code), ok: failed.length === 0 && pending.length === 0 };
    },
    async signOff(p, incidentId) {
      const r = await this.evaluate(p, incidentId); if (!r.ok) throw conflict('The fairness checklist is not satisfied', 'fairness_not_satisfied', { failed: r.failed, pending: r.pending });
      const id = await put(ctx, 'b8_fairness_signoffs', { incident_id: incidentId, reviewer: p.userRef, ok: 1, result: r, at: nowIso(ctx) }); await audit(ctx, p, 'review.fairness.signoff', 'incident', incidentId, {}); return { id, signedBy: p.userRef };
    },
    async signOffs(p, incidentId) { need(ctx, p, 'review.workspace'); await incidentFor(ctx, p, incidentId); return rows(ctx, 'SELECT id,reviewer,ok,at FROM b8_fairness_signoffs WHERE incident_id=$1 ORDER BY at DESC', [incidentId]); },
  }),
);
