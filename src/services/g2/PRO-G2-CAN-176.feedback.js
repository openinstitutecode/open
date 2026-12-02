import { defineService } from '../../kernel/define.js';
import { conflict, candSession, put, rows, one, nowIso, text, int, oneOfList } from './_g2.js';

const QUESTIONS = [
  { key: 'setup', label: 'Getting ready was clear' },
  { key: 'exam', label: 'The exam screen worked well for me' },
  { key: 'support', label: 'I could get help when I needed it' },
  { key: 'privacy', label: 'I understood what was recorded' },
];

export default defineService(
  {
    code: 'PRO-G2-CAN-176',
    key: 'g2CanFeedback',
    name: 'Feedback and One-Question Pulse',
    status: 'built',
    limitations:
      'Answers are stored with the session so staff can see patterns by exam. They are not anonymous to the institution and the page says so.',
  },
  (ctx) => ({
    questions: () => QUESTIONS,
    async pulse(p, sessionId, { score } = {}) {
      await candSession(ctx, p, sessionId);
      const n = int(score, 'score', { min: 1, max: 5 });
      const prior = await one(
        ctx,
        "SELECT id FROM g2_feedback WHERE session_id=$1 AND kind='pulse'",
        [sessionId],
      );
      if (prior) throw conflict('You already answered this one. Thank you.', 'already_answered');
      await put(ctx, 'g2_feedback', {
        session_id: sessionId,
        kind: 'pulse',
        score: n,
        answers: {},
        comment: null,
        at: nowIso(ctx),
      });
      return { saved: true };
    },
    async form(p, sessionId, { ratings = {}, comment } = {}) {
      await candSession(ctx, p, sessionId);
      const clean = {};
      for (const q of QUESTIONS)
        if (ratings[q.key] !== undefined)
          clean[q.key] = int(ratings[q.key], q.key, { min: 1, max: 5 });
      if (!Object.keys(clean).length)
        throw conflict('Rate at least one statement.', 'nothing_rated');
      const c = text(comment, 'comment', { required: false, max: 1000 });
      const prior = await one(
        ctx,
        "SELECT id FROM g2_feedback WHERE session_id=$1 AND kind='form'",
        [sessionId],
      );
      if (prior)
        await ctx.db.query('UPDATE g2_feedback SET answers=$1, comment=$2, at=$3 WHERE id=$4', [
          JSON.stringify(clean),
          c || null,
          nowIso(ctx),
          prior.id,
        ]);
      else
        await put(ctx, 'g2_feedback', {
          session_id: sessionId,
          kind: 'form',
          score: null,
          answers: clean,
          comment: c || null,
          at: nowIso(ctx),
        });
      return { saved: true };
    },
    async mine(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const list = await rows(
        ctx,
        'SELECT kind, score, answers, comment, at FROM g2_feedback WHERE session_id=$1',
        [sessionId],
      );
      return {
        pulse: list.find((x) => x.kind === 'pulse')
          ? Number(list.find((x) => x.kind === 'pulse').score)
          : null,
        form: list.find((x) => x.kind === 'form') || null,
      };
    },
    oneOf: (v) => oneOfList(v, ['pulse', 'form'], 'kind'),
  }),
);
