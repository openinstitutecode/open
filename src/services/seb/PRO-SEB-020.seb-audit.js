import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SEB-020', key: 'sebAudit', name: 'SEB Audit Events', status: 'built' },
  (ctx) => ({
    async recordVerified(session, result) {
      const payload = { version: result.detected?.version, os: result.detected?.os, matchedKinds: result.matchedKinds };
      await ctx.record(session.id, { type: 'seb_verified', source: 'server', payload });
      await ctx.svc.auditLog.record({ actor: 'system', role: 'service', action: 'seb.verified', targetType: 'session', targetId: session.id, details: payload });
    },
    async recordFailure(session, result) {
      const payload = { reason: result.reason, detail: result.detail || null, version: result.detected?.version ?? null, os: result.detected?.os ?? null };
      await ctx.record(session.id, { type: 'seb_verification_failed', source: 'server', payload });
      await ctx.svc.auditLog.record({ actor: 'system', role: 'service', action: 'seb.verification_failed', targetType: 'session', targetId: session.id, details: payload });
    },
    /** SEB quit / exit signal (from the quit URL callback), including whether the exam was already submitted. */
    async recordExit(session, { via, submitted }) {
      await ctx.svc.auditLog.record({ actor: 'system', role: 'service', action: 'seb.exit', targetType: 'session', targetId: session.id, details: { via, submitted } });
    },
  }),
);
