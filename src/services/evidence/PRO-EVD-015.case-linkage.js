import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { loadIncident } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-EVD-015', key: 'caseLinkage', name: 'Investigation Case Linkage', status: 'built' },
  (ctx) => ({
    /** Adds an event, alert or sealed evidence item to an existing open case. The item must belong to the case's session. */
    async link(principal, incidentId, { refType, refId }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'incident.manage') && !ctx.svc.rbac.hasPermission(principal, 'incident.open')) throw badRequest('incident permission required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (inc.status === 'closed') throw conflict('Case is closed');
      const table = { event: 'proctoring_events', alert: 'proctoring_alerts', evidence: 'proctoring_evidence' }[refType];
      if (!table) throw badRequest('refType must be event, alert or evidence');
      const row = (await ctx.db.query(`SELECT id${refType === 'evidence' ? ', state' : ''} FROM ${table} WHERE id=$1 AND session_id=$2`, [refId, inc.session_id])).rows[0];
      if (!row) throw badRequest(`${refType} is not part of the case's session`);
      if (refType === 'evidence' && row.state !== 'sealed') throw conflict('Only sealed evidence can be linked');
      try { await ctx.db.query('INSERT INTO incident_links (incident_id, ref_type, ref_id) VALUES ($1,$2,$3)', [incidentId, refType, refId]); }
      catch (e) { if (ctx.db.isUniqueViolation(e)) return { linked: false, duplicate: true }; throw e; }
      await ctx.svc.caseAudit.add(incidentId, { kind: 'status', actor: principal.userRef, role: principal.roles[0], outcome: 'link_added', data: { refType, refId } });
      if (refType === 'evidence') await ctx.svc.legalHold._sync('incident', incidentId);
      return { linked: true };
    },
    async links(incidentId) {
      return (await ctx.db.query('SELECT ref_type, ref_id FROM incident_links WHERE incident_id=$1', [incidentId])).rows.map((r) => ({ refType: r.ref_type, refId: r.ref_id }));
    },
  }),
);
