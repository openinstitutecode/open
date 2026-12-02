import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B5-DB-017', key: 'b5Orphans', name: 'Orphaned-Record Detection', status: 'built' },
  (ctx) => ({
    /** Detection only (counts and ids, never content). Each check names what is orphaned and why it matters. */
    async detect(runBy = 'system') {
      const day = iso(ctx.clock.now() - 24 * 3600000); const hour = iso(ctx.clock.now() - 3600000); const now = iso(ctx.clock.now()); const findings = [];
      const q = async (kind, sql, p, note) => { const rows = (await ctx.db.query(sql, p)).rows; if (rows.length) findings.push({ kind, count: rows.length, ids: rows.slice(0, 20).map((r) => r.id), note }); };
      await q('stale_upload', "SELECT id FROM proctoring_evidence WHERE state='uploading' AND created_at < $1 LIMIT 200", [day], 'upload never sealed after 24 h');
      await q('never_started_session', "SELECT id FROM proctoring_sessions WHERE state IN ('waiting','admitted') AND created_at < $1 LIMIT 200", [day], 'session created but never started');
      await q('evidence_without_session', 'SELECT e.id FROM proctoring_evidence e LEFT JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.id IS NULL LIMIT 200', [], 'evidence row references a missing session');
      await q('incident_without_session', 'SELECT i.id FROM proctoring_incidents i LEFT JOIN proctoring_sessions s ON s.id=i.session_id WHERE s.id IS NULL LIMIT 200', [], 'incident references a missing session');
      await q('expired_job_lease', "SELECT id FROM b5_jobs WHERE status='running' AND lease_until < $1 LIMIT 200", [now], 'running job whose lease expired (worker gone)');
      await q('unregistered_event_consumer', "SELECT DISTINCT d.consumer AS id FROM b5_event_deliveries d LEFT JOIN b5_event_consumers c ON c.name=d.consumer WHERE c.name IS NULL", [], 'deliveries for a consumer that is not registered');
      await q('stuck_idempotency_key', "SELECT key AS id FROM b5_idempotency_keys WHERE state='in_progress' AND created_at < $1 LIMIT 200", [hour], 'request never completed (key blocks retries)');
      const runId = await recordRun(ctx, 'orphans', findings, runBy); return { ok: findings.length === 0, runId, findings };
    },
  }),
);
