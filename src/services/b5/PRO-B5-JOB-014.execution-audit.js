import { defineService } from '../../kernel/define.js';
import { iso, uuid } from '../../kernel/util.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-014', key: 'b5JobAudit', name: 'Job Execution Audit', status: 'built' },
  (ctx) => ({
    /** One row per attempt: who ran it, when, and how it ended. Errors are truncated and stripped of control characters; payloads are never stored here. */
    async begin(job, worker) {
      const id = uuid(); await ctx.db.query("INSERT INTO b5_job_attempts (id,job_id,attempt,worker,started_at,outcome) VALUES ($1,$2,$3,$4,$5,'running')", [id, job.id, Number(job.attempts) + 1, worker, iso(ctx.clock.now())]); return id;
    },
    async end(jobId, outcome, error = null) {
      await ctx.db.query("UPDATE b5_job_attempts SET outcome=$1, ended_at=$2, error=$3 WHERE job_id=$4 AND outcome='running'", [outcome, iso(ctx.clock.now()), error ? clean(error, 300) : null, jobId]);
    },
    async history(jobId) { return (await ctx.db.query('SELECT attempt, worker, started_at, ended_at, outcome, error FROM b5_job_attempts WHERE job_id=$1 ORDER BY attempt, started_at', [jobId])).rows; },
  }),
);
