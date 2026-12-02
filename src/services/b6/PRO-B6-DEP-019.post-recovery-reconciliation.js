import { defineService } from '../../kernel/define.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-019', key: 'b6PostRecovery', name: 'Post-Recovery Reconciliation', status: 'built' },
  (ctx) => ({
    /** The checklist after any restore or outage, in order, each step independent so one failure does not hide the others: abandoned job leases, session states, evidence files against records, undelivered events, then integrity of what remains. */
    async run(principal, { repair = false } = {}) {
      need(ctx, principal, 'recovery.manage'); const S = ctx.svc; const steps = []; const step = async (name, fn) => { try { const r = await fn(); steps.push({ name, ok: true, result: r }); } catch (e) { steps.push({ name, ok: false, error: String(e.message).slice(0, 160) }); } };
      await step('release job leases held by workers that no longer exist', async () => S.b5JobLeases.reapExpired());
      await step('reconcile session states', async () => S.b5SessionReconcile.reconcile(principal));
      await step('compare evidence files with records', async () => S.storageReconciliation.check());
      await step('reconcile events and deliveries', async () => S.b5EventReconciliation.reconcile(principal, { sinceDays: 7, repair }));
      await step('verify sealed evidence hashes (sample)', async () => S.evidenceIntegrity?.sweep({ limit: 50 }));
      await step('verify the audit chain', async () => S.auditLog.verify?.());
      await step('cross-table consistency', async () => S.b5ConsistencyMonitoring?.run?.() ?? S.b5OrphanedRecords?.scan?.());
      const problems = steps.filter((s) => !s.ok); const flagged = steps.filter((s) => s.ok && s.result && (s.result.missing?.length || s.result.orphans?.length || s.result.ok === false || s.result.failures?.length)).map((s) => s.name);
      return { ok: !problems.length && !flagged.length, steps: steps.map((s) => ({ name: s.name, ok: s.ok, error: s.error || null })), needsAttention: [...problems.map((p) => p.name), ...flagged] };
    },
  }),
);
