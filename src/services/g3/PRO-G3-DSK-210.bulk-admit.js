import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  badRequest,
  scopedSessions,
  audit,
  conflict,
  asJson,
} from './_g3.js';
import { readinessOf } from './PRO-G3-DSK-211.waiting-readiness.js';

const MAX_BATCH = 50;

export default defineService(
  {
    code: 'PRO-G3-DSK-210',
    key: 'g3DskBulkAdmit',
    name: 'Waiting-Room Bulk Admit',
    status: 'ui_untested',
    limitations:
      'Admits one session at a time through the ordinary waiting-room rules, so nobody who is not ready can be let in by mistake. A person who is not ready is skipped and named, never admitted. Tested through the API.',
  },
  (ctx) => ({
    /** What a bulk admit would do right now. Nothing is changed. */
    async preview(p, { sessionIds = null, examId = null } = {}) {
      need(ctx, p, 'live.board.view');
      let sessions = await scopedSessions(ctx, p, { examId, states: ['waiting'] });
      if (sessionIds) {
        if (!Array.isArray(sessionIds))
          throw badRequest('sessionIds must be a list', { fields: ['sessionIds'] });
        const want = new Set(sessionIds);
        sessions = sessions.filter((s) => want.has(s.id));
        if (sessions.length !== want.size)
          throw badRequest(
            'Some of those sessions are not waiting or are not yours',
            { fields: ['sessionIds'] },
            'not_in_scope',
          );
      }
      if (sessions.length > MAX_BATCH)
        throw badRequest(
          `Admit at most ${MAX_BATCH} at a time`,
          { fields: ['sessionIds'] },
          'batch_too_large',
        );
      const items = [];
      for (const s of sessions) {
        const r = await readinessOf(ctx, s);
        const last = await one(
          ctx,
          'SELECT action, reason, actor FROM b8_waiting_decisions WHERE session_id=$1 ORDER BY at DESC, id DESC LIMIT 1',
          [s.id],
        );
        const held = last?.action === 'hold';
        const problems = r.checks
          .filter((c) => c.required && c.state !== 'ok')
          .map((c) => `${c.label}: ${c.detail}`);
        if (held) problems.unshift(`Held by ${last.actor}: ${last.reason}`);
        items.push({
          sessionId: s.id,
          studentRef: s.student_ref,
          examId: s.exam_id,
          ready: r.ready,
          held,
          willAdmit: r.ready && !held,
          problems,
        });
      }
      const willAdmit = items.filter((i) => i.willAdmit);
      return {
        count: items.length,
        willAdmit: willAdmit.length,
        willSkip: items.length - willAdmit.length,
        items,
        confirmWith: willAdmit.length,
        maxBatch: MAX_BATCH,
      };
    },

    /**
     * Admits every ready session in the list. `expected` must equal the number the preview said would be admitted,
     * so a list that changed under the person's hands is refused instead of admitting people they did not see.
     */
    async admit(p, { sessionIds, expected, reason } = {}) {
      need(ctx, p, 'session.resume', 'session.resume.assigned');
      const why = text(reason, 'reason', { min: 5, max: 300 });
      const plan = await this.preview(p, { sessionIds });
      if (!plan.willAdmit)
        throw conflict('Nobody in this list is ready to be let in.', 'nobody_ready');
      if (Number(expected) !== plan.willAdmit)
        throw conflict(
          `The list changed: ${plan.willAdmit} can be admitted now, not ${expected}. Look again.`,
          'list_changed',
        );
      const results = [];
      for (const item of plan.items) {
        if (!item.willAdmit) {
          results.push({
            sessionId: item.sessionId,
            studentRef: item.studentRef,
            outcome: 'skipped',
            detail: item.problems[0] || 'Not ready',
          });
          continue;
        }
        try {
          await ctx.svc.b8InvWaiting.decide(p, item.sessionId, 'admit', why);
          results.push({
            sessionId: item.sessionId,
            studentRef: item.studentRef,
            outcome: 'admitted',
          });
        } catch (e) {
          results.push({
            sessionId: item.sessionId,
            studentRef: item.studentRef,
            outcome: 'failed',
            detail: e.message,
          });
        }
      }
      const admitted = results.filter((r) => r.outcome === 'admitted').length;
      const id = await put(ctx, 'g3_bulk_admits', {
        exam_id: plan.items[0]?.examId || null,
        actor: p.userRef,
        requested: plan.count,
        admitted,
        skipped: plan.count - admitted,
        results,
        reason: why,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'desk.bulk_admit', 'batch', id, { requested: plan.count, admitted });
      return { id, requested: plan.count, admitted, skipped: plan.count - admitted, results };
    },

    async history(p, { limit = 20 } = {}) {
      need(ctx, p, 'live.board.view');
      const list = await rows(
        ctx,
        'SELECT * FROM g3_bulk_admits WHERE actor=$1 ORDER BY at DESC LIMIT $2',
        [p.userRef, Math.min(100, Number(limit) || 20)],
      );
      return {
        items: list.map((r) => ({
          id: r.id,
          examId: r.exam_id,
          requested: r.requested,
          admitted: r.admitted,
          skipped: r.skipped,
          reason: r.reason,
          at: r.at,
          results: asJson(r.results, []),
        })),
      };
    },
  }),
);
