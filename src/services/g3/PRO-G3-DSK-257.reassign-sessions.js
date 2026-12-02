import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  put,
  nowIso,
  text,
  badRequest,
  conflict,
  knownStaff,
  audit,
  marks,
  LIVE,
} from './_g3.js';

const MAX_MOVE = 40;

export default defineService(
  {
    code: 'PRO-G3-DSK-257',
    key: 'g3SupReassign',
    name: 'Re-assign Sessions Between Invigilators',
    status: 'ui_untested',
    limitations:
      'Moves live sessions through the ordinary assignment service (the old assignment is closed, not deleted). It does not tell the two invigilators; the page asks the supervisor to speak to both.',
  },
  (ctx) => {
    async function plan(p, { from, to, sessionIds }) {
      if (!from || !to || from === to)
        throw badRequest(
          'Choose two different invigilators',
          { fields: ['from', 'to'] },
          'same_person',
        );
      const staff = await knownStaff(ctx);
      if (!staff.has(to))
        throw badRequest(
          'Nobody called that works on this desk',
          { fields: ['to'] },
          'unknown_person',
        );
      if (!Array.isArray(sessionIds) || !sessionIds.length)
        throw badRequest('Choose at least one session', { fields: ['sessionIds'] });
      if (sessionIds.length > MAX_MOVE)
        throw badRequest(`Move at most ${MAX_MOVE} at a time`, { fields: ['sessionIds'] });
      const mine = await rows(
        ctx,
        `SELECT a.session_id, a.exam_id, s.student_ref, s.state FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id
         WHERE a.invigilator=$1 AND a.ended_at IS NULL AND s.institution_id=$2 AND s.state IN (${marks(LIVE, 3)})`,
        [from, p.inst, ...LIVE],
      );
      const byId = new Map(mine.map((r) => [r.session_id, r]));
      const missing = sessionIds.filter((id) => !byId.has(id));
      if (missing.length)
        throw badRequest(
          `${missing.length} of those sessions are not live with ${from}`,
          { fields: ['sessionIds'] },
          'not_assigned',
        );
      const toLoad = (
        await rows(
          ctx,
          "SELECT COUNT(*) AS n FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.invigilator=$1 AND a.ended_at IS NULL AND s.state IN ('waiting','admitted','active','paused','locked','disconnected')",
          [to],
        )
      )[0];
      const sessions = sessionIds.map((id) => byId.get(id));
      const after = Number(toLoad.n) + sessions.length;
      return {
        from,
        to,
        sessions: sessions.map((s) => ({
          sessionId: s.session_id,
          studentRef: s.student_ref,
          state: s.state,
          examId: s.exam_id,
        })),
        load: {
          fromAfter: mine.length - sessions.length,
          toBefore: Number(toLoad.n),
          toAfter: after,
        },
        warnings: [
          ...(after > mine.length - sessions.length + 12
            ? [`${to} would have ${after} sessions, many more than ${from}.`]
            : []),
          ...(sessions.some((s) => s.state === 'paused' || s.state === 'locked')
            ? ['Some sessions are paused or locked. Tell the new person before they start.']
            : []),
        ],
      };
    }
    return {
      /** The live sessions an invigilator holds now and how loaded everyone is, so a move can be chosen. */
      async holdings(p, user = null) {
        need(ctx, p, 'assignment.manage', 'oversight.view');
        const live = await rows(
          ctx,
          `SELECT a.invigilator, a.session_id, s.student_ref, s.state, s.exam_id FROM invigilator_assignments a
           JOIN proctoring_sessions s ON s.id=a.session_id
           WHERE a.ended_at IS NULL AND s.institution_id=$1 AND s.state IN (${marks(LIVE, 2)})`,
          [p.inst, ...LIVE],
        );
        const team = {};
        for (const r of live) (team[r.invigilator] ||= []).push(r);
        const staff = [...(await knownStaff(ctx))].sort();
        return {
          people: staff.map((u) => ({ user: u, sessions: (team[u] || []).length })),
          sessions: user
            ? (team[user] || []).map((r) => ({
                sessionId: r.session_id,
                studentRef: r.student_ref,
                state: r.state,
                examId: r.exam_id,
              }))
            : [],
        };
      },

      async preview(p, body) {
        need(ctx, p, 'assignment.manage');
        return plan(p, body || {});
      },

      async apply(p, body = {}) {
        need(ctx, p, 'assignment.manage');
        const why = text(body.reason, 'reason', { min: 10, max: 300 });
        const pl = await plan(p, body);
        if (Number(body.expected) !== pl.sessions.length)
          throw conflict('The list changed. Look at it again.', 'list_changed');
        const done = [];
        for (const s of pl.sessions) {
          await ctx.svc.assignment.assign(p, s.sessionId, pl.to, {
            note: `Moved from ${pl.from}: ${why}`,
          });
          done.push(s.sessionId);
        }
        const id = await put(ctx, 'g3_reassignments', {
          exam_id: pl.sessions[0]?.examId || null,
          from_user: pl.from,
          to_user: pl.to,
          session_ids: done,
          reason: why,
          actor: p.userRef,
          at: nowIso(ctx),
        });
        await audit(ctx, p, 'desk.reassign', 'batch', id, {
          from: pl.from,
          to: pl.to,
          count: done.length,
        });
        return { id, moved: done.length, load: pl.load };
      },

      async history(p) {
        need(ctx, p, 'assignment.manage', 'oversight.view');
        const list = await rows(ctx, 'SELECT * FROM g3_reassignments ORDER BY at DESC LIMIT 50');
        return {
          items: list.map((r) => ({
            id: r.id,
            from: r.from_user,
            to: r.to_user,
            count: (typeof r.session_ids === 'string' ? JSON.parse(r.session_ids) : r.session_ids)
              .length,
            reason: r.reason,
            by: r.actor,
            at: r.at,
          })),
        };
      },
    };
  },
);
