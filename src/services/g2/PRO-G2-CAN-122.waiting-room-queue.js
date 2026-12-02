import { defineService } from '../../kernel/define.js';
import { candSession, rows, one, ms, count } from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-122',
    key: 'g2CanWaiting',
    name: 'Waiting Room Queue and Server Clock',
    status: 'ui_untested',
    limitations:
      'Position is computed from the sessions of the same exam that are waiting or admitted, ordered by when they joined. It is an honest rank, not a promise of when staff will let someone in.',
  },
  (ctx) => ({
    /** Rank in the queue, the exam start, and the server clock so the page can correct for a wrong computer clock. */
    async status(p, sessionId, { clientNowMs = null } = {}) {
      const s = await candSession(ctx, p, sessionId);
      const exam = await one(
        ctx,
        'SELECT title, opens_at, closes_at, duration_minutes FROM portal_exams WHERE exam_id=$1',
        [s.exam_id],
      );
      const peers = await rows(
        ctx,
        "SELECT id, created_at, state FROM proctoring_sessions WHERE exam_id=$1 AND state IN ('waiting','admitted') ORDER BY created_at, id",
        [s.exam_id],
      );
      const index = peers.findIndex((x) => x.id === sessionId);
      const admitted = peers.filter((x) => x.state === 'admitted').length;
      const now = ctx.clock.now();
      const skew =
        clientNowMs === null || !Number.isFinite(Number(clientNowMs))
          ? null
          : Number(clientNowMs) - now;
      const opens = exam ? ms(exam.opens_at) : null;
      return {
        sessionId,
        state: s.state,
        serverNowMs: now,
        clockSkewMs: skew,
        clockWarning:
          skew !== null && Math.abs(skew) > 30000
            ? `Your computer clock is ${Math.round(Math.abs(skew) / 1000)} seconds ${skew > 0 ? 'fast' : 'slow'}. The exam uses the server clock, so this only affects the countdown you see.`
            : null,
        queue: {
          position: index < 0 ? null : index + 1,
          total: peers.length,
          ahead: index < 0 ? null : index,
          admittedNow: admitted,
        },
        exam: exam
          ? {
              title: exam.title,
              opensAt: exam.opens_at,
              closesAt: exam.closes_at,
              durationMinutes: Number(exam.duration_minutes),
              opensInMs: opens === null ? null : Math.max(0, opens - now),
            }
          : null,
        reminders: [
          'Keep this page open; you will be moved into the exam automatically.',
          'Do not refresh unless you are told to.',
          'Your clock starts only when the exam starts, not while you wait.',
        ],
      };
    },
    async waitingCount(examId) {
      return count(
        ctx,
        "SELECT COUNT(*) AS n FROM proctoring_sessions WHERE exam_id=$1 AND state='waiting'",
        [examId],
      );
    },
  }),
);
