import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import {
  badRequest,
  conflict,
  candSession,
  put,
  one,
  rows,
  nowIso,
  FINISHED,
  text,
  oneOfList,
} from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-105',
    key: 'g2CanArrangements',
    name: 'Arrangements Confirmation Card',
    status: 'ui_untested',
    limitations:
      'Tested through the API. When a candidate says something is wrong, a support request is opened with the examinations office; whether the office can fix it before the exam depends on people, not software.',
  },
  (ctx) => ({
    /** What is arranged, the personal end time if the exam started now, and whether the candidate already answered. */
    async card(p, sessionId) {
      const s = await candSession(ctx, p, sessionId);
      const base = await ctx.svc.b8CanAccommodation.confirm(p, sessionId);
      const exam = await one(
        ctx,
        'SELECT title, duration_minutes, closes_at FROM portal_exams WHERE exam_id=$1',
        [s.exam_id],
      );
      const baseMin = exam ? Number(exam.duration_minutes) : null;
      const extra = Number(s.extra_minutes || 0);
      const total = baseMin === null ? null : baseMin + extra;
      const now = ctx.clock.now();
      const latest = exam?.closes_at ? ms(exam.closes_at) : null;
      const answered = await one(
        ctx,
        'SELECT outcome, note, at FROM g2_arrangement_confirms WHERE session_id=$1',
        [sessionId],
      );
      return {
        sessionId,
        exam: exam?.title || null,
        arrangements: base.arrangements,
        none: base.none,
        message: base.message,
        time: {
          standardMinutes: baseMin,
          extraMinutes: extra,
          totalMinutes: total,
          ifStartedNowEndsAt: total === null ? null : new Date(now + total * 60000).toISOString(),
          standardEndsAt: baseMin === null ? null : new Date(now + baseMin * 60000).toISOString(),
          examWindowClosesAt: exam?.closes_at || null,
          fitsInWindow: total === null || latest === null ? null : now + total * 60000 <= latest,
        },
        answered: answered
          ? { outcome: answered.outcome, note: answered.note, at: answered.at }
          : null,
      };
    },

    /** "Yes, this is right" or "something is wrong". The second opens a support request so a person looks at it. */
    async answer(p, sessionId, { outcome, note } = {}) {
      const s = await candSession(ctx, p, sessionId);
      if (FINISHED.includes(s.state)) throw conflict('Your session has ended.', 'session_finished');
      oneOfList(outcome, ['correct', 'incorrect'], 'outcome');
      const detail =
        outcome === 'incorrect'
          ? text(note, 'note', { min: 5, max: 600 })
          : text(note, 'note', { required: false, max: 600 });
      const prior = await one(ctx, 'SELECT id FROM g2_arrangement_confirms WHERE session_id=$1', [
        sessionId,
      ]);
      if (prior)
        await ctx.db.query(
          'UPDATE g2_arrangement_confirms SET outcome=$1, note=$2, at=$3 WHERE id=$4',
          [outcome, detail || null, nowIso(ctx), prior.id],
        );
      else
        await put(ctx, 'g2_arrangement_confirms', {
          session_id: sessionId,
          outcome,
          note: detail || null,
          at: nowIso(ctx),
        });
      let requestId = null;
      if (outcome === 'incorrect') {
        const r = await ctx.svc.b8CanSupport.ask(p, sessionId, {
          kind: 'other',
          detail: `Arrangements look wrong: ${detail}`,
        });
        requestId = r?.id || null;
      }
      await ctx
        .record(sessionId, { type: 'arrangements_confirmed', payload: { outcome } })
        .catch(() => {});
      return {
        outcome,
        requestId,
        message:
          outcome === 'correct'
            ? 'Thank you. These arrangements are noted as correct.'
            : 'Thank you. The examinations office has been told and will reply here.',
      };
    },

    async counts(p) {
      if (!p) throw badRequest('principal required');
      const r = await rows(
        ctx,
        'SELECT outcome, COUNT(*) AS n FROM g2_arrangement_confirms GROUP BY outcome',
        [],
      );
      return Object.fromEntries(r.map((x) => [x.outcome, Number(x.n)]));
    },
  }),
);
