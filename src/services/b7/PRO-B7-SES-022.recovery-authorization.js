import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { need, one, rows, put, nowIso, oneOf } from './_util.js';
import { iso, ms } from '../../kernel/util.js';

export const KINDS = ['reconnect', 'unlock', 'device_replace', 'restart_media'], TTL_MS = 15 * 60000;

export default defineService(
  { code: 'PRO-B7-SES-022', key: 'b7RecoveryAuth', name: 'Recovery Authorization', status: 'built' },
  (ctx) => ({
    /** Support asks for permission to help a candidate recover; support cannot approve their own request, and nothing happens until a supervisor or administrator approves. */
    async request(principal, sessionId, kind, reason) {
      need(ctx, principal, 'session.reconnect.assist'); oneOf(kind, KINDS, 'kind'); if (String(reason || '').trim().length < 10) throw badRequest('reason of at least 10 characters required'); if (!(await one(ctx, 'SELECT id FROM proctoring_sessions WHERE id=$1 AND institution_id=$2', [sessionId, principal.inst]))) throw notFound('No such session');
      const open = await one(ctx, "SELECT id FROM b7_recovery_grants WHERE session_id=$1 AND kind=$2 AND status IN ('requested','approved')", [sessionId, kind]); if (open) throw conflict('a request of this kind is already open', 'already_requested'); const id = await put(ctx, 'b7_recovery_grants', { session_id: sessionId, kind, requested_by: principal.userRef, reason: String(reason).slice(0, 400), status: 'requested', requested_at: nowIso(ctx) }); return { id, status: 'requested' };
    },
    async decide(principal, grantId, approve, note = '') {
      if (!ctx.svc.rbac.hasPermission(principal, 'session.resume') && !ctx.svc.rbac.hasPermission(principal, 'sessions.reconcile')) throw forbidden('Only a supervisor or administrator can decide recovery requests'); const g = await one(ctx, 'SELECT * FROM b7_recovery_grants WHERE id=$1', [grantId]); if (!g) throw notFound('No such request'); if (g.status !== 'requested') throw conflict(`request is ${g.status}`, 'not_pending'); if (g.requested_by === principal.userRef) throw forbidden('You cannot decide your own request', 'self_approval');
      await ctx.db.query('UPDATE b7_recovery_grants SET status=$1, approver=$2, decided_at=$3, expires_at=$4 WHERE id=$5', [approve ? 'approved' : 'denied', principal.userRef, nowIso(ctx), approve ? iso(ctx.clock.now() + TTL_MS) : null, grantId]); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: `recovery.${approve ? 'approved' : 'denied'}`, targetType: 'session', targetId: g.session_id, details: { kind: g.kind, requestedBy: g.requested_by, note: String(note).slice(0, 200) } }); return { status: approve ? 'approved' : 'denied', expiresInSec: approve ? TTL_MS / 1000 : null };
    },
    /** The recovery flow consumes an approved grant exactly once, within 15 minutes. */
    async consume(sessionId, kind, consumer) { const g = await one(ctx, "SELECT * FROM b7_recovery_grants WHERE session_id=$1 AND kind=$2 AND status='approved' ORDER BY decided_at DESC LIMIT 1", [sessionId, kind]); if (!g) throw forbidden('No approved recovery for this action', 'recovery_not_authorised'); if (ctx.clock.now() > ms(g.expires_at)) { await ctx.db.query("UPDATE b7_recovery_grants SET status='expired' WHERE id=$1", [g.id]); throw forbidden('Recovery approval has expired', 'recovery_expired'); } const u = await ctx.db.query("UPDATE b7_recovery_grants SET status='used', used_at=$1 WHERE id=$2 AND status='approved'", [nowIso(ctx), g.id]); if (!u.rowCount) throw forbidden('Recovery approval already used', 'recovery_used'); return { grantId: g.id, kind, consumer }; },
    async pending(principal) { if (!ctx.svc.rbac.hasPermission(principal, 'session.resume') && !ctx.svc.rbac.hasPermission(principal, 'sessions.reconcile')) throw forbidden('Supervisor or administrator only'); return rows(ctx, "SELECT id,session_id,kind,requested_by,reason,requested_at FROM b7_recovery_grants WHERE status='requested' ORDER BY requested_at"); },
  }),
);
