import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { one, nowIso, clean } from './_util.js';

export default defineService(
  { code: 'PRO-B7-INT-008', key: 'b7ReceiptIntegration', name: 'Submission Receipt Integration', status: 'built' },
  (ctx) => ({
    /** The portal confirms a receipt without seeing any answers: it learns only that a submission with this code exists, when, and how many answers it holds. */
    async verify(receiptCode) {
      const code = clean(receiptCode, 60).trim(); if (!code) throw badRequest('receipt code required'); const r = await one(ctx, 'SELECT s.session_id,s.answers_hash,s.answer_count,s.submitted_at,p.exam_id,p.student_ref FROM proctoring_submissions s JOIN proctoring_sessions p ON p.id=s.session_id WHERE s.receipt_code=$1', [code]);
      if (!r) return { valid: false }; const ack = await one(ctx, 'SELECT portal_ref,acked_at FROM b7_receipt_acks WHERE receipt_code=$1', [code]); return { valid: true, examId: r.exam_id, studentRef: r.student_ref, answerCount: Number(r.answer_count), answersHash: r.answers_hash, submittedAt: r.submitted_at, acknowledged: !!ack, portalRef: ack?.portal_ref || null };
    },
    /** The portal records that it has stored the submission under its own reference. A second, different acknowledgement is refused so the link cannot be silently re-pointed. */
    async acknowledge(receiptCode, portalRef) {
      const v = await this.verify(receiptCode); if (!v.valid) throw notFound('No submission has this receipt code', 'unknown_receipt'); const ref = clean(portalRef, 120).trim(); if (!ref) throw badRequest('portalRef required');
      if (v.acknowledged) { if (v.portalRef === ref) return { acknowledged: true, duplicate: true }; throw conflict('This receipt was already acknowledged under a different portal reference', 'receipt_already_acknowledged'); }
      await ctx.db.query('INSERT INTO b7_receipt_acks (receipt_code,portal_ref,acked_at) VALUES ($1,$2,$3)', [clean(receiptCode, 60).trim(), ref, nowIso(ctx)]); return { acknowledged: true, duplicate: false };
    },
    /** Submissions the portal never acknowledged: either delivery failed or the portal lost them. */
    async unacknowledged({ olderThanMs = 3600000, limit = 200 } = {}) {
      const cutoff = new Date(ctx.clock.now() - olderThanMs).toISOString(); const r = (await ctx.db.query('SELECT s.receipt_code,s.session_id,s.submitted_at FROM proctoring_submissions s WHERE s.submitted_at <= $1 AND s.receipt_code NOT IN (SELECT receipt_code FROM b7_receipt_acks) ORDER BY s.submitted_at LIMIT $2', [cutoff, limit])).rows; return { count: r.length, items: r };
    },
  }),
);
