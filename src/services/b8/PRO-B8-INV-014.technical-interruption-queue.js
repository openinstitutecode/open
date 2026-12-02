import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, rows, marks } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-014', key: 'b8InvInterruptions', name: 'Technical Interruption Queue', status: 'ui_untested', limitations: 'Combining and ageing of interruptions, device problems and technical pause requests is tested through the API; the queue page was NOT opened in a browser.' },
  (ctx) => ({
    async queue(p, { examId = null } = {}) {
      need(ctx, p, 'live.board.view'); const sessions = await scopedSessions(ctx, p, { examId }); const ids = sessions.map((s) => s.id); const who = new Map(sessions.map((s) => [s.id, s])); const now = ctx.clock.now(); const items = []; if (!ids.length) return { count: 0, items };
      for (const i of await rows(ctx, `SELECT id,session_id,kind,started_at FROM session_interruptions WHERE ended_at IS NULL AND session_id IN (${marks(ids)})`, ids)) items.push({ kind: 'interruption', ref: i.id, sessionId: i.session_id, summary: `Interruption: ${i.kind}`, waitingMs: now - ms(i.started_at), priority: 2 });
      for (const r of await rows(ctx, `SELECT id,session_id,kind,reason,requested_at FROM pause_requests WHERE status='pending' AND kind='technical' AND session_id IN (${marks(ids)})`, ids)) items.push({ kind: 'pause_request', ref: r.id, sessionId: r.session_id, summary: `Technical pause requested`, waitingMs: now - ms(r.requested_at), priority: 1 });
      for (const d of await rows(ctx, `SELECT id,session_id,device_kind,error_name,state,at FROM b7_perm_recovery WHERE state<>'resolved' AND session_id IN (${marks(ids)})`, ids)) items.push({ kind: 'device_problem', ref: d.id, sessionId: d.session_id, summary: `${d.device_kind}: ${d.error_name}`, waitingMs: now - ms(d.at), priority: d.state === 'escalated' ? 1 : 3 });
      for (const s of sessions) if (s.last_heartbeat_at && ['active', 'paused'].includes(s.state) && now - ms(s.last_heartbeat_at) > 90000) items.push({ kind: 'connection_lost', ref: s.id, sessionId: s.id, summary: 'Connection lost', waitingMs: now - ms(s.last_heartbeat_at), priority: 1 });
      items.forEach((i) => { i.studentRef = who.get(i.sessionId)?.student_ref; }); items.sort((a, b) => a.priority - b.priority || b.waitingMs - a.waitingMs); return { count: items.length, byKind: items.reduce((m, i) => ({ ...m, [i.kind]: (m[i.kind] || 0) + 1 }), {}), items };
    },
  }),
);
