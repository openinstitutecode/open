import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SEB-005', key: 'sebVerification', name: 'Server-Side Verification', status: 'built' },
  (ctx) => ({
    /**
     * Fail-closed lockdown gate. For a lockdown exam the request passes only if ALL hold:
     *   1. client claims SEB (UA) — advisory only
     *   2. version/OS satisfy the frozen policy (PRO-SEB-006)
     *   3. the Browser Exam Key / Config Key header hashes match an ACTIVE registered key (PRO-SEB-004/016)
     * A client-side flag is never consulted. Any internal error is a failure, never a pass.
     */
    async verify({ session, headers, absoluteUrl }) {
      const settings = pj(session.policy_snapshot);
      if (settings.lockdown.mode !== 'seb') return { required: false, ok: true, reason: 'lockdown_not_required' };
      let result;
      try {
        const detected = ctx.svc.sebDetection.detect(headers);
        const ver = ctx.svc.sebVersionPolicy.check(detected, settings);
        if (!ver.ok) result = { ...ver, detected };
        else {
          const keys = await ctx.svc.configIntegrity.keysFor(session.exam_id);
          const v = ctx.svc.keyVerification.verify({ absoluteUrl, headers, keys });
          const cls = ctx.svc.configIntegrity.classify(v, keys, settings.lockdown.keyMode || 'any');
          result = { ...cls, detected };
        }
      } catch (e) {
        result = { ok: false, reason: 'verification_error', detail: e.message };
      }
      result.required = true;
      if (result.ok) await ctx.svc.sebAudit.recordVerified(session, result);
      else await ctx.svc.sebFailure.handle(session, result);
      return result;
    },
  }),
);
