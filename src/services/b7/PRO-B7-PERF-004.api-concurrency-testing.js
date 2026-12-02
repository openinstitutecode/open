import http from 'node:http';
import { defineService } from '../../kernel/define.js';
import { need, isolatedContext, round, stats } from './_util.js';

export default defineService(
  { code: 'PRO-B7-PERF-004', key: 'b7ApiConcurrency', name: 'API Concurrency Testing', status: 'built' },
  (ctx) => ({
    /** Starts the real HTTP handler on an isolated context and fires `total` requests with `concurrency` in flight at an unauthenticated route. Responses refused by the per-address rate limit (429) are counted separately; they show the limiter working, not a failure. Reports throughput, latency percentiles, status mix and any connection error. Not a capacity claim: it measures this machine now. */
    async run(principal, { total = 400, concurrency = 25, path = '/healthz' } = {}) {
      need(ctx, principal, 'perf.run'); const iso = await isolatedContext(); const { createHandler } = await import('../../api/server.js'); const server = http.createServer(createHandler(iso.ctx)); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`; const lat = [], codes = {}; let errors = 0, next = 0; const t0 = performance.now();
      try { await Promise.all(Array.from({ length: Math.min(concurrency, total) }, async () => { while (next < total) { next++; const s = performance.now(); try { const res = await fetch(base + path); await res.arrayBuffer(); lat.push(performance.now() - s); codes[res.status] = (codes[res.status] || 0) + 1; } catch { errors++; } } })); } finally { server.close(); await iso.close(); }
      const sec = (performance.now() - t0) / 1000; const s = stats(lat); return { total, concurrency, seconds: round(sec, 2), requestsPerSec: round(total / sec, 0), latencyMs: { p50: round(s.p50), p95: round(s.p95), max: round(s.max) }, statuses: codes, rateLimited: codes[429] || 0, connectionErrors: errors, ok: errors === 0 && !Object.keys(codes).some((c) => Number(c) >= 500 && Number(c) !== 429) };
    },
  }),
);
