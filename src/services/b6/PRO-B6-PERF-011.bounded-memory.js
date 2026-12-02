import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions, recordPerf } from './_scenario.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-011', key: 'b6BoundedMemory', name: 'Bounded Memory Verification', status: 'built' },
  (ctx) => ({
    /** Pushes far more distinct keys, routes and events than any structure should hold and checks each in-memory structure stays under its cap, then that the heap does not keep growing across equal rounds (a leak shows as growth every round). Needs --expose-gc for stable heap readings; without it only the structural caps are judged. */
    async run(principal, { rounds = 4, perRound = 4000 } = {}) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const iso = await isolatedContext(); const gc = typeof global.gc === 'function'; try {
        const S = iso.ctx.svc; const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const heap = []; const checks = [];
        for (let r = 0; r < rounds; r++) {
          for (let i = 0; i < perRound; i++) { S.b6ApiLatency.record(`GET /unique/${r}/${i}`, 5, 200); S.b6LoadShedding.admit({ method: 'GET' }, '/v1/live/x')(); S.rateLimit?.consume?.('default', `u-${r}-${i}`); S.b5Idempotency && 0; }
          for (let i = 0; i < 200; i++) await iso.ctx.record(sid, { type: 'focus_lost', payload: { i }, clientKey: `r${r}-${i}` }); if (gc) global.gc(); heap.push(Math.round(process.memoryUsage().heapUsed / 1048576));
        }
        const routes = S.b6ApiLatency.snapshot().length; checks.push({ name: 'latency routes capped (<=1001)', ok: routes <= 1001, observed: routes });
        const buckets = S.rateLimit?.size?.() ?? null; if (buckets !== null) checks.push({ name: 'rate-limit buckets capped', ok: buckets <= 25000, observed: buckets }); checks.push({ name: 'load-shed in-flight returns to zero', ok: S.b6LoadShedding.state().inflight === 0, observed: S.b6LoadShedding.state().inflight });
        if (gc) { const growth = heap[heap.length - 1] - heap[1]; checks.push({ name: `heap stable across rounds (growth ${growth} MB over ${rounds - 2} rounds)`, ok: growth < 40, observed: heap }); }
        const results = { heapMbPerRound: heap, gcExposed: gc, checks }; const id = await recordPerf(ctx, { kind: 'bounded_memory', params: { rounds, perRound }, results, ok: checks.every((c) => c.ok), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
