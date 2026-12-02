import { defineService } from '../../kernel/define.js';
import { need, rows, pageOf, paged, notFound, audit } from '../b8/_b8.js';
import { OUTCOMES } from '../b7/PRO-B7-INT-007.session-outcome-delivery.js';

export default defineService(
  { code: 'PRO-B9-REG-001', key: 'b9RegOutcomes', name: 'Registrar Outcome Records', status: 'ui_untested', limitations: 'Read-only. Shows only that a session ended, how, and whether the portal received the outcome. No monitoring, alerts or cases.' },
  (ctx) => ({
    /** Finished sessions in the institution, newest first, with whether the portal has received each outcome. */
    async list(p, { examId = null, studentRef = null } = {}, q = {}) {
      need(ctx, p, 'outcome.view');
      const pg = pageOf(q, { def: 25 });
      const states = Object.keys(OUTCOMES);
      const args = [p.inst, ...states]; let where = `institution_id=$1 AND state IN (${states.map((_, i) => `$${i + 2}`).join(',')})`;
      if (examId) { args.push(examId); where += ` AND exam_id=$${args.length}`; }
      if (studentRef) { args.push(studentRef); where += ` AND student_ref=$${args.length}`; }
      const list = await rows(ctx, `SELECT id,exam_id,student_ref,attempt_no,state,started_at,submitted_at,closed_at FROM proctoring_sessions WHERE ${where} ORDER BY COALESCE(submitted_at,closed_at) DESC`, args);
      const out = [];
      for (const s of paged(list, pg).items) {
        const d = await ctx.svc.b7OutcomeDelivery.status(s.id);
        out.push({ sessionId: s.id, examId: s.exam_id, studentRef: s.student_ref, attempt: Number(s.attempt_no), outcome: OUTCOMES[s.state], startedAt: s.started_at, endedAt: s.submitted_at || s.closed_at, delivery: d.status });
      }
      await audit(ctx, p, 'registrar.list_outcomes', 'exam', examId || 'all', { count: out.length });
      return { items: out, page: paged(list, pg).page };
    },
    /** One session's outcome and delivery state. */
    async one(p, sessionId) {
      need(ctx, p, 'outcome.view');
      const payload = await ctx.svc.b7OutcomeDelivery.build(sessionId).catch(() => { throw notFound('No such session'); });
      if (!payload) return { sessionId, outcome: null, delivery: { status: 'not_finished' } };
      await audit(ctx, p, 'registrar.view_outcome', 'session', sessionId, {});
      return { outcome: payload, delivery: await ctx.svc.b7OutcomeDelivery.status(sessionId) };
    },
  }),
);
