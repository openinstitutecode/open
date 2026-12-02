import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { need, put, rows, round, nowIso, stats } from './_util.js';
import { iso } from '../../kernel/util.js';

/** Micro-benchmarks of the operations every request depends on. They exercise this machine, so a figure means something only against earlier figures from the same machine. */
const BENCHES = {
  sha256_4k: { n: 3000, fn: () => { const b = Buffer.alloc(4096, 7); return () => crypto.createHash('sha256').update(b).digest(); } },
  aes_gcm_64k: { n: 400, fn: () => { const k = crypto.randomBytes(32), b = Buffer.alloc(65536, 3); return () => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', k, iv); c.update(b); c.final(); c.getAuthTag(); }; } },
  hmac_sha256: { n: 5000, fn: () => { const k = crypto.randomBytes(32); return () => crypto.createHmac('sha256', k).update('payload-12345').digest('hex'); } },
  json_roundtrip_2k: { n: 3000, fn: () => { const o = { a: Array.from({ length: 40 }, (_, i) => ({ i, s: `value-${i}`, t: [1, 2, 3] })) }; return () => JSON.parse(JSON.stringify(o)); } },
  db_select_1: { n: 1500, db: true, fn: (ctx) => () => ctx.db.query('SELECT 1 AS x') },
  db_session_lookup: { n: 1000, db: true, fn: (ctx) => () => ctx.db.query("SELECT id,state FROM proctoring_sessions WHERE id='none'") },
};

export default defineService(
  { code: 'PRO-B7-PERF-001', key: 'b7Benchmarks', name: 'Performance Baseline Benchmarks', status: 'built' },
  (ctx) => ({
    names() { return Object.keys(BENCHES); },
    async runOne(name) { const b = BENCHES[name]; if (!b) throw new Error('unknown benchmark'); const f = b.fn(ctx); for (let i = 0; i < Math.min(50, b.n / 10); i++) await f(); const times = []; for (let i = 0; i < b.n; i++) { const t = process.hrtime.bigint(); await f(); times.push(Number(process.hrtime.bigint() - t) / 1e6); } const s = stats(times); const total = times.reduce((a, x) => a + x, 0); return { name, iterations: b.n, opsPerSec: round(b.n / (total / 1000), 0), meanMs: round(s.mean ?? total / b.n, 4), p95Ms: round(s.p95, 4) }; },
    /** Runs every benchmark and stores the figures with the node version. */
    async run(principal, { label = null, only = null } = {}) { need(ctx, principal, 'perf.run'); const out = []; for (const n of this.names().filter((x) => !only || only.includes(x))) { const r = await this.runOne(n); out.push(r); await put(ctx, 'b7_benchmarks', { name: n, ops_per_sec: r.opsPerSec, mean_ms: r.meanMs, p95_ms: r.p95Ms, node: process.version, run_label: label, at: nowIso(ctx) }); } return { results: out, node: process.version }; },
    /** Compares the newest figure for each benchmark with the median of the earlier ones from the same node version; slower than 30% is a regression. */
    async compare(principal) { need(ctx, principal, 'perf.run'); const out = []; for (const n of this.names()) { const r = await rows(ctx, 'SELECT ops_per_sec,at FROM b7_benchmarks WHERE name=$1 AND node=$2 ORDER BY at DESC LIMIT 11', [n, process.version]); if (r.length < 2) { out.push({ name: n, status: 'no_baseline' }); continue; } const [latest, ...prev] = r.map((x) => Number(x.ops_per_sec)); const sorted = [...prev].sort((a, b) => a - b); const med = sorted[sorted.length >> 1]; const change = round(((latest - med) / med) * 100, 1); out.push({ name: n, latest, baselineMedian: med, changePercent: change, status: change < -30 ? 'regression' : change > 30 ? 'faster' : 'stable' }); } return { results: out, regressions: out.filter((x) => x.status === 'regression').map((x) => x.name) }; },
    async purge(olderThanMs = 90 * 86400000) { return { purged: (await ctx.db.query('DELETE FROM b7_benchmarks WHERE at < $1', [iso(ctx.clock.now() - olderThanMs)])).rowCount }; },
  }),
);
