import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-011', key: 'notes', name: 'Private Invigilator Notes', status: 'built' },
  (ctx) => ({
    /** visibility "private": author + oversight roles only. "staff": any staff who may view the session. Candidates never see notes. */
    async add(principal, sessionId, { body, visibility = 'private' }) {
      await ctx.svc.rbac.authorize(principal, 'note.write', { sessionId });
      if (!body || body.trim().length < 2) throw badRequest('note body required');
      if (!['private', 'staff'].includes(visibility)) throw badRequest('visibility must be private or staff');
      const id = uuid();
      await ctx.db.query('INSERT INTO invigilator_notes (id, session_id, author, visibility, body, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, sessionId, principal.userRef, visibility, body.trim(), ctx.nowIso()]);
      return { id };
    },
    async list(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const oversight = ctx.svc.rbac.hasPermission(principal, 'oversight.view');
      const rows = (await ctx.db.query('SELECT * FROM invigilator_notes WHERE session_id=$1 ORDER BY created_at', [sessionId])).rows;
      const visible = rows.filter((n) => n.visibility === 'staff' || n.author === principal.userRef || oversight);
      if (visible.length !== rows.length || oversight) {
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'notes.read', targetType: 'session', targetId: sessionId, details: { count: visible.length, oversight } });
      }
      return visible.map((n) => ({ id: n.id, author: n.author, visibility: n.visibility, body: n.body, createdAt: ms(n.created_at) }));
    },
  }),
);
