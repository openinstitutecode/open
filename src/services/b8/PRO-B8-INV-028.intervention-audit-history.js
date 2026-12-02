import { defineService } from '../../kernel/define.js';
import { need, rows, pageOf, paged, badRequest } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-028', key: 'b8InvInterventions', name: 'Intervention Audit History', status: 'ui_untested', limitations: 'Merging of warnings, pause decisions, escalations and audit actions is tested through the API; the history page was NOT opened in a browser.' },
  (ctx) => ({
    /** Every time staff acted on a candidate's attempt, from every source, for one session or one person. */
    async history(p, { sessionId = null, actor = null } = {}, q = {}) {
      need(ctx, p, 'oversight.view', 'audit.view'); const pg = pageOf(q, { def: 50 }); if (!sessionId && !actor) throw badRequest('sessionId or actor required'); const items = []; const sw = sessionId ? 'session_id=$1' : 'sent_by=$1'; const v = sessionId || actor;
      for (const w of await rows(ctx, `SELECT session_id,sent_by,template_key,severity,created_at FROM warnings WHERE ${sw}`, [v])) items.push({ at: ms(w.created_at), kind: 'message', actor: w.sent_by, sessionId: w.session_id, detail: `${w.template_key} (${w.severity})` });
      for (const r of await rows(ctx, `SELECT session_id,decided_by,status,kind,decided_at FROM pause_requests WHERE decided_at IS NOT NULL AND ${sessionId ? 'session_id=$1' : 'decided_by=$1'}`, [v])) items.push({ at: ms(r.decided_at), kind: 'pause_decision', actor: r.decided_by, sessionId: r.session_id, detail: `${r.kind} pause ${r.status}` });
      for (const e of await rows(ctx, `SELECT session_id,from_user,to_role,severity,created_at FROM b8_escalations WHERE ${sessionId ? 'session_id=$1' : 'from_user=$1'}`, [v])) items.push({ at: ms(e.created_at), kind: 'escalation', actor: e.from_user, sessionId: e.session_id, detail: `to ${e.to_role} (${e.severity})` });
      for (const w of await rows(ctx, `SELECT session_id,action,actor,at FROM b8_waiting_decisions WHERE ${sessionId ? 'session_id=$1' : 'actor=$1'}`, [v])) items.push({ at: ms(w.at), kind: 'waiting_room', actor: w.actor, sessionId: w.session_id, detail: w.action });
      const au = await rows(ctx, `SELECT actor,action,target_id,at FROM proctoring_audit_logs WHERE (action LIKE 'session.%' OR action LIKE 'alert.%' OR action LIKE 'notes.%' OR action LIKE 'bookmark.%') AND ${sessionId ? 'target_id=$1' : 'actor=$1'} ORDER BY seq DESC LIMIT 500`, [v]); for (const a of au) items.push({ at: ms(a.at), kind: 'audit', actor: a.actor, sessionId: a.target_id, detail: a.action });
      items.sort((a, b) => b.at - a.at); const byActor = items.reduce((m, i) => ({ ...m, [i.actor]: (m[i.actor] || 0) + 1 }), {}); return { ...paged(items, pg), byActor, byKind: items.reduce((m, i) => ({ ...m, [i.kind]: (m[i.kind] || 0) + 1 }), {}) };
    },
  }),
);
