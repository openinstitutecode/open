import { defineService } from '../../kernel/define.js';

/** Replaces literals and parameter numbers so only the SHAPE of a statement is retained: no value, student reference or token can reach diagnostics. */
export const fingerprint = (sql) => String(sql).replace(/'(?:[^']|'')*'/g, '?').replace(/\$\d+/g, '?').replace(/\b\d+(\.\d+)?\b/g, '?').replace(/\s+/g, ' ').trim().slice(0, 220);

export default defineService(
  { code: 'PRO-B5-DB-010', key: 'b5SlowQueries', name: 'Slow-Query Diagnostics', status: 'built' },
  (ctx) => {
    const stats = new Map(); const thresholdMs = ctx.config.b5.slowQueryMs ?? 200;
    if (!ctx.db.__b5wrapped) {
      const orig = ctx.db.query.bind(ctx.db);
      ctx.db.query = async (sql, params) => {
        const t0 = process.hrtime.bigint();
        try { return await orig(sql, params); }
        finally {
          const ms = Number(process.hrtime.bigint() - t0) / 1e6; const fp = fingerprint(sql); const s = stats.get(fp) || { calls: 0, totalMs: 0, maxMs: 0, slow: 0 };
          s.calls++; s.totalMs += ms; s.maxMs = Math.max(s.maxMs, ms); if (ms >= thresholdMs) s.slow++; stats.set(fp, s); if (stats.size > 2000) stats.delete(stats.keys().next().value);
        }
      };
      ctx.db.__b5wrapped = true;
    }
    return {
      thresholdMs,
      top(n = 20, by = 'totalMs') { return [...stats].map(([fp, s]) => ({ statement: fp, calls: s.calls, totalMs: Math.round(s.totalMs), avgMs: Math.round((s.totalMs / s.calls) * 100) / 100, maxMs: Math.round(s.maxMs * 10) / 10, slowCalls: s.slow })).sort((a, b) => b[by] - a[by]).slice(0, n); },
      slow() { return this.top(200, 'maxMs').filter((x) => x.slowCalls > 0); },
      reset() { stats.clear(); },
    };
  },
);
