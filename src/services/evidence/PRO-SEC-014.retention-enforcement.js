import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SEC-014', key: 'retentionEnforcement', name: 'Retention Enforcement', status: 'built' },
  (ctx) => ({
    /** Deletes every sealed (or abandoned-upload) item past its retention date that is not under legal hold. */
    async sweep({ limit = 200 } = {}) {
      const now = ctx.nowIso();
      const due = (await ctx.db.query(
        "SELECT id, state, created_at FROM proctoring_evidence WHERE state IN ('sealed','delete_failed') AND retention_until < $1 AND legal_hold = 0 ORDER BY retention_until LIMIT $2", [now, limit])).rows;
      const stale = (await ctx.db.query(
        "SELECT id FROM proctoring_evidence WHERE state='uploading' AND created_at < $1 LIMIT $2", [new Date(ctx.clock.now() - 24 * 3600000).toISOString(), limit])).rows;
      const out = { deleted: 0, heldSkipped: 0, failed: 0, abandonedUploads: 0 };
      for (const r of due) {
        const d = await ctx.svc.deletion.deleteEvidence(r.id, { reason: 'retention period expired' });
        if (d.deleted) out.deleted++; else if (d.reason === 'legal_hold') out.heldSkipped++; else out.failed++;
      }
      for (const r of stale) {
        const d = await ctx.svc.deletion.deleteEvidence(r.id, { reason: 'incomplete upload abandoned for 24h' });
        if (d.deleted) out.abandonedUploads++;
      }
      return out;
    },
  }),
);
