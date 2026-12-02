import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, one, badRequest, conflict } from './_b8.js';

export const NEAR_MS = 2000;
export default defineService(
  { code: 'PRO-B8-INV-021', key: 'b8InvBookmarks', name: 'Evidence Bookmarking', status: 'ui_untested', limitations: 'Validation, near-duplicate detection and listing are tested through the API; bookmarking from a playing recording was NOT done in a browser.' },
  (ctx) => ({
    /** A bookmark points at an event or at an offset in a piece of evidence of this session. Two bookmarks within 2 s of each other on the same evidence are one moment, so the second is refused with a pointer to the first. */
    async add(p, sessionId, { eventId = null, evidenceId = null, offsetMs = null, label }) {
      need(ctx, p, 'bookmark.write', 'bookmark.write.assigned'); await oneScoped(ctx, p, sessionId); const l = String(label || '').trim(); if (l.length < 3 || l.length > 120) throw badRequest('label must be 3 to 120 characters'); if (!eventId && !evidenceId) throw badRequest('point at an event or an evidence item');
      if (evidenceId) { const e = await one(ctx, 'SELECT session_id FROM proctoring_evidence WHERE id=$1', [evidenceId]); if (!e || e.session_id !== sessionId) throw badRequest('That evidence does not belong to this session'); if (offsetMs !== null && (!Number.isInteger(offsetMs) || offsetMs < 0)) throw badRequest('offsetMs must be a non-negative integer'); const near = (await rows(ctx, 'SELECT id,offset_ms,label FROM bookmarks WHERE session_id=$1 AND evidence_id=$2 AND offset_ms IS NOT NULL', [sessionId, evidenceId])).find((b) => offsetMs !== null && Math.abs(Number(b.offset_ms) - offsetMs) <= NEAR_MS); if (near) throw conflict('There is already a bookmark within 2 seconds of that moment', 'near_duplicate', { existing: near.id, label: near.label }); }
      if (eventId && !(await one(ctx, 'SELECT 1 AS x FROM proctoring_events WHERE id=$1 AND session_id=$2', [eventId, sessionId]))) throw badRequest('That event is not in this session');
      return ctx.svc.bookmarks.add(p, sessionId, { eventId, evidenceId, offsetMs, label: l });
    },
    async list(p, sessionId) { need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); return rows(ctx, 'SELECT id,author,event_id,evidence_id,offset_ms,label,created_at FROM bookmarks WHERE session_id=$1 ORDER BY evidence_id, offset_ms, created_at', [sessionId]); },
  }),
);
