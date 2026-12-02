import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

const PREFIXES = ['policy.', 'rollout.', 'retention.', 'legalhold.', 'legal_hold.', 'seb.key', 'pia.', 'accommodation.', 'role.', 'config.', 'outbox.', 'privacy.'];

export default defineService(
  { code: 'PRO-SEC-023', key: 'changeHistory', name: 'Administrative Change History', status: 'built' },
  (ctx) => ({
    /** Every administrative change (policy, rollout, retention, legal hold, SEB keys, PIA, accommodation, privacy handling) in time order, from the tamper-evident audit log. */
    async list(principal, { sinceMs = 0, actor = null, limit = 500 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'audit.view')) throw forbidden('audit.view required');
      const rows = (await ctx.db.query('SELECT * FROM proctoring_audit_logs WHERE at >= $1 ORDER BY seq DESC LIMIT $2', [new Date(sinceMs).toISOString(), limit * 4])).rows;
      return rows.filter((r) => PREFIXES.some((p) => r.action.startsWith(p)) && (!actor || r.actor === actor)).slice(0, limit)
        .map((r) => ({ seq: Number(r.seq), at: ms(r.at), actor: r.actor, role: r.actor_role, action: r.action, target: `${r.target_type}:${r.target_id}`, details: pj(r.details) }));
    },
    /** True if the audit chain is intact, so the history above can be relied on. */
    async verified() { return ctx.svc.auditLog.verify(); },
  }),
);
