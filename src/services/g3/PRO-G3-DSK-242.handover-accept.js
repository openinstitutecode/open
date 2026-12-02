import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  badRequest,
  conflict,
  notFound,
  forbidden,
  asJson,
  knownStaff,
  ms,
  minutesOf,
  audit,
} from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-242',
    key: 'g3DskHandoverAccept',
    name: 'Handover Read-and-Accept',
    status: 'ui_untested',
    limitations:
      'The sessions move when the handover is composed (as before). The next person then reads and accepts; until they accept, the handover shows as waiting and the sender can see that. Accepting is a statement that they read it, not a transfer of responsibility on its own.',
  },
  (ctx) => ({
    async compose(p, { to, examId = null, note } = {}) {
      need(ctx, p, 'handover.manage');
      const target = text(to, 'to', { min: 2, max: 60 });
      const staff = await knownStaff(ctx);
      if (!staff.has(target))
        throw badRequest(
          'Nobody called that works on this desk',
          { fields: ['to'] },
          'unknown_person',
        );
      const out = await ctx.svc.b8InvEscalation.handover(p, {
        from: p.userRef,
        to: target,
        examId,
        note: text(note, 'note', { min: 5, max: 1500 }),
      });
      const id = await put(ctx, 'g3_handovers', {
        from_user: p.userRef,
        to_user: target,
        exam_id: examId,
        note,
        session_ids: out.transferred || [],
        open_alerts: out.openAlerts || 0,
        pending_pause: out.pendingPause || 0,
        created_at: nowIso(ctx),
        read_at: null,
        accepted_at: null,
        accept_note: null,
      });
      await audit(ctx, p, 'desk.handover_composed', 'handover', id, {
        to: target,
        sessions: (out.transferred || []).length,
      });
      return { id, ...out };
    },

    /** Handovers waiting for me and ones I sent that nobody has accepted. */
    async inbox(p) {
      need(ctx, p, 'live.board.view');
      const incoming = await rows(
        ctx,
        'SELECT * FROM g3_handovers WHERE to_user=$1 ORDER BY created_at DESC LIMIT 50',
        [p.userRef],
      );
      const outgoing = await rows(
        ctx,
        'SELECT * FROM g3_handovers WHERE from_user=$1 ORDER BY created_at DESC LIMIT 50',
        [p.userRef],
      );
      const shape = (h) => ({
        id: h.id,
        from: h.from_user,
        to: h.to_user,
        examId: h.exam_id,
        note: h.note,
        sessions: asJson(h.session_ids, []).length,
        openAlerts: h.open_alerts,
        pendingPause: h.pending_pause,
        at: h.created_at,
        readAt: h.read_at,
        acceptedAt: h.accepted_at,
        acceptNote: h.accept_note,
        waitingMinutes: h.accepted_at ? null : minutesOf(ctx.clock.now() - ms(h.created_at)),
        state: h.accepted_at ? 'accepted' : h.read_at ? 'read' : 'waiting',
      });
      return {
        incoming: incoming.map(shape),
        outgoing: outgoing.map(shape),
        toAccept: incoming.filter((h) => !h.accepted_at).length,
      };
    },

    async open(p, id) {
      need(ctx, p, 'live.board.view');
      const h = await one(ctx, 'SELECT * FROM g3_handovers WHERE id=$1', [id]);
      if (!h) throw notFound('No such handover');
      if (
        ![h.to_user, h.from_user].includes(p.userRef) &&
        !ctx.svc.rbac.hasPermission(p, 'oversight.view')
      )
        throw forbidden('This handover is not yours');
      if (h.to_user === p.userRef && !h.read_at)
        await ctx.db.query('UPDATE g3_handovers SET read_at=$1 WHERE id=$2', [nowIso(ctx), id]);
      const sessionIds = asJson(h.session_ids, []);
      const sessions = sessionIds.length
        ? await rows(
            ctx,
            `SELECT id, student_ref, state, exam_id FROM proctoring_sessions WHERE id IN (${sessionIds.map((_, i) => `$${i + 1}`).join(',')})`,
            sessionIds,
          )
        : [];
      return {
        id,
        from: h.from_user,
        to: h.to_user,
        note: h.note,
        examId: h.exam_id,
        at: h.created_at,
        openAlerts: h.open_alerts,
        pendingPause: h.pending_pause,
        sessions: sessions.map((s) => ({
          sessionId: s.id,
          studentRef: s.student_ref,
          state: s.state,
          examId: s.exam_id,
        })),
        accepted: !!h.accepted_at,
        acceptedAt: h.accepted_at,
      };
    },

    async accept(p, id, { note = null } = {}) {
      need(ctx, p, 'live.board.view');
      const h = await one(ctx, 'SELECT * FROM g3_handovers WHERE id=$1', [id]);
      if (!h) throw notFound('No such handover');
      if (h.to_user !== p.userRef)
        throw forbidden('Only the person the handover is for can accept it');
      if (h.accepted_at) throw conflict('You already accepted this handover.', 'already_accepted');
      if (!h.read_at) throw conflict('Open and read the handover before accepting it.', 'not_read');
      const n = text(note, 'note', { required: false, max: 300 });
      await ctx.db.query('UPDATE g3_handovers SET accepted_at=$1, accept_note=$2 WHERE id=$3', [
        nowIso(ctx),
        n || null,
        id,
      ]);
      await audit(ctx, p, 'desk.handover_accepted', 'handover', id, { from: h.from_user });
      return { accepted: true };
    },
  }),
);
