import { defineService } from '../../kernel/define.js';
import { need, rows, loadExam, ms, int, marks, minutesOf } from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-265',
    key: 'g3SupExamTimeline',
    name: 'Exam Day Timeline',
    status: 'ui_untested',
    limitations:
      'Counts across all sessions of the exam, in time slices. It shows when things happened, not why. Individual names are not listed here.',
  },
  (ctx) => ({
    async build(p, examId, { bucketMinutes = 10 } = {}) {
      need(ctx, p, 'oversight.view');
      const exam = await loadExam(ctx, p, examId);
      const size = int(bucketMinutes, 'bucketMinutes', { min: 1, max: 60 });
      const sessions = await rows(
        ctx,
        'SELECT id, started_at, submitted_at, admitted_at FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2',
        [examId, p.inst],
      );
      const ids = sessions.map((s) => s.id);
      const start = ms(exam.opens_at);
      const end = Math.min(
        Math.max(ctx.clock.now(), start + 60000),
        ms(exam.closes_at) + 30 * 60000,
      );
      const n = Math.min(400, Math.max(1, Math.ceil((end - start) / (size * 60000))));
      const mk = () =>
        Array.from({ length: n }, (_, i) => ({
          from: new Date(start + i * size * 60000).toISOString(),
          started: 0,
          submitted: 0,
          alerts: 0,
          escalations: 0,
          interruptions: 0,
          messages: 0,
          drops: 0,
        }));
      const b = mk();
      const slot = (t) =>
        t === null || t === undefined ? -1 : Math.floor((ms(t) - start) / (size * 60000));
      const put = (t, field) => {
        const i = slot(t);
        if (i >= 0 && i < n) b[i][field] += 1;
      };
      for (const s of sessions) {
        put(s.started_at, 'started');
        put(s.submitted_at, 'submitted');
      }
      if (ids.length) {
        for (const a of await rows(
          ctx,
          `SELECT created_at FROM proctoring_alerts WHERE session_id IN (${marks(ids)})`,
          ids,
        ))
          put(a.created_at, 'alerts');
        for (const e of await rows(
          ctx,
          `SELECT created_at FROM b8_escalations WHERE session_id IN (${marks(ids)})`,
          ids,
        ))
          put(e.created_at, 'escalations');
        for (const i of await rows(
          ctx,
          `SELECT started_at FROM session_interruptions WHERE session_id IN (${marks(ids)})`,
          ids,
        ))
          put(i.started_at, 'interruptions');
        for (const w of await rows(
          ctx,
          `SELECT created_at FROM warnings WHERE session_id IN (${marks(ids)})`,
          ids,
        ))
          put(w.created_at, 'messages');
        for (const d of await rows(
          ctx,
          `SELECT occurred_at FROM proctoring_events WHERE type IN ('heartbeat_lost','stream_lost') AND session_id IN (${marks(ids)})`,
          ids,
        ))
          put(d.occurred_at, 'drops');
      }
      const groups = await rows(
        ctx,
        'SELECT id, cause, started_at, ended_at, member_count FROM g3_interruption_groups WHERE exam_id=$1 ORDER BY started_at',
        [examId],
      );
      const peak = (field) => b.reduce((m, x) => (x[field] > (m?.[field] ?? 0) ? x : m), null);
      return {
        examId,
        title: exam.title,
        bucketMinutes: size,
        opensAt: exam.opens_at,
        closesAt: exam.closes_at,
        sessions: sessions.length,
        buckets: b,
        marks: groups.map((g) => ({
          kind: 'group_interruption',
          id: g.id,
          at: g.started_at,
          endedAt: g.ended_at,
          label: `${g.member_count} candidates: ${g.cause.replace(/_/g, ' ')}`,
        })),
        peaks: {
          alerts: peak('alerts')?.alerts ? peak('alerts') : null,
          drops: peak('drops')?.drops ? peak('drops') : null,
          started: peak('started')?.started ? peak('started') : null,
        },
        spanMinutes: minutesOf(end - start),
      };
    },
  }),
);
