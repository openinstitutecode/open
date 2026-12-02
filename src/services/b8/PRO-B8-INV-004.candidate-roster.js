import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, forbidden } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-INV-004', key: 'b8InvRoster', name: 'Candidate Roster', status: 'ui_untested', limitations: 'Roster joining, absence detection and the assigned-exam rule are tested through the API; the roster page was NOT opened in a browser.' },
  (ctx) => ({
    /** Everyone enrolled for the exam against what they have done. Accommodation shows only as "applies" (no kind), because the invigilator needs to know about extra time, not the reason. */
    async forExam(p, examId) {
      need(ctx, p, 'live.board.view'); if (!can(ctx, p, 'session.view') && !(await one(ctx, 'SELECT 1 AS x FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id WHERE s.exam_id=$1 AND a.invigilator=$2 AND a.ended_at IS NULL', [examId, p.userRef]))) throw forbidden('You are not assigned to this exam');
      const ex = await one(ctx, 'SELECT exam_id,title,opens_at,closes_at FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [examId, p.inst]); if (!ex) throw forbidden('No such exam in your institution');
      const roster = await rows(ctx, 'SELECT student_ref,enrolment_status,extra_minutes FROM portal_roster WHERE exam_id=$1 ORDER BY student_ref', [examId]); const sess = await rows(ctx, 'SELECT id,student_ref,state,attempt_no,last_heartbeat_at FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 ORDER BY attempt_no', [examId, p.inst]);
      const acc = new Set((await rows(ctx, "SELECT student_ref FROM proctoring_accommodations WHERE institution_id=$1 AND status='approved' AND (exam_id=$2 OR exam_id IS NULL)", [p.inst, examId])).map((r) => r.student_ref)); const latest = new Map(); for (const s of sess) latest.set(s.student_ref, s);
      const now = ctx.clock.now(); const closed = ex.closes_at && Date.parse(ex.closes_at) < now; const items = roster.map((r) => { const s = latest.get(r.student_ref); const status = r.enrolment_status !== 'enrolled' && r.enrolment_status !== 'active' ? r.enrolment_status : s ? s.state : closed ? 'absent' : 'not_started'; return { studentRef: r.student_ref, enrolment: r.enrolment_status, status, sessionId: s?.id || null, attempts: sess.filter((x) => x.student_ref === r.student_ref).length, extraMinutes: Number(r.extra_minutes || 0), accommodationApplies: acc.has(r.student_ref) || Number(r.extra_minutes || 0) > 0, assignedToYou: null }; });
      const tally = {}; for (const i of items) tally[i.status] = (tally[i.status] || 0) + 1; const unknown = sess.filter((s) => !roster.some((r) => r.student_ref === s.student_ref)).map((s) => s.student_ref);
      return { examId, title: ex.title, total: items.length, tally, items, notOnRoster: [...new Set(unknown)] };
    },
  }),
);
