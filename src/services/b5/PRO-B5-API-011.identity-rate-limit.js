import { defineService } from '../../kernel/define.js';
import { tooMany } from '../../kernel/errors.js';
import { Buckets } from './_util.js';

/** Limits keyed by authenticated identity (portal user) or session+device, so one candidate cannot exhaust a shared campus address and one address cannot hide many identities. */
export const IDENTITY_RULES = {
  'POST /v1/live/submit': { capacity: 12, perSec: 0.1 }, 'POST /v1/sessions/:id/message': { capacity: 120, perSec: 2 },
  'POST /v1/sessions/:id/identity/photo': { capacity: 20, perSec: 0.1 }, 'POST /v1/incidents': { capacity: 60, perSec: 0.5 },
  'POST /v1/incidents/:iid/appeal': { capacity: 10, perSec: 0.02 }, 'POST /v1/incidents/:iid/explanation': { capacity: 20, perSec: 0.05 },
  'POST /v1/exams/:examId/enter': { capacity: 40, perSec: 0.5 },
};

export default defineService(
  { code: 'PRO-B5-API-011', key: 'b5IdentityRateLimit', name: 'Identity-Aware Rate Limiting', status: 'built' },
  (ctx) => {
    const buckets = new Buckets(ctx.clock);
    return {
      rules: () => ({ ...IDENTITY_RULES, ...(ctx.config.b5.identityLimits || {}) }),
      consume(route, x) {
        const key = `${route.method} ${route.path}`; const rule = this.rules()[key]; if (!rule) return null;
        const who = x.principal?.userRef ? `u:${x.principal.userRef}` : x.claims?.sid ? `s:${x.claims.sid}:${x.claims.did}` : null; if (!who) return null;
        const r = buckets.take(`${key}|${who}`, rule);
        if (!r.ok) throw tooMany('Too many requests from this account or session', r.retryAfterSec);
        return r;
      },
    };
  },
);
