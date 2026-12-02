import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { loadIncident } from '../../kernel/loaders.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-INC-008', key: 'b5Coi', name: 'Conflict-of-Interest Declaration', status: 'built' },
  (ctx) => ({
    /** One immutable declaration per reviewer per case. A declared conflict permanently bars that reviewer from the case. */
    async declare(principal, incidentId, { hasConflict, detail }) {
      need(ctx, principal, 'incident.coi'); const inc = await loadIncident(ctx, incidentId, principal.inst);
      if (typeof hasConflict !== 'boolean') throw badRequest('hasConflict must be true or false'); if (hasConflict && (!detail || String(detail).trim().length < 10)) throw badRequest('describe the conflict (at least 10 characters)');
      const ex = (await ctx.db.query('SELECT has_conflict FROM b5_coi_declarations WHERE incident_id=$1 AND reviewer=$2', [inc.id, principal.userRef])).rows[0]; if (ex) throw conflict('You have already declared for this case; declarations cannot be changed', 'already_declared');
      await ctx.db.query('INSERT INTO b5_coi_declarations (id,incident_id,reviewer,has_conflict,detail,at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), inc.id, principal.userRef, hasConflict ? 1 : 0, hasConflict ? clean(detail, 400) : null, iso(ctx.clock.now())]);
      await auditAs(ctx, principal, 'incident.coi.declare', 'incident', inc.id, { hasConflict });
      return { incidentId: inc.id, hasConflict };
    },
    async status(incidentId, reviewer) { const r = (await ctx.db.query('SELECT has_conflict FROM b5_coi_declarations WHERE incident_id=$1 AND reviewer=$2', [incidentId, reviewer])).rows[0]; return r ? { declared: true, hasConflict: !!Number(r.has_conflict) } : { declared: false }; },
    /** Called before a finding or decision is recorded. Enforced when PROCTOR_REQUIRE_COI=1 (off by default so existing deployments keep working until they opt in). A declared conflict always blocks. */
    async assertCleared(incidentId, reviewer) {
      const s = await this.status(incidentId, reviewer);
      if (s.declared && s.hasConflict) throw forbidden('You declared a conflict of interest on this case', 'coi_conflict');
      if (ctx.config.b5.requireCoi && !s.declared) throw forbidden('Declare any conflict of interest on this case before acting on it', 'coi_declaration_required');
    },
  }),
);
