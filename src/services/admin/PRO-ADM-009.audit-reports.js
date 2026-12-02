import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-ADM-009', key: 'auditReports', name: 'Audit Reports', status: 'built' },
  (ctx) => ({
    /** Access-controlled record for institutional reviews: audit entries for a target/actor/period plus evidence access logs, with chain verification status. */
    async generate(principal, { targetType = null, targetId = null, actor = null, sinceMs = 0, untilMs = Date.now() + 86400000 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'audit.view')) throw forbidden('audit.view required');
      const rows = (await ctx.db.query('SELECT * FROM proctoring_audit_logs WHERE at >= $1 AND at <= $2 ORDER BY seq', [new Date(sinceMs).toISOString(), new Date(untilMs).toISOString()])).rows
        .filter((r) => (!targetType || r.target_type === targetType) && (!targetId || r.target_id === targetId) && (!actor || r.actor === actor));
      const access = (await ctx.db.query('SELECT * FROM proctoring_evidence_access_logs WHERE at >= $1 AND at <= $2 ORDER BY at', [new Date(sinceMs).toISOString(), new Date(untilMs).toISOString()])).rows
        .filter((r) => !actor || r.actor === actor).map((r) => ({ evidenceId: r.evidence_id, actor: r.actor, role: r.actor_role, action: r.action, purpose: r.purpose, allowed: !!r.allowed, at: ms(r.at) }));
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'audit.report', targetType: 'report', targetId: 'audit', details: { targetType, targetId, actor, count: rows.length } });
      return { generatedAt: ctx.clock.now(), generatedBy: principal.userRef, chain: await ctx.svc.auditLog.verify(), entries: rows.map((r) => ({ seq: Number(r.seq), at: ms(r.at), actor: r.actor, role: r.actor_role, action: r.action, target: `${r.target_type}:${r.target_id}`, details: pj(r.details) })), evidenceAccess: access,
        deniedAccessAttempts: access.filter((a) => !a.allowed).length };
    },
  }),
);
