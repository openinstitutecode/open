import { defineService } from '../../kernel/define.js';
import { recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B5-DB-019', key: 'b5Consistency', name: 'Data Consistency Monitoring', status: 'built' },
  (ctx) => ({
    /** Evidence, incident, event and notification state that contradicts itself. (Session-versus-submission consistency is PRO-B5-SES-021.) */
    async check(runBy = 'system') {
      const findings = [];
      const q = async (kind, sql, note) => { const rows = (await ctx.db.query(sql)).rows; if (rows.length) findings.push({ kind, count: rows.length, ids: rows.slice(0, 20).map((r) => r.id), note }); };
      await q('sealed_without_hash', "SELECT id FROM proctoring_evidence WHERE state='sealed' AND (sha256 IS NULL OR sha256='') LIMIT 200", 'sealed evidence must carry a SHA-256');
      await q('deleted_without_proof', "SELECT id FROM proctoring_evidence WHERE state='deleted' AND (deleted_at IS NULL OR deletion_proof IS NULL) LIMIT 200", 'deleted evidence must carry a deletion proof');
      await q('legal_hold_on_deleted', "SELECT id FROM proctoring_evidence WHERE state='deleted' AND legal_hold=1 LIMIT 200", 'evidence deleted while under legal hold');
      await q('incident_link_to_missing_evidence', "SELECT l.incident_id AS id FROM incident_links l LEFT JOIN proctoring_evidence e ON e.id=l.ref_id WHERE l.ref_type='evidence' AND e.id IS NULL LIMIT 200", 'incident links to evidence that does not exist');
      await q('delivered_without_inbox', "SELECT d.event_id AS id FROM b5_event_deliveries d LEFT JOIN b5_event_inbox i ON i.event_id=d.event_id AND i.consumer=d.consumer WHERE d.status='delivered' AND i.event_id IS NULL LIMIT 200", 'delivery marked delivered but the consumer inbox has no record');
      await q('sent_without_attempt', "SELECT id FROM b5_notifications WHERE status IN ('sent','delivered') AND attempts=0 LIMIT 200", 'notification reported sent with no attempt');
      await q('job_succeeded_without_attempt', "SELECT j.id FROM b5_jobs j LEFT JOIN b5_job_attempts a ON a.job_id=j.id AND a.outcome='succeeded' WHERE j.status='succeeded' AND a.id IS NULL LIMIT 200", 'job succeeded with no recorded successful attempt');
      const runId = await recordRun(ctx, 'consistency', findings, runBy); return { ok: findings.length === 0, runId, findings };
    },
  }),
);
