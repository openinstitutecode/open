import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  oneOfList,
  loadExam,
  ms,
  minutesOf,
  badRequest,
  notFound,
  audit,
  int,
} from './_g3.js';

export const OUTCOMES = [
  'reached',
  'no_answer',
  'on_the_way',
  'will_not_attend',
  'technical_problem',
];
const FINISHED = ['submitted', 'closed', 'terminated', 'abandoned'];

export default defineService(
  {
    code: 'PRO-G3-DSK-209',
    key: 'g3DskLateCandidates',
    name: 'Late Candidate Highlight',
    status: 'ui_untested',
    limitations:
      "Lateness is judged from the exam window and the policy grace given here, not from the candidate's own travel or connection. The service records a call outcome but does not place the call.",
  },
  (ctx) => ({
    /**
     * Enrolled candidates who have no session after the grace period, or who have waited too long to be let in.
     * `graceMinutes` (0 to 60, default 10) and `waitMinutes` (1 to 60, default 15) can be changed per call.
     */
    async list(p, examId, { graceMinutes = 10, waitMinutes = 15 } = {}) {
      need(ctx, p, 'live.board.view');
      const exam = await loadExam(ctx, p, examId);
      const grace = int(graceMinutes, 'graceMinutes', { min: 0, max: 60 });
      const waitLimit = int(waitMinutes, 'waitMinutes', { min: 1, max: 60 });
      const now = ctx.clock.now();
      const opens = ms(exam.opens_at);
      const closes = ms(exam.closes_at);
      const duration = Number(exam.duration_minutes) * 60000;
      const roster = await rows(
        ctx,
        "SELECT student_ref, extra_minutes FROM portal_roster WHERE exam_id=$1 AND enrolment_status='enrolled' ORDER BY student_ref",
        [examId],
      );
      const sessions = await rows(
        ctx,
        'SELECT id, student_ref, state, updated_at, attempt_no FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 ORDER BY attempt_no',
        [examId, p.inst],
      );
      const latest = new Map(sessions.map((s) => [s.student_ref, s]));
      const contacts = await rows(
        ctx,
        'SELECT student_ref, outcome, note, actor, at FROM g3_late_contacts WHERE exam_id=$1 ORDER BY at DESC',
        [examId],
      );
      const lastContact = new Map();
      for (const c of contacts)
        if (!lastContact.has(c.student_ref)) lastContact.set(c.student_ref, c);

      const items = [];
      const started = now >= opens + grace * 60000;
      for (const r of roster) {
        const s = latest.get(r.student_ref);
        let kind = null;
        let lateMs = 0;
        if (!s && started) {
          kind = 'not_arrived';
          lateMs = now - opens;
        } else if (s?.state === 'waiting') {
          const waited = now - ms(s.updated_at);
          if (waited > waitLimit * 60000) {
            kind = 'stuck_waiting';
            lateMs = waited;
          }
        }
        if (!kind) continue;
        const contact = lastContact.get(r.student_ref) || null;
        const needed = duration + Number(r.extra_minutes || 0) * 60000;
        const stillFits = now + needed <= closes;
        items.push({
          studentRef: r.student_ref,
          sessionId: s?.id || null,
          kind,
          lateMinutes: minutesOf(lateMs),
          canStillFinishInWindow: stillFits,
          latestSensibleStartMinutes: Math.max(0, minutesOf(closes - needed - now)),
          lastContact: contact && {
            outcome: contact.outcome,
            note: contact.note,
            by: contact.actor,
            at: contact.at,
          },
          advice: stillFits
            ? 'They can still sit the whole exam inside the window.'
            : 'The window will close before they could finish. Ask the exam officer about an arrangement.',
        });
      }
      items.sort((a, b) => b.lateMinutes - a.lateMinutes);
      return {
        examId,
        graceMinutes: grace,
        waitMinutes: waitLimit,
        windowOpen: now >= opens && now < closes,
        count: items.length,
        notArrived: items.filter((i) => i.kind === 'not_arrived').length,
        stuckWaiting: items.filter((i) => i.kind === 'stuck_waiting').length,
        items,
      };
    },

    /** Records that someone tried to reach a late candidate, so the next person does not call twice. */
    async recordContact(p, examId, studentRef, { outcome, note } = {}) {
      need(ctx, p, 'live.board.view');
      await loadExam(ctx, p, examId);
      const on = await one(
        ctx,
        'SELECT student_ref FROM portal_roster WHERE exam_id=$1 AND student_ref=$2',
        [examId, studentRef],
      );
      if (!on) throw notFound('That candidate is not on this exam roster');
      const code = oneOfList(outcome, OUTCOMES, 'outcome');
      const body = text(note, 'note', { required: false, max: 300 });
      const s = (
        await rows(
          ctx,
          'SELECT state FROM proctoring_sessions WHERE exam_id=$1 AND student_ref=$2',
          [examId, studentRef],
        )
      ).pop();
      if (s && FINISHED.includes(s.state))
        throw badRequest('That candidate has already finished', null, 'already_finished');
      const id = await put(ctx, 'g3_late_contacts', {
        exam_id: examId,
        student_ref: studentRef,
        actor: p.userRef,
        outcome: code,
        note: body || null,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'desk.late_contact', 'exam', examId, { studentRef, outcome: code });
      return { id, outcome: code };
    },
  }),
);
