import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { ms, uuid } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-LIVE-014', key: 'pauseRequests', name: 'Pause Request Handling', status: 'built' },
  (ctx) => ({
    /** Candidate asks to pause. The server evaluates the frozen pause rules first; an impossible request is refused immediately. */
    async request(principal, sessionId, { kind = 'technical', reason }) {
      const s0 = await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
      const s = await loadSession(ctx, s0.id);
      if (!['technical', 'accessibility', 'welfare'].includes(kind)) throw badRequest('kind must be technical, accessibility or welfare');
      if (!reason || reason.trim().length < 3) throw badRequest('reason required');
      const rule = ctx.svc.pauseRules.evaluate(s, kind);
      if (!rule.allowed) throw conflict(`A pause is not available: ${rule.reason}`, rule.reason);
      const pending = (await ctx.db.query("SELECT id FROM pause_requests WHERE session_id=$1 AND status='pending'", [sessionId])).rows[0];
      if (pending) return { id: pending.id, duplicate: true };
      const id = uuid();
      await ctx.db.query("INSERT INTO pause_requests (id, session_id, kind, reason, status, requested_at) VALUES ($1,$2,$3,$4,'pending',$5)", [id, sessionId, kind, reason.trim(), ctx.nowIso()]);
      await ctx.record(sessionId, { type: 'pause_requested', payload: { requestId: id, kind, reason: reason.trim() } });
      return { id, maxMinutes: rule.maxMinutes };
    },

    /** An authorised invigilator/supervisor approves or denies; approval starts the pause through the rules service. */
    async decide(principal, requestId, { approve, note = null }) {
      const r = (await ctx.db.query('SELECT * FROM pause_requests WHERE id=$1', [requestId])).rows[0];
      if (!r) throw notFound('pause request not found');
      await ctx.svc.rbac.authorize(principal, 'pause.decide', { sessionId: r.session_id });
      if (r.status !== 'pending') throw conflict(`Request already ${r.status}`);
      if (!approve && (!note || note.length < 3)) throw badRequest('A denial needs a note');
      let started = null;
      if (approve) {
        const s = await loadSession(ctx, r.session_id);
        const rule = ctx.svc.pauseRules.evaluate(s, r.kind);
        if (!rule.allowed) throw conflict(`A pause is no longer possible: ${rule.reason}`, rule.reason);
        started = await ctx.svc.pauseRules.begin(r.session_id, { kind: r.kind });
      }
      await ctx.db.query('UPDATE pause_requests SET status=$1, decided_by=$2, decided_at=$3, decision_note=$4 WHERE id=$5', [approve ? 'approved' : 'denied', principal.userRef, ctx.nowIso(), note, requestId]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: approve ? 'pause.approve' : 'pause.deny', targetType: 'session', targetId: r.session_id, details: { requestId, kind: r.kind, note } });
      return { requestId, status: approve ? 'approved' : 'denied', started: !!started };
    },

    async pending(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'pause.decide', { sessionId });
      return (await ctx.db.query("SELECT * FROM pause_requests WHERE session_id=$1 AND status='pending'", [sessionId])).rows.map((r) => ({ id: r.id, kind: r.kind, reason: r.reason, requestedAt: ms(r.requested_at) }));
    },
  }),
);
