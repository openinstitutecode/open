import { defineService } from '../../kernel/define.js';
import { need, round } from './_util.js';

/** Least-squares slope of y over x. */
export const slope = (pts) => { const n = pts.length; if (n < 3) return 0; const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n; let num = 0, den = 0; for (const [x, y] of pts) { num += (x - mx) * (y - my); den += (x - mx) ** 2; } return den ? num / den : 0; };

export default defineService(
  { code: 'PRO-B7-PERF-018', key: 'b7SoakAnalysis', name: 'Memory Soak Analysis', status: 'built' },
  (ctx) => ({
    /** Decides whether memory use is growing over a run: after dropping the warm-up third, fits a line through heap-used samples (taken after a forced collection when available). Growth of more than 1 MB per 1,000 operations, with a clear upward trend, is reported as a suspected leak. */
    analyse(samples) {
      if (!Array.isArray(samples) || samples.length < 6) return { verdict: 'insufficient_data', samples: samples?.length || 0 }; const body = samples.slice(Math.floor(samples.length / 3)); const pts = body.map((s) => [s.ops, s.heapUsed]); const perOp = slope(pts); const mbPer1k = (perOp * 1000) / 1048576; const first = body[0].heapUsed, last = body.at(-1).heapUsed; const rising = body.filter((s, i) => i && s.heapUsed >= body[i - 1].heapUsed).length / (body.length - 1);
      const leak = mbPer1k > 1 && rising > 0.7; return { verdict: leak ? 'suspected_leak' : 'stable', mbPer1000Ops: round(mbPer1k, 3), startMb: round(first / 1048576), endMb: round(last / 1048576), risingShare: round(rising, 2), samples: body.length };
    },
    /** Runs `ops` iterations of a workload (default: build and drop session-sized objects and run a query) sampling heap every `every` operations, then analyses. */
    async run(principal, { ops = 6000, every = 300, workload = null } = {}) {
      need(ctx, principal, 'perf.run'); const work = workload || (async (i) => { const o = { id: i, events: Array.from({ length: 20 }, (_, k) => ({ k, s: `e${k}`.repeat(4) })) }; JSON.stringify(o); await ctx.db.query('SELECT 1 AS x'); }); const samples = [];
      for (let i = 1; i <= ops; i++) { await work(i); if (i % every === 0) { globalThis.gc?.(); samples.push({ ops: i, heapUsed: process.memoryUsage().heapUsed }); } } return { ops, gcExposed: typeof globalThis.gc === 'function', ...this.analyse(samples) };
    },
  }),
);
