import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, nowIso, badRequest, conflict, pct } from './_b8.js';

export const ITEMS = [
  { id: 'identity_confirmed', text: 'Candidate identity confirmed against the roster', required: true },
  { id: 'room_scan_ok', text: 'Workspace is as described in the instructions', required: true },
  { id: 'connection_stable', text: 'Connection and streams are stable', required: true },
  { id: 'alerts_reviewed', text: 'Every open alert has been looked at', required: true },
  { id: 'interruptions_recorded', text: 'Interruptions are recorded with their cause', required: false },
  { id: 'handover_noted', text: 'Anything open is in the handover note', required: false },
];
export default defineService(
  { code: 'PRO-B8-INV-022', key: 'b8InvChecklist', name: 'Session Review Checklist', status: 'ui_untested', limitations: 'Item rules (some derived from the record, some ticked by hand) are tested through the API; the checklist page was NOT used in a browser.' },
  (ctx) => ({
    items() { return ITEMS; },
    /** Two items are checked against the record and cannot be ticked by hand: alerts_reviewed fails while any alert is open, identity_confirmed needs a passed identity check. */
    async status(p, sessionId) {
      need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); const ticked = new Map((await rows(ctx, 'SELECT item,done_by,done_at,note FROM b8_review_checklists WHERE session_id=$1', [sessionId])).map((r) => [r.item, r]));
      const open = (await rows(ctx, "SELECT COUNT(*) AS n FROM proctoring_alerts WHERE session_id=$1 AND status='open'", [sessionId]))[0]; const id = (await rows(ctx, 'SELECT status FROM identity_checks WHERE session_id=$1', [sessionId])).some((r) => ['passed', 'manual_passed'].includes(r.status));
      const items = ITEMS.map((i) => { const t = ticked.get(i.id); let blocked = null; if (i.id === 'alerts_reviewed' && Number(open.n) > 0) blocked = `${open.n} alert(s) still open`; if (i.id === 'identity_confirmed' && !id) blocked = 'No passed identity check on record'; return { ...i, done: !!t && !blocked, by: t?.done_by || null, at: t?.done_at || null, blocked }; });
      const req = items.filter((i) => i.required); return { sessionId, items, requiredDone: req.filter((i) => i.done).length, requiredTotal: req.length, percent: pct(items.filter((i) => i.done).length, items.length), complete: req.every((i) => i.done) };
    },
    async tick(p, sessionId, itemId, note = null) {
      need(ctx, p, 'note.write', 'note.write.assigned'); const item = ITEMS.find((i) => i.id === itemId); if (!item) throw badRequest('unknown checklist item'); const st = await this.status(p, sessionId); const cur = st.items.find((i) => i.id === itemId); if (cur.blocked) throw conflict(cur.blocked, 'item_blocked');
      await ctx.db.query('DELETE FROM b8_review_checklists WHERE session_id=$1 AND item=$2', [sessionId, itemId]); await ctx.db.query('INSERT INTO b8_review_checklists (session_id,item,done_by,done_at,note) VALUES ($1,$2,$3,$4,$5)', [sessionId, itemId, p.userRef, nowIso(ctx), note ? String(note).slice(0, 300) : null]); return this.status(p, sessionId);
    },
    async untick(p, sessionId, itemId) { need(ctx, p, 'note.write', 'note.write.assigned'); await oneScoped(ctx, p, sessionId); await ctx.db.query('DELETE FROM b8_review_checklists WHERE session_id=$1 AND item=$2 AND done_by=$3', [sessionId, itemId, p.userRef]); return this.status(p, sessionId); },
  }),
);
