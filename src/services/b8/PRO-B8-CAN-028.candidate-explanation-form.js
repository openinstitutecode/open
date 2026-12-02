import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-028', key: 'b8CanExplanation', name: "Candidate Explanation Form", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async form(p, incidentId) { const inc = await one(ctx, 'SELECT i.id,s.student_ref,i.explanation_due_at,i.status FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1 AND i.institution_id=$2', [incidentId, p.inst]); if (!inc || inc.student_ref !== p.studentRef) throw notFound('No such case'); const due = inc.explanation_due_at ? ms(inc.explanation_due_at) : null; const open = due !== null && due > ctx.clock.now(); const q = await one(ctx, "SELECT rationale FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation_request' ORDER BY created_at DESC LIMIT 1", [incidentId]).catch(() => null); const draft = await ctx.svc.b8UxFormState.load(p.userRef, `explanation:${incidentId}`); return { incidentId, open, dueAt: inc.explanation_due_at, remainingMs: open ? due - ctx.clock.now() : 0, question: q?.rationale || 'Please tell us what happened in your own words.', schema: ctx.svc.b8UxValidation.schema('explanation'), draft: draft.exists ? { text: draft.data.text, version: draft.version } : null, rights: 'You do not have to explain, but anything you tell us will be read by the reviewer before a decision is made.' }; },
    async saveDraft(p, incidentId, text, expectedVersion = null) { await this.form(p, incidentId); return ctx.svc.b8UxFormState.save(p.userRef, `explanation:${incidentId}`, { text: String(text || '') }, expectedVersion); },
    async submit(p, incidentId, { text, submitToken }) { const v = ctx.svc.b8UxValidation.assert('explanation', { text }); return ctx.svc.b8UxDuplicateSubmit.once(p.userRef, submitToken, async () => { const f = await this.form(p, incidentId); if (!f.open) throw conflict('The time to explain has passed; contact the examinations office', 'window_closed'); const r = await ctx.svc.candidateExplanation.submit(p, incidentId, { text: v.text }); await ctx.svc.b8UxFormState.discard(p.userRef, `explanation:${incidentId}`); return r; }); },
  }),
);
