import { defineService } from '../../kernel/define.js';

export default defineService(
  {
    code: 'PRO-INTG-004', key: 'registrarOutcomes', name: 'Registrar Integration', status: 'blackbox',
    limitations: 'Signed, retried, idempotent outbound events (session started/submitted, submission.accepted, case outcomes) are tested end to end with the reference portal verifying signatures and re-hashing answers. Not run against the real portal.',
  },
  (ctx) => ({
    /** Publishes ONLY the authorised outcome, plus an audit reference. It carries no evidence and no grade change. */
    async publish({ incidentId, sessionId, finding, consequence, appealOutcome = null }) {
      const ref = (await ctx.db.query('SELECT MAX(seq) AS seq FROM proctoring_audit_logs WHERE target_type=$1 AND target_id=$2', ['incident', incidentId])).rows[0];
      return ctx.svc.webhooks.enqueue({
        payload: { type: 'incident.outcome', incidentId, sessionId, finding, recommendedConsequence: consequence, appealOutcome, auditSeq: ref?.seq ? Number(ref.seq) : null, gradeAction: 'none' },
        idempotencyKey: `incident.outcome:${incidentId}:${appealOutcome || 'initial'}`,
      });
    },
  }),
);
