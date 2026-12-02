import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-JOB-006', key: 'b5JobLeases', name: 'Job Lease Management', status: 'built' },
  (ctx) => ({
    /** A worker that is still alive extends its lease; only the lease owner may. */
    async renew(jobId, worker, extraMs = 60000) {
      const r = await ctx.db.query("UPDATE b5_jobs SET lease_until=$1 WHERE id=$2 AND status='running' AND lease_owner=$3", [iso(ctx.clock.now() + extraMs), jobId, worker]);
      return r.rowCount === 1;
    },
    /** Work whose lease expired (worker crashed or hung) goes back to the queue, or to the dead-letter queue once its attempts are spent. */
    async reapExpired() {
      const rows = (await ctx.db.query("SELECT * FROM b5_jobs WHERE status='running' AND lease_until < $1", [iso(ctx.clock.now())])).rows; let requeued = 0; let dead = 0;
      for (const r of rows) {
        const cas = await ctx.db.query("UPDATE b5_jobs SET status='queued', lease_owner=NULL, lease_until=NULL, run_after=$1, updated_at=$1 WHERE id=$2 AND status='running' AND lease_until < $1", [iso(ctx.clock.now()), r.id]);
        if (!cas.rowCount) continue;
        await ctx.svc.b5JobAudit.end(r.id, 'abandoned', 'lease expired');
        if (Number(r.attempts) >= Number(r.max_attempts)) { await ctx.svc.b5JobDeadLetter.moveToDead(r, 'lease expired and attempts exhausted'); dead++; } else requeued++;
      }
      return { requeued, dead };
    },
  }),
);
