import { defineService } from '../../kernel/define.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-015', key: 'abandoned', name: 'Abandoned Attempt Handling', status: 'built' },
  (ctx) => ({
    /**
     * A disconnected session silent for longer than policy.session.abandonAfterMin is handled by what exists:
     *   - saved answers → they are submitted (submission reason "emergency", so the record shows it was not a
     *     candidate-initiated submit) and the session is closed;
     *   - no saved answers → the session is marked abandoned and closed.
     * A waiting/admitted session left past the exam window is abandoned too. Abandonment is a technical outcome,
     * never a misconduct finding (PRO-RUL-015).
     */
    async sweep() {
      const out = [];
      const disc = (await ctx.db.query("SELECT * FROM proctoring_sessions WHERE state='disconnected'")).rows;
      for (const s of disc) {
        const limit = pj(s.policy_snapshot).session.abandonAfterMin * 60000;
        if (ctx.clock.now() - ms(s.last_heartbeat_at) < limit) continue;
        const answers = await ctx.svc.autosave.latest(s.id);
        if (answers.length) {
          await ctx.record(s.id, { type: 'session_abandoned', payload: { silentMs: ctx.clock.now() - ms(s.last_heartbeat_at), savedAnswers: answers.length, outcome: 'submitted_saved_answers' } });
          await ctx.svc.submission.finalize(s.id, 'emergency');
        } else {
          await ctx.db.query("UPDATE proctoring_sessions SET state='abandoned', updated_at=$1 WHERE id=$2 AND state='disconnected'", [ctx.nowIso(), s.id]);
          await ctx.record(s.id, { type: 'session_abandoned', payload: { silentMs: ctx.clock.now() - ms(s.last_heartbeat_at), savedAnswers: 0, outcome: 'abandoned' } });
          await ctx.svc.closure.close(s.id);
        }
        out.push(s.id);
      }
      const waiting = (await ctx.db.query("SELECT s.id, e.closes_at FROM proctoring_sessions s JOIN portal_exams e ON e.exam_id = s.exam_id WHERE s.state IN ('waiting','admitted')")).rows;
      for (const w of waiting) {
        if (ctx.clock.now() <= ms(w.closes_at)) continue;
        await ctx.db.query("UPDATE proctoring_sessions SET state='abandoned', updated_at=$1 WHERE id=$2 AND state IN ('waiting','admitted')", [ctx.nowIso(), w.id]);
        await ctx.record(w.id, { type: 'session_abandoned', payload: { outcome: 'never_started' } });
        await ctx.svc.closure.close(w.id);
        out.push(w.id);
      }
      return { abandoned: out };
    },
  }),
);
