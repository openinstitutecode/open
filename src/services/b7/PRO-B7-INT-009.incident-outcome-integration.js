import { defineService } from '../../kernel/define.js';
import { conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-INT-009', key: 'b7IncidentOutcome', name: 'Incident Outcome Integration', status: 'built' },
  (ctx) => ({
    /** Whether a decided case may be released to the portal yet: a decision exists; the appeal window has closed or any appeal has an outcome; no legal hold is on the session; the case is not reopened. */
    async readiness(incidentId) {
      const inc = await one(ctx, 'SELECT * FROM proctoring_incidents WHERE id=$1', [incidentId]); if (!inc) throw notFound('No such incident'); const reasons = [];
      const reviews = await rows(ctx, 'SELECT kind,outcome,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 ORDER BY created_at', [incidentId]); const decision = [...reviews].reverse().find((r) => r.kind === 'decision'); if (!decision) reasons.push('no_decision_recorded');
      const appeals = reviews.filter((r) => r.kind === 'appeal'), outcomes = reviews.filter((r) => r.kind === 'appeal_outcome'); if (appeals.length > outcomes.length) reasons.push('appeal_pending');
      if (!appeals.length && inc.appeal_due_at && ctx.clock.now() < ms(inc.appeal_due_at)) reasons.push('appeal_window_open'); const hold = await one(ctx, "SELECT id FROM legal_holds WHERE released_at IS NULL AND ((scope_type='session' AND scope_ref=$1) OR (scope_type='incident' AND scope_ref=$2))", [inc.session_id, incidentId]); if (hold) reasons.push('legal_hold');
      if (inc.status === 'appealed') reasons.push('status_appealed'); return { ready: reasons.length === 0, reasons, decision: decision ? { consequence: decision.outcome, at: decision.created_at } : null, finalOutcome: (outcomes.at(-1)?.outcome) || decision?.outcome || null };
    },
    /** Queues the minimal outcome (case number, session, final consequence): no rationale, no evidence, no reviewer names. One release per case. */
    async release(principal, incidentId) {
      need(ctx, principal, 'incident.govern'); const r = await this.readiness(incidentId); if (!r.ready) throw conflict(`Case cannot be released: ${r.reasons.join(', ')}`, 'release_blocked', { reasons: r.reasons });
      const inc = await one(ctx, 'SELECT i.case_no, i.session_id, s.exam_id, s.student_ref FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1', [incidentId]); const key = `incident.release:${incidentId}`;
      const q = await ctx.svc.webhooks.enqueue({ payload: { type: 'incident.released', caseNo: inc.case_no, examId: inc.exam_id, studentRef: inc.student_ref, outcome: r.finalOutcome, gradeAction: 'none' }, idempotencyKey: key });
      if (!q.duplicate) await ctx.db.query('INSERT INTO b7_incident_releases (incident_id,released_by,released_at,outbox_key) VALUES ($1,$2,$3,$4)', [incidentId, principal.userRef, nowIso(ctx), key]); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'incident.release', targetType: 'incident', targetId: incidentId, details: { outcome: r.finalOutcome } });
      return { released: !q.duplicate, duplicate: q.duplicate, outcome: r.finalOutcome };
    },
  }),
);
