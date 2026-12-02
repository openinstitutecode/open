import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, one, badRequest, conflict } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-016', key: 'b8InvPause', name: 'Pause and Resume Controls', status: 'ui_untested', limitations: 'State reporting, decision rules and resume guards are tested through the API; the controls were NOT used in a browser.' },
  (ctx) => ({
    /** What can be done to this session right now, and why not when it cannot. */
    async controls(p, sessionId) {
      need(ctx, p, 'live.board.view'); const s = await oneScoped(ctx, p, sessionId); const pending = await rows(ctx, "SELECT id,kind,reason,requested_at FROM pause_requests WHERE session_id=$1 AND status='pending' ORDER BY requested_at", [sessionId]); const emergency = (s.lock_reason || '').startsWith('emergency:');
      const can = { decidePause: pending.length > 0 && ['active'].includes(s.state), resume: ['paused', 'locked'].includes(s.state) && !emergency }; const why = {}; if (!can.decidePause) why.decidePause = pending.length ? `Session is ${s.state}` : 'No pause request is waiting'; if (!can.resume) why.resume = emergency ? 'An emergency interruption is resolved by the emergency workflow' : `Session is ${s.state}, not paused or locked`;
      return { sessionId, state: s.state, pausedForMs: s.paused_at ? ctx.clock.now() - ms(s.paused_at) : null, pauseCount: Number(s.pause_count || 0), pending: pending.map((r) => ({ id: r.id, kind: r.kind, reason: r.reason, waitingMs: ctx.clock.now() - ms(r.requested_at) })), can, why };
    },
    async decide(p, requestId, { approve, note = null }) { if (typeof approve !== 'boolean') throw badRequest('approve must be true or false'); if (!approve && String(note || '').trim().length < 5) throw badRequest('A reason is required to decline a pause', null, 'note_required'); return ctx.svc.pauseRequests.decide(p, requestId, { approve, note }); },
    async resume(p, sessionId, reason) { await oneScoped(ctx, p, sessionId); return ctx.svc.controlledResume.resume(p, sessionId, reason); },
  }),
);
