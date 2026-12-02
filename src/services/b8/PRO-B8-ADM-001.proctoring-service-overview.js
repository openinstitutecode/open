import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-001', key: 'b8AdmOverview', name: "Proctoring Service Overview", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** One page for "is it working and what is happening": units and their latest health, today's sessions, open alerts and incidents, failing jobs and the running release. */
    async overview(p) {
      need(ctx, p, 'admin.console', 'health.view'); const day = iso(ctx.clock.now() - DAY); const inst = p.inst;
      const sessions = await rows(ctx, 'SELECT state, COUNT(*) AS n FROM proctoring_sessions WHERE institution_id=$1 AND admitted_at>=$2 GROUP BY state', [inst, day]);
      const live = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_sessions WHERE institution_id=$1 AND state IN ('admitted','active','paused','locked','disconnected')", [inst]);
      const health = await rows(ctx, 'SELECT service,status,checked_at FROM proctoring_service_health ORDER BY checked_at DESC LIMIT 200'); const latest = new Map(); for (const h of health) if (!latest.has(h.service)) latest.set(h.service, h);
      const jobs = await rows(ctx, "SELECT status, COUNT(*) AS n FROM b5_jobs WHERE status IN ('failed','dead','blocked','running','queued') GROUP BY status"); const rel = await one(ctx, "SELECT version,deployed_at FROM b7_releases WHERE status='deployed' ORDER BY deployed_at DESC LIMIT 1").catch(() => null);
      const svc = [...latest.values()].map((h) => ({ service: h.service, status: h.status, label: ctx.svc.b8UxStatusLabels.label('health', h.status), checkedAt: h.checked_at }));
      const bad = svc.filter((s) => s.status !== 'ok').length;
      return { overall: bad === 0 ? 'ok' : svc.some((s) => s.status === 'down') ? 'down' : 'degraded', services: svc, sessions: { last24h: Object.fromEntries(sessions.map((r) => [r.state, Number(r.n)])), liveNow: live }, openAlerts: await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.status='open' AND s.institution_id=$1", [inst]), openIncidents: await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_incidents WHERE institution_id=$1 AND status<>'closed'", [inst]), jobs: Object.fromEntries(jobs.map((r) => [r.status, Number(r.n)])), openOpsAlerts: await count(ctx, "SELECT COUNT(*) AS n FROM ops_alerts WHERE state='open'"), release: rel ? { version: rel.version, deployedAt: rel.deployed_at } : null, units: ctx.svc.architecture?.describe ? undefined : undefined };
    },
  }),
);
