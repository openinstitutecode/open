import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';

export default defineService(
  {
    code: 'PRO-INTG-002', key: 'examSchedule', name: 'Examination Scheduling', status: 'blackbox',
    limitations: 'Exam sync works by push (POST /v1/sync/exams) and by pull (PRO-INTG-016), both through the same validated path; tested against the bundled reference portal only, not the real MEASUR portal.',
  },
  (ctx) => ({
    async upsert(principal, exam) {
      if (!ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw forbidden('portal.sync required');
      const need = ['examId', 'title', 'opensAt', 'closesAt', 'durationMinutes'];
      for (const k of need) if (exam[k] === undefined || exam[k] === null) throw badRequest(`${k} is required`);
      const opens = ms(exam.opensAt), closes = ms(exam.closesAt);
      if (!Number.isFinite(opens) || !Number.isFinite(closes) || closes <= opens) throw badRequest('opensAt/closesAt invalid');
      if (!Number.isInteger(exam.durationMinutes) || exam.durationMinutes <= 0) throw badRequest('durationMinutes must be a positive integer');
      if (!ctx.svc.profiles.names().includes(exam.profile || 'continuous_assessment')) throw badRequest('unknown security profile');
      const cur = (await ctx.db.query('SELECT exam_id FROM portal_exams WHERE exam_id=$1', [exam.examId])).rows[0];
      const vals = [exam.examId, principal.inst, exam.title, exam.departmentRef || null, exam.courseRef || null, exam.profile || 'continuous_assessment',
        iso(opens), iso(closes), exam.durationMinutes, exam.attemptLimit || 1, exam.status || 'scheduled', ctx.nowIso()];
      if (cur) {
        await ctx.db.query('UPDATE portal_exams SET institution_id=$2, title=$3, department_ref=$4, course_ref=$5, profile=$6, opens_at=$7, closes_at=$8, duration_minutes=$9, attempt_limit=$10, status=$11, synced_at=$12 WHERE exam_id=$1', vals);
      } else {
        await ctx.db.query('INSERT INTO portal_exams (exam_id, institution_id, title, department_ref, course_ref, profile, opens_at, closes_at, duration_minutes, attempt_limit, status, synced_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', vals);
      }
      if (Array.isArray(exam.questionRefs)) {
        await ctx.db.query('DELETE FROM portal_exam_questions WHERE exam_id=$1', [exam.examId]);
        let pos = 0;
        for (const q of exam.questionRefs) await ctx.db.query('INSERT INTO portal_exam_questions (exam_id, question_ref, position) VALUES ($1,$2,$3)', [exam.examId, String(q), pos++]);
      }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: cur ? 'portal.exam.update' : 'portal.exam.create', targetType: 'exam', targetId: exam.examId, details: { opensAt: iso(opens), closesAt: iso(closes), durationMinutes: exam.durationMinutes } });
      return { examId: exam.examId, created: !cur };
    },
  }),
);
