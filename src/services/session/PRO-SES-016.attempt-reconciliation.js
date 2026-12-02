import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-016', key: 'attemptReconciliation', name: 'Attempt Reconciliation', status: 'built' },
  (ctx) => ({
    /**
     * Detects and repairs states that disagree across this service and the portal mirror:
     *   - a live session whose exam was cancelled by the portal            → terminated (technical; no misconduct)
     *   - a 'submitted' session that never closed                          → closed
     *   - a submission with no queued portal event                          → event re-queued (idempotent)
     * Everything found is returned so operators can see what was repaired.
     */
    async run() {
      const fixes = [];
      const cancelled = (await ctx.db.query("SELECT s.id FROM proctoring_sessions s JOIN portal_exams e ON e.exam_id=s.exam_id WHERE e.status='cancelled' AND s.state IN ('waiting','admitted','active','paused','disconnected','locked')")).rows;
      for (const r of cancelled) {
        await ctx.db.query("UPDATE proctoring_sessions SET state='terminated', updated_at=$1 WHERE id=$2", [ctx.nowIso(), r.id]);
        await ctx.record(r.id, { type: 'session_terminated', payload: { reason: 'exam_cancelled_by_portal', misconduct: false } });
        await ctx.svc.closure.close(r.id);
        fixes.push({ sessionId: r.id, fix: 'terminated_exam_cancelled' });
      }
      const stuck = (await ctx.db.query("SELECT id FROM proctoring_sessions WHERE state='submitted'")).rows;
      for (const r of stuck) { await ctx.svc.closure.close(r.id); fixes.push({ sessionId: r.id, fix: 'closed_submitted' }); }
      const subs = (await ctx.db.query('SELECT s.*, p.exam_id, p.student_ref FROM proctoring_submissions s JOIN proctoring_sessions p ON p.id = s.session_id')).rows;
      for (const s of subs) {
        const r = await ctx.svc.webhooks.enqueue({ payload: { type: 'submission.accepted', sessionId: s.session_id, examId: s.exam_id, studentRef: s.student_ref, answersHash: s.answers_hash, answerCount: Number(s.answer_count), receiptCode: s.receipt_code, reason: s.reason }, idempotencyKey: `submission.accepted:${s.session_id}` });
        if (!r.duplicate) fixes.push({ sessionId: s.session_id, fix: 'requeued_submission_event' });
      }
      return { fixes };
    },
  }),
);
