import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-020', key: 'b8AdmDeletion', name: "Deletion Verification Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p, { days = 30 } = {}) {
      need(ctx, p, 'retention.manage', 'privacy.manage', 'admin.console'); const since = iso(ctx.clock.now() - Math.min(365, Math.max(1, Number(days) || 30)) * DAY); const certs = await rows(ctx, 'SELECT id,evidence_id,session_id,outcome,created_at FROM deletion_certificates WHERE created_at>=$1 ORDER BY created_at DESC', [since]); const stuck = await rows(ctx, "SELECT e.id,e.kind,e.session_id FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1 AND e.state='delete_failed'", [p.inst]);
      const noCert = await rows(ctx, "SELECT e.id,e.kind FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1 AND e.state='deleted' AND NOT EXISTS (SELECT 1 FROM deletion_certificates d WHERE d.evidence_id=e.id)", [p.inst]); return { period: { since }, certificates: { verified: certs.filter((c) => c.outcome === 'verified').length, failed: certs.filter((c) => c.outcome === 'failed').length }, failedDeletions: stuck, deletedWithoutCertificate: noCert, recentFailures: certs.filter((c) => c.outcome === 'failed').slice(0, 20), healthy: !stuck.length && !noCert.length && !certs.some((c) => c.outcome === 'failed') };
    },
  }),
);
