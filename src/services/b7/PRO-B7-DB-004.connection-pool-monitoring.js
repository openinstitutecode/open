import { defineService } from '../../kernel/define.js';
import { put, rows, nowIso, need } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-DB-004', key: 'b7PoolMonitor', name: 'Connection-Pool Monitoring and Exhaustion Alerts', status: 'blackbox', limitations: 'Sampling, exhaustion and leak detection rules are tested with injected pool figures and with the SQLite adapter (a pool of one). A real PostgreSQL pool under load (waiting clients, a checked-out client that is never released) was NOT observed.' },
  (ctx) => ({
    async sample(stats = ctx.db.poolStats?.()) { if (!stats) return { recorded: false }; await put(ctx, 'b7_pool_samples', { total: stats.total, idle: stats.idle, waiting: stats.waiting, max_size: stats.max, at: nowIso(ctx) }); return { recorded: true, ...stats }; },
    /** Exhaustion: clients waiting in at least three of the last five samples, or the pool at its maximum with none idle. Leak suspicion: checked-out connections (total - idle) never fall back over a window of ten samples. */
    evaluate(samples) {
      const s = samples.map((x) => ({ total: Number(x.total), idle: Number(x.idle), waiting: Number(x.waiting), max: Number(x.max_size ?? x.max) })); const last5 = s.slice(-5); const findings = [];
      if (last5.filter((x) => x.waiting > 0).length >= 3) findings.push({ kind: 'exhaustion', severity: 'high', detail: 'clients are repeatedly waiting for a connection' }); const l = s.at(-1); if (l && l.total >= l.max && l.idle === 0 && l.max > 1) findings.push({ kind: 'saturated', severity: 'medium', detail: 'pool at maximum with no idle connection' });
      const w = s.slice(-10); if (w.length >= 10) { const out = w.map((x) => x.total - x.idle); if (out.every((v, i) => i === 0 || v >= out[i - 1]) && out.at(-1) > out[0]) findings.push({ kind: 'possible_leak', severity: 'high', detail: `checked-out connections grew from ${out[0]} to ${out.at(-1)} and never fell` }); }
      return { ok: findings.length === 0, findings, latest: l || null };
    },
    async check({ raise = true } = {}) { await this.sample(); const r = await rows(ctx, 'SELECT total,idle,waiting,max_size FROM b7_pool_samples ORDER BY at DESC LIMIT 10'); const ev = this.evaluate(r.reverse()); if (raise) for (const f of ev.findings.filter((x) => x.severity === 'high')) await ctx.svc.opsAlerts?.raise(`db_pool_${f.kind}`, 'database', f).catch(() => {}); return ev; },
    async history(principal, { minutes = 60 } = {}) { need(ctx, principal, 'ops.manage'); return rows(ctx, 'SELECT total,idle,waiting,max_size,at FROM b7_pool_samples WHERE at >= $1 ORDER BY at', [iso(ctx.clock.now() - minutes * 60000)]); },
    async purge(olderThanMs = 7 * 86400000) { return { purged: (await ctx.db.query('DELETE FROM b7_pool_samples WHERE at < $1', [iso(ctx.clock.now() - olderThanMs)])).rowCount }; },
  }),
);
