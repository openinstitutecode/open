import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { handlerFor } from './_util.js';

export const PRIORITY = { critical: 1, high: 3, normal: 5, low: 8, deferred: 10 };

export default defineService(
  { code: 'PRO-B5-JOB-010', key: 'b5JobPriority', name: 'Job Priority Management', status: 'built' },
  (ctx) => ({
    PRIORITY,
    /** Lower number runs first. Session-critical types can never be pushed below 'high' by a caller; deferrable types default to 'low'. */
    resolve(type, requested) {
      const h = handlerFor(ctx, type); const def = h?.priority ?? PRIORITY.normal;
      let p = requested === undefined || requested === null ? def : typeof requested === 'string' ? PRIORITY[requested] : requested;
      if (!Number.isInteger(p) || p < 1 || p > 10) throw badRequest('priority must be critical|high|normal|low|deferred or an integer 1-10');
      if (h?.sessionCritical && p > PRIORITY.high) p = PRIORITY.high;
      return p;
    },
  }),
);
