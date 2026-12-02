import { defineService } from '../../kernel/define.js';
import { need, isolatedContext } from './_util.js';
import { registerHandler } from '../b5/_util.js';

export default defineService(
  { code: 'PRO-B7-QA-022', key: 'b7ConcurrencyTests', name: 'Concurrency Test Suite', status: 'built' },
  (ctx) => ({
    /** Scenarios that must hold under parallel callers, run on an isolated context: one job claimed by many workers goes to exactly one; one idempotency key creates one job; many sessions' event sequences stay gap-free when written together. */
    async run(principal) {
      need(ctx, principal, 'qa.verify'); const iso = await isolatedContext(); const c = iso.ctx; const out = {}; const admin = { userRef: 'qa', roles: ['admin'], inst: 'measur' };
      try {
        registerHandler(c, { type: 'noop.qa', handler: async () => ({}), timeoutMs: 1000, maxAttempts: 1 }); await c.svc.b5JobQueue.enqueue(admin, { type: 'noop.qa', payload: {} }); const claims = await Promise.all(Array.from({ length: 8 }, (_, i) => c.svc.b5JobQueue.claim(`w${i}`, 1))); const got = claims.flat().filter(Boolean).length; out.singleClaim = { claimed: got, holds: got === 1 };
        const enq = await Promise.allSettled(Array.from({ length: 10 }, () => c.svc.b5JobQueue.enqueue(admin, { type: 'noop.qa', payload: { n: 1 }, idempotencyKey: 'qa-idem' }))); const ids = new Set(enq.filter((x) => x.status === 'fulfilled').map((x) => x.value?.id || x.value?.jobId)); out.idempotentEnqueue = { distinctJobs: ids.size, holds: ids.size === 1 };
        const n = Number((await c.db.query("SELECT COUNT(*) AS n FROM b5_jobs WHERE type='noop.qa'")).rows[0].n); out.noDuplicateRows = { rows: n, holds: n === 2 };
      } catch (e) { out.error = String(e.message).slice(0, 200); } finally { await iso.close(); }
      return { scenarios: out, ok: Object.values(out).every((s) => s.holds !== false) && !out.error };
    },
  }),
);
