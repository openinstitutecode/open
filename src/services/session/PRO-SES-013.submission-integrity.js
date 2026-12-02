import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { sha256, stable } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-013', key: 'submissionIntegrity', name: 'Submission Integrity', status: 'built' },
  (ctx) => ({
    /**
     * Re-derives the answer hash from stored revisions and compares it with the sealed submission. Together with the
     * database triggers (no answer inserts after submission, no updates/deletes ever), any later change is detected.
     */
    async verify(sessionId) {
      const sub = (await ctx.db.query('SELECT * FROM proctoring_submissions WHERE session_id=$1', [sessionId])).rows[0];
      if (!sub) throw notFound('session has no submission');
      const answers = await ctx.svc.autosave.latest(sessionId);
      const hash = sha256(stable(answers));
      return { ok: hash === sub.answers_hash, stored: sub.answers_hash, recomputed: hash, answerCount: answers.length };
    },
    /** The pull payload for the portal exam engine, with the sealed hash for verification on its side. */
    async export(sessionId) {
      const v = await this.verify(sessionId);
      const answers = await ctx.svc.autosave.latest(sessionId);
      return { sessionId, integrity: v.ok, answersHash: v.stored, answers };
    },
  }),
);
