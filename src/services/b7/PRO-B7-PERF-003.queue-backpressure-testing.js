import { defineService } from '../../kernel/define.js';
import { need, isolatedContext } from './_util.js';
import { registerHandler } from '../b5/_util.js';

export default defineService(
  { code: 'PRO-B7-PERF-003', key: 'b7BackpressureTests', name: 'Queue Backpressure Testing', status: 'built' },
  (ctx) => ({
    /** On an isolated context: floods the job queue far past its capacity for a job type and checks backpressure behaves: admission is refused once the limit is hit (rather than the queue growing without bound), refused callers get a clear error, queued work is intact, and room returns when jobs finish. */
    async run(principal, { type = 'noop.bp', flood = 200, queueLimit = 50 } = {}) {
      need(ctx, principal, 'perf.run'); const iso = await isolatedContext(); const c = iso.ctx; const admin = { userRef: 'perf', roles: ['admin'], inst: 'measur' }; const out = { admitted: 0, refused: 0, errors: {} };
      try {
        registerHandler(c, { type, handler: async () => ({}), timeoutMs: 1000, maxAttempts: 1 }); c.config.b5.queueMaxQueued = queueLimit; const limit = queueLimit; for (let i = 0; i < flood; i++) { try { await c.svc.b5JobQueue.enqueue(admin, { type, payload: { i }, idempotencyKey: `bp-${i}` }); out.admitted++; } catch (e) { out.refused++; const k = e.code || 'error'; out.errors[k] = (out.errors[k] || 0) + 1; } }
        const q = Number((await c.db.query("SELECT COUNT(*) AS n FROM b5_jobs WHERE type=$1 AND status='queued'", [type])).rows[0].n); out.queued = q; out.boundedQueue = q === out.admitted && out.admitted <= limit; out.refusalsAreClear = out.refused === 0 || Object.keys(out.errors).every((k) => k !== 'error');
        if (out.refused) { await c.db.query("UPDATE b5_jobs SET status='succeeded' WHERE type=$1 AND status='queued'", [type]); try { await c.svc.b5JobQueue.enqueue(admin, { type, payload: { after: true }, idempotencyKey: 'bp-after' }); out.recovers = true; } catch { out.recovers = false; } } else out.recovers = null;
      } finally { await iso.close(); }
      return { flood, ...out, backpressureEngaged: out.refused > 0, ok: out.boundedQueue && out.recovers !== false };
    },
  }),
);
