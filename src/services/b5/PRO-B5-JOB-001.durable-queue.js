import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';
import { clean, handlerFor, JobCancelled } from './_util.js';

const view = (r) => ({ id: r.id, type: r.type, status: r.status, priority: Number(r.priority), attempts: Number(r.attempts), maxAttempts: Number(r.max_attempts), runAfter: r.run_after, progress: Number(r.progress), progressNote: r.progress_note, lastError: r.last_error, dependsOn: pj(r.depends_on, []), createdBy: r.created_by, createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at, result: pj(r.result) });

export default defineService(
  { code: 'PRO-B5-JOB-001', key: 'b5JobQueue', name: 'Durable Job Queue', status: 'built' },
  (ctx) => {
    const S = () => ctx.svc;
    const svc = {
      view,
      /** Persist first, return second: a restart can never silently lose an accepted job. Idempotent on `idempotencyKey`. */
      async enqueue(principal, { type, payload = {}, priority, runAfter, idempotencyKey, dependsOn = [], maxAttempts }) {
        const h = handlerFor(ctx, type); if (!h) throw badRequest(`unknown job type ${clean(type, 60)}`, undefined, 'unknown_job_type');
        const dup = await S().b5JobIdempotency.findByKey(idempotencyKey); if (dup) return { ...view(dup), duplicate: true };
        await S().b5JobCapacity.assertRoom(type);
        const id = uuid(); const bad = await S().b5JobDependencies.validate(id, dependsOn); if (bad) throw badRequest(bad, undefined, 'bad_dependency');
        const now = iso(ctx.clock.now());
        try {
          await ctx.db.query("INSERT INTO b5_jobs (id,type,payload,priority,status,attempts,max_attempts,run_after,idempotency_key,depends_on,progress,created_by,created_at,updated_at) VALUES ($1,$2,$3,$4,'queued',0,$5,$6,$7,$8,0,$9,$10,$10)",
            [id, type, j(payload), S().b5JobPriority.resolve(type, priority), maxAttempts ?? h.maxAttempts, runAfter ? iso(Date.parse(runAfter)) : now, idempotencyKey || null, j(dependsOn), principal?.userRef || 'system', now]);
        } catch (e) { if (ctx.db.isUniqueViolation(e)) return { ...view(await S().b5JobIdempotency.findByKey(idempotencyKey)), duplicate: true }; throw e; }
        return { ...view((await ctx.db.query('SELECT * FROM b5_jobs WHERE id=$1', [id])).rows[0]), duplicate: false };
      },
      async get(id) { const r = (await ctx.db.query('SELECT * FROM b5_jobs WHERE id=$1', [id])).rows[0]; if (!r) throw notFound('job not found'); return { ...view(r), attemptsLog: await S().b5JobAudit.history(id) }; },
      async list({ status, type, limit, offset }) {
        const where = []; const p = []; if (status) { p.push(status); where.push(`status=$${p.length}`); } if (type) { p.push(type); where.push(`type=$${p.length}`); }
        p.push(limit + 1, offset);
        return (await ctx.db.query(`SELECT * FROM b5_jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id LIMIT $${p.length - 1} OFFSET $${p.length}`, p)).rows.map(view);
      },
      /** Priority first, then oldest due. Respects per-type concurrency and prerequisites; claim is a compare-and-swap so two workers never take the same job. */
      async claim(worker, limit = 1) {
        const now = iso(ctx.clock.now()); const out = []; const running = await S().b5JobConcurrency.runningByType();
        const cands = (await ctx.db.query("SELECT * FROM b5_jobs WHERE status='queued' AND run_after <= $1 ORDER BY priority, run_after, created_at LIMIT 50", [now])).rows;
        for (const r of cands) {
          if (out.length >= limit) break;
          const dep = await S().b5JobDependencies.state(r.depends_on);
          if (dep.state === 'failed') { await ctx.db.query("UPDATE b5_jobs SET status='blocked', last_error=$1, updated_at=$2 WHERE id=$3 AND status='queued'", [clean(dep.why, 200), now, r.id]); continue; }
          if (dep.state === 'waiting' || !S().b5JobConcurrency.canStart(r.type, running)) continue;
          const lease = iso(ctx.clock.now() + S().b5JobTimeout.timeoutFor(r.type) + 30000);
          const u = await ctx.db.query("UPDATE b5_jobs SET status='running', lease_owner=$1, lease_until=$2, attempts=attempts+1, started_at=COALESCE(started_at,$3), updated_at=$3 WHERE id=$4 AND status='queued'", [worker, lease, now, r.id]);
          if (!u.rowCount) continue;
          running[r.type] = (running[r.type] || 0) + 1; await S().b5JobAudit.begin({ id: r.id, attempts: r.attempts }, worker);
          out.push({ ...r, attempts: Number(r.attempts) + 1 });
        }
        return out;
      },
      async complete(job, result) {
        await ctx.db.query("UPDATE b5_jobs SET status='succeeded', progress=100, result=$1, lease_owner=NULL, lease_until=NULL, finished_at=$2, updated_at=$2, last_error=NULL WHERE id=$3", [j(result ?? null), iso(ctx.clock.now()), job.id]);
        await S().b5JobAudit.end(job.id, 'succeeded');
      },
      /** Retry with bounded exponential backoff, or hand over to the dead-letter queue when the policy is exhausted. */
      async fail(job, error, outcome = 'failed') {
        const policy = S().b5JobRetry.policyFor(job.type); const attempts = Number(job.attempts); const max = Math.min(Number(job.max_attempts), policy.maxAttempts);
        await S().b5JobAudit.end(job.id, outcome, error);
        if (attempts < max) {
          await ctx.db.query("UPDATE b5_jobs SET status='queued', run_after=$1, lease_owner=NULL, lease_until=NULL, last_error=$2, updated_at=$3 WHERE id=$4", [iso(ctx.clock.now() + S().b5JobRetry.backoffMs(job.id, attempts, policy)), clean(error, 300), iso(ctx.clock.now()), job.id]);
          return { retry: true };
        }
        await S().b5JobDeadLetter.moveToDead(job, error); return { retry: false, dead: true };
      },
      async execute(job, worker) {
        const h = handlerFor(ctx, job.type); if (!h) { await S().b5JobDeadLetter.moveToDead(job, `no handler registered for ${job.type}`); return 'dead'; }
        const api = {
          jobId: job.id, worker,
          progress: (pct, note) => S().b5JobProgress.report(job.id, pct, note),
          cancelled: async () => Number((await ctx.db.query('SELECT cancel_requested FROM b5_jobs WHERE id=$1', [job.id])).rows[0]?.cancel_requested) === 1,
          renew: (extraMs) => S().b5JobLeases.renew(job.id, worker, extraMs),
          once: (effectKey, fn) => S().b5JobIdempotency.once(job.id, effectKey, fn),
        };
        const r = await S().b5JobTimeout.run(job.type, (signal) => h.fn(pj(job.payload, {}), { ...api, signal }));
        if (r.timedOut) { await svc.fail(job, `timed out after ${S().b5JobTimeout.timeoutFor(job.type)} ms`, 'timeout'); return 'timeout'; }
        if (r.error instanceof JobCancelled) { await ctx.db.query("UPDATE b5_jobs SET status='cancelled', lease_owner=NULL, lease_until=NULL, finished_at=$1, updated_at=$1 WHERE id=$2", [iso(ctx.clock.now()), job.id]); await S().b5JobAudit.end(job.id, 'cancelled'); return 'cancelled'; }
        if (r.error) { await svc.fail(job, r.error.message || 'error'); return 'failed'; }
        await svc.complete(job, r.value); return 'succeeded';
      },
      /** One worker pass: claim up to `limit` jobs and run them concurrently inside the shared worker pool limit (SVC-010). */
      async runOnce({ worker = `worker-${process.pid}`, limit = 4 } = {}) {
        const release = S().b5ResourceLimits.acquire('job-worker');
        try { const jobs = await svc.claim(worker, limit); const res = await Promise.all(jobs.map((jb) => svc.execute(jb, worker))); return { claimed: jobs.length, outcomes: res }; }
        finally { release(); }
      },
      _ms: ms,
    };
    return svc;
  },
);
