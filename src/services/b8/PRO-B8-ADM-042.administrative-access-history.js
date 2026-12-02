import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-042', key: 'b8AdmAccessHistory', name: "Administrative Access History", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** What administrators and privileged operators did, in one list: configuration and policy changes, flag and integration changes, break-glass use, and step-up approvals. */
    async history(p, q = {}) {
      need(ctx, p, 'audit.view', 'admin.console'); const pg = pageOf(q, { def: 50 }); const items = []; const since = iso(ctx.clock.now() - Math.min(365, Math.max(1, Number(q.days) || 30)) * DAY);
      for (const c of await rows(ctx, 'SELECT actor,area,target,note,at FROM b8_admin_changes WHERE at>=$1', [since])) items.push({ at: ms(c.at), kind: 'change', actor: c.actor, summary: `${c.area}: ${c.target}`, note: c.note });
      for (const b of await rows(ctx, 'SELECT requester AS actor,justification AS reason,approved_at AS granted_at FROM b6_break_glass WHERE approved_at>=$1', [since])) items.push({ at: ms(b.granted_at), kind: 'break_glass', actor: b.actor, summary: 'Emergency access used', note: b.reason });
      for (const a of await rows(ctx, "SELECT actor,actor_role AS role,action,target_type,target_id,at FROM proctoring_audit_logs WHERE at>=$1 AND (action LIKE 'policy.%' OR action LIKE 'config.%' OR action LIKE 'origin.%' OR action LIKE 'seb.%' OR action LIKE 'maintenance.%' OR action LIKE 'job.replay%' OR action LIKE 'ops.%') ORDER BY seq DESC LIMIT 1500", [since])) items.push({ at: ms(a.at), kind: 'audit', actor: a.actor, summary: `${a.action} ${a.target_type || ''} ${a.target_id || ''}`.trim(), note: null });
      const f = items.filter((i) => (!q.actor || i.actor === q.actor) && (!q.kind || i.kind === q.kind)).sort((a, b) => b.at - a.at); return { byActor: f.reduce((m, i) => ({ ...m, [i.actor]: (m[i.actor] || 0) + 1 }), {}), breakGlassUses: f.filter((i) => i.kind === 'break_glass').length, ...paged(f, pg) };
    },
  }),
);
