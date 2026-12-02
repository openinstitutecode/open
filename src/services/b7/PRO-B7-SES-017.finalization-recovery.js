import { defineService } from '../../kernel/define.js';
import { conflict, notFound } from '../../kernel/errors.js';
import { need, one, put, rows, nowIso } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-SES-017', key: 'b7FinalizationRecovery', name: 'Finalization Recovery', status: 'built' },
  (ctx) => ({
    /** Sessions where finishing was interrupted midway: a submission record exists but the session never moved to submitted (the answers are safe, the status is wrong), or the session is submitted but never closed. */
    async scan(principal, { staleMs = 600000 } = {}) {
      need(ctx, principal, 'sessions.reconcile'); const a = await rows(ctx, "SELECT s.id,s.state FROM proctoring_sessions s JOIN proctoring_submissions u ON u.session_id=s.id WHERE s.state NOT IN ('submitted','closed')"); const b = await rows(ctx, "SELECT id FROM proctoring_sessions WHERE state='submitted' AND closed_at IS NULL AND submitted_at < $1", [iso(ctx.clock.now() - staleMs)]);
      return { submissionWithoutState: a.map((x) => ({ id: x.id, state: x.state, problem: 'submission_without_submitted_state' })), submittedNotClosed: b.map((x) => ({ id: x.id, problem: 'submitted_not_closed' })) };
    },
    /** Repairs one session: completes the state change when the submission exists (checked against the state machine), or runs closure when submitted-but-open. Never creates or alters a submission. */
    async repair(principal, sessionId) {
      need(ctx, principal, 'sessions.reconcile'); const s = await one(ctx, 'SELECT id,state FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!s) throw notFound('No such session'); const sub = await one(ctx, 'SELECT submitted_at FROM proctoring_submissions WHERE session_id=$1', [sessionId]); let action;
      if (sub && !['submitted', 'closed'].includes(s.state)) { await ctx.svc.b5SessionStates.assert(s.state, 'submitted'); await ctx.db.query("UPDATE proctoring_sessions SET state='submitted', submitted_at=$1 WHERE id=$2", [sub.submitted_at, sessionId]); action = 'state_set_to_submitted'; }
      else if (s.state === 'submitted') { await ctx.svc.closure.close(sessionId); action = 'closed'; } else throw conflict('nothing to repair for this session', 'nothing_to_repair', { state: s.state, hasSubmission: !!sub });
      await put(ctx, 'b7_finalization_repairs', { session_id: sessionId, problem: s.state, action, actor: principal.userRef, at: nowIso(ctx) }); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'session.finalization_repaired', targetType: 'session', targetId: sessionId, details: { from: s.state, action } }); return { repaired: true, action };
    },
    async history(sessionId) { return rows(ctx, 'SELECT problem,action,actor,at FROM b7_finalization_repairs WHERE session_id=$1 ORDER BY at', [sessionId]); },
  }),
);
