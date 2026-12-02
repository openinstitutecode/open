import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j, ms, pj } from '../../kernel/util.js';
import { auditAs, handlerFor, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-002', key: 'b5JobSchedules', name: 'Scheduled Job Registry', status: 'built' },
  (ctx) => ({
    async register(principal, { name, jobType, everyMs, payload = {}, enabled = true }) {
      need(ctx, principal, 'jobs.manage');
      if (!/^[a-z0-9._-]{3,60}$/.test(String(name))) throw badRequest('name must be 3-60 characters of a-z 0-9 . _ -');
      if (!handlerFor(ctx, jobType)) throw badRequest('unknown job type'); if (!Number.isInteger(everyMs) || everyMs < 1000 || everyMs > 30 * 86400000) throw badRequest('everyMs must be between 1000 and 30 days');
      const now = iso(ctx.clock.now()); const ex = (await ctx.db.query('SELECT name FROM b5_job_schedules WHERE name=$1', [name])).rows[0];
      if (ex) await ctx.db.query('UPDATE b5_job_schedules SET job_type=$1, every_ms=$2, payload=$3, enabled=$4, updated_by=$5, updated_at=$6 WHERE name=$7', [jobType, everyMs, j(payload), enabled ? 1 : 0, principal.userRef, now, name]);
      else await ctx.db.query('INSERT INTO b5_job_schedules (name,job_type,every_ms,payload,enabled,next_run_at,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [name, jobType, everyMs, j(payload), enabled ? 1 : 0, now, principal.userRef, now]);
      await auditAs(ctx, principal, 'job.schedule.set', 'schedule', name, { jobType, everyMs, enabled });
      return { name, jobType, everyMs, enabled };
    },
    /** Enqueues each due schedule once per slot: the idempotency key contains the slot, so several instances ticking together create one job. A long outage produces one catch-up run, not a backlog. */
    async tick() {
      const now = ctx.clock.now(); const due = (await ctx.db.query('SELECT * FROM b5_job_schedules WHERE enabled=1 AND next_run_at <= $1', [iso(now)])).rows; const out = [];
      for (const s of due) {
        const slot = s.next_run_at; const claim = await ctx.db.query('UPDATE b5_job_schedules SET next_run_at=$1, last_enqueued_at=$2 WHERE name=$3 AND next_run_at=$4', [iso(now + Number(s.every_ms)), iso(now), s.name, slot]);
        if (!claim.rowCount) continue;
        const r = await ctx.svc.b5JobQueue.enqueue({ userRef: `schedule:${s.name}`, roles: ['service'] }, { type: s.job_type, payload: pj(s.payload, {}), idempotencyKey: `sched:${s.name}:${iso(ms(slot))}` }).catch((e) => ({ error: e.code }));
        out.push({ schedule: s.name, jobId: r.id || null, error: r.error || null });
      }
      return out;
    },
    async inspect() {
      const rows = (await ctx.db.query('SELECT * FROM b5_job_schedules ORDER BY name')).rows; const out = [];
      for (const s of rows) { const last = (await ctx.db.query("SELECT status, finished_at FROM b5_jobs WHERE idempotency_key LIKE $1 ORDER BY created_at DESC LIMIT 1", [`sched:${s.name}:%`])).rows[0]; out.push({ name: s.name, jobType: s.job_type, everyMs: Number(s.every_ms), enabled: !!Number(s.enabled), nextRunAt: s.next_run_at, lastEnqueuedAt: s.last_enqueued_at, lastJobStatus: last?.status || null, updatedBy: s.updated_by }); }
      return out;
    },
    /** Built-in schedules, created once and then owned by administrators. */
    async ensureDefaults() {
      const S = { userRef: 'system', roles: ['admin'] };
      for (const [name, jobType, everyMs] of [['media-cleanup', 'media.cleanup', 120000], ['resource-sample', 'resources.sample', 60000], ['evidence-abuse-scan', 'evidence.abuse_scan', 300000], ['latency-rollup', 'latency.rollup', 300000], ['tls-check', 'tls.check', 86400000], ['retention', 'retention.sweep', 3600000], ['evidence-reconcile', 'evidence.reconcile', 6 * 3600000], ['notification-retry', 'notification.retry', 60000], ['session-cleanup', 'session.cleanup', 120000], ['backup-verify', 'backup.verify', 6 * 3600000]]) {
        const ex = (await ctx.db.query('SELECT name FROM b5_job_schedules WHERE name=$1', [name])).rows[0]; if (!ex) await this.register(S, { name, jobType, everyMs });
      }
    },
  }),
);
