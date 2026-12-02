import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, oneScoped, put, nowIso, audit, rows } from './_b8.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { loadSession } from '../../kernel/loaders.js';

export const ACTIONS = ['admit', 'hold', 'refuse'];
export default defineService(
  { code: 'PRO-B8-INV-005', key: 'b8InvWaiting', name: 'Waiting-Room Controls', status: 'ui_untested', limitations: 'Readiness listing and the admit / hold / refuse rules are tested through the API; the controls were NOT used in a browser.' },
  (ctx) => ({
    async queue(p, examId = null) {
      need(ctx, p, 'live.board.view'); const sessions = await scopedSessions(ctx, p, { examId, states: ['waiting'] }); const out = [];
      for (const s of sessions) { const r = await ctx.svc.waitingRoom.requirements(await loadSession(ctx, s.id)); const held = (await rows(ctx, "SELECT action FROM b8_waiting_decisions WHERE session_id=$1 ORDER BY at DESC, id DESC LIMIT 1", [s.id]))[0]?.action === 'hold'; out.push({ sessionId: s.id, studentRef: s.student_ref, examId: s.exam_id, waitingSinceMs: ctx.clock.now() - Date.parse(s.updated_at || new Date(ctx.clock.now()).toISOString()), requirements: r.items, ready: r.ok, held }); }
      return { count: out.length, ready: out.filter((x) => x.ready && !x.held).length, items: out };
    },
    /** admit: only when every requirement is met (the invigilator cannot waive them). hold: keep waiting, with a reason the candidate may be told. refuse: ends the wait; needs supervisor authority. */
    async decide(p, sessionId, action, reason) {
      if (!ACTIONS.includes(action)) throw badRequest(`action must be one of ${ACTIONS.join(', ')}`); const why = String(reason || '').trim(); if (why.length < 5) throw badRequest('reason required (at least 5 characters)');
      await oneScoped(ctx, p, sessionId); await ctx.svc.rbac.authorize(p, action === 'refuse' ? 'session.terminate' : 'session.resume', { sessionId }); const s = await loadSession(ctx, sessionId); if (s.state !== 'waiting') throw conflict(`Session is ${s.state}, not waiting`, 'bad_state');
      let result = { action };
      if (action === 'admit') { const r = await ctx.svc.waitingRoom.tryAdmit(sessionId); if (!r.admitted) throw conflict('Admission requirements are not met', 'not_ready', { requirements: r.requirements }); result = { action, admitted: true }; }
      else if (action === 'refuse') { await ctx.svc.b5SessionStates.assert('waiting', 'terminated'); await ctx.db.query("UPDATE proctoring_sessions SET state='terminated', updated_at=$1 WHERE id=$2 AND state='waiting'", [nowIso(ctx), sessionId]); await ctx.record(sessionId, { type: 'session_terminated', payload: { by: p.userRef, reason: why, at: 'waiting_room' } }); result = { action, terminated: true }; }
      await put(ctx, 'b8_waiting_decisions', { session_id: sessionId, action, actor: p.userRef, reason: why, at: nowIso(ctx) }); await audit(ctx, p, `waiting_room.${action}`, 'session', sessionId, { reason: why }); return result;
    },
  }),
);
