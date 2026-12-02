import { defineService } from '../../kernel/define.js';
import { auditAs, need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B5-SES-021', key: 'b5SessionReconcile', name: 'Session-State Reconciliation', status: 'built' },
  (ctx) => ({
    /** Session vs submission vs evidence vs transition log. Detection only: repairing a candidate's state is a human decision. */
    async reconcile(principal) {
      need(ctx, principal, 'sessions.reconcile'); const findings = [];
      const q = async (kind, sql, note) => { const rows = (await ctx.db.query(sql)).rows; if (rows.length) findings.push({ kind, count: rows.length, ids: rows.slice(0, 20).map((r) => r.id), note }); };
      await q('submitted_without_submission', "SELECT s.id FROM proctoring_sessions s LEFT JOIN proctoring_submissions u ON u.session_id=s.id WHERE s.state IN ('submitted','closed') AND u.session_id IS NULL AND s.submitted_at IS NOT NULL LIMIT 200", 'finalised session has no submission record');
      await q('submission_but_open_session', "SELECT s.id FROM proctoring_sessions s JOIN proctoring_submissions u ON u.session_id=s.id WHERE s.state IN ('waiting','admitted','active','paused','locked','disconnected') LIMIT 200", 'submission exists but the session is not final');
      await q('evidence_on_unstarted_session', "SELECT DISTINCT e.session_id AS id FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.state IN ('waiting') AND e.state='sealed' LIMIT 200", 'sealed evidence for a session that never started');
      await q('state_differs_from_transition_log', "SELECT s.id FROM proctoring_sessions s JOIN (SELECT session_id, MAX(at) AS last_at FROM b5_session_transitions GROUP BY session_id) l ON l.session_id=s.id JOIN b5_session_transitions t ON t.session_id=s.id AND t.at=l.last_at WHERE t.to_state <> s.state LIMIT 200", 'current state is not the destination of the last logged transition');
      await q('overdue_open_session', `SELECT id FROM proctoring_sessions WHERE state IN ('active','paused','locked','disconnected') AND deadline_at IS NOT NULL AND deadline_at < '${new Date(ctx.clock.now() - 3600000).toISOString()}' LIMIT 200`, 'open session more than an hour past its deadline (cleanup job not keeping up?)');
      const runId = await recordRun(ctx, 'session_reconcile', findings, principal.userRef); await auditAs(ctx, principal, 'session.reconcile', 'sessions', 'bulk', { findings: findings.length });
      return { ok: findings.length === 0, runId, findings };
    },
  }),
);
