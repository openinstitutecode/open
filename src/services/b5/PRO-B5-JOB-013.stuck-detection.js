import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import { handlerFor } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-013', key: 'b5JobStuck', name: 'Stuck-Job Detection', status: 'built' },
  (ctx) => ({
    /** Running longer than 3x the type's expected duration, or due but unclaimed for longer than the wait limit (and not merely waiting on a prerequisite). Each finding raises a de-duplicated operator alert. */
    async detect({ maxQueueWaitMs = 15 * 60000 } = {}) {
      const now = ctx.clock.now(); const found = [];
      for (const r of (await ctx.db.query("SELECT id, type, started_at FROM b5_jobs WHERE status='running'")).rows) { const exp = handlerFor(ctx, r.type)?.expectedMs ?? 300000; const el = now - ms(r.started_at); if (el > exp * 3) found.push({ id: r.id, type: r.type, kind: 'running_too_long', elapsedMs: el, expectedMs: exp }); }
      for (const r of (await ctx.db.query("SELECT id, type, run_after, depends_on FROM b5_jobs WHERE status='queued'")).rows) { const w = now - ms(r.run_after); if (w > maxQueueWaitMs && (await ctx.svc.b5JobDependencies.state(r.depends_on)).state === 'ready') found.push({ id: r.id, type: r.type, kind: 'waiting_too_long', waitedMs: w }); }
      for (const f of found) await ctx.svc.opsAlerts.raise('job_stuck', `stuck:${f.id}`, f).catch(() => {});
      return { stuck: found };
    },
  }),
);
