import { defineService } from '../../kernel/define.js';
import {
  need,
  scopedSessions,
  rows,
  marks,
  eventWords,
  ms,
  oneOfList,
  badRequest,
  pageOf,
  paged,
} from './_g3.js';
import { TAGS } from './PRO-G3-DSK-221.moments.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-222',
    key: 'g3DskMyBookmarks',
    name: 'Bookmarks Across My Sessions',
    status: 'ui_untested',
    limitations:
      'Lists bookmarks on sessions this person may see, whoever made them, with a switch for "only mine". Tested through the API.',
  },
  (ctx) => ({
    async list(p, q = {}) {
      need(ctx, p, 'live.board.view');
      if (q.tag)
        oneOfList(
          q.tag,
          TAGS.map((t) => t.code),
          'tag',
        );
      const sessions = await scopedSessions(ctx, p, { examId: q.examId || null });
      if (!sessions.length)
        return { items: [], page: { total: 0, limit: 0, offset: 0, hasMore: false }, tags: TAGS };
      const byId = new Map(sessions.map((s) => [s.id, s]));
      const ids = [...byId.keys()];
      let list = await rows(
        ctx,
        `SELECT * FROM bookmarks WHERE session_id IN (${marks(ids)}) ORDER BY created_at DESC`,
        ids,
      );
      if (q.mine === '1' || q.mine === true) list = list.filter((b) => b.author === p.userRef);
      const from = q.from ? Date.parse(q.from) : null;
      const to = q.to ? Date.parse(q.to) : null;
      if ((q.from && Number.isNaN(from)) || (q.to && Number.isNaN(to)))
        throw badRequest('from and to must be dates', { fields: ['from', 'to'] });
      list = list.filter(
        (b) =>
          (from === null || ms(b.created_at) >= from) && (to === null || ms(b.created_at) <= to),
      );
      const notes = new Map(
        (
          await rows(
            ctx,
            `SELECT * FROM g3_bookmark_notes WHERE bookmark_id IN (SELECT id FROM bookmarks WHERE session_id IN (${marks(ids)}))`,
            ids,
          )
        ).map((n) => [n.bookmark_id, n]),
      );
      const evIds = [...new Set(list.map((b) => b.event_id).filter(Boolean))];
      const events = new Map(
        evIds.length
          ? (
              await rows(
                ctx,
                `SELECT id, type FROM proctoring_events WHERE id IN (${marks(evIds)})`,
                evIds,
              )
            ).map((e) => [e.id, e])
          : [],
      );
      const needle = String(q.search || '')
        .trim()
        .toLowerCase();
      let items = list.map((b) => {
        const s = byId.get(b.session_id);
        const n = notes.get(b.id);
        const ev = events.get(b.event_id);
        return {
          id: b.id,
          sessionId: b.session_id,
          studentRef: s.student_ref,
          examId: s.exam_id,
          label: b.label,
          note: n?.note || null,
          tag: n?.tag || null,
          author: b.author,
          mine: b.author === p.userRef,
          at: b.created_at,
          offsetMs: b.offset_ms,
          eventWords: ev ? eventWords(ev.type) : null,
          evidenceId: b.evidence_id,
        };
      });
      if (q.tag) items = items.filter((i) => i.tag === q.tag);
      if (needle)
        items = items.filter((i) =>
          `${i.label} ${i.note || ''} ${i.studentRef}`.toLowerCase().includes(needle),
        );
      const counts = Object.fromEntries(
        TAGS.map((t) => [t.code, items.filter((i) => i.tag === t.code).length]),
      );
      const pg = paged(items, pageOf(q, { def: 50, max: 200 }));
      return { ...pg, counts, untagged: items.filter((i) => !i.tag).length, tags: TAGS };
    },
  }),
);
