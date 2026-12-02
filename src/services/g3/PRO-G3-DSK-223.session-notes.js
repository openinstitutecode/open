import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  one,
  put,
  nowIso,
  text,
  knownStaff,
  badRequest,
  notFound,
  oneOfList,
  audit,
} from './_g3.js';

export const NOTE_TEMPLATES = [
  { key: 'observation', label: 'What I saw', body: 'At [time] I saw: \nI did: \nThe candidate: ' },
  {
    key: 'candidate_request',
    label: 'The candidate asked',
    body: 'At [time] the candidate asked: \nI answered: ',
  },
  {
    key: 'technical',
    label: 'Technical problem',
    body: 'At [time] the candidate had this problem: \nWhat I tried: \nResult: ',
  },
  {
    key: 'arrangement',
    label: 'Arrangement in use',
    body: 'The agreed arrangement was used as follows: ',
  },
  {
    key: 'handover',
    label: 'For the next person',
    body: 'Still open on this session: \nWhat to watch: ',
  },
];
const MENTION = /(^|[\s(])@([A-Za-z0-9][A-Za-z0-9_.-]{1,39})\b/g;

export function mentionsIn(body) {
  return [...new Set([...String(body).matchAll(MENTION)].map((m) => m[2]))];
}

export default defineService(
  {
    code: 'PRO-G3-DSK-223',
    key: 'g3DskSessionNotes',
    name: 'Session Notes with Templates and Mentions',
    status: 'ui_untested',
    limitations:
      'A mention goes to a person who has acted as staff in this system; names that match nobody are refused. Mentions are possible only on notes staff can read, never on private notes. Nobody is paged: the person sees it the next time they open their mentions.',
  },
  (ctx) => ({
    templates: () => NOTE_TEMPLATES,

    async add(p, sessionId, { body, visibility = 'private', templateKey = null } = {}) {
      need(ctx, p, 'note.write', 'note.write.assigned');
      await oneScoped(ctx, p, sessionId);
      if (templateKey)
        oneOfList(
          templateKey,
          NOTE_TEMPLATES.map((t) => t.key),
          'templateKey',
        );
      const clean = text(body, 'body', { min: 5, max: 1500 });
      const names = mentionsIn(clean);
      if (templateKey) {
        const tpl = NOTE_TEMPLATES.find((t) => t.key === templateKey);
        if (clean.trim() === tpl.body.trim())
          throw badRequest(
            'Fill in the template before saving it',
            { fields: ['body'] },
            'template_unfilled',
          );
      }
      if (names.length) {
        if (visibility === 'private')
          throw badRequest(
            'A private note cannot mention someone. Share it with staff first.',
            { fields: ['visibility'] },
            'private_mention',
          );
        const staff = await knownStaff(ctx);
        const unknown = names.filter((n) => !staff.has(n));
        if (unknown.length)
          throw badRequest(
            `Nobody called ${unknown.map((n) => `@${n}`).join(', ')} works on this desk`,
            { fields: ['body'] },
            'unknown_mention',
          );
        if (names.includes(p.userRef))
          throw badRequest('You cannot mention yourself', { fields: ['body'] }, 'self_mention');
      }
      const made = await ctx.svc.b8InvNotes.add(p, sessionId, { body: clean, visibility });
      const noteId = typeof made === 'string' ? made : made.id || made.noteId;
      const now = nowIso(ctx);
      for (const n of names)
        await put(ctx, 'g3_note_mentions', {
          note_id: noteId,
          session_id: sessionId,
          author: p.userRef,
          mentioned: n,
          read_at: null,
          at: now,
        });
      if (names.length)
        await audit(ctx, p, 'desk.note_mention', 'session', sessionId, { mentioned: names });
      return { id: noteId, mentioned: names };
    },

    /** Notes that mention this person, newest first. */
    async mentions(p, { unreadOnly = false } = {}) {
      need(ctx, p, 'live.board.view');
      const list = await rows(
        ctx,
        `SELECT m.*, n.body, s.student_ref, s.exam_id FROM g3_note_mentions m
         JOIN invigilator_notes n ON n.id = m.note_id JOIN proctoring_sessions s ON s.id = m.session_id
         WHERE m.mentioned=$1 AND s.institution_id=$2 ${unreadOnly ? 'AND m.read_at IS NULL' : ''} ORDER BY m.at DESC LIMIT 100`,
        [p.userRef, p.inst],
      );
      return {
        unread: list.filter((m) => !m.read_at).length,
        items: list.map((m) => ({
          id: m.id,
          sessionId: m.session_id,
          studentRef: m.student_ref,
          examId: m.exam_id,
          from: m.author,
          text: m.body,
          at: m.at,
          readAt: m.read_at,
        })),
      };
    },

    async markRead(p, id) {
      need(ctx, p, 'live.board.view');
      const m = await one(ctx, 'SELECT * FROM g3_note_mentions WHERE id=$1 AND mentioned=$2', [
        id,
        p.userRef,
      ]);
      if (!m) throw notFound('No such mention');
      if (!m.read_at)
        await ctx.db.query('UPDATE g3_note_mentions SET read_at=$1 WHERE id=$2', [nowIso(ctx), id]);
      return { read: true };
    },
  }),
);
