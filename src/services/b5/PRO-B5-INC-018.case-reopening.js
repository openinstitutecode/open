import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-INC-018', key: 'b5CaseReopen', name: 'Case Reopening', status: 'built' },
  (ctx) => ({
    /** Only a closed case, only with a named authority (appeal outcome, committee minute …) and a reason; the case returns to 'escalated' so a new, independently-reviewed, versioned decision can be made. History is never rewritten. */
    async reopen(principal, incidentId, { authorityRef, reason }) {
      need(ctx, principal, 'incident.reopen'); const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (inc.status !== 'closed') throw conflict(`Only a closed case can be reopened (this one is ${inc.status})`, 'not_closed');
      if (!authorityRef || String(authorityRef).trim().length < 3) throw badRequest('authorityRef (who or what authorises the reopening) is required'); if (!reason || String(reason).trim().length < 20) throw badRequest('a reason of at least 20 characters is required');
      await ctx.db.tx(async () => {
        await ctx.db.query('INSERT INTO b5_case_reopenings (id,incident_id,reopened_by,authority_ref,reason,prior_status,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), inc.id, principal.userRef, clean(authorityRef, 120), clean(reason, 400), inc.status, iso(ctx.clock.now())]);
        await setIncident(ctx, inc.id, { status: 'escalated' });
        await ctx.svc.caseAudit.add(inc.id, { kind: 'status', actor: principal.userRef, role: principal.roles[0], outcome: 'reopened', rationale: clean(reason, 400), data: { authorityRef: clean(authorityRef, 120) } });
      });
      await auditAs(ctx, principal, 'incident.reopen', 'incident', inc.id, { authorityRef: clean(authorityRef, 120) });
      return { id: inc.id, status: 'escalated' };
    },
  }),
);
