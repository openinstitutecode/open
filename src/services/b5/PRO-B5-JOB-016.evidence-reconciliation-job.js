import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { registerHandler } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-016', key: 'b5JobEvidenceReconcile', name: 'Evidence Reconciliation Jobs', status: 'built' },
  (ctx) => {
    registerHandler(ctx, { type: 'evidence.reconcile', priority: 8, timeoutMs: 5 * 60000, expectedMs: 60000, maxAttempts: 3, concurrency: 1,
      fn: async (_p, api) => {
        await api.progress(20, 'comparing database and storage');
        const r = await ctx.svc.storageReconciliation.check();
        const stale = (await ctx.db.query("SELECT id, session_id FROM proctoring_evidence WHERE state='uploading' AND created_at < $1 AND created_at >= $2 LIMIT 200", [iso(ctx.clock.now() - 3600000), iso(ctx.clock.now() - 24 * 3600000)])).rows;
        const finding = { missingFiles: r.missing.length, orphanObjects: r.orphans.length, incompleteUploads: stale.length };
        if (finding.missingFiles || finding.orphanObjects) await ctx.svc.opsAlerts.raise('evidence_reconciliation', 'evidence-reconcile', finding).catch(() => {});
        return { ...finding, incompleteUploadIds: stale.map((x) => x.id).slice(0, 50) };
      } });
    return { type: 'evidence.reconcile' };
  },
);
