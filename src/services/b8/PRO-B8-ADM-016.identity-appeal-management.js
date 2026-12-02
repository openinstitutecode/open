import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-016', key: 'b8AdmIdentityAppeals', name: "Identity Appeal Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async list(p) { need(ctx, p, 'identity.override', 'appeal.manage'); const now = ctx.clock.now(); return (await rows(ctx, "SELECT c.id,c.session_id,c.method,c.reviewer,c.notes,c.updated_at,s.exam_id,s.student_ref FROM identity_checks c JOIN proctoring_sessions s ON s.id=c.session_id WHERE s.institution_id=$1 AND c.status='appealed' ORDER BY c.updated_at", [p.inst])).map((c) => ({ id: c.id, sessionId: c.session_id, examId: c.exam_id, studentRef: c.student_ref, originalReviewer: c.reviewer, waitingDays: Math.floor((now - ms(c.updated_at)) / DAY), overdue: now - ms(c.updated_at) > 5 * DAY })); },
    /** The person who failed the check cannot be the one to hear the appeal. */
    async decide(p, checkId, decision) {
      need(ctx, p, 'identity.override'); const c = await one(ctx, 'SELECT c.*, s.institution_id FROM identity_checks c JOIN proctoring_sessions s ON s.id=c.session_id WHERE c.id=$1', [checkId]); if (!c || c.institution_id !== p.inst) throw notFound('No such identity check'); if (c.status !== 'appealed') throw conflict(`Check is ${c.status}, not appealed`, 'not_appealed'); if (c.reviewer && c.reviewer === p.userRef) throw forbidden('You made the original decision and cannot decide its appeal', 'not_independent'); return ctx.svc.identityAppeal.decide(p, checkId, decision);
    },
  }),
);
