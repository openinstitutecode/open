import { defineService } from '../../kernel/define.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INT-013', key: 'riskChecks', name: 'Risk-Based Integrity Checks', status: 'built' },
  (ctx) => ({
    /** Extra heartbeat-time checks for high-security exams (profile high_stakes, or policy integrity.strict): fingerprint re-check and client clock drift. */
    active(session) { const s = pj(session.policy_snapshot); return session.profile === 'high_stakes' || s.integrity.strict === true; },

    async run(session, { traits, clientTime }) {
      if (!this.active(session)) return { ran: false };
      const problems = [];
      if (traits) {
        const dev = await ctx.svc.deviceBinding.primary(session.id);
        if (dev && dev.fingerprint_hash !== ctx.svc.deviceBinding.fingerprint(traits)) problems.push('fingerprint_changed');
      }
      if (Number.isFinite(clientTime)) {
        const drift = Math.abs(ctx.clock.now() - clientTime);
        if (drift > 60000) problems.push('clock_drift');
      }
      for (const type of problems) await ctx.svc.integrityFailure.handle(session, { type, detail: { source: 'risk_based_check' } });
      return { ran: true, problems };
    },
  }),
);
