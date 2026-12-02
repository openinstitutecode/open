import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-025', key: 'b8CanSubmitProgress', name: "Submission Progress", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async progress(p, sessionId) { const s = await candSession(ctx, p, sessionId); const sub = await one(ctx, 'SELECT submitted_at,answer_count FROM proctoring_submissions WHERE session_id=$1', [sessionId]); const ev = await rows(ctx, "SELECT state FROM proctoring_evidence WHERE session_id=$1 AND state IN ('uploading','sealed')", [sessionId]); const uploading = ev.filter((e) => e.state === 'uploading').length; const stage = sub ? (uploading ? 'finishing_uploads' : 'complete') : s.state === 'active' ? 'not_submitted' : 'closing'; const msg = { not_submitted: 'You have not submitted yet.', closing: 'Closing your session…', finishing_uploads: `Your answers are submitted. ${uploading} recording(s) are still being saved; keep this page open.`, complete: 'Everything is saved.' }[stage]; return { sessionId, stage, answersSubmitted: !!sub, answerCount: sub ? Number(sub.answer_count) : null, uploadsRemaining: uploading, safeToClose: stage === 'complete', message: msg }; },
  }),
);
