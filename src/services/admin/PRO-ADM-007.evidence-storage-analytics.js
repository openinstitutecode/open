import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import { requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-007', key: 'storageAnalytics', name: 'Evidence Storage Analytics', status: 'built' },
  (ctx) => ({
    async report(principal) {
      requireReport(ctx, principal);
      const rows = (await ctx.db.query("SELECT e.kind, e.state, e.size_bytes, e.retention_until, e.legal_hold, e.deleted_at FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1", [principal.inst])).rows;
      const byKind = {};
      for (const r of rows) { const k = (byKind[r.kind] ||= { items: 0, bytes: 0 }); if (r.state === 'sealed') { k.items++; k.bytes += Number(r.size_bytes || 0); } }
      const now = ctx.clock.now();
      const sealed = rows.filter((r) => r.state === 'sealed');
      return {
        totalBytes: sealed.reduce((a, r) => a + Number(r.size_bytes || 0), 0), byKind,
        pendingDeletion: sealed.filter((r) => ms(r.retention_until) <= now && !r.legal_hold).length, onLegalHold: sealed.filter((r) => r.legal_hold).length,
        deleted: rows.filter((r) => r.state === 'deleted').length, deleteFailed: rows.filter((r) => r.state === 'delete_failed').length,
        incompleteUploads: rows.filter((r) => r.state === 'uploading').length,
        reconciliation: await ctx.svc.storageReconciliation.check(),
      };
    },
  }),
);
