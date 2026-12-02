import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-029', key: 'b8CanAppeal', name: "Appeal Submission", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async form(p, incidentId) { const inc = await one(ctx, 'SELECT i.id,s.student_ref,i.status,i.appeal_due_at,i.finding FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1 AND i.institution_id=$2', [incidentId, p.inst]); if (!inc || inc.student_ref !== p.studentRef) throw notFound('No such case'); const due = inc.appeal_due_at ? ms(inc.appeal_due_at) : null; const open = due !== null && due > ctx.clock.now() && inc.status === 'closed'; return { incidentId, canAppeal: open, finding: inc.finding, dueAt: inc.appeal_due_at, remainingDays: open ? Math.ceil((due - ctx.clock.now()) / DAY) : 0, reason: open ? null : inc.status === 'appealed' ? 'You have already appealed' : inc.status !== 'closed' ? 'The case has not been decided yet' : 'The time to appeal has passed', schema: ctx.svc.b8UxValidation.schema('appeal'), guidance: ['Say what you think was wrong: the facts, the process, or the outcome.', 'You will be heard by someone who had no part in the first decision.'] }; },
    async submit(p, incidentId, { grounds, submitToken }) { const v = ctx.svc.b8UxValidation.assert('appeal', { grounds }); return ctx.svc.b8UxDuplicateSubmit.once(p.userRef, submitToken, async () => { const f = await this.form(p, incidentId); if (!f.canAppeal) throw conflict(f.reason, 'cannot_appeal'); return ctx.svc.appeals.submit(p, incidentId, v.grounds); }); },
  }),
);
