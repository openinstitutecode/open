import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, pageOf, badRequest } from './_b8.js';
import { ms } from '../../kernel/util.js';

export const CATEGORIES = ['event', 'alert', 'warning', 'pause', 'interruption', 'note', 'transition'];
export default defineService(
  { code: 'PRO-B8-INV-009', key: 'b8InvTimeline', name: 'Candidate Session Timeline', status: 'ui_untested', limitations: 'Merging, category filters and cursor paging are tested through the API; the timeline page was NOT opened in a browser.' },
  (ctx) => ({
    /** One ordered account of the attempt from every source, newest last, with a cursor so a long session never loads at once. Private notes of other staff are excluded. */
    async build(p, sessionId, q = {}) {
      need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); const cats = q.categories ? String(q.categories).split(',') : CATEGORIES; for (const c of cats) if (!CATEGORIES.includes(c)) throw badRequest(`unknown category ${c}`); const { limit } = pageOf({ limit: q.limit }, { def: 100, max: 500 }); const before = q.before ? ms(q.before) : Infinity; const items = [];
      if (cats.includes('event')) for (const e of await rows(ctx, "SELECT seq,type,severity,occurred_at FROM proctoring_events WHERE session_id=$1 AND category<>'technical' ORDER BY seq DESC LIMIT 1000", [sessionId])) items.push({ at: ms(e.occurred_at), category: 'event', title: e.type, severity: e.severity, ref: `event:${e.seq}` });
      if (cats.includes('event')) for (const e of await rows(ctx, "SELECT seq,type,severity,occurred_at FROM proctoring_events WHERE session_id=$1 AND category='technical' AND severity<>'info' ORDER BY seq DESC LIMIT 300", [sessionId])) items.push({ at: ms(e.occurred_at), category: 'event', title: e.type, severity: e.severity, ref: `event:${e.seq}` });
      if (cats.includes('alert')) for (const a of await rows(ctx, 'SELECT id,title,severity,status,created_at FROM proctoring_alerts WHERE session_id=$1', [sessionId])) items.push({ at: ms(a.created_at), category: 'alert', title: a.title, severity: a.severity, status: a.status, ref: `alert:${a.id}` });
      if (cats.includes('warning')) for (const w of await rows(ctx, 'SELECT id,message,severity,created_at,acknowledged_at FROM warnings WHERE session_id=$1', [sessionId])) items.push({ at: ms(w.created_at), category: 'warning', title: w.message, severity: w.severity, status: w.acknowledged_at ? 'acknowledged' : 'unacknowledged', ref: `warning:${w.id}` });
      if (cats.includes('pause')) for (const r of await rows(ctx, 'SELECT id,kind,status,requested_at FROM pause_requests WHERE session_id=$1', [sessionId])) items.push({ at: ms(r.requested_at), category: 'pause', title: `Pause requested (${r.kind})`, status: r.status, ref: `pause:${r.id}` });
      if (cats.includes('interruption')) for (const i of await rows(ctx, 'SELECT id,kind,started_at,ended_at FROM session_interruptions WHERE session_id=$1', [sessionId])) items.push({ at: ms(i.started_at), category: 'interruption', title: `Interruption: ${i.kind}`, status: i.ended_at ? 'ended' : 'open', ref: `interruption:${i.id}` });
      if (cats.includes('note')) for (const n of await rows(ctx, "SELECT id,author,visibility,created_at FROM invigilator_notes WHERE session_id=$1 AND (visibility='staff' OR author=$2)", [sessionId, p.userRef])) items.push({ at: ms(n.created_at), category: 'note', title: 'Note added', author: n.author, ref: `note:${n.id}` });
      if (cats.includes('transition')) for (const t of await rows(ctx, 'SELECT id,from_state,to_state,at FROM b5_session_transitions WHERE session_id=$1', [sessionId])) items.push({ at: ms(t.at), category: 'transition', title: `${t.from_state} to ${t.to_state}`, ref: `transition:${t.id}` });
      const sorted = items.filter((i) => i.at < before).sort((a, b) => b.at - a.at || a.ref.localeCompare(b.ref)); const page = sorted.slice(0, limit).reverse(); return { sessionId, items: page, nextBefore: sorted.length > limit ? new Date(page[0].at).toISOString() : null, total: sorted.length };
    },
  }),
);
