import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, notFound } from '../../kernel/errors.js';

export default defineService(
  {
    code: 'PRO-INTG-003', key: 'studentRegistry', name: 'Student Registry Integration', status: 'blackbox',
    limitations: 'Roster sync (opaque student references only) works by push and by pull; tested against the bundled reference portal only, not the real MEASUR portal.',
  },
  (ctx) => ({
    /** Replaces the roster for an exam atomically. */
    async syncRoster(principal, examId, entries) {
      if (!ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw forbidden('portal.sync required');
      if (!Array.isArray(entries)) throw badRequest('entries[] required');
      const exam = (await ctx.db.query('SELECT exam_id FROM portal_exams WHERE exam_id=$1', [examId])).rows[0];
      if (!exam) throw notFound('exam not found; sync the exam first');
      for (const e of entries) {
        if (!e.studentRef) throw badRequest('every entry needs studentRef');
        if (e.enrolmentStatus && !['enrolled', 'suspended', 'withdrawn'].includes(e.enrolmentStatus)) throw badRequest('bad enrolmentStatus');
        if (e.extraMinutes !== undefined && (!Number.isInteger(e.extraMinutes) || e.extraMinutes < 0)) throw badRequest('extraMinutes must be a non-negative integer');
      }
      await ctx.db.tx(async () => {
        await ctx.db.query('DELETE FROM portal_roster WHERE exam_id=$1', [examId]);
        for (const e of entries) {
          await ctx.db.query('INSERT INTO portal_roster (exam_id, student_ref, enrolment_status, extra_minutes) VALUES ($1,$2,$3,$4)', [examId, e.studentRef, e.enrolmentStatus || 'enrolled', e.extraMinutes || 0]);
        }
      });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'portal.roster.sync', targetType: 'exam', targetId: examId, details: { count: entries.length } });
      return { examId, count: entries.length };
    },
    async lookup(examId, studentRef) {
      return (await ctx.db.query('SELECT * FROM portal_roster WHERE exam_id=$1 AND student_ref=$2', [examId, studentRef])).rows[0] || null;
    },
  }),
);
