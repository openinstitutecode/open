import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { loadIncident, setIncident } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-RUL-007', key: 'caseAssignment', name: 'Incident Assignment', status: 'built' },
  (ctx) => ({
    async assign(principal, incidentId, assignee) {
      if (!ctx.svc.rbac.hasPermission(principal, 'incident.manage')) throw badRequest('incident.manage required');
      if (!assignee) throw badRequest('assignee required');
      const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (['closed'].includes(inc.status)) throw conflict('Case is closed');
      if (inc.opened_by === assignee && inc.classification === 'integrity_concern') {
        throw conflict('An integrity case should be reviewed by someone other than the person who opened it', 'conflict_of_interest');
      }
      const status = inc.status === 'open' ? 'assigned' : inc.status;
      await setIncident(ctx, incidentId, { assignee, status });
      await ctx.svc.caseAudit.add(incidentId, { kind: 'assignment', actor: principal.userRef, role: principal.roles[0], outcome: assignee, data: { previous: inc.assignee } });
      return { id: incidentId, assignee, status };
    },
    async myCases(principal) {
      return (await ctx.db.query("SELECT id, case_no, classification, status, summary, created_at FROM proctoring_incidents WHERE assignee=$1 AND institution_id=$2 AND status <> 'closed' ORDER BY created_at", [principal.userRef, principal.inst])).rows;
    },
  }),
);
