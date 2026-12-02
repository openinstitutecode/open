import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

const DEFAULTS = { api: 512, 'evidence-upload': 48, 'job-worker': 8, 'report-export': 4, 'event-dispatch': 4 };

export default defineService(
  { code: 'PRO-B5-SVC-010', key: 'b5ResourceLimits', name: 'Service Resource Limits', status: 'built' },
  (ctx) => {
    const limits = { ...DEFAULTS, ...(ctx.config.b5.concurrency || {}) }; const cur = {}; const peak = {}; const rejected = {};
    return {
      setLimit(name, n) { limits[name] = n; },
      /** Takes one slot of a named concurrency pool; throws 503 `overloaded` when none is free. Returns release(). */
      acquire(name) {
        const max = limits[name] ?? 64; cur[name] = cur[name] || 0;
        if (cur[name] >= max) { rejected[name] = (rejected[name] || 0) + 1; throw new AppError(503, 'overloaded', `Too much concurrent ${name} work; retry shortly`, { retryAfterSec: 2 }); }
        cur[name]++; peak[name] = Math.max(peak[name] || 0, cur[name]); let done = false;
        return () => { if (!done) { done = true; cur[name]--; } };
      },
      memoryCheck() { const rssMb = Math.round(process.memoryUsage().rss / 1048576); return { ok: rssMb <= ctx.config.b5.memoryLimitMb, rssMb, limitMb: ctx.config.b5.memoryLimitMb }; },
      snapshot() { return { pools: Object.fromEntries(Object.keys({ ...limits }).map((n) => [n, { max: limits[n], current: cur[n] || 0, peak: peak[n] || 0, rejected: rejected[n] || 0 }])), memory: this.memoryCheck(), heapMb: Math.round(process.memoryUsage().heapUsed / 1048576) }; },
    };
  },
);
