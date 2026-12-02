import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

const ALWAYS = new Set(['/livez', '/readyz', '/healthz']);

export default defineService(
  { code: 'PRO-B5-SVC-006', key: 'b5Shutdown', name: 'Graceful Service Shutdown', status: 'built' },
  (ctx) => {
    let draining = false; let inflight = 0; let waiters = [];
    return {
      get draining() { return draining; },
      inFlight: () => inflight,
      /** Called for every request. While draining, new work is refused with 503 + Retry-After (probes are still answered). Returns a `done()` callback. */
      admit(req) {
        const p = new URL(req.url, 'http://x').pathname;
        if (draining && !ALWAYS.has(p)) throw new AppError(503, 'draining', 'Service is shutting down; retry on another instance', { retryAfterSec: 5 });
        inflight++; let finished = false;
        return () => { if (finished) return; finished = true; inflight--; if (inflight === 0) { waiters.forEach((w) => w()); waiters = []; } };
      },
      /** Stops admitting, waits (bounded) for in-flight requests, then runs the registered cleanup hooks (SVC-014). */
      async begin({ timeoutMs = ctx.config.b5.drainTimeoutMs } = {}) {
        draining = true;
        if (inflight > 0) await Promise.race([new Promise((r) => waiters.push(r)), new Promise((r) => setTimeout(r, timeoutMs).unref?.())]);
        const remaining = inflight;
        const cleanup = await ctx.svc.b5ShutdownCleanup.runAll();
        return { drained: remaining === 0, remaining, cleanup };
      },
      reset() { draining = false; },
    };
  },
);
