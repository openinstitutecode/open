import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-026', key: 'b8AdmJobs', name: "Background Job Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p) {
      need(ctx, p, 'jobs.manage', 'admin.console'); const now = ctx.clock.now(); const byStatus = await rows(ctx, 'SELECT status, COUNT(*) AS n FROM b5_jobs GROUP BY status'); const stuck = (await rows(ctx, "SELECT id,type,lease_owner,lease_until,started_at FROM b5_jobs WHERE status='running'")).filter((j2) => j2.lease_until && ms(j2.lease_until) < now).map((j2) => ({ id: j2.id, type: j2.type, expiredForMs: now - ms(j2.lease_until) }));
      const day = iso(now - DAY); const recent = await rows(ctx, 'SELECT type,status,started_at,finished_at FROM b5_jobs WHERE created_at>=$1', [day]); const types = {}; for (const r of recent) { const t = (types[r.type] ||= { total: 0, ok: 0, failed: 0, ms: [] }); t.total++; if (r.status === 'succeeded') { t.ok++; if (r.started_at && r.finished_at) t.ms.push(ms(r.finished_at) - ms(r.started_at)); } if (['failed', 'dead'].includes(r.status)) t.failed++; }
      const sched = (await rows(ctx, 'SELECT name,job_type,every_ms,enabled,last_enqueued_at,next_run_at FROM b5_job_schedules ORDER BY name')).map((s) => ({ name: s.name, type: s.job_type, everyMs: Number(s.every_ms), enabled: !!Number(s.enabled), lastEnqueuedAt: s.last_enqueued_at, overdue: !!Number(s.enabled) && s.next_run_at && ms(s.next_run_at) < now - 2 * Number(s.every_ms) }));
      return { byStatus: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])), stuck, types: Object.entries(types).map(([type, t]) => ({ type, total: t.total, succeeded: t.ok, failed: t.failed, medianMs: median(t.ms) })).sort((a, b) => b.failed - a.failed), schedules: sched, schedulesOverdue: sched.filter((s) => s.overdue).map((s) => s.name) };
    },
  }),
);
