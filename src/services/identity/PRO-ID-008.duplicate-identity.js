import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-ID-008', key: 'duplicateIdentity', name: 'Duplicate Identity Review', status: 'built' },
  (ctx) => ({
    /**
     * Flags conflicting identity submissions for human investigation: the same identity-document image (identical SHA-256)
     * submitted for a DIFFERENT student in the same exam. Exact-hash only — it does not do fuzzy/biometric matching. A flag opens
     * an integrity event on both sessions; it is a lead for a reviewer, never a conclusion.
     */
    async scan(session, { checkId, hash }) {
      const rows = (await ctx.db.query(
        `SELECT c.id, c.session_id, s.student_ref FROM identity_checks c JOIN proctoring_sessions s ON s.id=c.session_id
         WHERE c.doc_hash=$1 AND c.id <> $2 AND s.exam_id=$3 AND s.student_ref <> $4`, [hash, checkId, session.exam_id, session.student_ref])).rows;
      for (const r of rows) {
        await ctx.record(session.id, { type: 'integrity_failure', payload: { failure: 'duplicate_identity_document', otherSession: r.session_id } });
        await ctx.record(r.session_id, { type: 'integrity_failure', payload: { failure: 'duplicate_identity_document', otherSession: session.id } });
      }
      return { conflicts: rows.map((r) => ({ sessionId: r.session_id })) };
    },
  }),
);
