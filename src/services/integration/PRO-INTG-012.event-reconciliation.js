import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INTG-012', key: 'eventReconciliation', name: 'Integration Event Reconciliation', status: 'built' },
  (ctx) => ({
    /**
     * Finds outbound events that never arrived: pending rows past due by >10 minutes (worker stalled), failed rows still retrying and dead letters.
     * `requeueDead` gives dead letters a fresh attempt budget (same idempotency key, so the portal can de-duplicate a late first delivery).
     */
    async report() {
      const now = ctx.clock.now();
      const rows = (await ctx.db.query("SELECT id, kind, status, attempts, next_attempt_at, last_error, created_at, payload FROM integration_outbox WHERE status <> 'delivered' ORDER BY created_at")).rows;
      const stalled = rows.filter((r) => r.status === 'pending' && now - ms(r.next_attempt_at) > 600000);
      return {
        undelivered: rows.length,
        stalled: stalled.map((r) => r.id),
        retrying: rows.filter((r) => r.status === 'failed').map((r) => ({ id: r.id, attempts: Number(r.attempts), lastError: r.last_error })),
        dead: rows.filter((r) => r.status === 'dead').map((r) => ({ id: r.id, kind: r.kind, lastError: r.last_error, ageMs: now - ms(r.created_at) })),
        oldestUndeliveredAgeMs: rows.length ? now - Math.min(...rows.map((r) => ms(r.created_at))) : 0,
      };
    },
    async requeueDead(principal) {
      if (!ctx.svc.rbac.hasPermission(principal, 'ops.manage')) throw forbidden('ops.manage required');
      const r = await ctx.db.query("UPDATE integration_outbox SET status='pending', attempts=0, next_attempt_at=$1, last_error=NULL WHERE status='dead'", [iso(ctx.clock.now())]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'outbox.requeue_dead', targetType: 'outbox', targetId: 'all', details: { count: r.rowCount } });
      return { requeued: r.rowCount };
    },
    /** Duplicate inbound/outbound intents are impossible by construction (UNIQUE idempotency_key); this proves it for the audit. */
    async duplicateKeys() {
      return (await ctx.db.query('SELECT idempotency_key, COUNT(*) AS n FROM integration_outbox GROUP BY idempotency_key HAVING COUNT(*) > 1')).rows;
    },
  }),
);
