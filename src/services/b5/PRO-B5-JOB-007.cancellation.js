import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-007', key: 'b5JobCancel', name: 'Job Cancellation', status: 'built' },
  (ctx) => ({
    /** Queued/blocked jobs are cancelled at once; a running job is asked to stop (cooperative) and ends as 'cancelled' when its handler yields. Finished jobs cannot be cancelled. */
    async cancel(principal, id, reason) {
      need(ctx, principal, 'jobs.manage'); if (!reason || String(reason).trim().length < 5) throw badRequest('a reason is required');
      const r = (await ctx.db.query('SELECT status FROM b5_jobs WHERE id=$1', [id])).rows[0]; if (!r) throw notFound('job not found');
      const now = iso(ctx.clock.now()); let result;
      if (['queued', 'blocked'].includes(r.status)) {
        const u = await ctx.db.query("UPDATE b5_jobs SET status='cancelled', finished_at=$1, updated_at=$1 WHERE id=$2 AND status IN ('queued','blocked')", [now, id]);
        if (!u.rowCount) throw conflict('job state changed; retry', 'state_changed'); result = { status: 'cancelled' };
      } else if (r.status === 'running') { await ctx.db.query('UPDATE b5_jobs SET cancel_requested=1, updated_at=$1 WHERE id=$2', [now, id]); result = { status: 'cancel_requested' }; }
      else throw conflict(`a ${r.status} job cannot be cancelled`, 'not_cancellable');
      await auditAs(ctx, principal, 'job.cancel', 'job', id, { reason: clean(reason, 200), result: result.status });
      return result;
    },
  }),
);
