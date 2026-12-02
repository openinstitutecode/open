import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { rows } from './_util.js';

export default defineService(
  { code: 'PRO-B7-SUP-013', key: 'b7SupAudit', name: 'Support Action Audit', status: 'blackbox', limitations: 'Recording and the audit query are tested through the API; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** Every support console view of a session or candidate is written to the tamper-evident audit log with the reason it was opened, so support access to candidate data is itself reviewable. */
    async record(principal, action, targetType, targetId, details = {}) { if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: `support.${String(action).replace(/[^a-z_]/g, '').slice(0, 40)}`, targetType, targetId: String(targetId).slice(0, 80), details }); return { recorded: true }; },
    /** A support person sees only their own actions; an administrator with audit access sees everyone's. */
    async list(principal, { limit = 100, actor = null } = {}) {
      const isAuditor = ctx.svc.rbac.hasPermission(principal, 'audit.view'); if (!isAuditor && !ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const who = isAuditor ? actor : principal.userRef;
      const r = await rows(ctx, `SELECT actor,actor_role,action,target_type,target_id,at FROM proctoring_audit_logs WHERE action LIKE 'support.%' ${who ? 'AND actor=$2' : ''} ORDER BY seq DESC LIMIT $1`, who ? [Math.min(500, limit), who] : [Math.min(500, limit)]); return { scope: isAuditor ? 'all_support' : 'own', actions: r };
    },
    /** Who looked at which candidates most, for an administrator: frequent lookups of the same candidate by different people, or very many lookups by one person, deserve a question. */
    async patterns(principal) { if (!ctx.svc.rbac.hasPermission(principal, 'audit.view')) throw forbidden('audit.view required'); const byActor = await rows(ctx, "SELECT actor, COUNT(*) AS n FROM proctoring_audit_logs WHERE action LIKE 'support.view%' GROUP BY actor ORDER BY COUNT(*) DESC LIMIT 10"); const byTarget = await rows(ctx, "SELECT target_id, COUNT(DISTINCT actor) AS people, COUNT(*) AS n FROM proctoring_audit_logs WHERE action LIKE 'support.view%' GROUP BY target_id HAVING COUNT(DISTINCT actor) >= 3 ORDER BY COUNT(*) DESC LIMIT 10"); return { busiestViewers: byActor.map((x) => ({ actor: x.actor, views: Number(x.n) })), widelyViewedTargets: byTarget.map((x) => ({ target: x.target_id, people: Number(x.people), views: Number(x.n) })) }; },
  }),
);
