import { defineService } from '../../kernel/define.js';

export default defineService(
  {
    code: 'PRO-INTG-005', key: 'assessmentOffice', name: 'Assessment Office Integration', status: 'blackbox',
    limitations: 'Results hand-off: the portal fetches final answers with GET /v1/sessions/:id/submission and verifies the hash. Tested with the reference portal only; the real exam engine was not available.',
  },
  (ctx) => ({
    notifyNewCase: ({ incidentId, caseNo, sessionId }) => ctx.svc.webhooks.enqueue({
      payload: { type: 'incident.opened', incidentId, caseNo, sessionId }, idempotencyKey: `incident.opened:${incidentId}`,
    }),
    escalate: ({ incidentId, caseNo, sessionId, authority, reason }) => ctx.svc.webhooks.enqueue({
      payload: { type: 'incident.escalated', incidentId, caseNo, sessionId, authority, reason }, idempotencyKey: `incident.escalated:${incidentId}:${authority}`,
    }),
  }),
);
