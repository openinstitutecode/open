import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-SCR-011', key: 'screenBookmarks', name: 'Screen Evidence Bookmarks', status: 'built' },
  (ctx) => ({
    /** Bookmark a moment (offset in ms) in sealed screen evidence, or a screen-related event. */
    async add(principal, sessionId, { evidenceId = null, eventId = null, offsetMs = null, label }) {
      if (evidenceId) {
        const e = (await ctx.db.query('SELECT kind, state FROM proctoring_evidence WHERE id=$1 AND session_id=$2', [evidenceId, sessionId])).rows[0];
        if (!e || e.kind !== 'screen' || e.state !== 'sealed') throw badRequest('evidenceId must be a sealed screen evidence item of this session');
      } else if (eventId) {
        const e = (await ctx.db.query('SELECT type FROM proctoring_events WHERE id=$1 AND session_id=$2', [eventId, sessionId])).rows[0];
        if (!e || !['focus_lost', 'visibility_hidden', 'fullscreen_exit', 'display_change', 'screen_share_stopped', 'screen_share_resumed'].includes(e.type)) throw badRequest('eventId must be a screen-related event of this session');
      } else throw badRequest('evidenceId or eventId required');
      return ctx.svc.bookmarks.add(principal, sessionId, { evidenceId, eventId, offsetMs, label });
    },
  }),
);
