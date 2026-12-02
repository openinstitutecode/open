import { defineService } from '../../kernel/define.js';
import { iso, uuid } from '../../kernel/util.js';
import { AppError } from '../../kernel/errors.js';
import { withTimeout } from './_util.js';

export const BUDGETS = { default: 5000, report: 15000, diagnostic: 3000, readonly: 4000 };

export default defineService(
  { code: 'PRO-B6-DB-009', key: 'b6QueryTimeout', name: 'Query Timeout Enforcement', status: 'blackbox',
    limitations: 'The caller-side deadline (work is abandoned and recorded) is tested on SQLite. The PostgreSQL path that also sets SET LOCAL statement_timeout so the server cancels the statement was NOT run against a PostgreSQL server.' },
  (ctx) => ({
    budgetFor(label) { return BUDGETS[label] || BUDGETS.default; },
    /** Runs `fn` under a deadline. On PostgreSQL the same limit is also sent to the server, so the statement is cancelled rather than merely abandoned. */
    async run(label, fn, { limitMs } = {}) {
      const limit = limitMs || this.budgetFor(label); const t0 = Date.now();
      const exec = ctx.db.kind === 'postgres' ? () => ctx.db.tx(async () => { await ctx.db.query(`SET LOCAL statement_timeout = ${Math.max(1, Math.floor(limit))}`); return fn(); }) : () => fn();
      try { return await withTimeout(exec(), limit, `query ${label}`); }
      catch (e) {
        if (e.code === 'timeout' || /statement timeout|canceling statement/i.test(e.message)) {
          await ctx.db.query('INSERT INTO b6_query_timeouts (id,label,limit_ms,elapsed_ms,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), String(label).slice(0, 80), limit, Date.now() - t0, iso(ctx.clock.now())]).catch(() => {});
          throw new AppError(503, 'query_timeout', `query "${label}" exceeded ${limit} ms`);
        } throw e;
      }
    },
    async recent(limit = 50) { return (await ctx.db.query('SELECT label, limit_ms, elapsed_ms, at FROM b6_query_timeouts ORDER BY at DESC LIMIT $1', [limit])).rows; },
    async summary(sinceMs = 86400000) { return (await ctx.db.query('SELECT label, COUNT(*) AS n, MAX(elapsed_ms) AS worst_ms FROM b6_query_timeouts WHERE at >= $1 GROUP BY label ORDER BY n DESC', [iso(ctx.clock.now() - sinceMs)])).rows.map((r) => ({ label: r.label, timeouts: Number(r.n), worstMs: Number(r.worst_ms) })); },
  }),
);
