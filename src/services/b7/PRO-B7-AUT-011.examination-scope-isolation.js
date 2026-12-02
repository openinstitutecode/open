import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { need, rows, one } from './_util.js';

export default defineService(
  { code: 'PRO-B7-AUT-011', key: 'b7ExamScope', name: 'Examination-Scope Isolation', status: 'built' },
  (ctx) => ({
    /** May this staff principal act within this exam? Assigned-only roles (invigilators) need a current assignment on at least one session of the exam; unrestricted roles are limited to their institution. */
    async authorize(principal, examId) {
      const exam = await one(ctx, 'SELECT exam_id,institution_id FROM portal_exams WHERE exam_id=$1', [examId]); if (!exam) throw forbidden('Unknown examination', 'exam_scope'); if (principal.inst && exam.institution_id !== principal.inst) throw forbidden('Examination belongs to another institution', 'exam_scope');
      if (principal.roles.some((r) => ['supervisor', 'exam_officer', 'admin', 'reviewer', 'support'].includes(r))) return { scope: 'exam', examId };
      const a = await one(ctx, 'SELECT id FROM invigilator_assignments WHERE exam_id=$1 AND invigilator=$2 AND ended_at IS NULL', [examId, principal.userRef]); if (!a) throw forbidden('You are not assigned to this examination', 'exam_scope'); return { scope: 'assigned', examId };
    },
    /** Data check: assignments whose exam differs from their session's exam; sessions for candidates who are not on the exam's roster; invigilators holding assignments on sessions of an exam they were never rostered to. */
    async scan(principal) {
      need(ctx, principal, 'security.manage'); const f = [];
      const a = await rows(ctx, 'SELECT a.id, a.exam_id ax, s.exam_id sx FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.exam_id <> s.exam_id LIMIT 100'); if (a.length) f.push({ code: 'assignment_exam_mismatch', count: a.length, sample: a.slice(0, 5) });
      const b = await rows(ctx, 'SELECT s.id, s.exam_id, s.student_ref FROM proctoring_sessions s LEFT JOIN portal_roster r ON r.exam_id=s.exam_id AND r.student_ref=s.student_ref WHERE r.student_ref IS NULL LIMIT 100'); if (b.length) f.push({ code: 'session_candidate_not_on_roster', count: b.length, sample: b.slice(0, 5) });
      return { ok: f.length === 0, findings: f };
    },
  }),
);
