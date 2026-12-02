import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-001', key: 'b8CanDashboard', name: "Candidate Session Dashboard", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** The candidate's own exams in one place, each with a single next step. Nothing about other candidates and nothing about monitoring results. */
    async dashboard(p) {
      if (!p.studentRef) throw forbidden('Candidates only'); const now = ctx.clock.now(); const roster = await rows(ctx, "SELECT r.exam_id,r.extra_minutes,e.title,e.opens_at,e.closes_at,e.duration_minutes,e.attempt_limit FROM portal_roster r JOIN portal_exams e ON e.exam_id=r.exam_id WHERE r.student_ref=$1 AND e.institution_id=$2 AND r.enrolment_status NOT IN ('withdrawn','suspended') ORDER BY e.opens_at", [p.studentRef, p.inst]); const sess = await rows(ctx, 'SELECT id,exam_id,state,attempt_no,deadline_at,submitted_at FROM proctoring_sessions WHERE student_ref=$1 AND institution_id=$2 ORDER BY attempt_no', [p.studentRef, p.inst]);
      const items = roster.map((r) => { const mine = sess.filter((x) => x.exam_id === r.exam_id); const cur = mine[mine.length - 1]; const opens = ms(r.opens_at), closes = ms(r.closes_at); let next; if (cur && ['active', 'paused', 'disconnected', 'locked'].includes(cur.state)) next = { step: 'continue', text: 'Return to your exam' }; else if (cur && ['waiting', 'admitted'].includes(cur.state)) next = { step: 'preflight', text: 'Finish your checks and wait to start' }; else if (cur && ['submitted', 'closed'].includes(cur.state)) next = { step: 'done', text: 'You have submitted' }; else if (now > closes) next = { step: 'missed', text: 'This exam has closed. Contact the examinations office if you could not attend.' }; else if (now < opens) next = { step: 'wait', text: `Opens in ${Math.ceil((opens - now) / 60000)} minutes`, opensInMin: Math.ceil((opens - now) / 60000) }; else next = { step: 'start', text: 'You can start now' }; return { examId: r.exam_id, title: r.title, opensAt: r.opens_at, closesAt: r.closes_at, durationMinutes: Number(r.duration_minutes) + Number(r.extra_minutes || 0), attempts: mine.length, attemptLimit: Number(r.attempt_limit), sessionId: cur?.id || null, state: cur?.state || null, next }; });
      return { items, active: items.filter((i) => ['continue', 'preflight'].includes(i.next.step)).length };
    },
  }),
);
