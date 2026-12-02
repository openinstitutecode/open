import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { one, rows } from './_util.js';

export default defineService(
  { code: 'PRO-B7-INC-020', key: 'b7AppealPreservation', name: 'Evidence Preservation During Appeal', status: 'built' },
  (ctx) => ({
    /** While an appeal is open, everything the case relies on must stay: a legal hold is placed on the case, so retention deletion cannot remove its evidence mid-appeal. Idempotent: an existing hold is reused. */
    async ensure(incidentId) {
      const inc = await one(ctx, 'SELECT id,institution_id,session_id,case_no FROM proctoring_incidents WHERE id=$1', [incidentId]); if (!inc) throw notFound('No such incident'); const existing = await one(ctx, "SELECT id FROM legal_holds WHERE scope_type='incident' AND scope_ref=$1 AND released_at IS NULL", [incidentId]); if (existing) return { held: true, holdId: existing.id, created: false };
      const sys = { userRef: 'system:appeal-preservation', roles: ['admin'], inst: inc.institution_id }; const h = await ctx.svc.legalHold.place(sys, { scopeType: 'incident', scopeRef: incidentId, authorityRef: `appeal:${inc.case_no}`, reason: 'Appeal open: preserve all evidence relied on in the case' }); return { held: true, holdId: h.id || h.holdId, created: true };
    },
    /** After the appeal outcome is recorded (and no other basis for holding exists), releases only the hold this service placed. */
    async release(incidentId) {
      const h = await one(ctx, "SELECT id,authority_ref,institution_id FROM legal_holds WHERE scope_type='incident' AND scope_ref=$1 AND released_at IS NULL AND authority_ref LIKE 'appeal:%'", [incidentId]); if (!h) return { released: false, reason: 'no appeal hold' }; const open = await rows(ctx, "SELECT v.id FROM proctoring_incident_reviews v WHERE v.incident_id=$1 AND v.kind='appeal' AND NOT EXISTS (SELECT 1 FROM proctoring_incident_reviews o WHERE o.incident_id=v.incident_id AND o.kind='appeal_outcome' AND o.created_at >= v.created_at)", [incidentId]); if (open.length) return { released: false, reason: 'appeal still open' };
      await ctx.svc.legalHold.release({ userRef: 'system:appeal-preservation', roles: ['admin'], inst: h.institution_id }, h.id, 'Appeal concluded'); return { released: true };
    },
    async status(incidentId) { const h = await one(ctx, "SELECT id,placed_at FROM legal_holds WHERE scope_type='incident' AND scope_ref=$1 AND released_at IS NULL", [incidentId]); return { held: !!h, holdId: h?.id || null, since: h?.placed_at || null }; },
  }),
);
