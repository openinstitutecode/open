import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-016', key: 'b8CanWaiting', name: "Session Waiting Room Status", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async status(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const ex = await one(ctx, 'SELECT title,opens_at,closes_at FROM portal_exams WHERE exam_id=$1', [s.exam_id]); const now = ctx.clock.now(); const opens = ex ? ms(ex.opens_at) : null; const ahead = s.state === 'waiting' ? await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_sessions WHERE exam_id=$1 AND state='waiting' AND updated_at<$2", [s.exam_id, s.updated_at]) : 0;
      const message = s.state === 'waiting' ? (opens && opens > now ? `The exam opens at ${new Date(opens).toISOString().slice(11, 16)} UTC (in ${Math.ceil((opens - now) / 60000)} minutes). Stay on this page.` : 'We are checking that everything is ready. This usually takes a few moments.') : s.state === 'admitted' ? 'You are admitted. Start when you are ready.' : `Your session is ${s.state}.`; return { sessionId, state: s.state, label: ctx.svc.b8UxStatusLabels.label('session', s.state), exam: ex?.title, opensInMin: opens && opens > now ? Math.ceil((opens - now) / 60000) : 0, candidatesAhead: ahead, message, canStart: s.state === 'admitted' && (!opens || opens <= now) };
    },
  }),
);
