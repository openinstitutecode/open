import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { one, rows, put, nowIso, oneOf } from './_util.js';
import { sessionFor, limited } from './_support.js';
import { j } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-SUP-010', key: 'b7SupEscalation', name: 'Engineering Escalation', status: 'blackbox', limitations: 'Escalation, the automatic diagnostic snapshot and the helpdesk hand-off (queued in the outbox) are tested through the API; no real helpdesk received a ticket and the browser page was NOT opened.' },
  (ctx) => ({
    /** Escalates to engineering with a diagnostic snapshot attached automatically (limited session view, connectivity findings, upload problems, integration state) so nobody has to be asked for details again. */
    async create(principal, { ticketRef, sessionId = null, severity = 'medium', summary }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); oneOf(severity, ['low', 'medium', 'high', 'critical'], 'severity'); if (!/^[\w.-]{3,40}$/.test(String(ticketRef || ''))) throw badRequest('ticketRef must be 3-40 characters of letters, digits . _ -'); if (String(summary || '').trim().length < 10) throw badRequest('summary of at least 10 characters required');
      let snapshot = { at: nowIso(ctx) }; if (sessionId) { const s = await sessionFor(ctx, principal, sessionId); snapshot = { at: nowIso(ctx), session: limited(s), connectivity: await ctx.svc.b7SupConnectivity.diagnose(principal, sessionId), uploads: await ctx.svc.b7SupUploads.diagnose(principal, sessionId), integration: await ctx.svc.b7SupIntegration.forSession(principal, sessionId) }; }
      const id = await put(ctx, 'b7_support_escalations', { ticket_ref: ticketRef, session_id: sessionId, severity, summary: String(summary).slice(0, 500), diagnostics: snapshot, status: 'open', created_by: principal.userRef, created_at: nowIso(ctx) });
      await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:helpdesk', payload: { type: 'support_escalation', ticketRef, severity, summary: String(summary).slice(0, 300), sessionId }, idempotencyKey: `support.escalation:${id}` }); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'support.escalated', targetType: 'ticket', targetId: ticketRef, details: { severity, sessionId, escalationId: id } }); return { id, status: 'open' };
    },
    async list(principal, { status = null } = {}) { if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); return rows(ctx, `SELECT id,ticket_ref,session_id,severity,summary,status,created_by,created_at,resolved_at FROM b7_support_escalations ${status ? 'WHERE status=$1' : ''} ORDER BY created_at DESC LIMIT 100`, status ? [status] : []); },
    async diagnostics(principal, id) { if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const r = await one(ctx, 'SELECT * FROM b7_support_escalations WHERE id=$1', [id]); if (!r) throw notFound('No such escalation'); return { ...r, diagnostics: JSON.parse(r.diagnostics) }; },
    /** Engineering (administrator) acknowledges and resolves. */
    async update(principal, id, status) { if (!ctx.svc.rbac.hasPermission(principal, 'ops.manage')) throw forbidden('ops.manage required'); oneOf(status, ['acknowledged', 'resolved'], 'status'); const r = await ctx.db.query("UPDATE b7_support_escalations SET status=$1, resolved_at=$2 WHERE id=$3 AND status <> 'resolved'", [status, status === 'resolved' ? nowIso(ctx) : null, id]); if (!r.rowCount) throw conflict('escalation unknown or already resolved'); return { id, status }; },
    _j: j,
  }),
);
