import { defineService } from '../../kernel/define.js';

const ALLOW_HEADERS = 'authorization, content-type, x-session-token, x-proctor-counter, x-proctor-time, x-proctor-sig, idempotency-key, x-correlation-id, x-proctor-api-version, traceparent';

export default defineService(
  { code: 'PRO-B5-API-015', key: 'b5Cors', name: 'Secure CORS Configuration', status: 'built' },
  (ctx) => ({
    /** Exact-match allow-list from PROCTOR_CORS_ORIGINS. No wildcard, no credentials mode (tokens travel in headers), `Vary: Origin` always. */
    decide(req) {
      const origin = req.headers.origin; if (!origin) return { origin: null, allowed: false, headers: {}, preflight: false };
      const allowed = ctx.config.corsOrigins.includes(origin);
      const headers = { vary: 'Origin' };
      if (allowed) { headers['access-control-allow-origin'] = origin; headers['access-control-expose-headers'] = 'x-correlation-id, retry-after, deprecation, sunset, link, idempotent-replay'; }
      const preflight = req.method === 'OPTIONS' && !!req.headers['access-control-request-method'];
      if (preflight && allowed) { headers['access-control-allow-methods'] = 'GET, POST, PUT, DELETE'; headers['access-control-allow-headers'] = ALLOW_HEADERS; headers['access-control-max-age'] = '600'; }
      return { origin, allowed, headers, preflight };
    },
  }),
);
