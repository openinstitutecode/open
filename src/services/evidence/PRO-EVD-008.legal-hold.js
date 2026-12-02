import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-EVD-008', key: 'legalHold', name: 'Legal Hold', status: 'built' },
  (ctx) => ({
    /**
     * A formally authorised hold (authority reference required) on a session, an item or an incident suspends routine
     * deletion for everything it covers. Evidence under hold is flagged on the row so retention jobs cannot miss it.
     */
    async place(principal, { scopeType, scopeRef, authorityRef, reason }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'legalhold.manage')) throw forbidden('legalhold.manage required');
      if (!['session', 'evidence', 'incident'].includes(scopeType)) throw badRequest('scopeType must be session, evidence or incident');
      if (!scopeRef || !authorityRef || !reason || reason.length < 10) throw badRequest('scopeRef, authorityRef and a reason (min 10 chars) are required');
      const id = uuid();
      await ctx.db.tx(async () => {
        await ctx.db.query('INSERT INTO legal_holds (id, institution_id, scope_type, scope_ref, authority_ref, reason, placed_by, placed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, principal.inst, scopeType, scopeRef, authorityRef, reason, principal.userRef, ctx.nowIso()]);
        await this._sync(scopeType, scopeRef);
      });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'legalhold.place', targetType: scopeType, targetId: scopeRef, details: { holdId: id, authorityRef, reason } });
      return { id };
    },

    async release(principal, holdId, reason) {
      if (!ctx.svc.rbac.hasPermission(principal, 'legalhold.manage')) throw forbidden('legalhold.manage required');
      if (!reason) throw badRequest('reason required');
      const h = (await ctx.db.query('SELECT * FROM legal_holds WHERE id=$1 AND institution_id=$2', [holdId, principal.inst])).rows[0];
      if (!h) throw notFound('hold not found');
      if (h.released_at) throw conflict('Hold already released');
      await ctx.db.tx(async () => {
        await ctx.db.query('UPDATE legal_holds SET released_at=$1, released_by=$2 WHERE id=$3', [ctx.nowIso(), principal.userRef, holdId]);
        await this._sync(h.scope_type, h.scope_ref);
      });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'legalhold.release', targetType: h.scope_type, targetId: h.scope_ref, details: { holdId, reason } });
      return { released: true };
    },

    /** Recompute evidence.legal_hold for everything a scope covers from the active holds (so overlapping holds behave correctly). */
    async _sync(scopeType, scopeRef) {
      let sessionIds = [];
      if (scopeType === 'session') sessionIds = [scopeRef];
      else if (scopeType === 'incident') sessionIds = (await ctx.db.query('SELECT session_id FROM proctoring_incidents WHERE id=$1', [scopeRef])).rows.map((r) => r.session_id);
      else sessionIds = [(await ctx.db.query('SELECT session_id FROM proctoring_evidence WHERE id=$1', [scopeRef])).rows[0]?.session_id].filter(Boolean);
      for (const sid of sessionIds) {
        const evs = (await ctx.db.query('SELECT id FROM proctoring_evidence WHERE session_id=$1', [sid])).rows;
        for (const e of evs) await ctx.db.query('UPDATE proctoring_evidence SET legal_hold=$1 WHERE id=$2', [(await this.isHeld(e.id, sid)) ? 1 : 0, e.id]);
      }
    },

    async isHeld(evidenceId, sessionId) {
      const holds = (await ctx.db.query('SELECT scope_type, scope_ref FROM legal_holds WHERE released_at IS NULL')).rows;
      if (holds.some((h) => (h.scope_type === 'session' && h.scope_ref === sessionId) || (h.scope_type === 'evidence' && h.scope_ref === evidenceId))) return true;
      const incs = (await ctx.db.query('SELECT DISTINCT incident_id FROM incident_links WHERE ref_type=$1 AND ref_id=$2', ['evidence', evidenceId])).rows.map((r) => r.incident_id);
      const sessInc = (await ctx.db.query('SELECT id FROM proctoring_incidents WHERE session_id=$1', [sessionId])).rows.map((r) => r.id);
      return holds.some((h) => h.scope_type === 'incident' && (incs.includes(h.scope_ref) || sessInc.includes(h.scope_ref)));
    },
  }),
);
