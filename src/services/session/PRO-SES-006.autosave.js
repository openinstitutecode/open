import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

const MAX_ANSWER_BYTES = 200 * 1024;

export default defineService(
  {
    code: 'PRO-SES-006', key: 'autosave', name: 'Autosave Integration', status: 'blackbox',
    limitations: 'Autosave is complete and tested (idempotent, ordered, deadline-safe). The hand-off to an exam engine is now a real contract: submission.accepted webhook plus GET /v1/sessions/:id/submission and GET /v1/exams/:examId/submissions (hash re-verifiable by the engine), exercised by the bundled reference portal. NOT run against the actual MEASUR LMS exam engine, which was not available.',
  },
  (ctx) => ({
    /**
     * Saves one answer revision. Rules: session must be active; server deadline enforced (a save after the deadline
     * auto-submits and is rejected); question must belong to the exam; revisions must increase; the idempotency key
     * makes client retries and offline replays safe (the same save is acknowledged, never duplicated).
     */
    async save(session, { questionRef, answer, revision, idempotencyKey = null, clientTs = null }) {
      if (typeof questionRef !== 'string' || !questionRef) throw badRequest('questionRef required');
      if (!Number.isInteger(revision) || revision < 1) throw badRequest('revision must be a positive integer');
      const size = Buffer.byteLength(JSON.stringify(answer ?? null));
      if (size > MAX_ANSWER_BYTES) throw badRequest('Answer too large', { maxBytes: MAX_ANSWER_BYTES });
      if (await ctx.svc.timer.expireIfDue(session.id)) throw conflict('Time is up: your exam was submitted automatically', 'deadline_passed');
      const s = (await ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [session.id])).rows[0];
      if (s.state !== 'active') throw conflict(`Answers cannot be saved while the session is ${s.state}`, 'session_not_active');
      const known = (await ctx.db.query('SELECT COUNT(*) AS n FROM portal_exam_questions WHERE exam_id=$1', [session.exam_id])).rows[0];
      if (Number(known.n) > 0) {
        const q = (await ctx.db.query('SELECT 1 AS ok FROM portal_exam_questions WHERE exam_id=$1 AND question_ref=$2', [session.exam_id, questionRef])).rows[0];
        if (!q) throw badRequest('Unknown question for this examination');
      }
      if (idempotencyKey) {
        const dup = (await ctx.db.query('SELECT question_ref, revision FROM proctoring_candidate_responses WHERE session_id=$1 AND idempotency_key=$2', [session.id, idempotencyKey])).rows[0];
        if (dup) return { saved: true, duplicate: true, revision: Number(dup.revision) };
      }
      const last = (await ctx.db.query('SELECT MAX(revision) AS r FROM proctoring_candidate_responses WHERE session_id=$1 AND question_ref=$2', [session.id, questionRef])).rows[0];
      const lastRev = last?.r ? Number(last.r) : 0;
      if (revision <= lastRev) throw conflict('A newer revision of this answer is already saved', 'stale_revision', { serverRevision: lastRev });
      try {
        await ctx.db.query('INSERT INTO proctoring_candidate_responses (id, session_id, question_ref, answer, revision, client_ts, idempotency_key, saved_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [uuid(), session.id, questionRef, j(answer ?? null), revision, clientTs, idempotencyKey, ctx.nowIso()]);
      } catch (e) {
        if (ctx.db.isUniqueViolation(e)) throw conflict('Revision already saved', 'stale_revision');
        throw e;
      }
      return { saved: true, duplicate: false, revision, savedAt: ctx.clock.now() };
    },

    /** Latest revision per question (what a submission is built from). */
    async latest(sessionId) {
      const rows = (await ctx.db.query(
        `SELECT r.question_ref, r.revision, r.answer FROM proctoring_candidate_responses r
         WHERE r.session_id=$1 AND r.revision = (SELECT MAX(revision) FROM proctoring_candidate_responses x WHERE x.session_id=r.session_id AND x.question_ref=r.question_ref)
         ORDER BY r.question_ref`, [sessionId])).rows;
      return rows.map((r) => ({ questionRef: r.question_ref, revision: Number(r.revision), answer: pj(r.answer) }));
    },
  }),
);
