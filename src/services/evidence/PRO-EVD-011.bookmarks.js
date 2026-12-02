import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-EVD-011', key: 'bookmarks', name: 'Event Bookmarks', status: 'built' },
  (ctx) => ({
    /** Marks a moment (an event and/or an evidence item, optionally an offset in a recording) for efficient review. */
    async add(principal, sessionId, { eventId = null, evidenceId = null, offsetMs = null, label }) {
      await ctx.svc.rbac.authorize(principal, 'bookmark.write', { sessionId });
      if (!label || label.length < 2) throw badRequest('label required');
      if (!eventId && !evidenceId) throw badRequest('Bookmark needs an eventId or evidenceId');
      if (eventId && !(await ctx.db.query('SELECT id FROM proctoring_events WHERE id=$1 AND session_id=$2', [eventId, sessionId])).rows[0]) throw badRequest('event not in this session');
      if (evidenceId && !(await ctx.db.query('SELECT id FROM proctoring_evidence WHERE id=$1 AND session_id=$2', [evidenceId, sessionId])).rows[0]) throw badRequest('evidence not in this session');
      const id = uuid();
      await ctx.db.query('INSERT INTO bookmarks (id, session_id, author, event_id, evidence_id, offset_ms, label, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, sessionId, principal.userRef, eventId, evidenceId, offsetMs, label, ctx.nowIso()]);
      return { id };
    },
    async list(sessionId) {
      return (await ctx.db.query('SELECT * FROM bookmarks WHERE session_id=$1 ORDER BY created_at', [sessionId])).rows
        .map((r) => ({ id: r.id, author: r.author, eventId: r.event_id, evidenceId: r.evidence_id, offsetMs: r.offset_ms, label: r.label, createdAt: ms(r.created_at) }));
    },
  }),
);
