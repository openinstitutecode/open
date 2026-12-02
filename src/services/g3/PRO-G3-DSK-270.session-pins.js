import { defineService } from '../../kernel/define.js';
import {
  need,
  ownerOf,
  rows,
  one,
  nowIso,
  text,
  conflict,
  notFound,
  oneScoped,
  scopedSessions,
} from './_g3.js';

const MAX_PINS = 12;
const ENDED = ['submitted', 'closed', 'terminated', 'abandoned'];

export default defineService(
  {
    code: 'PRO-G3-DSK-270',
    key: 'g3DskSessionPins',
    name: 'Keep an Eye On (Pinned Sessions)',
    status: 'ui_untested',
    limitations:
      'A pin is private to the person who made it and only changes where that person sees a session on their own board. It never changes what anyone else sees and is not a flag against the candidate. A pin on a session that has ended is dropped the next time the list is read.',
  },
  (ctx) => ({
    async pin(p, sessionId, { note = null } = {}) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      if (ENDED.includes(s.state))
        throw conflict(
          'That session has ended, so there is nothing to keep an eye on.',
          'session_ended',
        );
      const body = text(note, 'note', { required: false, max: 160 });
      const mine = await rows(ctx, 'SELECT session_id FROM g3_pins WHERE owner=$1', [ownerOf(p)]);
      const already = mine.some((r) => r.session_id === sessionId);
      if (!already && mine.length >= MAX_PINS)
        throw conflict(
          `You can keep an eye on ${MAX_PINS} sessions at a time. Let one go first.`,
          'pin_limit',
        );
      await ctx.db.query(
        `INSERT INTO g3_pins (owner, session_id, note, pinned_at) VALUES ($1,$2,$3,$4)
         ON CONFLICT (owner, session_id) DO UPDATE SET note=$3`,
        [ownerOf(p), sessionId, body || null, nowIso(ctx)],
      );
      return {
        pinned: true,
        sessionId,
        note: body || null,
        count: already ? mine.length : mine.length + 1,
        limit: MAX_PINS,
      };
    },

    async unpin(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const r = await ctx.db.query('DELETE FROM g3_pins WHERE owner=$1 AND session_id=$2', [
        ownerOf(p),
        sessionId,
      ]);
      if (!r.rowCount) throw notFound('That session was not pinned');
      return { pinned: false, sessionId };
    },

    /** My pinned sessions with where each stands now. Pins on ended sessions are removed. */
    async list(p) {
      need(ctx, p, 'live.board.view');
      const mine = await rows(ctx, 'SELECT * FROM g3_pins WHERE owner=$1 ORDER BY pinned_at', [
        ownerOf(p),
      ]);
      if (!mine.length) return { items: [], limit: MAX_PINS };
      const sessions = await scopedSessions(ctx, p);
      const byId = new Map(sessions.map((s) => [s.id, s]));
      const items = [];
      for (const pin of mine) {
        const s = byId.get(pin.session_id);
        const gone = !s || ENDED.includes(s.state);
        if (gone) {
          await ctx.db.query('DELETE FROM g3_pins WHERE owner=$1 AND session_id=$2', [
            ownerOf(p),
            pin.session_id,
          ]);
          continue;
        }
        items.push({
          sessionId: s.id,
          studentRef: s.student_ref,
          examId: s.exam_id,
          state: s.state,
          note: pin.note,
          pinnedAt: pin.pinned_at,
        });
      }
      return { items, limit: MAX_PINS };
    },

    async isPinned(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const r = await one(ctx, 'SELECT note FROM g3_pins WHERE owner=$1 AND session_id=$2', [
        ownerOf(p),
        sessionId,
      ]);
      return { pinned: !!r, note: r?.note || null };
    },
  }),
);
