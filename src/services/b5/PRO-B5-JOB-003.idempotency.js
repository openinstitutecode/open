import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-JOB-003', key: 'b5JobIdempotency', name: 'Job Idempotency', status: 'built' },
  (ctx) => ({
    async findByKey(key) { return key ? (await ctx.db.query('SELECT * FROM b5_jobs WHERE idempotency_key=$1', [key])).rows[0] || null : null; },
    /**
     * Side-effect ledger: runs `fn` at most once per (job, effect) even across retries and worker crashes. The ledger row is written first
     * (unique key), so a crash after the effect but before completion can never make the retry repeat it.
     */
    async once(jobKey, effectKey, fn) {
      try { await ctx.db.query('INSERT INTO b5_job_effects (job_key, effect_key, at) VALUES ($1,$2,$3)', [jobKey, effectKey, iso(ctx.clock.now())]); }
      catch (e) { if (ctx.db.isUniqueViolation(e)) return { skipped: true }; throw e; }
      try { return { skipped: false, value: await fn() }; }
      catch (e) { await ctx.db.query('DELETE FROM b5_job_effects WHERE job_key=$1 AND effect_key=$2', [jobKey, effectKey]); throw e; } // the effect did not happen: allow the retry to try again
    },
  }),
);
