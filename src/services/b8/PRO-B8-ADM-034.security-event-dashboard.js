import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-034', key: 'b8AdmSecurityEvents', name: "Security Event Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p, { days = 30 } = {}) {
      need(ctx, p, 'security.manage', 'admin.console'); const since = iso(ctx.clock.now() - Math.min(180, Math.max(1, Number(days) || 30)) * DAY); const inc = await rows(ctx, 'SELECT id,severity,kind,status,detected_at,notify_by FROM security_incidents WHERE institution_id=$1 AND detected_at>=$2 ORDER BY detected_at DESC', [p.inst, since]); const now = ctx.clock.now(); const an = await rows(ctx, 'SELECT kind,subject,at FROM b6_auth_anomalies WHERE at>=$1 ORDER BY at DESC LIMIT 200', [since]); const enumr = await count(ctx, 'SELECT COUNT(*) AS n FROM b6_enum_signals WHERE at>=$1', [since]); const pen = await rows(ctx, "SELECT severity, COUNT(*) AS n FROM pentest_findings WHERE status='open' GROUP BY severity");
      const open = inc.filter((i) => !['closed', 'resolved'].includes(i.status)); return { period: { since }, incidents: { total: inc.length, open: open.length, bySeverity: inc.reduce((m, i) => ({ ...m, [i.severity]: (m[i.severity] || 0) + 1 }), {}), notificationOverdue: open.filter((i) => i.notify_by && ms(i.notify_by) < now).map((i) => ({ id: i.id, severity: i.severity, overdueHours: Math.round((now - ms(i.notify_by)) / HOUR) })) }, authAnomalies: { total: an.length, byKind: an.reduce((m, a) => ({ ...m, [a.kind]: (m[a.kind] || 0) + 1 }), {}), recent: an.slice(0, 10) }, enumerationSignals: enumr, openPentestFindings: Object.fromEntries(pen.map((r) => [r.severity, Number(r.n)])) };
    },
  }),
);
