import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-026', key: 'b8CanReceipt', name: "Submission Receipt", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** A receipt the candidate can keep: a code, the time, and how many answers. The digest is shown so the candidate can later show what was submitted; it cannot be used to read the answers. */
    async receipt(p, sessionId) { const s = await candSession(ctx, p, sessionId); const sub = await one(ctx, 'SELECT * FROM proctoring_submissions WHERE session_id=$1', [sessionId]); if (!sub) throw notFound('Nothing has been submitted for this session'); const ex = await one(ctx, 'SELECT title FROM portal_exams WHERE exam_id=$1', [s.exam_id]); return { receiptCode: sub.receipt_code, exam: ex?.title, submittedAt: sub.submitted_at, answerCount: Number(sub.answer_count), digest: String(sub.answers_hash || '').slice(0, 16), reason: sub.reason, statement: 'Keep this receipt. If you ever need to show that you submitted, quote the receipt code to the examinations office.' }; },
  }),
);
