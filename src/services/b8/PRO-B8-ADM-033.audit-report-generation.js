import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-033', key: 'b8AdmAuditReport', name: "Audit Report Generation", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** A report of what privileged people did in a period, sealed with a digest and the result of verifying the audit log's own chain, so it can be checked later against the log. */
    async generate(p, { from, to }) {
      need(ctx, p, 'audit.view', 'report.view'); const end = to ? ms(to) : ctx.clock.now(); const start = from ? ms(from) : end - 30 * DAY; if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) throw badRequest('from must be before to'); if (end - start > 366 * DAY) throw badRequest('A report covers at most a year');
      const log = await rows(ctx, 'SELECT actor,actor_role AS role,action,target_type,at FROM proctoring_audit_logs WHERE at>=$1 AND at<=$2 ORDER BY seq', [iso(start), iso(end)]); const byAction = {}; const byActor = {}; for (const l of log) { byAction[l.action] = (byAction[l.action] || 0) + 1; (byActor[l.actor] ||= { total: 0, roles: new Set() }); byActor[l.actor].total++; byActor[l.actor].roles.add(l.role); }
      const SENSITIVE = /^(policy\.|config\.|evidence\.(delete|export)|legalhold|privacy\.|break_glass|security\.|origin\.|seb\.|job\.replay|review\.export)/; const sensitive = log.filter((l) => SENSITIVE.test(l.action)); const chain = await ctx.svc.auditLog.verify();
      const body = { period: { from: iso(start), to: iso(end) }, entries: log.length, chainIntact: !!chain.ok, chainChecked: chain.checked ?? null, topActions: Object.entries(byAction).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([action, n]) => ({ action, count: n })), actors: Object.entries(byActor).map(([actor, v]) => ({ actor, total: v.total, roles: [...v.roles] })).sort((a, b) => b.total - a.total).slice(0, 25), sensitiveActions: sensitive.slice(-100).map((l) => ({ actor: l.actor, action: l.action, at: l.at })) };
      const digest = sha256(JSON.stringify(body)); const id = await put(ctx, 'b8_report_runs', { kind: 'audit', params: { from: iso(start), to: iso(end) }, result: { ...body, sha256: digest }, actor: p.userRef, at: nowIso(ctx) }); await audit(ctx, p, 'report.audit.generate', 'report', id, { entries: log.length }); return { id, sha256: digest, ...body };
    },
    async verify(p, id) { need(ctx, p, 'audit.view', 'report.view'); const r = await one(ctx, "SELECT result FROM b8_report_runs WHERE id=$1 AND kind='audit'", [id]); if (!r) throw notFound('No such report'); const { sha256: stored, ...body } = pj(r.result); return { id, stored, recomputed: sha256(JSON.stringify(body)), matches: stored === sha256(JSON.stringify(body)) }; },
  }),
);
