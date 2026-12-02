import { defineService } from '../../kernel/define.js';
import { twoInstances, recordPerf, drive } from './_scenario.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-014', key: 'b6SharedState', name: 'Shared-State Consistency Testing', status: 'built' },
  (ctx) => ({
    /** Two instances race on shared state: idempotent job creation, job claiming (each job must run once), idempotency keys and schedule slots. A violation is a correctness bug, not a performance one. */
    async run(principal, { jobs = 40 } = {}) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const T = await twoInstances(); const checks = []; const SYS = { userRef: 'system', roles: ['admin'], inst: 'measur', mfa: true }; try {
        for (const c of [T.a, T.b]) { (c.b5Handlers ||= new Map()).set('b6.noop', { type: 'b6.noop', timeoutMs: 5000, maxAttempts: 2, concurrency: 8, expectedMs: 100, irreversible: false, fn: async () => ({ ran: true }) }); }
        const same = await Promise.all([T.a.svc.b5JobQueue.enqueue(SYS, { type: 'b6.noop', payload: {}, idempotencyKey: 'dup-1' }), T.b.svc.b5JobQueue.enqueue(SYS, { type: 'b6.noop', payload: {}, idempotencyKey: 'dup-1' })]); const dupRows = Number((await T.db.query("SELECT COUNT(*) AS n FROM b6_perf_runs WHERE 1=0")).rows[0].n) + Number((await T.db.query("SELECT COUNT(*) AS n FROM b5_jobs WHERE idempotency_key='dup-1'")).rows[0].n); checks.push({ name: 'same idempotency key from two instances creates one job', ok: dupRows === 1 && same[0].id === same[1].id });
        await drive(jobs, 8, (i) => (i % 2 ? T.a : T.b).svc.b5JobQueue.enqueue(SYS, { type: 'b6.noop', payload: { i }, idempotencyKey: `j-${i}` })); const run = async (c, w) => { let n = 0; for (let k = 0; k < jobs; k++) { const r = await c.svc.b5JobQueue.runOnce({ worker: w, limit: 4 }).catch(() => null); if (!r || !r.claimed) break; n += r.claimed; } return n; };
        await Promise.all([run(T.a, 'wA'), run(T.b, 'wB')]); const done = (await T.db.query("SELECT COUNT(*) AS n FROM b5_job_attempts WHERE outcome='succeeded'")).rows[0].n; const attempts = (await T.db.query('SELECT job_id, COUNT(*) AS n FROM b5_job_attempts GROUP BY job_id HAVING COUNT(*) > 1')).rows;
        checks.push({ name: 'no job ran twice when both instances claimed concurrently', ok: attempts.length === 0, doubleRun: attempts.length, succeeded: Number(done) });
        const slot = await Promise.all([T.a.svc.b5JobSchedules.tick(), T.b.svc.b5JobSchedules.tick()]); await T.a.svc.b5JobSchedules.ensureDefaults(); const t1 = await Promise.all([T.a.svc.b5JobSchedules.tick(), T.b.svc.b5JobSchedules.tick()]); const enq = t1.flat().filter((x) => x.jobId); const uniq = new Set(enq.map((x) => x.schedule)); checks.push({ name: 'a schedule due on both instances is enqueued once per slot', ok: enq.length === uniq.size, enqueued: enq.length });
        const results = { checks }; const id = await recordPerf(ctx, { kind: 'shared_state_consistency', params: { jobs }, results, ok: checks.every((c) => c.ok), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await T.close(); }
    },
  }),
);
