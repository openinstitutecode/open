import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-ID-006', key: 'rosterValidation', name: 'Roster Validation', status: 'built' },
  (ctx) => ({
    /** Rejects users not on the roster or not currently enrolled, and audits each rejected attempt. */
    async validate(principal, examId) {
      const m = await ctx.svc.recordMatching.match(principal, examId);
      let reason = null;
      if (!m.matched) reason = 'not_on_roster';
      else if (m.roster.enrolmentStatus !== 'enrolled') reason = `enrolment_${m.roster.enrolmentStatus}`;
      if (reason) {
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: 'candidate', action: 'entry.rejected', targetType: 'exam', targetId: examId, details: { reason, studentRef: principal.studentRef } });
        return { ok: false, reason };
      }
      return { ok: true, roster: m.roster };
    },
  }),
);
