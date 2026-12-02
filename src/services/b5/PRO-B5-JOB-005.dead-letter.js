import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-005', key: 'b5JobDeadLetter', name: 'Dead-Letter Queue', status: 'built' },
  (ctx) => ({
    /** Terminal isolation for a job that exhausted its retries: it stops consuming workers, stays inspectable, raises an operator alert and publishes `job.dead`. */
    async moveToDead(job, error) {
      const now = iso(ctx.clock.now());
      await ctx.db.query("UPDATE b5_jobs SET status='dead', lease_owner=NULL, lease_until=NULL, last_error=$1, finished_at=$2, updated_at=$2 WHERE id=$3", [clean(error, 300), now, job.id]);
      await ctx.svc.b5JobAudit.end(job.id, 'failed', error);
      await ctx.svc.opsAlerts.raise('job_dead', `job:${job.id}`, { type: job.type, attempts: Number(job.attempts) }).catch(() => {});
      await ctx.svc.b5EventOutbox?.publish({ type: 'job.dead', producer: 'job-worker', partitionKey: `job:${job.id}`, payload: { jobId: job.id, jobType: job.type, attempts: Number(job.attempts) }, sensitivity: 'internal' }).catch(() => {});
    },
    async list({ limit, offset }) { return (await ctx.db.query("SELECT id, type, attempts, last_error, finished_at FROM b5_jobs WHERE status='dead' ORDER BY finished_at DESC LIMIT $1 OFFSET $2", [limit + 1, offset])).rows; },
  }),
);
