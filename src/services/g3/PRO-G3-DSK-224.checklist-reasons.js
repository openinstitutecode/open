import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, put, nowIso, text, conflict, audit } from './_g3.js';

const CLOSED = ['submitted', 'closed', 'terminated', 'abandoned'];

export default defineService(
  {
    code: 'PRO-G3-DSK-224',
    key: 'g3DskChecklistReasons',
    name: 'Checklist Ticks with Reasons',
    status: 'ui_untested',
    limitations:
      'Ticking and unticking go through the ordinary checklist; this adds the log and requires a reason for an untick. The checklist is a prompt for a person, not a gate on closing the session.',
  },
  (ctx) => ({
    async tick(p, sessionId, item, { note = null } = {}) {
      await oneScoped(ctx, p, sessionId);
      const clean = text(note, 'note', { required: false, max: 200 });
      const r = await ctx.svc.b8InvChecklist.tick(p, sessionId, item, clean || null);
      await put(ctx, 'g3_checklist_log', {
        session_id: sessionId,
        item,
        action: 'tick',
        actor: p.userRef,
        reason: clean || null,
        at: nowIso(ctx),
      });
      return r;
    },

    /** Taking a tick back needs a reason of at least ten characters, so the next person knows why it was undone. */
    async untick(p, sessionId, item, { reason } = {}) {
      const s = await oneScoped(ctx, p, sessionId);
      if (CLOSED.includes(s.state))
        throw conflict(
          'The session has ended, so its checklist can no longer change.',
          'session_ended',
        );
      const why = text(reason, 'reason', { min: 10, max: 300 });
      const r = await ctx.svc.b8InvChecklist.untick(p, sessionId, item);
      await put(ctx, 'g3_checklist_log', {
        session_id: sessionId,
        item,
        action: 'untick',
        actor: p.userRef,
        reason: why,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'desk.checklist_untick', 'session', sessionId, { item, reason: why });
      return r;
    },

    async history(p, sessionId) {
      need(ctx, p, 'live.board.view');
      await oneScoped(ctx, p, sessionId);
      const list = await rows(
        ctx,
        'SELECT * FROM g3_checklist_log WHERE session_id=$1 ORDER BY at DESC LIMIT 200',
        [sessionId],
      );
      const label = new Map(ctx.svc.b8InvChecklist.items().map((i) => [i.id, i.text]));
      return {
        items: list.map((r) => ({
          id: r.id,
          item: r.item,
          text: label.get(r.item) || r.item,
          action: r.action,
          by: r.actor,
          reason: r.reason,
          at: r.at,
        })),
      };
    },
  }),
);
