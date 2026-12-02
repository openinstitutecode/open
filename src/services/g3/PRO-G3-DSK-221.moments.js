import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  one,
  insert,
  nowIso,
  text,
  oneOfList,
  badRequest,
  notFound,
  forbidden,
  audit,
  ms,
  eventWords,
} from './_g3.js';

export const TAGS = [
  { code: 'look_again', label: 'Look again later' },
  { code: 'candidate_asked', label: 'The candidate asked about it' },
  { code: 'technical', label: 'Technical problem' },
  { code: 'for_reviewer', label: 'For a reviewer' },
  { code: 'for_handover', label: 'For the next invigilator' },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-221',
    key: 'g3DskMoments',
    name: 'Bookmark a Moment with a Note',
    status: 'ui_untested',
    limitations:
      'A moment points at an event or an evidence item. When none is chosen the newest event of the session is used, and the response says so. The short note is stored beside the ordinary bookmark.',
  },
  (ctx) => {
    const shape = (b, n) => ({
      id: b.id,
      sessionId: b.session_id,
      author: b.author,
      label: b.label,
      eventId: b.event_id,
      evidenceId: b.evidence_id,
      offsetMs: b.offset_ms,
      at: b.created_at,
      note: n?.note || null,
      tag: n?.tag || null,
    });
    return {
      tags: () => TAGS,

      async add(
        p,
        sessionId,
        { label, note, tag = null, eventId = null, evidenceId = null, offsetMs = null } = {},
      ) {
        need(ctx, p, 'bookmark.write', 'bookmark.write.assigned');
        await oneScoped(ctx, p, sessionId);
        const title = text(label, 'label', { min: 3, max: 120 });
        const body = text(note, 'note', { required: false, max: 300 });
        const code = tag
          ? oneOfList(
              tag,
              TAGS.map((t) => t.code),
              'tag',
            )
          : null;
        let chosenEvent = eventId;
        let usedLatest = false;
        if (!chosenEvent && !evidenceId) {
          const last = await one(
            ctx,
            'SELECT id FROM proctoring_events WHERE session_id=$1 ORDER BY seq DESC LIMIT 1',
            [sessionId],
          );
          if (!last)
            throw badRequest(
              'There is nothing in this session to point at yet',
              { fields: ['eventId'] },
              'nothing_to_mark',
            );
          chosenEvent = last.id;
          usedLatest = true;
        }
        if (chosenEvent) {
          const e = await one(ctx, 'SELECT session_id FROM proctoring_events WHERE id=$1', [
            chosenEvent,
          ]);
          if (!e || e.session_id !== sessionId)
            throw badRequest('That event does not belong to this session', { fields: ['eventId'] });
        }
        const made = await ctx.svc.b8InvBookmarks.add(p, sessionId, {
          eventId: chosenEvent,
          evidenceId,
          offsetMs,
          label: title,
        });
        const id = typeof made === 'string' ? made : made.id || made.bookmarkId;
        if (body || code)
          await insert(ctx, 'g3_bookmark_notes', {
            bookmark_id: id,
            note: body || '',
            tag: code,
            updated_at: nowIso(ctx),
          });
        const b = await one(ctx, 'SELECT * FROM bookmarks WHERE id=$1', [id]);
        return { ...shape(b, { note: body, tag: code }), usedLatestEvent: usedLatest };
      },

      async update(p, bookmarkId, { label, note, tag } = {}) {
        need(ctx, p, 'live.board.view');
        const b = await one(ctx, 'SELECT * FROM bookmarks WHERE id=$1', [bookmarkId]);
        if (!b) throw notFound('No such bookmark');
        await oneScoped(ctx, p, b.session_id);
        if (b.author !== p.userRef)
          throw forbidden('Only the person who made a bookmark can change it');
        if (label !== undefined) {
          const title = text(label, 'label', { min: 3, max: 120 });
          await ctx.db.query('UPDATE bookmarks SET label=$1 WHERE id=$2', [title, bookmarkId]);
        }
        const cur = await one(ctx, 'SELECT * FROM g3_bookmark_notes WHERE bookmark_id=$1', [
          bookmarkId,
        ]);
        const nextNote =
          note === undefined ? cur?.note || '' : text(note, 'note', { required: false, max: 300 });
        const nextTag =
          tag === undefined
            ? cur?.tag || null
            : tag
              ? oneOfList(
                  tag,
                  TAGS.map((t) => t.code),
                  'tag',
                )
              : null;
        if (cur)
          await ctx.db.query(
            'UPDATE g3_bookmark_notes SET note=$1, tag=$2, updated_at=$3 WHERE bookmark_id=$4',
            [nextNote, nextTag, nowIso(ctx), bookmarkId],
          );
        else
          await insert(ctx, 'g3_bookmark_notes', {
            bookmark_id: bookmarkId,
            note: nextNote,
            tag: nextTag,
            updated_at: nowIso(ctx),
          });
        return shape(await one(ctx, 'SELECT * FROM bookmarks WHERE id=$1', [bookmarkId]), {
          note: nextNote,
          tag: nextTag,
        });
      },

      async remove(p, bookmarkId) {
        need(ctx, p, 'live.board.view');
        const b = await one(ctx, 'SELECT * FROM bookmarks WHERE id=$1', [bookmarkId]);
        if (!b) throw notFound('No such bookmark');
        await oneScoped(ctx, p, b.session_id);
        if (b.author !== p.userRef && !ctx.svc.rbac.hasPermission(p, 'oversight.view'))
          throw forbidden('Only the person who made a bookmark, or a supervisor, can remove it');
        await ctx.db.query('DELETE FROM g3_bookmark_notes WHERE bookmark_id=$1', [bookmarkId]);
        await ctx.db.query('DELETE FROM bookmarks WHERE id=$1', [bookmarkId]);
        await audit(ctx, p, 'desk.bookmark_removed', 'bookmark', bookmarkId, {
          sessionId: b.session_id,
        });
        return { removed: true };
      },

      /** The bookmarks of one session with their notes and what the pointed-at event was, in words. */
      async list(p, sessionId) {
        need(ctx, p, 'live.board.view');
        await oneScoped(ctx, p, sessionId);
        const list = await rows(
          ctx,
          'SELECT * FROM bookmarks WHERE session_id=$1 ORDER BY created_at',
          [sessionId],
        );
        const notes = new Map(
          (
            await rows(
              ctx,
              'SELECT * FROM g3_bookmark_notes WHERE bookmark_id IN (SELECT id FROM bookmarks WHERE session_id=$1)',
              [sessionId],
            )
          ).map((n) => [n.bookmark_id, n]),
        );
        const events = new Map(
          (
            await rows(
              ctx,
              'SELECT id, type, occurred_at FROM proctoring_events WHERE session_id=$1',
              [sessionId],
            )
          ).map((e) => [e.id, e]),
        );
        return {
          items: list.map((b) => {
            const ev = events.get(b.event_id);
            return {
              ...shape(b, notes.get(b.id)),
              event: ev && {
                type: ev.type,
                words: eventWords(ev.type),
                at: ev.occurred_at,
                secondsAfterMark: Math.round((ms(ev.occurred_at) - ms(b.created_at)) / 1000),
              },
            };
          }),
        };
      },
    };
  },
);
