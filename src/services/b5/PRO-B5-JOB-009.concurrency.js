import { defineService } from '../../kernel/define.js';
import { handlerFor } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-009', key: 'b5JobConcurrency', name: 'Job Concurrency Limits', status: 'built' },
  (ctx) => ({
    limitFor(type) { return handlerFor(ctx, type)?.concurrency ?? 4; },
    async runningByType() { const r = (await ctx.db.query("SELECT type, COUNT(*) AS n FROM b5_jobs WHERE status='running' GROUP BY type")).rows; return Object.fromEntries(r.map((x) => [x.type, Number(x.n)])); },
    /** True when another job of this type may start without exceeding its per-type limit. `running` may be a map kept up to date during one claim pass. */
    canStart(type, running) { return (running[type] || 0) < this.limitFor(type); },
  }),
);
