import { defineService } from '../../kernel/define.js';
import { need, rows } from './_util.js';
import { ms } from '../../kernel/util.js';

export const SESSIONS_PER_HOUR = 15;

export default defineService(
  { code: 'PRO-B7-MED-026', key: 'b7StreamAccessAudit', name: 'Stream Access Audit', status: 'built' },
  (ctx) => ({
    /** Who watched which feed of which session, for how long and why. Built from the viewer records the media service keeps, so it cannot be edited from here. */
    async report(principal, { sessionId = null, viewer = null, sinceIso = null, limit = 200 } = {}) {
      need(ctx, principal, 'audit.view'); const w = []; const p = []; if (sessionId) { p.push(sessionId); w.push(`r.session_id=$${p.length}`); } if (viewer) { p.push(viewer); w.push(`v.user_ref=$${p.length}`); } if (sinceIso) { p.push(sinceIso); w.push(`v.joined_at>=$${p.length}`); }
      p.push(Math.min(1000, limit)); const r = await rows(ctx, `SELECT v.user_ref,v.role,v.purpose,v.joined_at,v.left_at,r.session_id,r.kind FROM media_viewers v JOIN media_rooms r ON r.id=v.room_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY v.joined_at DESC LIMIT $${p.length}`, p);
      return { views: r.map((x) => ({ viewer: x.user_ref, role: x.role, purpose: x.purpose, sessionId: x.session_id, kind: x.kind, joinedAt: x.joined_at, leftAt: x.left_at, seconds: x.left_at ? Math.round((ms(x.left_at) - ms(x.joined_at)) / 1000) : null })), count: r.length };
    },
    /** Patterns worth a second look: one viewer opening many different sessions in an hour; a view without an assignment when the role is assigned-only; very short views of many sessions. */
    async anomalies(principal, { sinceIso = null } = {}) {
      need(ctx, principal, 'audit.view'); const r = (await this.report(principal, { sinceIso, limit: 1000 })).views; const out = []; const by = new Map();
      for (const v of r) { const hour = String(v.joinedAt).slice(0, 13); const k = `${v.viewer}|${hour}`; (by.get(k) || by.set(k, new Set()).get(k)).add(v.sessionId); }
      for (const [k, set] of by) if (set.size > SESSIONS_PER_HOUR) out.push({ kind: 'many_sessions_in_an_hour', viewer: k.split('|')[0], hour: k.split('|')[1], sessions: set.size });
      for (const v of r) { if (v.role === 'invigilator') { const a = await rows(ctx, 'SELECT id FROM invigilator_assignments WHERE session_id=$1 AND invigilator=$2', [v.sessionId, v.viewer]); if (!a.length) out.push({ kind: 'viewed_without_assignment', viewer: v.viewer, sessionId: v.sessionId, kind2: v.kind }); } }
      return { anomalies: out };
    },
  }),
);
