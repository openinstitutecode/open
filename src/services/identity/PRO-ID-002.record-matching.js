import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-ID-002', key: 'recordMatching', name: 'Candidate Record Matching', status: 'built' },
  (ctx) => ({
    /** Binds the authenticated account to the scheduled roster entry. The candidate's studentRef comes from the verified token only. */
    async match(principal, examId) {
      if (!principal.roles.includes('candidate') || !principal.studentRef) throw forbidden('A candidate account is required');
      const row = await ctx.svc.studentRegistry.lookup(examId, principal.studentRef);
      return { matched: !!row, roster: row ? { enrolmentStatus: row.enrolment_status, extraMinutes: Number(row.extra_minutes) } : null };
    },
  }),
);
