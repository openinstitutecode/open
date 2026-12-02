import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

const SECRETISH = /^(stack|sql|secret|password|authorization|cookie|privatekey|apikey|token|signingkey)$/i;
const scrub = (v, depth = 0) => {
  if (depth > 3 || v === null || typeof v !== 'object') return typeof v === 'string' ? v.slice(0, 300) : v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => scrub(x, depth + 1));
  return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRETISH.test(k)).map(([k, x]) => [k, scrub(x, depth + 1)]));
};

export default defineService(
  { code: 'PRO-B5-API-004', key: 'b5ErrorEnvelope', name: 'Standard Error Envelopes', status: 'built' },
  () => ({
    /** { status, body } for any thrown value. 5xx never leaks messages or details; 4xx details are scrubbed of secret-looking keys. Always carries the correlation id. */
    build(err, rc = {}) {
      const app = err instanceof AppError ? err : null;
      const status = app ? app.status : err?.code === 'timeout' ? 504 : 500;
      const code = app ? app.code : status === 504 ? 'gateway_timeout' : 'internal_error';
      const message = status >= 500 && status !== 503 && status !== 504 ? 'Internal server error' : app ? app.message : 'The request could not be completed';
      const details = app?.details && status < 500 ? scrub(app.details) : app?.details?.retryAfterSec ? { retryAfterSec: app.details.retryAfterSec } : undefined;
      return { status, body: { error: { code, message, status, ...(details ? { details } : {}), ...(rc.correlationId ? { correlationId: rc.correlationId } : {}) } } };
    },
  }),
);
