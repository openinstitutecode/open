import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-LIVE-017', key: 'escalationRouting', name: 'Escalation Routing', status: 'built' },
  (ctx) => ({
    /**
     * One action for an invigilator who sees something worrying: opens a case from the selected events/alerts, then routes it
     * to the designated assessment authority. The invigilator's observations are recorded as such — the decision stays
     * with the authority (PRO-RUL-011). Technical-only selections are refused by the escalation rules.
     */
    async escalate(principal, sessionId, { summary, eventIds = [], alertIds = [], evidenceIds = [], authority }) {
      if (!authority) throw badRequest('authority required (e.g. "assessment_office")');
      const c = await ctx.svc.caseCreation.create(principal, { sessionId, summary, eventIds, alertIds, evidenceIds });
      const e = await ctx.svc.escalation.escalate(principal, c.id, { authority, reason: summary });
      return { incidentId: c.id, caseNo: c.caseNo, classification: c.classification, status: e.status };
    },
  }),
);
