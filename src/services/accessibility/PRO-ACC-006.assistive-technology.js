import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';
import { normalise } from '../seb/PRO-SEB-012.prohibited-apps.js';

export default defineService(
  { code: 'PRO-ACC-006', key: 'assistiveTech', name: 'Approved Assistive Technology', status: 'built',
    limitations: 'Assistive-technology use is a candidate declaration reviewed by a person; software cannot verify it.', },
  (ctx) => ({
    allowances(session) { return (pj(session.policy_snapshot).lockdown.assistiveAllowances || []).map(normalise); },
    async declare(session, { software }) {
      if (!Array.isArray(software) || !software.length || software.length > 20 || software.some((x) => typeof x !== 'string' || !x || x.length > 100)) throw badRequest('software must list 1-20 names');
      const ok = new Set(this.allowances(session));
      const names = [...new Set(software.map(normalise))];
      const approved = names.filter((n) => ok.has(n)), unapproved = names.filter((n) => !ok.has(n));
      await attest(ctx, session.id, 'assistive_declaration', session.student_ref, { approved, unapproved });
      if (unapproved.length) await ctx.svc.auditLog.record({ actor: session.student_ref, role: 'candidate', action: 'assistive.unapproved_declared', targetType: 'session', targetId: session.id, details: { unapproved } });
      return { approved, unapproved, needsStaffReview: unapproved.length > 0 };
    },
    async declared(sessionId) { return latest(ctx, sessionId, 'assistive_declaration'); },
  }),
);
