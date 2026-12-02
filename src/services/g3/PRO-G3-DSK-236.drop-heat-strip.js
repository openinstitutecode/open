import { defineService } from '../../kernel/define.js';
import { need, examSessions, rows, marks, loadExam, ms, int, minutesOf } from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-236',
    key: 'g3DskDropHeat',
    name: 'Connection Drop Heat Strip',
    status: 'ui_untested',
    limitations:
      'Counts recorded drops (lost connection or feed) per time slice across the sessions this person may see. A cluster of drops at one time points to a shared cause, not to the candidates.',
  },
  (ctx) => ({
    async strip(p, examId, { bucketMinutes = 5 } = {}) {
      need(ctx, p, 'live.board.view');
      const exam = await loadExam(ctx, p, examId);
      const size = int(bucketMinutes, 'bucketMinutes', { min: 1, max: 60 });
      const sessions = await examSessions(ctx, p, examId);
      const start = ms(exam.opens_at);
      const end = Math.min(ctx.clock.now(), ms(exam.closes_at));
      const empty = {
        examId,
        bucketMinutes: size,
        buckets: [],
        total: 0,
        worst: null,
        sessionsWatched: sessions.length,
      };
      if (!sessions.length || end <= start) return empty;
      const ids = sessions.map((s) => s.id);
      const drops = await rows(
        ctx,
        `SELECT session_id, type, occurred_at FROM proctoring_events WHERE type IN ('heartbeat_lost','stream_lost') AND session_id IN (${marks(ids)}) AND occurred_at>=$${ids.length + 1} AND occurred_at<=$${ids.length + 2}`,
        [...ids, new Date(start).toISOString(), new Date(end).toISOString()],
      );
      const n = Math.min(300, Math.ceil((end - start) / (size * 60000)));
      const buckets = Array.from({ length: n }, (_, i) => ({
        from: new Date(start + i * size * 60000).toISOString(),
        drops: 0,
        candidates: new Set(),
      }));
      for (const d of drops) {
        const b =
          buckets[Math.min(n - 1, Math.floor((ms(d.occurred_at) - start) / (size * 60000)))];
        b.drops += 1;
        b.candidates.add(d.session_id);
      }
      const out = buckets.map((b) => ({
        from: b.from,
        drops: b.drops,
        candidates: b.candidates.size,
        share: sessions.length ? Math.round((100 * b.candidates.size) / sessions.length) : 0,
      }));
      const worst = out.reduce((m, b) => (!m || b.candidates > m.candidates ? b : m), null);
      return {
        ...empty,
        buckets: out,
        total: drops.length,
        worst:
          worst && worst.candidates
            ? { ...worst, sharedCause: worst.share >= 25 && worst.candidates >= 3 }
            : null,
        spanMinutes: minutesOf(end - start),
      };
    },
  }),
);
