import { defineService } from '../../kernel/define.js';
import { need, rows, count, pct } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-OBS-011', key: 'b7UploadMonitoring', name: 'Upload Failure Monitoring', status: 'built' },
  (ctx) => ({
    /** Uploads that stopped moving, completion ratio over a window, quarantine and hash-mismatch counts. A stalled upload is one still "uploading" that has received no more bytes for the stall period (the row has no per-chunk timestamp, so age since creation is used and the claim is stated as such). */
    async report(principal, { windowMs = 24 * 3600000, stallMs = 30 * 60000 } = {}) {
      need(ctx, principal, 'report.view'); const since = iso(ctx.clock.now() - windowMs); const total = await count(ctx, 'SELECT COUNT(*) AS n FROM proctoring_evidence WHERE created_at >= $1', [since]); const sealed = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_evidence WHERE created_at >= $1 AND state='sealed'", [since]);
      const stalled = await rows(ctx, "SELECT id,session_id,kind,expected_bytes,received_bytes,created_at FROM proctoring_evidence WHERE state='uploading' AND created_at < $1 ORDER BY created_at LIMIT 100", [iso(ctx.clock.now() - stallMs)]); const quarantined = await count(ctx, "SELECT COUNT(*) AS n FROM b6_quarantine WHERE state='quarantined'"); const deleteFailed = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_evidence WHERE state='delete_failed'");
      const incomplete = stalled.filter((x) => Number(x.received_bytes) < Number(x.expected_bytes)).length; const ratio = pct(sealed, total);
      const raise = stalled.length >= 5 || (total >= 20 && ratio < 90); if (raise) await ctx.svc.opsAlerts?.raise('upload_failures', 'evidence', { stalled: stalled.length, completionPercent: ratio }).catch(() => {});
      return { windowHours: windowMs / 3600000, started: total, sealed, completionPercent: ratio, stalled: stalled.map((x) => ({ id: x.id, sessionId: x.session_id, kind: x.kind, receivedPercent: pct(Number(x.received_bytes), Number(x.expected_bytes)), since: x.created_at })), stalledIncomplete: incomplete, quarantined, deleteFailed, alertRaised: raise };
    },
  }),
);
