import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-EVD-002', key: 'evidenceMetadata', name: 'Evidence Metadata', status: 'built' },
  (ctx) => ({
    /** Canonical metadata written with every evidence item: type, session, validated capture time, source, policy version, retention. */
    build(session, { kind, source, mime, eventId = null, clientCapturedAt = null }) {
      const t = ctx.svc.timestamping.validate(session, clientCapturedAt);
      const r = ctx.svc.retentionPolicy.until(session, kind, t.capturedAt);
      return {
        kind, source, mime, eventId, sessionId: session.id,
        capturedAt: t.capturedAt, timeSource: t.source, timeFlagged: t.flagged,
        policyHash: session.policy_hash, retentionClass: r.retentionClass, retentionUntil: r.retentionUntil,
      };
    },
  }),
);
