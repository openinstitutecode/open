import { defineService } from '../../kernel/define.js';
import { iso, uuid } from '../../kernel/util.js';
import { percentile, registerHandler } from './_util.js';

const CAP = 2000; // samples kept per route (ring)

export default defineService(
  { code: 'PRO-B6-OBS-005', key: 'b6ApiLatency', name: 'API Latency Percentiles', status: 'built' },
  (ctx) => {
    const routes = new Map(); // route -> { ring:[], i, count, errors, sum }
    const summarise = (r) => { const s = [...r.ring].sort((a, b) => a - b); return { count: r.count, errors: r.errors, errorRatePct: r.count ? Math.round((r.errors / r.count) * 1000) / 10 : 0, meanMs: r.count ? Math.round(r.sum / r.count) : null, p50: percentile(s, 50), p95: percentile(s, 95), p99: percentile(s, 99), maxMs: s.length ? s[s.length - 1] : null, window: s.length }; };
    const rollup = async () => { let n = 0; const at = iso(ctx.clock.now()); for (const [route, r] of routes) { if (!r.count) continue; const s = summarise(r); await ctx.db.query('INSERT INTO b6_latency_rollups (id,route,bucket_at,count,errors,p50,p95,p99) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [uuid(), route, at, s.count, s.errors, s.p50, s.p95, s.p99]); r.count = 0; r.errors = 0; r.sum = 0; n++; } await ctx.db.query('DELETE FROM b6_latency_rollups WHERE bucket_at < $1', [iso(ctx.clock.now() - 14 * 86400000)]); return { rolledUp: n }; };
    registerHandler(ctx, { type: 'latency.rollup', priority: 2, timeoutMs: 20000, expectedMs: 2000, maxAttempts: 2, concurrency: 1, fn: async () => rollup() });
    return {
      /** Called once per request by the server. Memory is bounded: one ring of 2,000 samples per route, and routes are the declared route table plus "unmatched". */
      record(route, ms, status) {
        let r = routes.get(route); if (!r) { if (routes.size > 1000) return; r = { ring: [], i: 0, count: 0, errors: 0, sum: 0 }; routes.set(route, r); }
        if (r.ring.length < CAP) r.ring.push(ms); else { r.ring[r.i] = ms; r.i = (r.i + 1) % CAP; } r.count++; r.sum += ms; if (status >= 500) r.errors++;
      },
      snapshot({ minCount = 1, sortBy = 'p95' } = {}) { return [...routes].filter(([, r]) => r.ring.length >= minCount).map(([route, r]) => ({ route, ...summarise(r) })).sort((a, b) => (b[sortBy] ?? 0) - (a[sortBy] ?? 0)); },
      rollup,
      async history(route, limit = 100) { return (await ctx.db.query('SELECT bucket_at, count, errors, p50, p95, p99 FROM b6_latency_rollups WHERE route=$1 ORDER BY bucket_at DESC LIMIT $2', [route, limit])).rows; },
    };
  },
);
