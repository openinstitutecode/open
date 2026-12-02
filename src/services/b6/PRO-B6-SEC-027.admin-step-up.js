import { defineService } from '../../kernel/define.js';
import { AppError, badRequest } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';

export const DEFAULT_MAX_AGE_SEC = 600;

export default defineService(
  { code: 'PRO-B6-SEC-027', key: 'b6StepUp', name: 'Administrative Step-Up Authentication', status: 'built' },
  (ctx) => ({
    /** A route marked `stepUp` needs MFA that was performed recently (the token's auth_time, or an explicit step-up recorded here), not merely a token that once carried MFA. */
    async require(route, principal) {
      const action = typeof route.stepUp === 'string' ? route.stepUp : `${route.method} ${route.path}`; const maxAge = (route.stepUpMaxAgeSec || DEFAULT_MAX_AGE_SEC) * 1000; const now = ctx.clock.now();
      if (principal.mfaAt && now - principal.mfaAt * 1000 <= maxAge && principal.mfa) return { via: 'token' };
      const r = (await ctx.db.query('SELECT expires_at FROM b6_stepups WHERE user_ref=$1 AND action IN ($2,$3) AND expires_at > $4 ORDER BY expires_at DESC LIMIT 1', [principal.userRef, action, '*', iso(now)])).rows[0];
      if (r) return { via: 'stepup' }; throw new AppError(401, 'step_up_required', 'Confirm your identity again to perform this action', { action, maxAgeSec: maxAge / 1000 });
    },
    /** Called after the portal (or the MFA service) has re-verified the user; `proof` is the second factor checked by PRO-SEC-002. */
    async grant(principal, { action = '*', code }) {
      if (!principal.mfa) throw new AppError(403, 'mfa_required', 'MFA enrolment required'); if (!/^\d{6}$/.test(String(code || ''))) throw badRequest('a 6 digit code is required');
      try { await ctx.svc.mfa.verifyUser(principal.userRef, principal.inst, String(code)); } catch (e) { throw new AppError(401, 'step_up_failed', 'The code was not accepted'); }
      const id = uuid(); const now = ctx.clock.now(); await ctx.db.query('INSERT INTO b6_stepups (id,user_ref,action,verified_at,expires_at) VALUES ($1,$2,$3,$4,$5)', [id, principal.userRef, String(action).slice(0, 120), iso(now), iso(now + DEFAULT_MAX_AGE_SEC * 1000)]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'auth.step_up', targetType: 'user', targetId: principal.userRef, details: { action } }); return { action, validForSec: DEFAULT_MAX_AGE_SEC };
    },
  }),
);
