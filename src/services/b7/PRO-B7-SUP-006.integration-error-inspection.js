import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { rows } from './_util.js';
import { sessionFor } from './_support.js';
import { classify } from './PRO-B7-INT-022.integration-failure-reporting.js';

export default defineService(
  { code: 'PRO-B7-SUP-006', key: 'b7SupIntegration', name: 'Integration Error Inspection', status: 'blackbox', limitations: 'Inspection is tested through the API with seeded outbox rows; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** What happened to messages sent to the portal about a session: queued, delivered or failing, with a plain cause. The message bodies, signatures and target addresses are never shown. */
    async forSession(principal, sessionId) {
      await sessionFor(ctx, principal, sessionId); const r = await rows(ctx, "SELECT kind,status,attempts,last_error,created_at,delivered_at,next_attempt_at FROM integration_outbox WHERE idempotency_key LIKE $1 ORDER BY created_at DESC LIMIT 50", [`%${sessionId}%`]); const items = r.map((x) => ({ kind: x.kind, status: x.status, attempts: Number(x.attempts), cause: x.last_error ? classify(x.last_error) : null, createdAt: x.created_at, deliveredAt: x.delivered_at, nextAttemptAt: x.next_attempt_at }));
      return { sessionId, items, delivered: items.filter((i) => i.status === 'delivered').length, failing: items.filter((i) => ['failed', 'dead'].includes(i.status)).length, pending: items.filter((i) => i.status === 'pending').length, advice: items.some((i) => i.status === 'dead') ? 'Delivery to the portal gave up. Escalate to engineering with this session id.' : items.some((i) => i.status === 'failed') ? 'Delivery is being retried automatically.' : null };
    },
    /** Platform-wide counts by cause (no identifiers) so support can tell "one candidate" from "the portal is down". */
    async overview(principal) { if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const r = await rows(ctx, "SELECT status, last_error FROM integration_outbox WHERE status IN ('failed','dead') AND created_at >= $1", [new Date(ctx.clock.now() - 24 * 3600000).toISOString()]); const by = {}; for (const x of r) { const c = classify(x.last_error); by[c] = (by[c] || 0) + 1; } return { last24h: r.length, byCause: by, widespread: r.length >= 10 }; },
  }),
);
