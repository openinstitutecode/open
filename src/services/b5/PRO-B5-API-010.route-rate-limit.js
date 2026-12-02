import { defineService } from '../../kernel/define.js';
import { tooMany } from '../../kernel/errors.js';
import { Buckets } from './_util.js';

/** Per-route anonymous/IP limits for brute-forceable or expensive endpoints. Override with PROCTOR_ROUTE_LIMITS='{"POST /v1/mfa/verify":{"capacity":5,"perSec":0.05}}'. */
export const ROUTE_RULES = {
  'POST /v1/mfa/verify': { capacity: 30, perSec: 0.5 }, 'POST /v1/mfa/confirm': { capacity: 20, perSec: 0.2 }, 'POST /v1/mfa/upgrade': { capacity: 20, perSec: 0.2 },
  'POST /v1/sessions/:id/stepup/verify': { capacity: 20, perSec: 0.2 }, 'POST /v1/pair/redeem': { capacity: 30, perSec: 0.5 },
  'GET /v1/exams/:examId/seb-config': { capacity: 30, perSec: 0.5 }, 'POST /v1/webhooks/portal': { capacity: 600, perSec: 20 }, 'POST /v1/auth/backchannel-logout': { capacity: 120, perSec: 5 },
};

export default defineService(
  { code: 'PRO-B5-API-010', key: 'b5RouteRateLimit', name: 'Route-Level Rate Limiting', status: 'built' },
  (ctx) => {
    const buckets = new Buckets(ctx.clock);
    return {
      rules: () => ({ ...ROUTE_RULES, ...ctx.config.b5.routeLimits }),
      /** Keyed by route + client address, independent of who the caller claims to be. */
      consume(route, x) {
        const key = `${route.method} ${route.path}`; const rule = this.rules()[key]; if (!rule) return null;
        const r = buckets.take(`${key}|${x.ip}`, rule);
        if (!r.ok) throw tooMany('Too many requests for this endpoint', r.retryAfterSec);
        return r;
      },
    };
  },
);
