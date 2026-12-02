import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-027', key: 'b8CanCompletion', name: "Session Completion", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async completion(p, sessionId) { const s = await candSession(ctx, p, sessionId); if (!['submitted', 'closed', 'terminated', 'abandoned'].includes(s.state)) throw conflict('Your session has not finished', 'not_finished'); const sub = await one(ctx, 'SELECT receipt_code FROM proctoring_submissions WHERE session_id=$1', [sessionId]); const ex = await one(ctx, 'SELECT title FROM portal_exams WHERE exam_id=$1', [s.exam_id]); const open = await one(ctx, "SELECT id,explanation_due_at FROM proctoring_incidents WHERE session_id=$1 AND status<>'closed' AND explanation_due_at IS NOT NULL", [sessionId]); const next = [sub ? 'Your answers have been received.' : 'No submission was recorded for this session.', 'Results are released by your institution, not by this system.', 'Your recordings are kept only for the period in the notice you accepted.']; if (open) next.push('A concern has been raised about your attempt. You have a right to explain it; see your explanation page.'); return { sessionId, exam: ex?.title, state: s.state, receiptCode: sub?.receipt_code || null, whatHappensNext: next, explanationPending: !!open }; },
  }),
);
