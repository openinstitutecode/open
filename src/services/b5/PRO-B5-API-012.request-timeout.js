import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B5-API-012', key: 'b5RequestTimeout', name: 'Request Timeout Enforcement', status: 'built' },
  (ctx) => ({
    timeoutFor(route) { return route.timeoutMs ?? (route.binary ? ctx.config.b5.evidenceTimeoutMs : ctx.config.b5.requestTimeoutMs); },
    /** Resolves with the handler result or rejects with 504 when the budget is spent. `onTimeout` lets the caller flag the request so late side effects are not reported as success. */
    async run(route, work, { onTimeout } = {}) {
      const ms = this.timeoutFor(route); let t;
      const timer = new Promise((_, rej) => { t = setTimeout(() => { onTimeout?.(); rej(new AppError(504, 'request_timeout', 'The request took too long and was abandoned')); }, ms); t.unref?.(); });
      try { return await Promise.race([work, timer]); } finally { clearTimeout(t); }
    },
  }),
);
