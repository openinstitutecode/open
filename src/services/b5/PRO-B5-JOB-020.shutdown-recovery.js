import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { registerCleanup } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-020', key: 'b5JobShutdownRecovery', name: 'Worker Shutdown Recovery', status: 'built' },
  (ctx) => {
    const svc = {
      worker: `worker-${process.pid}`,
      /** On a clean shutdown the worker returns its unfinished jobs to the queue and gives the attempt back (a shutdown is not the job's failure). */
      async release(worker = svc.worker) {
        const rows = (await ctx.db.query("SELECT id FROM b5_jobs WHERE status='running' AND lease_owner=$1", [worker])).rows;
        for (const r of rows) {
          await ctx.db.query("UPDATE b5_jobs SET status='queued', lease_owner=NULL, lease_until=NULL, attempts=CASE WHEN attempts>0 THEN attempts-1 ELSE 0 END, run_after=$1, updated_at=$1 WHERE id=$2 AND status='running'", [iso(ctx.clock.now()), r.id]);
          await ctx.svc.b5JobAudit.end(r.id, 'abandoned', 'worker shutdown');
        }
        return { released: rows.length };
      },
    };
    registerCleanup(ctx, 'release-job-leases', () => svc.release());
    return svc;
  },
);
