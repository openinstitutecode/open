import { defineService } from '../../kernel/define.js';
import { conflict, forbidden } from '../../kernel/errors.js';
import { hmacHex, sha256, stable } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-SES-012', key: 'submission', name: 'Final Submission Confirmation', status: 'built' },
  (ctx) => { const svc = {
    /**
     * Finalises the attempt exactly once. Builds the answer set from the latest revisions, hashes it, stores the
     * submission and a receipt code only the server can issue, flips the session to 'submitted' and queues the
     * portal notification — all in one transaction. A second call returns the same receipt (idempotent).
     */
    async finalize(sessionId, reason = 'candidate') {
      const existing = (await ctx.db.query('SELECT * FROM proctoring_submissions WHERE session_id=$1', [sessionId])).rows[0];
      if (existing) return { duplicate: true, receiptCode: existing.receipt_code, answersHash: existing.answers_hash, answerCount: Number(existing.answer_count) };
      const s = await loadSession(ctx, sessionId);
      if (!['active', 'disconnected', 'paused', 'locked'].includes(s.state)) throw conflict(`Cannot submit from state "${s.state}"`, 'bad_state');
      const answers = await ctx.svc.autosave.latest(sessionId);
      const hash = sha256(stable(answers));
      const receipt = hmacHex(ctx.config.tokenSecret, `receipt|${sessionId}|${hash}`).slice(0, 20).toUpperCase().replace(/(.{5})/g, '$1-').slice(0, 23);
      const now = ctx.nowIso();
      await ctx.db.tx(async () => {
        await ctx.db.query('INSERT INTO proctoring_submissions (session_id, answers_hash, answer_count, receipt_code, reason, submitted_at) VALUES ($1,$2,$3,$4,$5,$6)', [sessionId, hash, answers.length, receipt, reason, now]);
        await ctx.db.query("UPDATE proctoring_sessions SET state='submitted', submitted_at=$1, paused_at=NULL, updated_at=$1 WHERE id=$2", [now, sessionId]);
        await ctx.svc.b5EventOutbox?.publish({ type: 'session.submitted', producer: 'proctor-api', partitionKey: `session:${sessionId}`, payload: { sessionId, examId: s.exam_id, reason, receipt }, sensitivity: 'internal' });
      });
      await ctx.record(sessionId, { type: 'session_submitted', payload: { reason, answerCount: answers.length, answersHash: hash } });
      await ctx.svc.webhooks.enqueue({ payload: { type: 'submission.accepted', sessionId, examId: s.exam_id, studentRef: s.student_ref, answersHash: hash, answerCount: answers.length, receiptCode: receipt, reason }, idempotencyKey: `submission.accepted:${sessionId}` });
      await ctx.svc.closure.close(sessionId);
      return { duplicate: false, receiptCode: receipt, answersHash: hash, answerCount: answers.length, reason };
    },

    /** Pull side of the hand-off (PRO-SES-006): the portal exam engine fetches the final answers it was told about by the submission.accepted webhook and re-hashes them. */
    async exportForPortal(principal, sessionId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw forbidden('portal.sync required');
      const s = await loadSession(ctx, sessionId);
      if (s.institution_id !== principal.inst) throw forbidden('Session belongs to another institution');
      const sub = (await ctx.db.query('SELECT * FROM proctoring_submissions WHERE session_id=$1', [sessionId])).rows[0];
      if (!sub) throw conflict('Session has not been submitted', 'not_submitted');
      const answers = await ctx.svc.autosave.latest(sessionId);
      const hash = sha256(stable(answers));
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'submission.export', targetType: 'session', targetId: sessionId, details: { answerCount: answers.length } });
      return { sessionId, examId: s.exam_id, studentRef: s.student_ref, state: s.state, receiptCode: sub.receipt_code, answersHash: hash, hashMatchesReceipt: hash === sub.answers_hash, answerCount: answers.length, submittedAt: sub.submitted_at, answers };
    },
    async listForPortal(principal, examId, { since } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw forbidden('portal.sync required');
      const rows = (await ctx.db.query('SELECT p.session_id FROM proctoring_submissions p JOIN proctoring_sessions s ON s.id=p.session_id WHERE s.exam_id=$1 AND s.institution_id=$2 AND p.submitted_at > $3 ORDER BY p.submitted_at LIMIT 500', [examId, principal.inst, since || '1970-01-01T00:00:00.000Z'])).rows;
      const out = []; for (const r of rows) out.push(await svc.exportForPortal(principal, r.session_id)); return out;
    },
  }; return svc; },
);
