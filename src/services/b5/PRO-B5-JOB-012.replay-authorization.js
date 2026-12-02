import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, handlerFor, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-012', key: 'b5JobReplay', name: 'Job Replay Authorization', status: 'built' },
  (ctx) => {
    const requeue = (id) => ctx.db.query("UPDATE b5_jobs SET status='queued', attempts=0, run_after=$1, last_error=NULL, finished_at=NULL, cancel_requested=0, lease_owner=NULL, lease_until=NULL, updated_at=$1 WHERE id=$2 AND status IN ('dead','failed','cancelled','blocked')", [iso(ctx.clock.now()), id]);
    return {
      /** Reversible job types replay in one step by a holder of jobs.replay; irreversible ones (e.g. evidence deletion) need a recorded reason AND a second, different approver. */
      async request(principal, id, reason) {
        need(ctx, principal, 'jobs.replay'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
        const job = (await ctx.db.query('SELECT id, type, status FROM b5_jobs WHERE id=$1', [id])).rows[0]; if (!job) throw notFound('job not found');
        if (!['dead', 'failed', 'cancelled', 'blocked'].includes(job.status)) throw conflict(`a ${job.status} job cannot be replayed`, 'not_replayable');
        const rid = uuid(); const irreversible = !!handlerFor(ctx, job.type)?.irreversible;
        await ctx.db.query('INSERT INTO b5_job_replays (id,job_id,requested_by,approved_by,reason,at) VALUES ($1,$2,$3,$4,$5,$6)', [rid, id, principal.userRef, irreversible ? null : principal.userRef, clean(reason, 300), iso(ctx.clock.now())]);
        if (!irreversible) { await requeue(id); await auditAs(ctx, principal, 'job.replay', 'job', id, { requestId: rid, approval: 'not required' }); return { requestId: rid, status: 'requeued' }; }
        await auditAs(ctx, principal, 'job.replay.requested', 'job', id, { requestId: rid, needsApproval: true });
        return { requestId: rid, status: 'awaiting_approval' };
      },
      async approve(principal, requestId) {
        need(ctx, principal, 'jobs.replay'); const r = (await ctx.db.query('SELECT * FROM b5_job_replays WHERE id=$1', [requestId])).rows[0]; if (!r) throw notFound('replay request not found');
        if (r.approved_by) throw conflict('already approved', 'already_approved'); if (r.requested_by === principal.userRef) throw forbidden('A replay of an irreversible job must be approved by a different person', 'self_approval');
        await ctx.db.query('UPDATE b5_job_replays SET approved_by=$1 WHERE id=$2', [principal.userRef, requestId]);
        const u = await requeue(r.job_id); if (!u.rowCount) throw conflict('the job is no longer replayable', 'not_replayable');
        await auditAs(ctx, principal, 'job.replay.approved', 'job', r.job_id, { requestId, requestedBy: r.requested_by });
        return { requestId, status: 'requeued' };
      },
    };
  },
);
