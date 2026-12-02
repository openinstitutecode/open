import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { one, rows } from './_util.js';

export const OUTCOMES = { submitted: 'completed', closed: 'completed', terminated: 'terminated', abandoned: 'abandoned' };

export default defineService(
  { code: 'PRO-B7-INT-007', key: 'b7OutcomeDelivery', name: 'Session Outcome Delivery', status: 'built' },
  (ctx) => ({
    /** What the portal learns when a session ends: that it ended, how, and when. Nothing about monitoring, alerts or cases leaves here (those are released separately, after human decisions). */
    async build(sessionId) {
      const s = await one(ctx, 'SELECT id,exam_id,student_ref,state,started_at,submitted_at,closed_at FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!s) throw notFound('No such session'); if (!OUTCOMES[s.state]) return null;
      const sub = await one(ctx, 'SELECT receipt_code,answer_count,submitted_at FROM proctoring_submissions WHERE session_id=$1', [sessionId]);
      return { type: 'session.outcome', sessionId: s.id, examId: s.exam_id, studentRef: s.student_ref, outcome: OUTCOMES[s.state], startedAt: s.started_at, endedAt: s.submitted_at || s.closed_at, submission: sub ? { receiptCode: sub.receipt_code, answerCount: Number(sub.answer_count) } : null };
    },
    async deliver(sessionId) { const p = await this.build(sessionId); if (!p) return { queued: false, reason: 'session_not_finished' }; const r = await ctx.svc.webhooks.enqueue({ payload: p, idempotencyKey: `session.outcome:${sessionId}` }); return { queued: !r.duplicate, duplicate: r.duplicate, id: r.id }; },
    async status(sessionId) { const r = await one(ctx, 'SELECT status,attempts,last_error,delivered_at,next_attempt_at FROM integration_outbox WHERE idempotency_key=$1', [`session.outcome:${sessionId}`]); return r ? { ...r, attempts: Number(r.attempts) } : { status: 'not_queued' }; },
    /** Finished sessions whose outcome was never queued (for example a session that closed while the outbox write failed). Queues them; idempotent. */
    async backfill({ limit = 200 } = {}) {
      const r = await rows(ctx, "SELECT id FROM proctoring_sessions WHERE state IN ('submitted','closed','terminated','abandoned') AND id NOT IN (SELECT REPLACE(idempotency_key,'session.outcome:','') FROM integration_outbox WHERE idempotency_key LIKE 'session.outcome:%') LIMIT $1", [limit]); let queued = 0; for (const s of r) if ((await this.deliver(s.id)).queued) queued++; return { examined: r.length, queued };
    },
  }),
);
