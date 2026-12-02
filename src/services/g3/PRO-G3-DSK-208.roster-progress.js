import { defineService } from '../../kernel/define.js';
import { need, rows, loadExam, ms, minutesOf, pct, round } from './_g3.js';

export const STAGES = [
  { key: 'not_arrived', label: 'Not here yet', states: [] },
  { key: 'waiting', label: 'In the waiting room', states: ['waiting'] },
  { key: 'admitted', label: 'Let in, not started', states: ['admitted'] },
  {
    key: 'in_exam',
    label: 'Sitting the exam',
    states: ['active', 'paused', 'locked', 'disconnected'],
  },
  {
    key: 'finished',
    label: 'Finished',
    states: ['submitted', 'closed', 'terminated', 'abandoned'],
  },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-208',
    key: 'g3DskRosterProgress',
    name: 'Roster Check-In Progress',
    status: 'ui_untested',
    limitations:
      'Counts every enrolled candidate of the exam, not only the ones assigned to this person, so the bar is the same for everyone at the desk. Names are listed only for sessions this person may see.',
  },
  (ctx) => ({
    async progress(p, examId) {
      need(ctx, p, 'live.board.view');
      const exam = await loadExam(ctx, p, examId);
      const roster = await rows(
        ctx,
        "SELECT student_ref FROM portal_roster WHERE exam_id=$1 AND enrolment_status='enrolled'",
        [examId],
      );
      const sessions = await rows(
        ctx,
        `SELECT s.id, s.student_ref, s.state, s.attempt_no FROM proctoring_sessions s
         WHERE s.exam_id=$1 AND s.institution_id=$2 ORDER BY s.attempt_no`,
        [examId, p.inst],
      );
      // The latest attempt decides where a candidate is.
      const latest = new Map();
      for (const s of sessions) latest.set(s.student_ref, s);
      const visible = new Set(
        (await ctx.svc.b8InvSessions.list(p, { limit: 200 })).items.map((i) => i.sessionId),
      );

      const counts = Object.fromEntries(STAGES.map((s) => [s.key, 0]));
      const names = Object.fromEntries(STAGES.map((s) => [s.key, []]));
      for (const r of roster) {
        const s = latest.get(r.student_ref);
        const stage = s
          ? STAGES.find((x) => x.states.includes(s.state))?.key || 'in_exam'
          : 'not_arrived';
        counts[stage] += 1;
        if (!s || visible.has(s.id))
          names[stage].push({ studentRef: r.student_ref, sessionId: s?.id || null });
      }
      const enrolled = roster.length;
      const arrived = enrolled - counts.not_arrived;
      const now = ctx.clock.now();
      const opensIn = ms(exam.opens_at) - now;
      return {
        examId,
        title: exam.title,
        enrolled,
        arrived,
        percentArrived: pct(arrived, enrolled),
        percentStarted: pct(counts.in_exam + counts.finished, enrolled),
        stages: STAGES.map((s) => ({
          key: s.key,
          label: s.label,
          count: counts[s.key],
          names: names[s.key],
        })),
        clock: {
          opensAt: exam.opens_at,
          closesAt: exam.closes_at,
          opensInMinutes: opensIn > 0 ? minutesOf(opensIn) : 0,
          open: opensIn <= 0 && ms(exam.closes_at) > now,
          minutesSinceOpen: opensIn <= 0 ? minutesOf(-opensIn) : 0,
        },
        pace: enrolled ? round(arrived / Math.max(1, enrolled), 2) : 0,
      };
    },
  }),
);
