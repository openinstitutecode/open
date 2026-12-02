import { defineService } from '../../kernel/define.js';
import { need, rows, stats, round } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-OBS-006', key: 'b7PoolObservability', name: 'Database Pool Observability', status: 'blackbox', limitations: 'Utilisation percentiles, waiting-time share and the SLI figure are computed from recorded samples and tested with samples written by the test and with the SQLite adapter (pool of one). Behaviour of a real PostgreSQL pool under production load was NOT observed.' },
  (ctx) => ({
    /** Utilisation (checked-out share of the maximum) percentiles, the share of samples with clients waiting, and the peak. */
    async report(principal, { minutes = 60 } = {}) {
      need(ctx, principal, 'ops.manage'); const r = await rows(ctx, 'SELECT total,idle,waiting,max_size FROM b7_pool_samples WHERE at >= $1 ORDER BY at', [iso(ctx.clock.now() - minutes * 60000)]); if (!r.length) return { samples: 0 };
      const util = r.map((x) => (Number(x.max_size) ? ((Number(x.total) - Number(x.idle)) / Number(x.max_size)) * 100 : 0)); const waiting = r.filter((x) => Number(x.waiting) > 0).length; const s = stats(util);
      return { samples: r.length, utilisationPercent: { p50: round(s.p50), p95: round(s.p95), max: round(s.max) }, shareOfSamplesWithWaiters: round((100 * waiting) / r.length), peakWaiting: Math.max(...r.map((x) => Number(x.waiting))), sli: round(100 - (100 * waiting) / r.length, 2), advice: waiting / r.length > 0.05 ? 'clients waited in over 5% of samples: raise the pool size or find slow queries' : 'pool headroom is adequate in this window' };
    },
    /** Gauges for the metrics endpoint. */
    gauges() { const p = ctx.db.poolStats?.(); return p ? { proctor_db_pool_utilisation_ratio: p.max ? (p.total - p.idle) / p.max : 0 } : {}; },
  }),
);
