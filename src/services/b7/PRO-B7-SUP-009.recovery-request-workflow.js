import { defineService } from '../../kernel/define.js';
import { rows } from './_util.js';
import { sessionFor } from './_support.js';

export default defineService(
  { code: 'PRO-B7-SUP-009', key: 'b7SupRecovery', name: 'Support Recovery Request Workflow', status: 'blackbox', limitations: 'The request and status workflow is tested through the API; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** Support raises a recovery request for a session (reconnect, unlock, replace a device, restart media). A supervisor decides; support sees the outcome and how long the approval lasts. */
    async request(principal, sessionId, kind, reason) { await sessionFor(ctx, principal, sessionId); return ctx.svc.b7RecoveryAuth.request(principal, sessionId, kind, reason); },
    async mine(principal, sessionId = null) { await sessionFor(ctx, principal, sessionId || (await rows(ctx, 'SELECT id FROM proctoring_sessions WHERE institution_id=$1 LIMIT 1', [principal.inst]))[0]?.id || 'none').catch(() => null); const r = await rows(ctx, `SELECT g.id,g.session_id,g.kind,g.status,g.reason,g.requested_at,g.decided_at,g.expires_at FROM b7_recovery_grants g JOIN proctoring_sessions s ON s.id=g.session_id WHERE s.institution_id=$1 AND g.requested_by=$2 ${sessionId ? 'AND g.session_id=$3' : ''} ORDER BY g.requested_at DESC LIMIT 50`, sessionId ? [principal.inst, principal.userRef, sessionId] : [principal.inst, principal.userRef]); return { requests: r }; },
  }),
);
