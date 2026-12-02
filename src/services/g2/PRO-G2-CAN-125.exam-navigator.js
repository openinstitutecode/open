import { defineService } from '../../kernel/define.js';
import {
  conflict,
  notFound,
  candSession,
  put,
  insert,
  rows,
  one,
  nowIso,
  ms,
  FINISHED,
  text,
  flag,
} from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-125',
    key: 'g2CanNavigator',
    name: 'Question Navigator, Flags and Time Breakdown',
    status: 'ui_untested',
    limitations:
      'Question content is not held by this system (it lives in the exam platform); the navigator works from question references and the saved answers. Tested through the API; the navigator page was not opened with a real keyboard or screen reader.',
  },
  (ctx) => {
    async function questions(s) {
      return rows(
        ctx,
        'SELECT question_ref, position FROM portal_exam_questions WHERE exam_id=$1 ORDER BY position',
        [s.exam_id],
      );
    }
    return {
      /** One entry per question: answered or not, flagged or not, visits, last saved time. */
      async navigator(p, sessionId) {
        const s = await candSession(ctx, p, sessionId);
        const qs = await questions(s);
        const answers = await rows(
          ctx,
          'SELECT question_ref, MAX(revision) AS rev, MAX(saved_at) AS saved FROM proctoring_candidate_responses WHERE session_id=$1 GROUP BY question_ref',
          [sessionId],
        );
        const flags = await rows(
          ctx,
          'SELECT question_ref, flagged FROM g2_question_flags WHERE session_id=$1',
          [sessionId],
        );
        const visits = await rows(
          ctx,
          'SELECT question_ref, visits, last_at FROM g2_question_visits WHERE session_id=$1',
          [sessionId],
        );
        const a = new Map(answers.map((x) => [x.question_ref, x]));
        const f = new Map(flags.map((x) => [x.question_ref, !!Number(x.flagged)]));
        const v = new Map(visits.map((x) => [x.question_ref, x]));
        const items = qs.map((q, index) => ({
          ref: q.question_ref,
          number: index + 1,
          answered: a.has(q.question_ref),
          revision: a.has(q.question_ref) ? Number(a.get(q.question_ref).rev) : 0,
          savedAt: a.get(q.question_ref)?.saved || null,
          flagged: f.get(q.question_ref) || false,
          visits: v.has(q.question_ref) ? Number(v.get(q.question_ref).visits) : 0,
        }));
        return {
          sessionId,
          items,
          totals: {
            total: items.length,
            answered: items.filter((x) => x.answered).length,
            unanswered: items.filter((x) => !x.answered).length,
            flagged: items.filter((x) => x.flagged).length,
          },
          firstUnanswered: items.find((x) => !x.answered)?.ref || null,
        };
      },

      async setFlag(p, sessionId, questionRef, { flagged = true } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state))
          throw conflict('Your session has ended.', 'session_finished');
        const ref = text(questionRef, 'questionRef', { max: 120 });
        if (!(await questions(s)).some((q) => q.question_ref === ref))
          throw notFound('That question is not part of this exam');
        const prior = await one(
          ctx,
          'SELECT question_ref FROM g2_question_flags WHERE session_id=$1 AND question_ref=$2',
          [sessionId, ref],
        );
        if (prior)
          await ctx.db.query(
            'UPDATE g2_question_flags SET flagged=$1, updated_at=$2 WHERE session_id=$3 AND question_ref=$4',
            [flag(flagged), nowIso(ctx), sessionId, ref],
          );
        else
          await insert(ctx, 'g2_question_flags', {
            session_id: sessionId,
            question_ref: ref,
            flagged: flag(flagged),
            updated_at: nowIso(ctx),
          });
        return { ref, flagged: !!flagged };
      },

      /** Counts a visit so the page can list questions the candidate has not looked at yet. */
      async visit(p, sessionId, questionRef) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state)) return { ref: questionRef, visits: 0 };
        const ref = text(questionRef, 'questionRef', { max: 120 });
        const now = nowIso(ctx);
        const prior = await one(
          ctx,
          'SELECT visits FROM g2_question_visits WHERE session_id=$1 AND question_ref=$2',
          [sessionId, ref],
        );
        if (prior)
          await ctx.db.query(
            'UPDATE g2_question_visits SET visits=visits+1, last_at=$1 WHERE session_id=$2 AND question_ref=$3',
            [now, sessionId, ref],
          );
        else
          await insert(ctx, 'g2_question_visits', {
            session_id: sessionId,
            question_ref: ref,
            visits: 1,
            first_at: now,
            last_at: now,
          });
        return { ref, visits: Number(prior?.visits || 0) + 1 };
      },

      /** Where the exam time comes from: base, extra time, paused time, and the personal end time. */
      async time(p, sessionId) {
        const s = await candSession(ctx, p, sessionId);
        const exam = await one(ctx, 'SELECT duration_minutes FROM portal_exams WHERE exam_id=$1', [
          s.exam_id,
        ]);
        const now = ctx.clock.now();
        const base = exam ? Number(exam.duration_minutes) : null;
        const extra = Number(s.extra_minutes || 0);
        const pausedNow = s.paused_at ? now - ms(s.paused_at) : 0;
        const remaining = s.deadline_at ? Math.max(0, ctx.svc.serverTiming.remaining(s)) : null;
        return {
          sessionId,
          serverNowMs: now,
          state: s.state,
          started: !!s.started_at,
          startedAt: s.started_at,
          baseMinutes: base,
          extraMinutes: extra,
          totalMinutes: base === null ? null : base + extra,
          pausedMs: Number(s.paused_total_ms || 0) + pausedNow,
          clockRunning: !s.paused_at && ['active', 'disconnected'].includes(s.state),
          endsAt: s.deadline_at,
          remainingMs: remaining,
          explanation: extra
            ? `Your time is ${base} minutes plus ${extra} minutes of extra time arranged for you.`
            : null,
        };
      },
    };
  },
);
