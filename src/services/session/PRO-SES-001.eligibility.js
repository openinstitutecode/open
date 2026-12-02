import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

const TERMINAL = ['submitted', 'closed', 'abandoned', 'terminated'];

export default defineService(
  { code: 'PRO-SES-001', key: 'eligibility', name: 'Scheduled Exam Eligibility', status: 'built' },
  (ctx) => ({
    /**
     * Single decision point before a session exists: roster + enrolment, exam status, time window (server clock),
     * attempt limits and an existing resumable attempt. Returns {ok, reason, attemptNo, resumeSessionId, exam, roster}.
     */
    async check(principal, examId, settingsForWindow = null) {
      const exam = (await ctx.db.query('SELECT * FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [examId, principal.inst])).rows[0];
      if (!exam) throw notFound('exam not found');
      if (['draft', 'cancelled', 'closed'].includes(exam.status)) return { ok: false, reason: `exam_${exam.status}` };
      const rv = await ctx.svc.rosterValidation.validate(principal, examId);
      if (!rv.ok) return { ok: false, reason: rv.reason };

      const attempts = (await ctx.db.query('SELECT id, state, attempt_no FROM proctoring_sessions WHERE exam_id=$1 AND student_ref=$2 ORDER BY attempt_no', [examId, principal.studentRef])).rows;
      const live = attempts.find((a) => !TERMINAL.includes(a.state));
      if (live) return { ok: true, resumeSessionId: live.id, attemptNo: Number(live.attempt_no), exam, roster: rv.roster };
      if (attempts.length >= Number(exam.attempt_limit)) return { ok: false, reason: 'attempt_limit_reached' };

      const now = ctx.clock.now();
      if (now > ms(exam.closes_at)) return { ok: false, reason: 'exam_window_closed' };
      if (now < ms(exam.opens_at) - 15 * 60000) return { ok: false, reason: 'not_open_yet', opensAt: ms(exam.opens_at) };
      return { ok: true, attemptNo: attempts.length + 1, exam, roster: rv.roster };
    },
  }),
);
