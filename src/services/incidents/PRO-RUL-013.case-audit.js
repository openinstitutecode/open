import { defineService } from '../../kernel/define.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-RUL-013', key: 'caseAudit', name: 'Case Audit History', status: 'built' },
  (ctx) => ({
    /** Writes the case-level history row and mirrors it into the global hash-chained audit log. */
    async add(incidentId, { kind, actor, role, outcome = null, rationale = null, data = null }) {
      await ctx.db.query(
        'INSERT INTO proctoring_incident_reviews (id, incident_id, kind, actor, actor_role, outcome, rationale, data, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [uuid(), incidentId, kind, actor, role, outcome, rationale, data ? j(data) : null, ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor, role, action: `incident.${kind}`, targetType: 'incident', targetId: incidentId, details: { outcome, rationale, ...(data || {}) } });
    },
    async history(incidentId) {
      return (await ctx.db.query('SELECT * FROM proctoring_incident_reviews WHERE incident_id=$1 ORDER BY created_at, id', [incidentId])).rows
        .map((r) => ({ id: r.id, kind: r.kind, actor: r.actor, role: r.actor_role, outcome: r.outcome, rationale: r.rationale, data: pj(r.data), at: ms(r.created_at) }));
    },
  }),
);
