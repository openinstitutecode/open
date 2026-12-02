import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-ID-004', key: 'photoReview', name: 'Photo Identity Review', status: 'built' },
  (ctx) => ({
    /**
     * The candidate submits an identity image (already uploaded and sealed as evidence kind identity_image). The server links it to the
     * pending photo_review check, hashes it for duplicate detection (PRO-ID-008) and puts it in the reviewers' queue. Matching is done by a HUMAN reviewer
     * (identityStatus.decide); no automated face matching exists (PRO-ID-012).
     */
    async submit(session, evidenceId, { docHash = null } = {}) {
      const ev = (await ctx.db.query("SELECT id, kind, state, sha256 FROM proctoring_evidence WHERE id=$1 AND session_id=$2", [evidenceId, session.id])).rows[0];
      if (!ev) throw badRequest('Evidence not found for this session');
      if (ev.kind !== 'identity_image' || ev.state !== 'sealed') throw conflict('A sealed identity_image is required');
      const checkId = await ctx.svc.identityStatus.open(session, 'photo_review');
      await ctx.db.query("UPDATE identity_checks SET evidence_id=$1, doc_hash=$2, updated_at=$3 WHERE id=$4", [evidenceId, docHash || ev.sha256, ctx.nowIso(), checkId]);
      await ctx.svc.duplicateIdentity.scan(session, { checkId, hash: docHash || ev.sha256 });
      return { checkId, status: 'pending' };
    },
    /** Reviewer queue: pending photo reviews for live/waiting sessions of an exam. */
    async queue(principal, examId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'identity.review') && !ctx.svc.rbac.hasPermission(principal, 'identity.review.assigned')) throw conflict('identity.review required');
      return (await ctx.db.query(`SELECT c.id AS check_id, c.session_id, c.evidence_id, s.student_ref FROM identity_checks c JOIN proctoring_sessions s ON s.id=c.session_id
        WHERE s.exam_id=$1 AND s.institution_id=$2 AND c.method='photo_review' AND c.status='pending' AND c.evidence_id IS NOT NULL ORDER BY c.created_at`, [examId, principal.inst])).rows;
    },
  }),
);
